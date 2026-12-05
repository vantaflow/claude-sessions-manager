using System.IO;
using System.Net.Http;
using System.Text.Json.Nodes;

namespace CsmNative;

// Autotest sans fenêtre (CSM.exe --selftest) : à lancer contre un serveur de test (CSM_PORT, CSM_DATA, CSM_SERVER_JS,
// CSM_CLAUDE=faux claude des tests). Crée une session, reçoit sa sortie par le WebSocket, tape dedans, la ferme.
static class SelfTest
{
    public static async Task<int> Run()
    {
        var log = new List<string>();
        void Say(string s) { log.Add(s); Console.WriteLine(s); }
        var output = Environment.GetEnvironmentVariable("CSM_SELFTEST_LOG");
        try
        {
            // serveur lancé depuis un environnement sans couleurs (comme depuis l'outil Bash de Claude Code) : les
            // terminaux doivent rester en couleur (3.94.1, lib/config.js ptyColors)
            Environment.SetEnvironmentVariable("NO_COLOR", "1");
            await using var server = new CsmServer();
            await server.EnsureRunningAsync();
            Say($"serveur {server.Version} sur le port {server.Port}");
            var sessions = new TaskCompletionSource<JsonArray>();
            var outBuf = new Dictionary<string, string>();
            server.SessionsReceived += l => sessions.TrySetResult(l);
            server.Output += (id, d, replay) => { lock (outBuf) outBuf[id] = (replay ? "" : outBuf.GetValueOrDefault(id, "")) + d; };
            await server.ConnectAsync();
            var list = await sessions.Task.WaitAsync(TimeSpan.FromSeconds(10));
            Say($"liste reçue : {list.Count} session(s)");
            var cwd = Path.Combine(Path.GetTempPath(), "csm-native-selftest");
            Directory.CreateDirectory(cwd);
            var s = await server.Api(HttpMethod.Post, "/api/sessions", new { cwd, name = "natif-selftest" });
            var id = (string?)s?["id"] ?? throw new Exception("pas d'id de session");
            Say($"session créée : {id}");
            string Out() { lock (outBuf) return outBuf.GetValueOrDefault(id, ""); }
            async Task Wait(Func<bool> ok, string what)
            {
                for (var i = 0; i < 150 && !ok(); i++) await Task.Delay(100);
                if (!ok()) throw new Exception($"délai dépassé : {what}\n--- sortie ---\n{Out()}");
                Say($"ok : {what}");
            }
            await Wait(() => Out().Contains("FAUX CLAUDE prêt"), "sortie du terminal reçue (WebSocket)");
            await server.Resize(id, 100, 30);
            await server.Input(id, "bonjour-natif\r");
            await Wait(() => Out().Contains("echo: bonjour-natif"), "saisie envoyée et réponse reçue");
            // Ctrl+V (caractère 0x16 envoyé par le terminal) : image du presse-papiers → chemin d'un PNG tapé dans la
            // saisie ; texte → collé. Touche au presse-papiers : seulement si CSM_SELFTEST_CLIPBOARD=1 (CI)
            if (Environment.GetEnvironmentVariable("CSM_SELFTEST_CLIPBOARD") == "1")
            {
                var conn = new SessionConnection(server, id);
                var px = new byte[4 * 4 * 4]; for (var i = 0; i < px.Length; i += 4) { px[i] = 0x30; px[i + 1] = 0x90; px[i + 2] = 0xE0; px[i + 3] = 0xFF; }
                System.Windows.Clipboard.SetImage(System.Windows.Media.Imaging.BitmapSource.Create(4, 4, 96, 96, System.Windows.Media.PixelFormats.Bgra32, null, px, 16));
                conn.WriteInput("\x16"); await server.Input(id, "\r");
                await Wait(() => System.Text.RegularExpressions.Regex.IsMatch(Out(), @"echo: \[Image #\d+\]"), "Ctrl+V : image du presse-papiers collée (chemin d'un PNG)");
                System.Windows.Clipboard.SetText("texte-colle-natif");
                conn.WriteInput("\x16"); await server.Input(id, "\r");
                await Wait(() => Out().Contains("texte-colle-natif"), "Ctrl+V : texte collé");
            }
            await server.Input(id, "montre-couleurs\r");
            await Wait(() => Out().Contains("COULEURS:NO_COLOR=-|TERM=xterm-256color|COLORTERM=truecolor"), "terminal en couleur malgré NO_COLOR hérité");
            // collaboration (3.96) : état lisible, désactivée par défaut
            var co = await server.Api(HttpMethod.Get, "/api/salons");
            if ((bool?)co?["on"] != false || co?["identity"]?["fp"] is null) throw new Exception("collaboration : état inattendu");
            Say("ok : collaboration (désactivée par défaut, identité présente)");
            await server.Shown([id]);
            await server.Api(HttpMethod.Post, $"/api/sessions/{id}/rename", new { name = "natif-renommée" });
            var renamed = (await server.Api(HttpMethod.Get, "/api/sessions"))?.AsArray().FirstOrDefault(x => (string?)x?["id"] == id);
            if ((string?)renamed?["name"] != "natif-renommée") throw new Exception("renommage non appliqué");
            Say("ok : renommage");
            // verrouillage (comme public/lock.js) : sans ticket, changer le mot de passe exige l'actuel ; avec le ticket
            // reçu au déverrouillage (en-tête X-CSM-Unlock), c'est permis ; puis mot de passe retiré
            await server.Api(HttpMethod.Post, $"/api/sessions/{id}/lock", new { password = "abcd" });
            var refused = false;
            try { await server.Api(HttpMethod.Post, $"/api/sessions/{id}/lock", new { password = "efgh" }); } catch { refused = true; }
            if (!refused) throw new Exception("verrouillage : changement sans ticket accepté");
            var ticket = new TaskCompletionSource<string>();
            server.Raw += m => { if ((string?)m["t"] == "unlock-result" && (string?)m["id"] == id && (bool?)m["ok"] == true) ticket.TrySetResult((string?)m["ticket"] ?? ""); };
            await server.SendAsync(new { t = "unlock", id, password = "abcd" });
            var tk = await ticket.Task.WaitAsync(TimeSpan.FromSeconds(10));
            lock (server.Tickets) server.Tickets[id] = tk;
            await server.Api(HttpMethod.Post, $"/api/sessions/{id}/lock", new { password = "efgh" });
            Say("ok : verrouillage, ticket de déverrouillage accepté (X-CSM-Unlock)");
            await server.Api(HttpMethod.Post, $"/api/sessions/{id}/unlock-remove", new { password = "efgh" });
            lock (server.Tickets) server.Tickets.Remove(id);
            Say("ok : mot de passe retiré");
            await server.Api(HttpMethod.Delete, $"/api/sessions/{id}?here=1");
            var after = (await server.Api(HttpMethod.Get, "/api/sessions"))?.AsArray().Any(x => (string?)x?["id"] == id);
            if (after == true) throw new Exception("session encore là après Fermer");
            Say("ok : fermeture");
            // serveur tué pendant que l'app tourne (3.94.1) : plus rien sur le port, relancé, sortie d'erreur gardée
            if (server.LaunchedHere)
            {
                var pid = int.Parse(File.ReadAllText(Path.Combine(server.DataDir, "server.pid")).Trim());
                System.Diagnostics.Process.GetProcessById(pid).Kill();
                for (var i = 0; i < 50 && await server.IsUp(); i++) await Task.Delay(100);
                if (await server.IsUp() || await server.PortTaken()) throw new Exception("serveur toujours là après arrêt forcé");
                await server.EnsureRunningAsync();
                await server.ConnectAsync();
                var back = (await server.Api(HttpMethod.Get, "/api/sessions"))?.AsArray();
                Say($"ok : serveur relancé après arrêt forcé ({back?.Count ?? 0} session(s))");
                var err = Path.Combine(server.DataDir, "server-stderr.log");
                // le serveur relancé l'a ouvert en écriture : lecture partagée
                string ReadShared(string f) { using var fs = new FileStream(f, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete); using var r = new StreamReader(fs); return r.ReadToEnd(); }
                if (!File.Exists(err) || !ReadShared(err).Contains("lancement du serveur par l'app native")) throw new Exception("server-stderr.log absent");
                Say("ok : sortie d'erreur du serveur gardée");
            }
            Say("AUTOTEST RÉUSSI");
            return 0;
        }
        catch (Exception e) { Say("AUTOTEST ÉCHOUÉ : " + e.Message); return 1; }
        finally { if (output != null) File.WriteAllLines(output, log); }
    }
}

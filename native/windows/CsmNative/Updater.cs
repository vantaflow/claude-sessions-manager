using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Reflection;
using System.Security.Cryptography;
using System.Text.Json.Nodes;
using Org.BouncyCastle.Crypto.Parameters;
using Org.BouncyCastle.Crypto.Signers;

namespace CsmNative;

// Mises à jour de l'app native : dernière version publiée sur GitHub (même tag que l'app Electron). La release
// contient l'exécutable « CSM-natif-Windows-x64-v… .exe » et latest-native-windows.json (version, nom, SHA-256),
// signé en ed25519 (.sig) avec la clé des mises à jour de CSM (electron/update-key.js, scripts/sign-update.js).
// Rien n'est installé sans signature valide ni empreinte identique. Vérifiée au lancement puis toutes les heures (et depuis Réglages › À propos) ;
// installée sur demande : l'app se ferme, l'exécutable est remplacé puis relancé. Les sessions continuent : elles
// tournent dans le serveur CSM, pas dans cette fenêtre.
static class Updater
{
#if UPDATE_TEST
    // compilation de test uniquement (-p:DefineConstants=UPDATE_TEST) : faux serveur de releases et clé jetable
    static readonly string Api = Environment.GetEnvironmentVariable("CSM_NATIVE_UPDATE_API")!;
    static readonly string PublicKey = Environment.GetEnvironmentVariable("CSM_NATIVE_UPDATE_KEY")!;
#else
    const string Api = "https://api.github.com/repos/vantaflow/claude-sessions-manager/releases/latest";
    const string PublicKey = "MCowBQYDK2VwAyEA1viF4qWpXWVcM0gRvQE213W8RqOwGW6+n8TOEChYi0c="; // = electron/update-key.js
#endif
    static string? exeUrl, version, sha256;
    internal static Version Current => Assembly.GetExecutingAssembly().GetName().Version ?? new Version(0, 0);
    internal static string CurrentText => Current.Major == 0 ? "compilation locale" : $"{Current.Major}.{Current.Minor}.{Current.Build}";
    internal static string? Available => version; // version trouvée et vérifiée
    internal static bool Ready => staged != null && File.Exists(staged); // téléchargée : installée au prochain moment libre
    internal static DateTime LastCheck { get; private set; }
    static HttpClient Http() { var h = new HttpClient(); h.DefaultRequestHeaders.UserAgent.ParseAdd("claude-sessions-native"); return h; }

    public static async Task Loop(MainWindow w)
    {
        if (Environment.GetEnvironmentVariable("CSM_NATIVE_NO_UPDATE") == "1" || Current.Major == 0) return; // compilation locale : pas de mise à jour
        while (w.IsLoaded)
        {
            // réglage « Mises à jour automatiques » (partagé avec l'app web) : décoché, aucune vérification
            if ((bool?)w.settings["autoUpdate"] != false)
                try
                {
                    // comme l'app Electron : téléchargée et vérifiée dès qu'elle est trouvée, puis installée toute seule
                    if (await Check() && await Download()) { w.OfferUpdate(version!); await AutoInstall(w); return; }
                }
                catch (Exception e) { w.server.Log($"[maj native] {e.Message}"); }
            await Task.Delay(TimeSpan.FromHours(1)); // avant : 6 h (une version publiée juste après le lancement restait invisible)
        }
    }

    // « Installer la mise à jour et redémarrer tout seul » : fenêtre réduite ou masquée, ou 5 min sans clavier ni
    // souris ; jamais pendant qu'une session travaille. Les sessions tournent dans le serveur : elles reviennent.
    static async Task AutoInstall(MainWindow w)
    {
        var lastWhy = "";
        while (w.IsLoaded)
        {
            await Task.Delay(TimeSpan.FromSeconds(30));
            // réglage actif par défaut (comme l'app Electron : seul « false » l'arrête ; avant, il fallait « true »,
            // jamais enregistré : la mise à jour ne s'installait jamais toute seule)
            var away = !w.IsVisible || w.WindowState == System.Windows.WindowState.Minimized || !w.IsActive || IdleTime() > TimeSpan.FromMinutes(5);
            var busy = w.items.Where(i => i.Alive && i.Status == "working").Select(i => i.Name).ToList();
            var why = (bool?)w.settings["autoRestart"] == false ? "réglage désactivé"
                : !away ? "fenêtre au premier plan et ordinateur utilisé"
                : busy.Count > 0 ? "session au travail : " + string.Join(", ", busy) : "";
            if (why != lastWhy) { lastWhy = why; if (why.Length > 0) w.server.Log($"[maj native] installation automatique en attente : {why}"); }
            if (why.Length == 0) { w.server.Log($"[maj native] installation automatique de la {version}"); await Install(w); return; }
        }
    }
    [System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential)] struct LastInput { public uint Size, Time; }
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LastInput li);
    static TimeSpan IdleTime() { var li = new LastInput { Size = 8 }; return GetLastInputInfo(ref li) ? TimeSpan.FromMilliseconds(unchecked((uint)Environment.TickCount - li.Time)) : TimeSpan.Zero; }

    // signature ed25519 (SPKI DER : les 32 derniers octets sont la clé publique brute)
    static bool Verify(byte[] data, byte[] sig)
    {
        var spki = Convert.FromBase64String(PublicKey);
        var v = new Ed25519Signer();
        v.Init(false, new Ed25519PublicKeyParameters(spki, spki.Length - 32));
        v.BlockUpdate(data, 0, data.Length);
        return v.VerifySignature(sig);
    }

    public static bool VerifyFile(string file, string sigFile)
    {
        try { return Verify(File.ReadAllBytes(file), Convert.FromBase64String(File.ReadAllText(sigFile).Trim())); } catch { return false; }
    }

    internal static async Task<bool> Check()
    {
        LastCheck = DateTime.Now;
        using var http = Http();
        var r = JsonNode.Parse(await http.GetStringAsync(Api));
        var assets = (r?["assets"] as JsonArray)?.OfType<JsonObject>().ToList() ?? [];
        string? Url(string name) => (string?)assets.FirstOrDefault(a => (string?)a["name"] == name)?["browser_download_url"];
        var manifestUrl = Url("latest-native-windows.json"); var sigUrl = Url("latest-native-windows.json.sig");
        if (manifestUrl == null || sigUrl == null) return false;
        var manifest = await http.GetByteArrayAsync(manifestUrl);
        var sig = Convert.FromBase64String((await http.GetStringAsync(sigUrl)).Trim());
        if (!Verify(manifest, sig)) return false; // manifeste non signé par CSM : ignoré
        var m = JsonNode.Parse(manifest);
        var tag = ((string?)m?["version"] ?? "").TrimStart('v');
        if (!Version.TryParse(tag, out var latest) || latest <= new Version(Current.Major, Current.Minor, Current.Build)) return false;
        exeUrl = Url((string?)m?["file"] ?? ""); sha256 = ((string?)m?["sha256"] ?? "").ToLowerInvariant(); version = tag;
        return exeUrl != null && sha256.Length == 64;
    }

    public static Task Install(MainWindow w) => Install(w.QuitForUpdate, m => System.Windows.MessageBox.Show(w, m, "Claude Sessions"));

    // relaunchArgs : arguments passés à la nouvelle version au redémarrage (vide en usage normal)
    internal static async Task Install(Action quit, Action<string> fail, string relaunchArgs = "")
    {
        if (exeUrl == null || sha256 == null) return;
        try
        {
            if (staged == null && !await Download()) throw new InvalidOperationException("téléchargement impossible");
            // l'exécutable en cours ne peut pas être remplacé : un cmd attend la fin de l'app, copie, relance
            Replace(staged!, $"& start \"\" \"{Environment.ProcessPath}\" {relaunchArgs}");
            quit();
        }
        catch (Exception e) { fail("Mise à jour impossible : " + e.Message); }
    }

    // exécutable de la nouvelle version, téléchargé et vérifié (empreinte signée) : prêt à remplacer l'app
    static string? staged;
    static bool replacing;
    internal static async Task<bool> Download()
    {
        if (exeUrl == null || sha256 == null) return false;
        if (staged != null && File.Exists(staged)) return true;
        var tmp = Path.Combine(Path.GetTempPath(), $"CSM-natif-{version}.exe");
        using (var http = Http())
        {
            await using var src = await http.GetStreamAsync(exeUrl);
            await using var dst = File.Create(tmp);
            await src.CopyToAsync(dst);
        }
        string got;
        await using (var f = File.OpenRead(tmp)) got = Convert.ToHexString(await SHA256.HashDataAsync(f)).ToLowerInvariant();
        if (got != sha256) { File.Delete(tmp); throw new InvalidOperationException("empreinte différente de celle signée par CSM : fichier rejeté"); }
        staged = tmp;
        // serveur embarqué de la nouvelle version extrait tout de suite, en arrière-plan : au redémarrage, l'app est prête
        // sans l'attente de la première ouverture (décompression, examen par l'antivirus)
        try { using var prep = System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(tmp, "--prepare-server") { UseShellExecute = false, CreateNoWindow = true }); if (prep != null) await prep.WaitForExitAsync(new CancellationTokenSource(TimeSpan.FromMinutes(3)).Token); } catch { /* préparation facultative */ }
        return true;
    }
    static void Replace(string file, string after)
    {
        replacing = true;
        var script = $"/c timeout /t 2 /nobreak >nul & copy /y \"{file}\" \"{Environment.ProcessPath}\" >nul {after}";
        Process.Start(new ProcessStartInfo("cmd.exe", script) { CreateNoWindow = true, UseShellExecute = false });
    }
    // en quittant l'app (zone de notification › Quitter) : une version prête s'installe, sans relancer l'app
    internal static void InstallOnExit()
    {
        if (replacing || staged == null || !File.Exists(staged)) return;
        try { Replace(staged, ""); } catch { }
    }
}

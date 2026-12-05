using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Net.Http.Json;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace CsmNative;

// Client du serveur CSM local (le même que celui de l'app Electron) : API HTTP + WebSocket /ws.
// Le serveur garde tout (sessions, terminaux, synchro, mémoire, veille) : cette app n'est qu'un affichage natif.
public sealed class CsmServer : IAsyncDisposable
{
    public int Port { get; }
    public string DataDir { get; }
    public string Token { get; private set; } = "";
    readonly HttpClient http = new();
    ClientWebSocket? ws;
    readonly CancellationTokenSource cts = new();
    readonly SemaphoreSlim sendLock = new(1, 1);

    public event Action<JsonArray>? SessionsReceived;      // { t: 'sessions', list }
    public event Action<JsonObject>? SessionUpdated;       // { t: 'session', s }
    public event Action<string>? SessionRemoved;           // { t: 'removed', id }
    public event Action<string, string, bool>? Output;     // id, données, replay (contenu complet)
    public event Action<string>? Clear;                    // { t: 'clear', id }
    public event Action<JsonObject>? Raw;                  // tous les messages (unlock-result, auth, schedules…)
    public event Action? Quota;                          // { t: 'quota' } : relevé de quota à relire (/api/quota)
    public string Version { get; private set; } = "";
    public event Action<string>? Disconnected;

    static CsmServer? Instance; // pour l'étape « Préparation du serveur » (extraction, méthode statique)
    // L'app native a son propre moteur, séparé de CSM normal (port 7890, %APPDATA%\claude-sessions) : port 7891 et
    // %APPDATA%\claude-sessions-native (sessions, réglages, coffre, mémoire à part). Les deux apps tournent ensemble
    // sans se gêner ; option : un compte Claude séparé (NativeConfig.SeparateAccount).
    public const int NativePort = 7891;
    public CsmServer()
    {
        Instance = this;
        // CSM_PORT / CSM_DATA : instances de test et autotest ; sinon le moteur de cette copie (NativeConfig)
        DataDir = NativeConfig.Data;
        Port = int.TryParse(Environment.GetEnvironmentVariable("CSM_PORT"), out var p) ? p : NativeConfig.PortFor(DataDir, Foreign);
        http.BaseAddress = new Uri($"http://127.0.0.1:{Port}");
        http.Timeout = TimeSpan.FromSeconds(60);
    }

    // un serveur écoute sur ce port mais ce n'est pas celui de cette copie (il refuse notre jeton, ou nous n'en avons
    // pas) : CSM normal, une autre copie du natif, un autre programme. Notre serveur prendra un autre port.
    static bool Foreign(int port)
    {
        if (!NativeConfig.Listening(port)) return false;
        string tok; try { tok = File.ReadAllText(Path.Combine(NativeConfig.Data, "token")).Trim(); } catch { return true; }
        try
        {
            using var c = new HttpClient { Timeout = TimeSpan.FromSeconds(3) };
            var req = new HttpRequestMessage(HttpMethod.Get, $"http://127.0.0.1:{port}/api/sessions"); req.Headers.Add("X-CSM-Token", tok);
            return !c.Send(req).IsSuccessStatusCode;
        }
        catch { return true; }
    }
    public bool IsConnected => ws?.State == WebSocketState.Open;
    public bool Lazy { get; set; } // terminaux à la demande (fenêtre) ; l'autotest reçoit tout
    // serveur lancé par cet exécutable (embarqué) et non par un autre programme : seul cas où l'autotest l'arrête
    public bool LaunchedHere => Environment.GetEnvironmentVariable("CSM_SERVER_JS") is null or "" && File.Exists(Path.Combine(DataDir, "server-stderr.log"));
    public Task<bool> IsUp() => Alive();
    // quelqu'un écoute-t-il encore sur le port ? (serveur figé mais vivant : on ne relance pas)
    public async Task<bool> PortTaken()
    {
        // un serveur figé accepte la connexion aussitôt (c'est le système qui répond) ; sous Windows, un refus met
        // jusqu'à ~2 s : délai dépassé = personne n'écoute
        try { using var c = new System.Net.Sockets.TcpClient(); var t = c.ConnectAsync("127.0.0.1", Port); return await Task.WhenAny(t, Task.Delay(4000)) == t && c.Connected; }
        catch (System.Net.Sockets.SocketException e) { return e.SocketErrorCode != System.Net.Sockets.SocketError.ConnectionRefused; }
    }
    public void Log(string m) { try { File.AppendAllText(Path.Combine(DataDir, "update.log"), $"{DateTime.UtcNow:O} {m}\n"); } catch { } }

    async Task<bool> Alive()
    {
        try { using var r = await http.GetAsync("/", cts.Token); return r.IsSuccessStatusCode; } catch { return false; }
    }

    // Serveur déjà lancé (app Electron, tâche planifiée) : utilisé tel quel ; sinon lancé ici.
    // dernière erreur du serveur lancé ici (server-stderr.log, depuis le dernier lancement) : montrée à l'utilisateur
    string LastServerError()
    {
        try
        {
            var txt = File.ReadAllText(Path.Combine(DataDir, "server-stderr.log"));
            var at = txt.LastIndexOf("--- ", StringComparison.Ordinal); if (at >= 0) txt = txt[at..];
            var line = txt.Split('\n').Select(l => l.Trim()).LastOrDefault(l => l.StartsWith("Error", StringComparison.Ordinal) || l.Contains("Cannot find module") || l.StartsWith("écoute impossible", StringComparison.Ordinal));
            return line == null ? "" : "Erreur du serveur : " + line;
        }
        catch { return ""; }
    }
    // étape en cours, affichée dans la fenêtre pendant la connexion (« Démarrage du serveur CSM… »)
    public event Action<string>? Progress;
    public async Task EnsureRunningAsync()
    {
        var sw = Stopwatch.StartNew();
        if (!await Alive())
        {
            Progress?.Invoke("Démarrage du serveur CSM…");
            await Task.Run(StartServer); // extraction du serveur embarqué (première ouverture) hors du fil de la fenêtre
            // attente : 100 ms entre deux essais (avant : 500 ms), le serveur est prêt en moins d'une seconde
            for (var i = 0; i < 300 && !await Alive(); i++)
            {
                await Task.Delay(100, cts.Token);
                if (i % 10 == 9) Progress?.Invoke($"Démarrage du serveur CSM… {(int)sw.Elapsed.TotalSeconds} s");
            }
            if (!await Alive() && !await PortTaken())
            {
                // pas démarré (plantage au lancement) : serveur embarqué extrait de nouveau, un seul nouvel essai
                Log("serveur non démarré : " + LastServerError());
                Progress?.Invoke("Le serveur n'a pas démarré : nouvel essai…");
                forceExtract = true;
                try { await Task.Run(StartServer); } finally { forceExtract = false; }
                for (var i = 0; i < 300 && !await Alive(); i++) await Task.Delay(100, cts.Token);
            }
            if (!await Alive()) throw new InvalidOperationException($"Le serveur CSM ne répond pas sur le port {Port}. {LastServerError()}".Trim());
            Log($"serveur lancé et prêt en {sw.ElapsedMilliseconds} ms");
        }
        Progress?.Invoke("Connexion au serveur CSM…");
        var tokenFile = Path.Combine(DataDir, "token");
        for (var i = 0; i < 20 && !File.Exists(tokenFile); i++) await Task.Delay(250, cts.Token);
        Token = File.ReadAllText(tokenFile).Trim();
        http.DefaultRequestHeaders.Remove("X-CSM-Token");
        http.DefaultRequestHeaders.Add("X-CSM-Token", Token);
        try { Version = (string?)(await Api(HttpMethod.Get, "/api/version"))?["version"] ?? ""; } catch { }
    }

    // Serveur à lancer (s'il ne tourne pas déjà, lancé par l'app Electron ou une autre fenêtre) :
    // - CSM_SERVER_JS (développement, dépôt avec ses node_modules) : avec le node du système ;
    // - sinon le serveur EMBARQUÉ dans cet exécutable (server.zip : node.exe + code du serveur de la même version),
    //   extrait une fois dans %LOCALAPPDATA%\claude-sessions-native\server\<version> : rien à installer ;
    // - à défaut (compilation sans serveur embarqué), celui de l'app CSM installée, avec son runtime Electron.
    // Détaché : il survit à la fermeture de la fenêtre, les sessions continuent.
    void StartServer()
    {
        var psi = new ProcessStartInfo { UseShellExecute = false, CreateNoWindow = true };
        var dev = Environment.GetEnvironmentVariable("CSM_SERVER_JS");
        string serverJs;
        if (!string.IsNullOrEmpty(dev))
        {
            serverJs = dev;
            psi.FileName = FindOnPath("node.exe") ?? throw new FileNotFoundException("node.exe introuvable (CSM_SERVER_JS).");
        }
        else if (Embedded() is { } dir)
        {
            serverJs = Path.Combine(dir, "server.js");
            psi.FileName = Path.Combine(dir, "node.exe");
        }
        else
        {
            var installed = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "claude-sessions-manager");
            serverJs = Path.Combine(installed, "resources", "app", "server.js");
            if (!File.Exists(serverJs)) throw new FileNotFoundException("Serveur CSM introuvable.", serverJs);
            psi.FileName = Directory.GetFiles(installed, "*.exe").FirstOrDefault(f => !Path.GetFileName(f).StartsWith("Uninstall", StringComparison.OrdinalIgnoreCase))
                ?? throw new FileNotFoundException("app CSM installée introuvable.");
            psi.Environment["ELECTRON_RUN_AS_NODE"] = "1";
        }
        psi.WorkingDirectory = Path.GetDirectoryName(serverJs)!;
        // langue du système (comme l'app Electron) : réponses et textes du serveur dans la bonne langue
        psi.Environment["CSM_SYS_LANG"] = System.Globalization.CultureInfo.CurrentUICulture.TwoLetterISOLanguageName;
        // moteur à part : ses données, et en option son propre compte Claude (dossier de configuration de Claude Code)
        psi.Environment["CSM_DATA"] = DataDir;
        if (NativeConfig.SeparateAccount) { Directory.CreateDirectory(NativeConfig.ClaudeDir); psi.Environment["CLAUDE_CONFIG_DIR"] = NativeConfig.ClaudeDir; }
        psi.ArgumentList.Add(serverJs);
        psi.ArgumentList.Add($"--port={Port}");
        // sortie d'erreur du serveur gardée (3.94.1) : un plantage natif n'écrit rien dans server.log. Lancé par cmd
        // pour rediriger vers un fichier (le serveur reste détaché et survit à la fenêtre, sans tube vers elle).
        var errLog = Path.Combine(DataDir, "server-stderr.log");
        try
        {
            Directory.CreateDirectory(DataDir);
            if (File.Exists(errLog) && new FileInfo(errLog).Length > 2_000_000) File.Move(errLog, errLog + ".1", true);
            File.AppendAllText(errLog, $"--- {DateTime.UtcNow:O} lancement du serveur par l'app native ---\n");
            var line = string.Join(" ", new[] { psi.FileName }.Concat(psi.ArgumentList).Select(a => "\"" + a + "\""));
            psi.FileName = Path.Combine(Environment.SystemDirectory, "cmd.exe");
            psi.ArgumentList.Clear();
            psi.Arguments = $"/d /s /c \"{line} 2>> \"{errLog}\"\"";
        }
        catch { }
        Process.Start(psi);
    }

    // L'app contient-elle son propre serveur (version publiée, pas le serveur du dépôt en développement) ?
    public static bool HasOwnServer => string.IsNullOrEmpty(Environment.GetEnvironmentVariable("CSM_SERVER_JS")) && typeof(CsmServer).Assembly.GetManifestResourceInfo("server.zip") != null;
    // Serveur plus ancien que l'app : arrêté proprement (/api/shutdown : sessions ouvertes mémorisées, comme l'app
    // Electron), puis remplacé par le serveur embarqué de la même version que l'app. Les sessions reviennent seules.
    public async Task UpgradeServer()
    {
        Log($"serveur {Version} plus ancien que l'app : remplacé par le serveur embarqué");
        try { await Api(HttpMethod.Post, "/api/shutdown"); } catch { /* déjà en train de s'arrêter */ }
        for (var i = 0; i < 100 && await Alive(); i++) await Task.Delay(200);
        if (await Alive())
        {
            // ne s'arrête pas : processus du serveur (server.pid) arrêté
            try { if (int.TryParse(File.ReadAllText(Path.Combine(DataDir, "server.pid")).Trim(), out var pid)) Process.GetProcessById(pid).Kill(); } catch { }
            for (var i = 0; i < 75 && await Alive(); i++) await Task.Delay(200);
        }
        await EnsureRunningAsync();
    }

    // Extrait le serveur embarqué (une fois par version de l'app) ; null si l'exécutable n'en contient pas.
    static int CountFiles(string dir) => Directory.EnumerateFiles(dir, "*", SearchOption.AllDirectories).Count(f => !f.EndsWith(".ok", StringComparison.Ordinal));
    static bool forceExtract; // serveur embarqué qui ne démarre pas : extrait de nouveau au second essai
    internal static void PrepareEmbedded() => Embedded();
    static string? Embedded()
    {
        var asm = typeof(CsmServer).Assembly;
        using var res = asm.GetManifestResourceStream("server.zip");
        if (res == null) return null;
        var ver = asm.GetName().Version?.ToString() ?? "0";
        var root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "claude-sessions-native", "server");
        var dir = Path.Combine(root, $"{ver}-{res.Length}");
        // dossier déjà extrait : vérifié (nombre de fichiers noté à l'extraction) ; incomplet (fichier retiré par un
        // antivirus, extraction interrompue : « Cannot find module ./lib/ansi » en 3.99.11) = extrait de nouveau
        if (File.Exists(Path.Combine(dir, ".ok")))
        {
            if (!forceExtract && int.TryParse(File.ReadAllText(Path.Combine(dir, ".ok")).Split('|')[0], out var n) && CountFiles(dir) == n) return dir;
            if (!forceExtract && !File.ReadAllText(Path.Combine(dir, ".ok")).Contains('|') && File.Exists(Path.Combine(dir, "server.js"))) return dir; // extrait par une version qui ne comptait pas
            try { Directory.Delete(dir, true); } catch { }
        }
        Instance?.Progress?.Invoke("Préparation du serveur (première ouverture de cette version)…");
        var tmp = dir + ".tmp-" + Environment.ProcessId;
        if (Directory.Exists(tmp)) Directory.Delete(tmp, true);
        System.IO.Compression.ZipFile.ExtractToDirectory(res, tmp);
        // nombre de fichiers de l'archive : un écart = extraction incomplète, refusée
        res.Position = 0;
        int expected; using (var zip = new System.IO.Compression.ZipArchive(res, System.IO.Compression.ZipArchiveMode.Read, true)) expected = zip.Entries.Count(e => e.Name.Length > 0);
        if (CountFiles(tmp) != expected) { Directory.Delete(tmp, true); throw new IOException($"serveur embarqué incomplet après extraction ({expected} fichiers attendus)"); }
        File.WriteAllText(Path.Combine(tmp, ".ok"), $"{expected}|{DateTime.Now:O}");
        try { if (Directory.Exists(dir)) Directory.Delete(dir, true); Directory.Move(tmp, dir); }
        catch { if (!File.Exists(Path.Combine(dir, ".ok"))) throw; Directory.Delete(tmp, true); } // extrait en même temps par une autre fenêtre
        // anciennes versions extraites : supprimées seulement si aucun serveur n'y tourne encore
        var running = Process.GetProcessesByName("node").Select(x => { try { return x.MainModule?.FileName ?? ""; } catch { return ""; } }).ToList();
        foreach (var old in Directory.GetDirectories(root).Where(d => !string.Equals(d, dir, StringComparison.OrdinalIgnoreCase)))
            if (!running.Any(r => r.StartsWith(old + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))) try { Directory.Delete(old, true); } catch { }
        return dir;
    }

    static string? FindOnPath(string exe) =>
        (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator)
            .Select(d => { try { return Path.Combine(d.Trim(), exe); } catch { return ""; } })
            .FirstOrDefault(File.Exists);

    public async Task ConnectAsync()
    {
        ws = new ClientWebSocket();
        ws.Options.SetRequestHeader("Host", $"127.0.0.1:{Port}");
        // lazy=1 (3.84) : le texte des seuls terminaux demandés (message « sub », MainWindow.Subscribe), un signal
        // d'activité pour les autres ; sans terminal, aucune sortie ne transite
        await ws.ConnectAsync(new Uri($"ws://127.0.0.1:{Port}/ws?token={Uri.EscapeDataString(Token)}{(Lazy ? "&lazy=1" : "")}"), cts.Token);
        _ = Task.Run(ReceiveLoop);
    }

    async Task ReceiveLoop()
    {
        var buf = new byte[1 << 16];
        var ms = new MemoryStream();
        try
        {
            while (ws!.State == WebSocketState.Open && !cts.IsCancellationRequested)
            {
                var r = await ws.ReceiveAsync(buf, cts.Token);
                if (r.MessageType == WebSocketMessageType.Close) break;
                ms.Write(buf, 0, r.Count);
                if (!r.EndOfMessage) continue;
                var text = Encoding.UTF8.GetString(ms.GetBuffer(), 0, (int)ms.Length);
                ms.SetLength(0);
                Dispatch(text);
            }
        }
        catch (Exception e) when (e is not OperationCanceledException) { Disconnected?.Invoke(e.Message); return; }
        Disconnected?.Invoke("connexion fermée");
    }

    void Dispatch(string text)
    {
        JsonObject? m;
        try { m = JsonNode.Parse(text) as JsonObject; } catch { return; }
        if (m == null) return;
        Raw?.Invoke(m);
        switch ((string?)m["t"])
        {
            case "sessions": if (m["list"] is JsonArray l) SessionsReceived?.Invoke(l); break;
            case "session": if (m["s"] is JsonObject s) SessionUpdated?.Invoke(s); break;
            case "removed": SessionRemoved?.Invoke((string?)m["id"] ?? ""); break;
            case "replay": Output?.Invoke((string?)m["id"] ?? "", (string?)m["d"] ?? "", true); break;
            case "out": Output?.Invoke((string?)m["id"] ?? "", (string?)m["d"] ?? "", false); break;
            case "clear": Clear?.Invoke((string?)m["id"] ?? ""); break;
            case "quota": Quota?.Invoke(); break;
        }
    }

    public async Task SendAsync(object msg)
    {
        if (ws?.State != WebSocketState.Open) return;
        var bytes = JsonSerializer.SerializeToUtf8Bytes(msg);
        await sendLock.WaitAsync();
        try { await ws.SendAsync(bytes, WebSocketMessageType.Text, true, cts.Token); }
        catch { }
        finally { sendLock.Release(); }
    }

    public Task Input(string id, string d) => SendAsync(new { t = "input", id, d });
    public Task Resize(string id, int cols, int rows) => SendAsync(new { t = "resize", id, cols, rows });
    public Task Shown(IEnumerable<string> ids) => SendAsync(new { t = "shown", ids = ids.ToArray() });

    // tickets des sessions déverrouillées dans cette fenêtre (comme public/lock.js) : joints à chaque requête par
    // X-CSM-Unlock, sinon les routes protégées d'une session verrouillée (git, export, file…) sont refusées
    public readonly Dictionary<string, string> Tickets = [];
    void AddUnlock(HttpRequestMessage req)
    {
        lock (Tickets) if (Tickets.Count > 0) req.Headers.TryAddWithoutValidation("X-CSM-Unlock", string.Join(",", Tickets.Select(kv => $"{kv.Key}:{kv.Value}")));
    }

    public async Task<JsonNode?> Api(HttpMethod method, string path, object? body = null)
    {
        using var req = new HttpRequestMessage(method, path);
        if (body != null) req.Content = JsonContent.Create(body);
        AddUnlock(req);
        using var r = await http.SendAsync(req, cts.Token);
        var txt = await r.Content.ReadAsStringAsync();
        JsonNode? j = null;
        try { j = string.IsNullOrWhiteSpace(txt) ? null : JsonNode.Parse(txt); } catch { }
        if (!r.IsSuccessStatusCode) throw new InvalidOperationException((string?)j?["error"] ?? $"{(int)r.StatusCode} {r.ReasonPhrase}");
        return j;
    }

    // envoi d'un fichier brut (import .csmx : /api/transfer/upload)
    public async Task Upload(string path, HttpContent content)
    {
        using var req = new HttpRequestMessage(HttpMethod.Post, path) { Content = content };
        AddUnlock(req);
        using var r = await http.SendAsync(req, cts.Token);
        if (!r.IsSuccessStatusCode) throw new InvalidOperationException((string?)JsonNode.Parse(await r.Content.ReadAsStringAsync())?["error"] ?? r.ReasonPhrase);
    }

    public async ValueTask DisposeAsync()
    {
        cts.Cancel();
        try { if (ws?.State == WebSocketState.Open) await ws.CloseAsync(WebSocketCloseStatus.NormalClosure, "", CancellationToken.None); } catch { }
        ws?.Dispose(); http.Dispose();
    }
}

using System.IO;
using System.Text.Json.Nodes;

namespace CsmNative;

// Réglages propres à l'app native, lus AVANT le lancement de son serveur (donc hors des réglages du serveur) :
// %LOCALAPPDATA%\claude-sessions-native\native.json
static class NativeConfig
{
    // dossier de données de CETTE copie (calculé une fois) ; ses réglages natifs et son compte Claude séparé y vivent aussi
    static readonly Lazy<string> data = new(() => Environment.GetEnvironmentVariable("CSM_DATA") ?? DataDir());
    internal static string Data => data.Value;
    static string File_ => Path.Combine(Data, "native.json");
    // compte Claude séparé : les sessions du natif utilisent leur propre dossier de configuration de Claude Code
    // (connexion, réglages, historique), indépendant de celui de CSM normal et du terminal
    internal static string ClaudeDir => Path.Combine(Data, "claude-config");

    // Chaque copie de l'app a son propre moteur (données + port) : l'installée, chaque portable, et CSM normal (7890)
    // ne se gênent jamais. Installée : %APPDATA%\claude-sessions-native. Portable : CSM-natif-data à côté de l'exe
    // (les données voyagent avec lui) ; dossier non modifiable : %APPDATA%\claude-sessions-native-portable-<empreinte>.
    internal static string DataDir()
    {
        var appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
        if (Install.IsInstalledCopy) return Path.Combine(appData, "claude-sessions-native");
        var exeDir = Path.GetDirectoryName(Environment.ProcessPath ?? "") ?? "";
        var beside = Path.Combine(exeDir, "CSM-natif-data");
        try { Directory.CreateDirectory(beside); var probe = Path.Combine(beside, ".w"); File.WriteAllText(probe, ""); File.Delete(probe); return beside; }
        catch
        {
            var h = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(exeDir.ToLowerInvariant())))[..10].ToLowerInvariant();
            return Path.Combine(appData, $"claude-sessions-native-portable-{h}");
        }
    }
    // port gardé dans les données de la copie ; au premier lancement (ou s'il est pris par un autre serveur) : un port
    // libre, en évitant 7890 (CSM normal)
    internal static int PortFor(string dataDir, Func<int, bool> foreign)
    {
        var file = Path.Combine(dataDir, "native-port");
        if (int.TryParse(TryRead(file), out var p) && p > 1024 && !foreign(p)) return p;
        for (var c = 7891; c < 7991; c++)
            if (!Listening(c)) { Directory.CreateDirectory(dataDir); File.WriteAllText(file, c.ToString()); return c; }
        var l = new System.Net.Sockets.TcpListener(System.Net.IPAddress.Loopback, 0); l.Start(); var free = ((System.Net.IPEndPoint)l.LocalEndpoint).Port; l.Stop();
        Directory.CreateDirectory(dataDir); File.WriteAllText(file, free.ToString()); return free;
    }
    static string TryRead(string f) { try { return File.ReadAllText(f).Trim(); } catch { return ""; } }
    internal static bool Listening(int port)
    {
        try { using var c = new System.Net.Sockets.TcpClient(); return c.ConnectAsync(System.Net.IPAddress.Loopback, port).Wait(150) && c.Connected; } catch { return false; }
    }

    static JsonObject Read() { try { return JsonNode.Parse(File.ReadAllText(File_)) as JsonObject ?? []; } catch { return []; } }
    internal static bool SeparateAccount
    {
        get => (bool?)Read()["separateAccount"] == true;
        set
        {
            var o = Read(); o["separateAccount"] = value;
            Directory.CreateDirectory(Path.GetDirectoryName(File_)!);
            File.WriteAllText(File_, o.ToJsonString());
        }
    }
}

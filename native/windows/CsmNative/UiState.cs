using System.IO;
using System.Text.Json.Nodes;

namespace CsmNative;

// État de l'interface gardé d'une ouverture à l'autre, propre à cette machine (comme le localStorage de l'app web :
// csm.font, csm.layout, csm.panes, csm.active, csm.filter) : %LOCALAPPDATA%\claude-sessions-native\ui-<port>.json
static class UiState
{
    static string file = "";
    static JsonObject data = [];
    static System.Windows.Threading.DispatcherTimer? saveTimer;

    public static void Load(int port)
    {
        var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "claude-sessions-native");
        file = Path.Combine(dir, $"ui-{port}.json");
        try { data = JsonNode.Parse(File.ReadAllText(file)) as JsonObject ?? []; } catch { data = []; }
    }

    public static string? Str(string key) => (string?)data[key];
    public static int? Int(string key) => data[key] is JsonValue v && v.TryGetValue<int>(out var i) ? i : null;
    public static bool Bool(string key) => data[key] is JsonValue v && v.TryGetValue<bool>(out var b) && b;
    public static JsonObject Obj(string key) => data[key] is JsonObject o ? (JsonObject)o.DeepClone() : [];
    public static List<string?> List(string key) => (data[key] as JsonArray)?.Select(x => (string?)x).ToList() ?? [];

    public static void Set(string key, JsonNode? value)
    {
        data[key] = value;
        // écriture regroupée (une seule fois par seconde au plus)
        if (saveTimer == null)
        {
            saveTimer = new System.Windows.Threading.DispatcherTimer { Interval = TimeSpan.FromSeconds(1) };
            saveTimer.Tick += (_, _) => { saveTimer!.Stop(); Save(); };
        }
        saveTimer.Stop(); saveTimer.Start();
    }

    public static void Save()
    {
        if (file.Length == 0) return;
        try { Directory.CreateDirectory(Path.GetDirectoryName(file)!); File.WriteAllText(file, data.ToJsonString()); } catch { }
    }
}

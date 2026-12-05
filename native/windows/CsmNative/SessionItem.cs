using System.ComponentModel;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using System.Windows;
using System.Windows.Media;

namespace CsmNative;

// Une session telle que le serveur la décrit (publicView de server.js), pour la liste et les panneaux.
public sealed class SessionItem : INotifyPropertyChanged
{
    public const string PinnedGroup = "📌 ÉPINGLÉES", NoGroup = "SANS GROUPE";
    // couleurs du thème en cours (clair ou sombre), lues à chaque affichage
    static Brush FgB => Ui.R("Fg"); static Brush DimB => Ui.R("Dim"); static Brush MutedB => Ui.R("Muted"); static Brush Dim2B => Ui.R("Dim2");
    public static Brush WorkB => Ui.R("Work"); public static Brush WarnB => Ui.R("Warn"); public static Brush OkB => Ui.R("Ok"); public static Brush OffB => Ui.R("Dim2");

    public string Id { get; init; } = "";
    public JsonObject Data { get; private set; } = new();
    string S(string k) => (string?)Data[k] ?? "";
    bool B(string k) => Data[k] is JsonValue v && v.TryGetValue<bool>(out var b) && b;
    public string Name => S("name") is { Length: > 0 } n ? n : "session";
    public string Initial => Name.TrimStart('●', ' ').Length > 0 ? Name.TrimStart('●', ' ')[..1].ToUpperInvariant() : "?";
    public string Status => S("status");
    public string Message => S("message");
    public string Cwd => S("cwd");
    public string Args => S("args");
    public bool Alive => B("alive");
    public bool Pinned => B("pinned");
    public bool Sleeping => B("sleeping");
    public bool Paused => B("paused");
    public bool NoSleep => B("noSleep");
    public bool Remote => B("remote");
    public Visibility RemoteVisibility => Remote ? Visibility.Visible : Visibility.Collapsed;
    public bool Locked => B("locked");
    public bool Muted => Data["alerts"]?["mute"] is JsonValue m && m.TryGetValue<bool>(out var x) && x;
    public JsonObject? Worktree => Data["worktree"] as JsonObject;
    public string Branch => (string?)Worktree?["branch"] ?? "";
    public Visibility BranchVisibility => Branch.Length > 0 ? Visibility.Visible : Visibility.Collapsed;
    public int QueueCount => (Data["queue"] as JsonArray)?.Count ?? 0;
    public string Origin => S("origin");
    public double Order => Data["order"] is JsonValue v && v.TryGetValue<double>(out var d) ? d : 0;
    // Groupe « Parent/Enfant » (séparateur /, comme l'interface web) affiché « PARENT › ENFANT »
    public string Group => string.Join("/", S("group").Split('/').Select(p => p.Trim()).Where(p => p.Length > 0));
    public string GroupKey => Pinned ? PinnedGroup : Group.Length == 0 ? NoGroup : Group.Replace("/", " › ").ToUpperInvariant();
    public string Model => Arg("--model");
    public string Mode => Arg("--permission-mode");
    string Arg(string flag) { var m = Regex.Match(Args, $@"(?:^|\s){Regex.Escape(flag)}[ =](\S+)"); return m.Success ? m.Groups[1].Value : ""; }

    public string StatusLabel => Locked ? "verrouillée" : Sleeping ? "en veille" : Paused ? "en pause" : Status switch
    {
        "working" => "travaille", "attention" => "attend ta réponse", "idle" => "prête", "starting" => "démarre", "exited" => "arrêtée", _ => Status,
    };
    // comme la liste de l'app web : état, message, depuis combien de temps (« travaille · 4 min · Edit app.js »)
    // ligne sous le nom, comme l'app web : ⇄ machine d'origine, ⏸ quota, ⏳ file, état (message sauf pendant le travail), depuis quand
    public static string? SyncMachine; // nom de cette machine dans la synchro (/api/sync)
    string StateText => !Alive && Sleeping ? "en veille" : !Alive && Paused ? (Message.StartsWith("en pause sur ") ? "en pause sur " + Message[13..] : "en pause")
        : StatusLabel + (Message.Length > 0 && Status != "working" && Message != StatusLabel ? " · " + Message : "");
    string QuotaWait => Data["quotaWait"] is JsonValue q && q.TryGetValue<double>(out var ms) && ms > 0 ? DateTimeOffset.FromUnixTimeMilliseconds((long)ms).LocalDateTime.ToString("HH:mm") : "";
    public string Detail => (Origin.Length > 0 && SyncMachine != null && Origin != SyncMachine ? $"⇄ {Origin} · " : "") + (QuotaWait.Length > 0 ? $"⏸ quota {QuotaWait} · " : "") + (QueueCount > 0 ? $"⏳{QueueCount} · " : "") + StateText + (Ago.Length > 0 ? " · " + Ago : "");
    public string Ago
    {
        get
        {
            if (Data["statusSince"] is not JsonValue v || !v.TryGetValue<double>(out var ms)) return "";
            var s = Math.Max(0, (DateTimeOffset.UtcNow - DateTimeOffset.FromUnixTimeMilliseconds((long)ms)).TotalSeconds);
            return s < 60 ? $"{(int)s} s" : s < 3600 ? $"{(int)(s / 60)} min" : s < 86400 ? $"{(int)(s / 3600)} h" : $"{(int)(s / 86400)} j";
        }
    }
    // dossier personnel abrégé en ~ (chemin long ou court 8.3)
    static readonly string Home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
    public static string Tilde(string p)
    {
        foreach (var h in new[] { Home, ShortPath(Home) }) if (h.Length > 0 && p.StartsWith(h, StringComparison.OrdinalIgnoreCase)) return "~" + p[h.Length..].Replace('\\', '/');
        return p;
    }
    [System.Runtime.InteropServices.DllImport("kernel32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)] static extern int GetShortPathName(string l, System.Text.StringBuilder s, int n);
    static string ShortPath(string p) { var b = new System.Text.StringBuilder(512); return GetShortPathName(p, b, 512) > 0 ? b.ToString() : ""; }
    public static Func<string, bool>? Shared; // partagée avec un contact (Collab.cs) : 🤝
    public string Badges => string.Join(" ", new[] { Shared?.Invoke(Id) == true ? "🤝" : "", Locked ? "🔒" : "", Muted ? "🔕" : "" }.Where(x => x.Length > 0));
    public Brush Dot => Locked ? OffB : Status switch { "working" => WorkB, "attention" => WarnB, "idle" => OkB, _ => OffB };
    public Brush StateBrush => Status switch { "working" => WorkB, "attention" => WarnB, "idle" => OkB, _ => MutedB };
    public Brush NameBrush => Alive || Status == "starting" ? FgB : DimB;
    public Brush DetailBrush => Status == "working" ? WorkB : Alive ? MutedB : Dim2B;
    public void Update(JsonObject d) { Data = d; PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(null)); }
    // toutes les 30 s : seulement le texte « depuis 4 min » (avant : toute la liste reconstruite, groupes compris)
    public void Tick() { PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(nameof(Ago))); PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(nameof(Detail))); }
    // place dans la liste (comme l'app web) : retrait du groupe, numéro 1 à 9 (Ctrl+Alt+n), point « non lu »
    public int Depth { get; private set; }
    public int Index { get; private set; } = -1;
    public bool Unread { get; private set; }
    public Thickness Indent => new(Depth * 14, 0, 0, 0);
    public string Num => (Index >= 0 && Index < 9 ? (Index + 1).ToString() : "") + (Unread ? " •" : "");
    public void SetListInfo(int depth, int index)
    {
        if (Depth == depth && Index == index) return;
        Depth = depth; Index = index;
        PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(nameof(Indent))); PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(nameof(Num)));
    }
    public void SetUnread(bool on) { if (Unread == on) return; Unread = on; PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(nameof(Num))); }
    // infobulle de la ligne : nom, dossier, branche, état (comme li.title de l'app web)
    public string Tip => $"{Name}\n{Cwd}{(Branch.Length > 0 ? $"\n⎇ {Branch}" : "")}\n{StatusLabel}{(Message.Length > 0 && Message != StatusLabel ? " — " + Message : "")}";
    public override string ToString() => $"{Name}, {StatusLabel}"; // nom lu par les lecteurs d'écran (élément de la liste)
    public event PropertyChangedEventHandler? PropertyChanged;
}

using System.Net.Http;
using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;

namespace CsmNative;

// ------------------------------------------------------------------ Skills disponibles (Ctrl+Alt+K), comme public/skills.js
// Personnels, plugins activés et ceux du dossier de la session active, avec ce que fait chacun. « Lancer » écrit /nom
// dans la saisie de la session active (sans valider) ; ⌨ range un skill sur Ctrl+Maj+1…9.
public sealed class SkillsWindow : Screen
{
    static readonly Dictionary<string, JsonArray> cache = []; // dossier → liste
    readonly StackPanel list = new();
    readonly TextBox q = Ui.Box();
    readonly TextBlock count = new() { FontSize = 12, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(10, 0, 0, 0) };
    JsonArray items = [];

    internal static async Task<JsonArray> SkillsFor(MainWindow main, SessionItem? s)
    {
        var key = s?.Cwd ?? "";
        try { cache[key] = await main.server.Api(HttpMethod.Get, $"/api/skills?session={Uri.EscapeDataString(s?.Id ?? "")}&cwd={Uri.EscapeDataString(key)}") as JsonArray ?? []; }
        catch { if (!cache.ContainsKey(key)) throw; }
        return cache[key];
    }
    // écrit la commande dans la saisie de la session active, sans valider (un vrai collage, comme term.paste)
    internal static async Task UseSkill(MainWindow main, string cmd)
    {
        if (main.Current is not { } c) { main.ShowToast("Ouvre ou sélectionne une session pour y lancer un skill", true); return; }
        await main.server.Input(c.Id, $"\x1b[200~{cmd} \x1b[201~");
        main.FocusTerm(c.Id);
    }
    static JsonObject Keys() => UiState.Obj("skillKeys");
    // Ctrl+Maj+1…9
    internal static async Task RunSlot(MainWindow main, int n)
    {
        if ((string?)Keys()[n.ToString()] is not { Length: > 0 } cmd) { main.ShowToast($"Aucun skill sur Ctrl+Maj+{n} : fenêtre Skills (Ctrl+Alt+K)", true); return; }
        await UseSkill(main, cmd);
    }
    void SetSlot(string cmd)
    {
        var keys = Keys();
        var cur = keys.FirstOrDefault(k => (string?)k.Value == cmd).Key;
        if (cur != null) { keys.Remove(cur); UiState.Set("skillKeys", keys); main.ShowToast("Raccourci retiré"); return; }
        var free = Enumerable.Range(1, 9).FirstOrDefault(n => keys[n.ToString()] == null);
        if (free == 0) { main.ShowToast("Les 9 raccourcis sont pris : retirez-en un", true); return; }
        keys[free.ToString()] = cmd; UiState.Set("skillKeys", keys);
        main.ShowToast($"{cmd} → Ctrl+Maj+{free}");
    }

    public SkillsWindow(MainWindow owner) : base(owner, "Skills disponibles", 760, 720)
    {
        var title = new TextBlock { Text = "Skills disponibles", FontSize = 17, FontWeight = FontWeights.SemiBold, VerticalAlignment = VerticalAlignment.Center };
        count.SetResourceReference(TextBlock.ForegroundProperty, "Muted");
        var close = Ui.CloseBtn(this); var hd = new DockPanel(); DockPanel.SetDock(close, Dock.Right); hd.Children.Add(close); hd.Children.Add(Ui.Row(title, count));
        var hint = new TextBlock { Text = "Tous les skills que Claude Code peut lancer dans CSM : les tiens, ceux des plugins activés et ceux du dossier de la session active. Lancer écrit /nom dans la session active : ajoute ta demande puis Entrée. ⌨ donne un raccourci Ctrl+Maj+1…9.", FontSize = 12, LineHeight = 18, TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, 0, 0, 10) };
        hint.SetResourceReference(TextBlock.ForegroundProperty, "Muted");
        q.Height = 32; q.Padding = new Thickness(10, 0, 10, 0);
        var body = new StackPanel(); body.Children.Add(hint); body.Children.Add(Ui.Placeholder(q, "Filtrer (nom, description, plugin)…")); body.Children.Add(list);
        list.Margin = new Thickness(0, 10, 0, 0);
        var root = new DockPanel(); var hb = Ui.Band(hd, 18, 14); DockPanel.SetDock(hb, Dock.Top); root.Children.Add(hb);
        root.Children.Add(new ScrollViewer { Content = new Border { Padding = new Thickness(18, 14, 18, 18), Child = body }, VerticalScrollBarVisibility = ScrollBarVisibility.Auto });
        Content = root;
        q.TextChanged += (_, _) => Render();
        list.Children.Add(Ui.Hint("Chargement…"));
        Loaded += async (_, _) =>
        {
            q.Focus();
            try { items = await SkillsFor(main, main.Current); } catch (Exception e) { list.Children.Clear(); list.Children.Add(Ui.Hint(e.Message)); return; }
            Render();
        };
    }
    static string S(JsonObject x, string k) => (string?)x[k] ?? "";
    static string Cmd(JsonObject x) => S(x, "command") is { Length: > 0 } c ? c : "/" + S(x, "name");
    TextBlock Head(string text, int? n = null)
    {
        var h = new TextBlock { FontSize = 11, FontWeight = FontWeights.SemiBold, Margin = new Thickness(2, 14, 0, 6) };
        h.Inlines.Add(text.ToUpperInvariant()); if (n != null) h.Inlines.Add(new System.Windows.Documents.Run($"  {n}") { FontWeight = FontWeights.Normal });
        h.SetResourceReference(TextBlock.ForegroundProperty, "Muted"); return h;
    }
    void Render()
    {
        list.Children.Clear();
        var keys = Keys();
        string? SlotOf(string c) => keys.FirstOrDefault(k => (string?)k.Value == c).Key;
        var words = q.Text.ToLowerInvariant().Split(' ', StringSplitOptions.RemoveEmptyEntries);
        var shown = items.OfType<JsonObject>().Where(x => words.All(w => $"{Cmd(x)} {S(x, "description")} {S(x, "plugin")}".ToLowerInvariant().Contains(w))).ToList();
        // raccourcis en tête (sans filtre)
        if (keys.Count > 0 && words.Length == 0)
        {
            list.Children.Add(Head("Raccourcis"));
            var wp = new WrapPanel();
            foreach (var (k, v) in keys.OrderBy(k => k.Key))
            {
                var c = (string?)v ?? "";
                var b = Ui.Btn($"{k}  {c}", async (_, _) => { Close(); await UseSkill(main, c); }); b.Height = 28; b.Margin = new Thickness(0, 0, 6, 6); b.ToolTip = $"Ctrl+Maj+{k}";
                wp.Children.Add(b);
            }
            list.Children.Add(wp);
        }
        // ordre : personnels, plugins (par nom), puis ceux du dossier de la session active
        var s = main.Current;
        var groups = new List<(string, List<JsonObject>)>
        {
            ("Personnels", shown.Where(x => S(x, "source") == "user").ToList()),
        };
        foreach (var g in shown.Where(x => S(x, "source") == "plugin").GroupBy(x => S(x, "plugin")).OrderBy(g => g.Key, StringComparer.CurrentCulture)) groups.Add(($"Plugin {g.Key}", g.ToList()));
        groups.Add(($"Dossier de la session active{(s != null ? " · " + s.Name : "")}", shown.Where(x => S(x, "source") == "project").ToList()));
        var any = false;
        foreach (var (g, l) in groups.Where(g => g.Item2.Count > 0))
        {
            any = true;
            list.Children.Add(Head(g, l.Count));
            foreach (var x in l) list.Children.Add(Item(x, SlotOf(Cmd(x))));
        }
        if (!any) list.Children.Add(Ui.Hint(items.Count > 0 ? "Aucun skill ne correspond." : "Aucun skill installé."));
        var nCmd = items.OfType<JsonObject>().Count(x => S(x, "kind") == "command");
        count.Text = $"{items.Count - nCmd} skill(s){(nCmd > 0 ? $" · {nCmd} commande(s)" : "")}";
    }
    Border Item(JsonObject x, string? slot)
    {
        var cmd = Cmd(x);
        var name = new TextBlock { VerticalAlignment = VerticalAlignment.Center };
        var nr = new System.Windows.Documents.Run(cmd) { FontWeight = FontWeights.Bold }; nr.SetResourceReference(System.Windows.Documents.TextElement.FontFamilyProperty, "MonoFont"); name.Inlines.Add(nr);
        if (S(x, "kind") == "command") { var k = new System.Windows.Documents.Run("  commande") { FontSize = 11 }; k.SetResourceReference(System.Windows.Documents.TextElement.ForegroundProperty, "Muted"); name.Inlines.Add(k); }
        if (S(x, "args").Length > 0) { var a = new System.Windows.Documents.Run("  " + S(x, "args")) { FontSize = 11 }; a.SetResourceReference(System.Windows.Documents.TextElement.ForegroundProperty, "Muted"); name.Inlines.Add(a); }
        var desc = new TextBlock { Text = S(x, "description") is { Length: > 0 } d ? d : "(sans description)", FontSize = 12, TextTrimming = TextTrimming.CharacterEllipsis, Margin = new Thickness(0, 3, 0, 0), Cursor = Cursors.Hand, ToolTip = "Cliquer pour tout lire" };
        desc.SetResourceReference(TextBlock.ForegroundProperty, "Dim");
        desc.MouseLeftButtonUp += (_, _) => { var open = desc.TextWrapping == TextWrapping.Wrap; desc.TextWrapping = open ? TextWrapping.NoWrap : TextWrapping.Wrap; desc.TextTrimming = open ? TextTrimming.CharacterEllipsis : TextTrimming.None; };
        var key = Ui.Btn(slot != null ? $"⌨ {slot}" : "⌨", (_, _) => { SetSlot(cmd); Render(); }, slot != null ? "Primary" : null); key.Height = 28; key.Padding = new Thickness(8, 0, 8, 0); key.Margin = new Thickness(8, 0, 0, 0);
        key.ToolTip = slot != null ? "Retirer le raccourci" : "Donner un raccourci Ctrl+Maj+1…9";
        var run = Ui.Btn("Lancer", async (_, _) => { Close(); await UseSkill(main, cmd); }); run.Height = 28; run.Padding = new Thickness(12, 0, 12, 0); run.Margin = new Thickness(6, 0, 0, 0);
        run.ToolTip = "Écrire la commande dans la saisie de la session active";
        var acts = Ui.Row(key, run); acts.VerticalAlignment = VerticalAlignment.Top;
        var p = new StackPanel(); p.Children.Add(name); p.Children.Add(desc);
        var row = new DockPanel(); DockPanel.SetDock(acts, Dock.Right); row.Children.Add(acts); row.Children.Add(p);
        var card = Card(row, 10); card.Margin = new Thickness(0, 0, 0, 4); card.CornerRadius = new CornerRadius(8); card.Padding = new Thickness(12, 9, 12, 9);
        return card;
    }
}

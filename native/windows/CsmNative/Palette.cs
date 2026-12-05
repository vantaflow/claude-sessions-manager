using System.Net.Http;
using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Documents;
using System.Windows.Input;
using System.Windows.Media;

namespace CsmNative;

// ------------------------------------------------------------------ palette (Ctrl+K), comme public/palette.js
// Sections Sessions, Actions, Prompts, Skills, Modèles, Conversations ; correspondance floue sans accents avec le
// terme surligné ; derniers choix remontés ; « > » actions, « / » prompts, « @ » skills ; Ctrl+Entrée = dans un panneau.
public sealed class PaletteWindow : Screen
{
    readonly TextBox q = new() { BorderThickness = new Thickness(0), Background = Brushes.Transparent, FontSize = 15, VerticalContentAlignment = VerticalAlignment.Center, Padding = new Thickness(0), MinHeight = 0, Height = 28 };
    readonly StackPanel rows = new();
    readonly ScrollViewer scroll;
    sealed record Entry(string Sec, string Icon, string Label, string Sub, string Kbd, Brush? Dot, Func<Task> Run, Func<Task>? RunPane = null, string? Layout = null)
    {
        public int Sc { get; init; }
    }
    List<Entry> shown = [];
    readonly List<Border> rowEls = [];
    int sel;
    // prompts, skills, modèles, conversations : chargés à l'ouverture (la palette se redessine à chaque arrivée)
    JsonArray prompts = [], extPrompts = [], skills = [], templates = [];
    static JsonArray history = [];
    static string? syncMachine;
    bool syncOn;
    static readonly (string Sec, string Title, int Max)[] Sections = [("session", "SESSIONS", 15), ("action", "ACTIONS", 20), ("prompt", "PROMPTS", 10), ("skill", "SKILLS", 10), ("template", "MODÈLES", 8), ("history", "CONVERSATIONS", 10)];
    internal static readonly FontFamily Icons = new("Segoe Fluent Icons, Segoe MDL2 Assets");

    public PaletteWindow(MainWindow owner) : base(owner, "Palette", 680, 560)
    {
        WindowStyle = WindowStyle.None; ResizeMode = ResizeMode.NoResize; AllowsTransparency = true; Background = Brushes.Transparent;
        SizeToContent = SizeToContent.Height; WindowStartupLocation = WindowStartupLocation.Manual;
        q.SetResourceReference(ForegroundProperty, "Fg"); q.CaretBrush = Ui.R("Fg");
        System.Windows.Automation.AutomationProperties.SetName(q, "Rechercher une session, une action, un prompt…");
        var esc = Key("Échap"); esc.MouseLeftButtonUp += (_, _) => SafeClose(); esc.Cursor = Cursors.Hand; esc.VerticalAlignment = VerticalAlignment.Center;
        var glass = new TextBlock { Text = "", FontFamily = Icons, FontSize = 14, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 12, 0) };
        glass.SetResourceReference(TextBlock.ForegroundProperty, "Muted");
        var top = new DockPanel { Margin = new Thickness(16, 12, 16, 12) };
        DockPanel.SetDock(glass, Dock.Left); DockPanel.SetDock(esc, Dock.Right); top.Children.Add(glass); top.Children.Add(esc);
        top.Children.Add(Ui.Placeholder(q, "Session, action, prompt…"));
        scroll = new ScrollViewer { Content = rows, VerticalScrollBarVisibility = ScrollBarVisibility.Auto, MaxHeight = 420, Padding = new Thickness(6, 4, 6, 6) };
        // pied : aides clavier (comme #palFoot)
        var foot = new WrapPanel { Margin = new Thickness(16, 9, 16, 9) };
        foreach (var (keys, label) in new[] { (new[] { "↑↓" }, "naviguer"), (["Entrée"], "ouvrir"), (["Ctrl", "Entrée"], "dans un panneau"), ([">"], "commandes"), (["/"], "prompts"), (["@"], "skills") })
        {
            var sp = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 0, 11, 0) };
            foreach (var k in keys) { var kb = Key(k); kb.Margin = new Thickness(0, 0, 3, 0); sp.Children.Add(kb); }
            var t = new TextBlock { Text = label, FontSize = 11.5, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(2, 0, 0, 0) }; t.SetResourceReference(TextBlock.ForegroundProperty, "Muted");
            sp.Children.Add(t); foot.Children.Add(sp);
        }
        var body = new DockPanel();
        DockPanel.SetDock(top, Dock.Top); body.Children.Add(top);
        body.Children.Add(Sep(Dock.Top));
        DockPanel.SetDock(foot, Dock.Bottom); body.Children.Add(foot);
        body.Children.Add(Sep(Dock.Bottom));
        body.Children.Add(scroll);
        var card = new Border { CornerRadius = new CornerRadius(12), BorderThickness = new Thickness(1), Child = body, Margin = new Thickness(18),
            Effect = new System.Windows.Media.Effects.DropShadowEffect { BlurRadius = 30, ShadowDepth = 8, Opacity = 0.45, Color = Colors.Black } };
        card.SetResourceReference(Border.BackgroundProperty, "Panel"); card.SetResourceReference(Border.BorderBrushProperty, "Line2");
        Content = card;
        q.TextChanged += (_, _) => { sel = 0; Render(); };
        q.PreviewKeyDown += async (_, e) =>
        {
            if (e.Key == System.Windows.Input.Key.Down) { Move(1); e.Handled = true; }
            else if (e.Key == System.Windows.Input.Key.Up) { Move(-1); e.Handled = true; }
            else if (e.Key == System.Windows.Input.Key.Enter) { e.Handled = true; await RunAt(sel, Keyboard.Modifiers.HasFlag(ModifierKeys.Control)); }
        };
        Deactivated += (_, _) => { if (IsVisible) SafeClose(); };
        Closed += (_, _) => { if (main.Current is { } c) main.FocusTerm(c.Id); };
        Render();
        Loaded += (_, _) =>
        {
            // en haut de la fenêtre principale, centrée (comme la palette de l'app web)
            var o = main.WindowState == WindowState.Maximized ? new Point(0, 0) : new Point(main.Left, main.Top);
            Left = o.X + (main.ActualWidth - ActualWidth) / 2; Top = o.Y + 70;
            q.Focus();
            _ = Load(async () => templates = await main.server.Api(HttpMethod.Get, "/api/templates") as JsonArray ?? []);
            _ = Load(async () => prompts = await main.server.Api(HttpMethod.Get, "/api/prompts") as JsonArray ?? []);
            _ = Load(async () => extPrompts = await main.server.Api(HttpMethod.Get, "/api/extensions/prompts") as JsonArray ?? []);
            _ = Load(async () => { var r = await main.server.Api(HttpMethod.Get, $"/api/skills{(main.Current is { } c ? "?session=" + c.Id : "")}"); skills = r as JsonArray ?? r?["skills"] as JsonArray ?? []; });
            if (history.Count == 0) _ = Load(async () => history = await main.server.Api(HttpMethod.Get, "/api/history") as JsonArray ?? []);
            _ = Load(async () => { var st = await main.server.Api(HttpMethod.Get, "/api/sync"); syncMachine = (string?)st?["machine"]; syncOn = (bool?)st?["enabled"] == true && (bool?)st?["invalid"] != true; });
        };
    }
    async Task Load(Func<Task> f) { try { await f(); } catch { return; } if (IsVisible && !closing) Render(); }
    static Border Sep(Dock d) { var b = new Border { Height = 1 }; b.SetResourceReference(Border.BackgroundProperty, "Line"); DockPanel.SetDock(b, d); return b; }
    static Border Key(string k)
    {
        var b = new Border { BorderThickness = new Thickness(1), CornerRadius = new CornerRadius(4), Padding = new Thickness(5, 0, 5, 1), Child = new TextBlock { Text = k, FontSize = 11 } };
        b.SetResourceReference(Border.BorderBrushProperty, "Ring"); ((TextBlock)b.Child).SetResourceReference(TextBlock.ForegroundProperty, "Muted");
        return b;
    }

    static string Base(string p) => p.Split('\\', '/').LastOrDefault(x => x.Length > 0) ?? "";
    static string Cut(string s, int n) => s.Length > n ? s[..n] : s;
    static Task Do(Action a) { a(); return Task.CompletedTask; }

    List<Entry> Actions()
    {
        var s = main.Current;
        var a = new List<Entry>();
        void A(string icon, string label, Func<Task> run, string kbd = "", string? layout = null) => a.Add(new("action", icon, label, "", kbd, null, run, null, layout));
        A("", "Nouvelle session", () => main.NewSession(), "Ctrl+Alt+N");
        A("", "Nouveau groupe", () => main.NewGroup());
        A("", "Renouveler la connexion à Claude (/login)", () => Do(() => new AuthWindow(main).ShowDialog()));
        A("", "Historique des conversations", () => Do(() => new HistoryWindow(main).ShowDialog()), "Ctrl+Alt+H");
        A("", "Rechercher dans toutes les sessions", () => Do(() => new SearchWindow(main).Show()), "Ctrl+Maj+F");
        A("", "Envoyer à plusieurs sessions", () => Do(() => new BroadcastWindow(main).ShowDialog()), "Ctrl+Alt+B");
        A("", "Centre d’attention (demandes des sessions)", () => Do(() => AttentionWindow.Open(main)), "Ctrl+Alt+I");
        A("", "Usage de Claude (temps, coût, quota, tâches)", () => Do(() => new UsageWindow(main).ShowDialog()), "Ctrl+Alt+U");
        A("", "Bibliothèque de prompts", () => Do(() => new PromptsWindow(main).ShowDialog()));
        A("", "Panneau Modifications", () => Do(() => main.TogglePanel("changes")), "Ctrl+Alt+G");
        A("", "Chronologie de la session", () => Do(() => main.OpenPanel("timeline")));
        A("", "Consommation", () => Do(() => main.OpenPanel("usage")));
        A("", "Disposition : une session", () => Do(() => main.SetLayoutKey("1")), layout: "1");
        A("", "Disposition : deux colonnes", () => Do(() => main.SetLayoutKey("2c")), layout: "2c");
        A("", "Disposition : deux lignes", () => Do(() => main.SetLayoutKey("2r")), layout: "2r");
        A("", "Disposition : grille 2×2", () => Do(() => main.SetLayoutKey("4")), layout: "4");
        A("", "Mode focus (masquer la barre latérale)", () => Do(main.ToggleFocusMode), "Ctrl+Alt+F");
        A("", "Barre latérale compacte", () => main.ToggleCompact());
        A("", "Thème : basculer clair / sombre", () => main.Try(async () => main.ApplySettings(await main.server.Api(HttpMethod.Put, "/api/settings", new { theme = Theme.IsLight ? "dark" : "light" }))));
        A("", "Réglages", () => Do(() => new SettingsWindow(main).ShowDialog()), "Ctrl+,");
        A("", "Coffre : PAT et secrets", () => Do(() => new VaultWindow(main).ShowDialog()));
        A("", "Diagnostic", () => Do(() => new SettingsWindow(main, "Diagnostic").ShowDialog()));
        A("", "Journaux", () => Do(() => new SettingsWindow(main, "Journaux").ShowDialog()));
        A("", "Réduire dans la zone de notification", () => Do(main.Hide));
        if (syncOn) A("", "Synchroniser maintenant", SyncNow);
        foreach (var g in main.GroupNames())
        {
            var l = g.Replace("/", " › ");
            A("", $"Renommer le groupe « {l} »", () => main.GroupAct(g, "ren"));
            A("", $"Nouveau sous-groupe « {l} »", () => main.GroupAct(g, "sub"));
            A("", $"Supprimer le groupe « {l} »", () => main.GroupAct(g, "del"));
            A("", $"Nouvelle session dans « {l} »", () => main.NewSession(g));
        }
        if (s != null)
        {
            A("", $"Renommer « {s.Name} »", () => main.Rename(s), "Ctrl+Alt+R");
            A("", "Ouvrir dans l’éditeur", () => main.OpenIn(s, "editor"), "Ctrl+Alt+E");
            A("", "Ouvrir dans l’Explorateur", () => main.OpenIn(s, "folder"));
            A("", "Ouvrir un terminal ici", () => main.OpenIn(s, "terminal"));
            A("", "File d’attente de la session", () => Do(() => Dialogs.Queue(main, s)), "Ctrl+Alt+Q");
            A("", "Plafond de quota de la session…", () => Do(() => Dialogs.QuotaStop(main, s)));
            A("", "Exporter la conversation", () => main.Export(s));
            A("", "Enregistrer la session comme modèle", () => Dialogs.SaveTemplate(main, s));
            A("", s.Remote ? "Désactiver l’accès depuis l’app Claude" : "Accès depuis l’app Claude (téléphone)", () => main.SetRemote(s, !s.Remote));
            A("", s.Alive ? "Relancer la session" : "Reprendre la session", () => main.Restart(s));
            A("", "Fermer la session", () => main.CloseSession(s), "Ctrl+Alt+W");
            foreach (var (label, run, kbd) in main.LockItems(s)) A("", label, run, kbd ?? "");
            A("", "Mettre en veille la session active", () => main.server.Api(HttpMethod.Post, $"/api/sessions/{s.Id}/sleep"));
            A("", s.NoSleep ? "Autoriser la mise en veille" : "Ne jamais mettre en veille", () => main.SetMeta(s, new { noSleep = !s.NoSleep }));
        }
        return a;
    }
    async Task SyncNow()
    {
        try { var st = await main.server.Api(HttpMethod.Post, "/api/sync/now"); var err = (string?)st?["lastError"]; main.ShowToast(err is { Length: > 0 } ? $"✗ {err}" : "Synchronisé", err is { Length: > 0 }); }
        catch (Exception e) { main.ShowToast(e.Message, true); }
    }
    string SessionSub(SessionItem s) => string.Join(" · ", new[] { Base(s.Cwd), s.Branch.Length > 0 ? "⎇ " + s.Branch : "", s.Origin.Length > 0 && syncMachine != null && s.Origin != syncMachine ? $"⇄ {s.Origin}" : "" }.Where(x => x.Length > 0));

    List<Entry> Build(string raw, out string query)
    {
        var mode = raw.StartsWith('>') ? "action" : raw.StartsWith('/') ? "prompt" : raw.StartsWith('@') ? "skill" : "";
        var qq = (mode.Length > 0 ? raw[1..] : raw).Trim(); query = qq;
        var all = new List<Entry>();
        foreach (var s in main.Sorted()) { var id = s.Id; all.Add(new("session", "", s.Name, SessionSub(s), "", s.Dot, () => Do(() => main.ShowSession(id)), () => Do(() => main.OpenInPane(id)))); }
        all.AddRange(Actions());
        foreach (var p in prompts.OfType<JsonObject>()) { var text = (string?)p["text"] ?? ""; all.Add(new("prompt", "", (string?)p["title"] ?? "", Cut(text, 90), "", null, () => Prompts.Insert(main, main.Current, text))); }
        foreach (var p in extPrompts.OfType<JsonObject>()) { var text = (string?)p["text"] ?? ""; all.Add(new("prompt", "", (string?)p["title"] ?? "", $"{p["extName"]} · {Cut(text, 80)}", "", null, () => Prompts.Insert(main, main.Current, text))); }
        foreach (var x in skills.OfType<JsonObject>())
        {
            var cmd = (string?)x["command"] is { Length: > 0 } c0 ? c0 : "/" + (string?)x["name"];
            var plugin = (string?)x["plugin"] ?? "";
            all.Add(new("skill", "", cmd, (plugin.Length > 0 ? plugin + " · " : "") + Cut((string?)x["description"] ?? "", 110), "", null, () => SkillsWindow.UseSkill(main, cmd)));
        }
        foreach (var x in templates.OfType<JsonObject>()) { var t = x; all.Add(new("template", "", (string?)x["name"] ?? "modèle", (string?)x["cwd"] ?? "", "", null, () => main.NewSession(null, t))); }
        if (qq.Length >= 2 && mode.Length == 0)
            foreach (var h in history.OfType<JsonObject>().Where(h => (bool?)h["managed"] != true).Take(200))
            {
                var date = h["mtime"] is JsonValue v && v.TryGetValue<double>(out var ms) ? DateTimeOffset.FromUnixTimeMilliseconds((long)ms).LocalDateTime.ToShortDateString() : "";
                var hh = h; all.Add(new("history", "", (string?)h["title"] ?? "", $"{(string?)h["cwd"] ?? ""} · {date}", "", null, () => HistoryWindow.ResumeEntry(main, hh)));
            }
        var recent = UiState.List("recent");
        var scored = all.Where(x => mode.Length == 0 || x.Sec == mode)
            .Select(x => x with { Sc = Prompts.Score(qq, $"{x.Label} {x.Sub}") + (recent.IndexOf(x.Label) is var r and >= 0 ? 50 - r : 0) })
            .Where(x => x.Sc > 0).ToList();
        var outl = new List<Entry>();
        foreach (var (sec, _, max) in Sections) outl.AddRange(scored.Where(x => x.Sec == sec).OrderByDescending(x => x.Sc).Take(max));
        return outl;
    }
    async Task UseSkill(string cmd)
    {
        if (main.Current is not { } c) { main.ShowToast("Ouvre ou sélectionne une session pour y lancer un skill", true); return; }
        await main.server.Input(c.Id, $"\x1b[200~{cmd} \x1b[201~");
        main.FocusTerm(c.Id);
    }

    void Render()
    {
        shown = Build(q.Text.TrimStart(), out var query);
        rows.Children.Clear(); rowEls.Clear();
        string? last = null;
        foreach (var e in shown)
        {
            if (e.Sec != last)
            {
                var h = new TextBlock { Text = Sections.First(x => x.Sec == e.Sec).Title, FontSize = 11, FontWeight = FontWeights.SemiBold, Margin = new Thickness(10, last == null ? 6 : 10, 0, 4) };
                h.SetResourceReference(TextBlock.ForegroundProperty, "Muted"); rows.Children.Add(h); last = e.Sec;
            }
            var b = Row(e, query); rowEls.Add(b); rows.Children.Add(b);
        }
        if (shown.Count == 0) { var n = new TextBlock { Text = "Aucun résultat", Margin = new Thickness(10, 10, 0, 10) }; n.SetResourceReference(TextBlock.ForegroundProperty, "Muted"); rows.Children.Add(n); }
        Select(Math.Min(sel, Math.Max(0, shown.Count - 1)));
        if (sel == 0) scroll.ScrollToTop(); // garde le titre de la première section visible
    }
    // texte avec le terme de la recherche surligné (highlight() de palette.js, sans accents)
    static void Highlight(InlineCollection into, string text, string query, Func<Run, Run> style)
    {
        var at = -1; var len = 0;
        if (query.Length > 0)
        {
            var f = Prompts.Fold(query);
            // positions d'origine : la forme sans accents garde une lettre par caractère d'origine (é → e)
            var folded = string.Concat(text.Select(c => { var x = Prompts.Fold(c.ToString()); return x.Length == 1 ? x : c.ToString().ToLowerInvariant(); }));
            at = folded.IndexOf(f, StringComparison.Ordinal); len = f.Length;
        }
        if (at < 0) { into.Add(style(new Run(text))); return; }
        into.Add(style(new Run(text[..at])));
        var m = style(new Run(text.Substring(at, len))); m.SetResourceReference(TextElement.BackgroundProperty, "AccentSoft"); m.SetResourceReference(TextElement.ForegroundProperty, "Fg"); into.Add(m);
        into.Add(style(new Run(text[(at + len)..])));
    }
    Border Row(Entry e, string query)
    {
        var d = new DockPanel();
        if (e.Dot != null) d.Children.Add(new System.Windows.Shapes.Ellipse { Width = 7, Height = 7, Fill = e.Dot, Margin = new Thickness(5, 0, 16, 0), VerticalAlignment = VerticalAlignment.Center });
        else if (e.Layout != null) { var li = main.LayoutIconFor(e.Layout); ((FrameworkElement)li).Margin = new Thickness(1, 0, 11, 0); ((FrameworkElement)li).VerticalAlignment = VerticalAlignment.Center; d.Children.Add(li); }
        else { var ic = new TextBlock { Text = e.Icon, FontFamily = Icons, FontSize = 13, Width = 18, Margin = new Thickness(0, 0, 10, 0), VerticalAlignment = VerticalAlignment.Center }; ic.SetResourceReference(TextBlock.ForegroundProperty, "Muted"); d.Children.Add(ic); }
        foreach (UIElement c in d.Children) DockPanel.SetDock(c, Dock.Left);
        if (e.Kbd.Length > 0)
        {
            var h = new TextBlock { Text = e.Kbd, FontSize = 11, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(12, 0, 0, 0) };
            h.SetResourceReference(TextBlock.FontFamilyProperty, "MonoFont");
            h.SetResourceReference(TextBlock.ForegroundProperty, "Muted"); DockPanel.SetDock(h, Dock.Right); d.Children.Add(h);
        }
        var name = new TextBlock { VerticalAlignment = VerticalAlignment.Center, TextTrimming = TextTrimming.CharacterEllipsis };
        Highlight(name.Inlines, e.Label, query, r => { r.FontWeight = e.Sec == "session" ? FontWeights.SemiBold : FontWeights.Normal; return r; });
        if (e.Sub.Length > 0)
        {
            name.Inlines.Add(new Run("   "));
            Highlight(name.Inlines, e.Sub.Replace('\n', ' '), query, r => { r.FontSize = 12; r.SetResourceReference(TextElement.ForegroundProperty, "Muted"); return r; });
        }
        name.SetResourceReference(TextBlock.ForegroundProperty, "Fg");
        d.Children.Add(name);
        var b = new Border { Child = d, Padding = new Thickness(10, 0, 10, 0), Height = 34, CornerRadius = new CornerRadius(7), BorderThickness = new Thickness(2, 0, 0, 0), BorderBrush = Brushes.Transparent, Background = Brushes.Transparent, Cursor = Cursors.Hand };
        System.Windows.Automation.AutomationProperties.SetName(b, e.Sub.Length > 0 ? $"{e.Label}, {e.Sub}" : e.Label);
        b.MouseEnter += (_, _) => Select(rowEls.IndexOf(b));
        b.MouseLeftButtonDown += async (_, ev) => { ev.Handled = true; await RunAt(rowEls.IndexOf(b), Keyboard.Modifiers.HasFlag(ModifierKeys.Control)); };
        return b;
    }
    void Move(int d) { if (rowEls.Count > 0) Select(Math.Clamp(sel + d, 0, rowEls.Count - 1)); }
    void Select(int i)
    {
        if (rowEls.Count == 0) { sel = 0; return; }
        sel = Math.Clamp(i, 0, rowEls.Count - 1);
        for (var k = 0; k < rowEls.Count; k++)
        {
            if (k == sel) { rowEls[k].SetResourceReference(Border.BackgroundProperty, "Sel"); rowEls[k].SetResourceReference(Border.BorderBrushProperty, "Accent"); rowEls[k].BringIntoView(); }
            else { rowEls[k].Background = Brushes.Transparent; rowEls[k].BorderBrush = Brushes.Transparent; }
        }
    }
    // choix retenu dans les récents (20 au plus, comme csm.recent), puis lancé une fois la palette fermée
    async Task RunAt(int i, bool pane)
    {
        if (i < 0 || i >= shown.Count) return;
        var e = shown[i];
        var recent = UiState.List("recent").Where(x => x != e.Label).Prepend(e.Label).Take(20).Select(x => (JsonNode?)x).ToArray();
        UiState.Set("recent", new JsonArray(recent));
        SafeClose();
        await System.Windows.Threading.Dispatcher.Yield();
        await main.Try(pane && e.RunPane != null ? e.RunPane : e.Run);
    }
}

using System.Net.Http;
using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Documents;
using System.Windows.Media;

namespace CsmNative;

// Panneau latéral ancré à droite des sessions (port de public/panel.js) : Modifications, Chronologie, Consommation,
// Prompts, Mémoire. Il suit la session active, se rafraîchit en fin de tour et toutes les 20 s (Modifications),
// et garde onglet et ouverture d'une ouverture à l'autre (comme csm.panelTab / csm.panelOpen).
public sealed class SidePanel : DockPanel
{
    static readonly string[] Tabs = ["changes", "timeline", "usage", "prompts", "memory"];
    static readonly Dictionary<string, string> TabLabel = new() { ["changes"] = "Modifications", ["timeline"] = "Chronologie", ["usage"] = "Consommation", ["prompts"] = "Prompts", ["memory"] = "Mémoire" };
    readonly MainWindow main;
    readonly StackPanel tabBar = new() { Orientation = Orientation.Horizontal };
    readonly ScrollViewer body = new() { VerticalScrollBarVisibility = ScrollBarVisibility.Auto, Padding = new Thickness(12, 10, 12, 12) };
    readonly StackPanel content = new();
    public string Tab { get; private set; } = "changes";
    public bool Open { get; private set; }
    JsonObject? git; string? selFile; bool busy; string promptQ = "";
    readonly Dictionary<string, bool> topicOpen = [];

    public SidePanel(MainWindow owner)
    {
        main = owner;
        Width = 400;
        SetResourceReference(BackgroundProperty, "Panel");
        Tab = UiState.Str("panelTab") is { } t && Tabs.Contains(t) ? t : "changes";
        Open = UiState.Bool("panelOpen");
        var close = new Button { Content = "", FontFamily = PaletteWindow.Icons, FontSize = 11, Width = 28, Height = 28, Padding = new Thickness(0), ToolTip = "Fermer le panneau", VerticalAlignment = VerticalAlignment.Center };
        close.SetResourceReference(StyleProperty, "Ghost");
        close.Click += (_, _) => SetOpen(false);
        var head = new DockPanel { Margin = new Thickness(8, 8, 6, 8) };
        // onglets : défilement horizontal sans barre si la place manque (comme .ptabs { overflow-x: auto })
        var tabScroll = new ScrollViewer { Content = tabBar, HorizontalScrollBarVisibility = ScrollBarVisibility.Hidden, VerticalScrollBarVisibility = ScrollBarVisibility.Disabled };
        tabScroll.PreviewMouseWheel += (_, e) => { tabScroll.ScrollToHorizontalOffset(tabScroll.HorizontalOffset - e.Delta / 3.0); e.Handled = true; };
        DockPanel.SetDock(close, Dock.Right); head.Children.Add(close); head.Children.Add(tabScroll);
        var headB = new Border { BorderThickness = new Thickness(0, 0, 0, 1), Child = head }; headB.SetResourceReference(Border.BorderBrushProperty, "Line");
        SetDock(headB, Dock.Top); Children.Add(headB);
        body.Content = content; Children.Add(body);
        var edge = new Border { BorderThickness = new Thickness(1, 0, 0, 0) }; edge.SetResourceReference(Border.BorderBrushProperty, "Line");
        RenderTabs();
        Visibility = Open ? Visibility.Visible : Visibility.Collapsed;
        new System.Windows.Threading.DispatcherTimer(TimeSpan.FromSeconds(20), System.Windows.Threading.DispatcherPriority.Background, (_, _) => { if (main.IsVisible) _ = LoadChanges(); }, Dispatcher).Start();
    }

    void RenderTabs()
    {
        tabBar.Children.Clear();
        foreach (var t in Tabs)
        {
            var on = t == Tab;
            var b = new Button { Content = TabLabel[t], Height = 30, Padding = new Thickness(7, 0, 7, 0), Margin = new Thickness(0, 0, 2, 0), FontSize = 12 };
            b.SetResourceReference(StyleProperty, "Ghost");
            if (on) { b.SetResourceReference(Control.BackgroundProperty, "Line"); b.SetResourceReference(Control.ForegroundProperty, "Fg"); }
            var tt = t; b.Click += (_, _) => SetOpen(true, tt);
            tabBar.Children.Add(b);
        }
    }
    public void SetOpen(bool v, string? which = null)
    {
        Open = v; if (which != null) Tab = which;
        UiState.Set("panelOpen", Open); UiState.Set("panelTab", Tab);
        Visibility = Open ? Visibility.Visible : Visibility.Collapsed;
        RenderTabs();
        if (Open) Refresh();
    }
    public void Toggle(string which) => SetOpen(!(Open && Tab == which), which);

    // session affichée changée, fin d'un tour, onglet : contenu relu
    public void Refresh()
    {
        if (main.Current is { } s && s.Locked && !main.HasTicket(s.Id)) { content.Children.Clear(); content.Children.Add(Hint("🔒 Session verrouillée")); main.SetChangesBadge(null); return; }
        if (Tab == "changes" || !Open) _ = LoadChanges(); // pastille de la barre toujours à jour
        if (!Open) return;
        _ = Tab switch { "timeline" => LoadTimeline(), "usage" => LoadUsage(), "prompts" => LoadPrompts(), "memory" => LoadMemory(), _ => Task.CompletedTask };
    }

    static TextBlock Hint(string t) { var x = new TextBlock { Text = t, TextWrapping = TextWrapping.Wrap, FontSize = 12, Margin = new Thickness(0, 4, 0, 6) }; x.SetResourceReference(TextBlock.ForegroundProperty, "Muted"); return x; }
    static TextBlock Err(string t) { var x = new TextBlock { Text = t, TextWrapping = TextWrapping.Wrap, FontSize = 12 }; x.SetResourceReference(TextBlock.ForegroundProperty, "Warn"); return x; }
    static TextBlock H3(string t) => new() { Text = t, FontWeight = FontWeights.SemiBold, FontSize = 13, Margin = new Thickness(0, 12, 0, 6) };
    static string FmtN(double n) => n >= 1e6 ? $"{n / 1e6:0.0} M" : n >= 1e3 ? $"{n / 1e3:0.0} k" : ((long)n).ToString();
    static string FmtD(double n) => n < 0.01 ? "< 0,01 $" : $"{n:0.00} $".Replace('.', ',');
    static string Time(double ms, bool day = false) => ms <= 0 ? "" : DateTimeOffset.FromUnixTimeMilliseconds((long)ms).LocalDateTime.ToString(day ? "dd/MM HH:mm" : "HH:mm");

    // ---------------------------------------------------------------- Modifications
    public async Task LoadChanges()
    {
        if (main.Current is not { } s) return;
        var id = s.Id;
        try { git = await main.server.Api(HttpMethod.Get, $"/api/sessions/{id}/git") as JsonObject; } catch (Exception e) { git = new JsonObject { ["error"] = e.Message }; }
        if (id != main.Current?.Id) return;
        var n = (git?["files"] as JsonArray)?.Count ?? 0;
        main.SetChangesBadge((bool?)git?["repo"] == true ? n : null);
        if (Open && Tab == "changes") RenderChanges();
    }
    void RenderChanges()
    {
        content.Children.Clear();
        var st = git;
        if (st == null) { content.Children.Add(Hint("Chargement…")); return; }
        if ((string?)st["error"] is { Length: > 0 } err) { content.Children.Add(Err(err)); return; }
        if ((bool?)st["repo"] != true) { content.Children.Add(Hint("Le dossier de cette session n’est pas un dépôt git.")); return; }
        var s = main.Current;
        var files = (st["files"] as JsonArray ?? []).OfType<JsonObject>().ToList();
        var br = new TextBlock { Text = "⎇ " + (string?)st["branch"], FontSize = 12, VerticalAlignment = VerticalAlignment.Center }; br.SetResourceReference(TextBlock.FontFamilyProperty, "MonoFont"); br.SetResourceReference(TextBlock.ForegroundProperty, "Branch");
        var head = new DockPanel { Margin = new Thickness(0, 0, 0, 8) };
        var re = Btn("\uE72C", "Actualiser", async () => await LoadChanges()); re.FontFamily = PaletteWindow.Icons; re.Padding = new Thickness(0); re.Width = 28; DockPanel.SetDock(re, Dock.Right); head.Children.Add(re);
        var hp = new StackPanel { Orientation = Orientation.Horizontal }; hp.Children.Add(br);
        if (st["ahead"] is JsonValue) { var ab = Hint($"   ↑{(int?)st["ahead"] ?? 0} ↓{(int?)st["behind"] ?? 0}"); ab.Margin = new Thickness(0); ab.VerticalAlignment = VerticalAlignment.Center; hp.Children.Add(ab); }
        head.Children.Add(hp); content.Children.Add(head);
        if (s?.Worktree is { } wt)
        {
            var row = new WrapPanel { Margin = new Thickness(0, 0, 0, 8) };
            row.Children.Add(Hint($"Worktree dédié · base {(string?)wt["base"]}   "));
            row.Children.Add(Btn($"Fusionner dans {(string?)wt["base"]}", null, async () =>
            {
                if (MessageBox.Show(main, $"Fusionner la branche {(string?)wt["branch"]} dans {(string?)wt["base"]} ?", "Fusionner", MessageBoxButton.YesNo) != MessageBoxResult.Yes) return;
                try { await main.server.Api(HttpMethod.Post, $"/api/sessions/{s.Id}/worktree/merge"); main.ShowToast($"Fusionné dans {(string?)wt["base"]}"); await LoadChanges(); }
                catch (Exception e) { MessageBox.Show(main, e.Message, "Fusionner"); }
            }));
            content.Children.Add(row);
        }
        if (files.Count == 0) { content.Children.Add(Hint("Aucune modification dans ce dossier.")); return; }
        var list = new StackPanel { Margin = new Thickness(0, 0, 0, 8) };
        foreach (var f in files)
        {
            var path = (string?)f["path"] ?? ""; var state = (string?)f["state"] ?? ""; var isNew = (string?)f["index"] == "?";
            var letter = isNew ? "N" : state == "supprimé" ? "S" : state == "renommé" ? "R" : "M";
            var lt = new TextBlock { Text = letter, Width = 20, FontWeight = FontWeights.SemiBold, FontSize = 11, TextAlignment = TextAlignment.Center, VerticalAlignment = VerticalAlignment.Center, ToolTip = state + ((bool?)f["staged"] == true ? " · indexé" : "") };
            lt.SetResourceReference(TextBlock.FontFamilyProperty, "MonoFont"); lt.SetResourceReference(TextBlock.ForegroundProperty, isNew ? "Ok" : state == "supprimé" ? "Warn" : "Work");
            var name = new TextBlock { TextTrimming = TextTrimming.CharacterEllipsis, VerticalAlignment = VerticalAlignment.Center, ToolTip = path, Margin = new Thickness(6, 0, 6, 0) };
            name.Inlines.Add(new Run(path.Split('/').Last()));
            if (path.Contains('/')) { var d = new Run("  " + path[..path.LastIndexOf('/')]) { FontSize = 11 }; d.SetResourceReference(TextElement.ForegroundProperty, "Muted"); name.Inlines.Add(d); }
            var disc = Btn("↺", "Annuler les modifications de ce fichier", async () =>
            {
                if (MessageBox.Show(main, $"Annuler toutes les modifications de {path} ?{(isNew ? "\nLe fichier (non suivi) sera supprimé." : "")}", "Modifications", MessageBoxButton.YesNo) != MessageBoxResult.Yes) return;
                try { await main.server.Api(HttpMethod.Post, $"/api/sessions/{main.Current!.Id}/git/discard", new { paths = new[] { path } }); if (selFile == path) selFile = null; await LoadChanges(); }
                catch (Exception e) { main.ShowToast(e.Message, true); }
            });
            disc.Opacity = 0;
            var row = new DockPanel(); DockPanel.SetDock(lt, Dock.Left); DockPanel.SetDock(disc, Dock.Right); row.Children.Add(lt); row.Children.Add(disc); row.Children.Add(name);
            var rb = new Border { Child = row, Padding = new Thickness(6, 4, 6, 4), CornerRadius = new CornerRadius(5), Cursor = System.Windows.Input.Cursors.Hand, Background = Brushes.Transparent };
            if (path == selFile) rb.SetResourceReference(Border.BackgroundProperty, "Panel2");
            rb.MouseEnter += (_, _) => { disc.Opacity = 1; if (path != selFile) rb.SetResourceReference(Border.BackgroundProperty, "Panel2"); };
            rb.MouseLeave += (_, _) => { disc.Opacity = 0; if (path != selFile) rb.Background = Brushes.Transparent; };
            rb.MouseLeftButtonUp += async (_, _) => { selFile = path; RenderChanges(); await ShowDiff(path); };
            list.Children.Add(rb);
        }
        content.Children.Add(list);
        var msg = new TextBox { AcceptsReturn = true, Height = 54, TextWrapping = TextWrapping.Wrap, Padding = new Thickness(8, 6, 8, 6), ToolTip = "Message du commit" };
        var actions = new DockPanel { Margin = new Thickness(0, 6, 0, 10) };
        var commit = Btn($"Committer tout ({files.Count})", null, async () =>
        {
            if (msg.Text.Trim().Length == 0) { msg.Text = Suggest(files); msg.Focus(); return; }
            busy = true;
            try { await main.server.Api(HttpMethod.Post, $"/api/sessions/{main.Current!.Id}/git/commit", new { message = msg.Text.Trim(), all = true }); main.ShowToast("Commit créé"); selFile = null; await LoadChanges(); }
            catch (Exception e) { main.ShowToast(e.Message, true); } finally { busy = false; }
        }, "Primary");
        DockPanel.SetDock(commit, Dock.Right); actions.Children.Add(commit);
        var sug = Btn("Proposer un message", null, () => { msg.Text = Suggest(files); msg.Focus(); return Task.CompletedTask; }); sug.HorizontalAlignment = HorizontalAlignment.Left; actions.Children.Add(sug);
        content.Children.Add(msg); content.Children.Add(actions);
        diffBox.Children.Clear();
        if (selFile == null) diffBox.Children.Add(Hint("Cliquer un fichier pour voir le diff."));
        content.Children.Add(diffBox);
        if (selFile != null && files.Any(f => (string?)f["path"] == selFile)) _ = ShowDiff(selFile);
    }
    readonly StackPanel diffBox = new();
    string Suggest(List<JsonObject> files)
    {
        string Leaf(JsonObject f) => ((string?)f["path"] ?? "").Split('/').Last();
        var add = files.Where(f => (string?)f["index"] == "?" || (string?)f["state"] == "ajouté").Select(Leaf).ToList();
        var del = files.Where(f => (string?)f["state"] == "supprimé").Select(Leaf).ToList();
        var mod = files.Where(f => !add.Contains(Leaf(f)) && (string?)f["state"] != "supprimé").Select(Leaf).ToList();
        string L(List<string> x) => string.Join(", ", x.Take(3)) + (x.Count > 3 ? "…" : "");
        var parts = new List<string>();
        if (mod.Count > 0) parts.Add($"Modifie {L(mod)}");
        if (add.Count > 0) parts.Add($"ajoute {L(add)}");
        if (del.Count > 0) parts.Add($"supprime {L(del)}");
        var t = parts.Count > 0 ? string.Join(", ", parts) : "Mise à jour";
        return char.ToUpper(t[0]) + t[1..] + (main.Current is { } s ? $"\n\nSession : {s.Name}" : "");
    }
    async Task ShowDiff(string p)
    {
        diffBox.Children.Clear();
        try
        {
            var r = await main.server.Api(HttpMethod.Get, $"/api/sessions/{main.Current!.Id}/git/diff?path={Uri.EscapeDataString(p)}");
            var diff = (string?)r?["diff"] ?? "";
            var file = new TextBlock { Text = p, FontWeight = FontWeights.SemiBold, FontSize = 12, Margin = new Thickness(0, 0, 0, 4) }; diffBox.Children.Add(file);
            var tb = new TextBlock { FontSize = 11.5, TextWrapping = TextWrapping.NoWrap }; tb.SetResourceReference(TextBlock.FontFamilyProperty, "MonoFont");
            if (diff.Length == 0) tb.Text = "(fichier binaire ou vide)";
            foreach (var l in diff.Split('\n'))
            {
                var run = new Run(l + "\n");
                var key = l.StartsWith("+++") || l.StartsWith("---") || l.StartsWith("diff ") || l.StartsWith("index ") ? "Dim" : l.StartsWith("@@") ? "Accent" : l.StartsWith('+') ? "Ok" : l.StartsWith('-') ? "Warn" : null;
                if (key != null) run.SetResourceReference(TextElement.ForegroundProperty, key);
                tb.Inlines.Add(run);
            }
            diffBox.Children.Add(new ScrollViewer { Content = tb, HorizontalScrollBarVisibility = ScrollBarVisibility.Auto, VerticalScrollBarVisibility = ScrollBarVisibility.Disabled });
        }
        catch (Exception e) { diffBox.Children.Add(Err(e.Message)); }
    }

    // ---------------------------------------------------------------- Chronologie
    static readonly Dictionary<string, string> Icon = new() { ["Read"] = "📖", ["Edit"] = "✏️", ["MultiEdit"] = "✏️", ["Write"] = "📝", ["Bash"] = "▶", ["Grep"] = "🔎", ["Glob"] = "🗂", ["WebFetch"] = "🌐", ["WebSearch"] = "🌐", ["Task"] = "🤖", ["Agent"] = "🤖", ["TodoWrite"] = "☑", ["NotebookEdit"] = "📓" };
    async Task LoadTimeline()
    {
        if (main.Current is not { } s) return;
        JsonArray list;
        try { list = await main.server.Api(HttpMethod.Get, $"/api/sessions/{s.Id}/timeline") as JsonArray ?? []; } catch (Exception e) { content.Children.Clear(); content.Children.Add(Err(e.Message)); return; }
        content.Children.Clear();
        if (list.Count == 0) { content.Children.Add(Hint("Aucune action pour l’instant.")); return; }
        foreach (var x in list.OfType<JsonObject>().Reverse())
        {
            var name = (string?)x["name"] ?? ""; var target = (string?)x["target"] ?? "";
            var g = new Grid { ToolTip = target, Margin = new Thickness(0) };
            foreach (var w in new[] { 20.0, 76, -1, -2 }) g.ColumnDefinitions.Add(new ColumnDefinition { Width = w == -1 ? new GridLength(1, GridUnitType.Star) : w == -2 ? GridLength.Auto : new GridLength(w) });
            void Cell(UIElement e, int c) { Grid.SetColumn(e, c); g.Children.Add(e); }
            Cell(new TextBlock { Text = Icon.GetValueOrDefault(name, "•"), FontSize = 12 }, 0);
            Cell(new TextBlock { Text = name, FontSize = 12, TextTrimming = TextTrimming.CharacterEllipsis }, 1);
            var tt = new TextBlock { Text = s.Cwd.Length > 0 ? target.Replace(s.Cwd, ".") : target, FontSize = 12, TextTrimming = TextTrimming.CharacterEllipsis, Margin = new Thickness(6, 0, 6, 0) };
            tt.SetResourceReference(TextBlock.FontFamilyProperty, "MonoFont"); tt.SetResourceReference(TextBlock.ForegroundProperty, "Dim"); Cell(tt, 2);
            var tw = new TextBlock { Text = x["ts"] is JsonValue v && v.TryGetValue<double>(out var ms) ? Time(ms) : "", FontSize = 12 }; tw.SetResourceReference(TextBlock.ForegroundProperty, "Dim"); Cell(tw, 3);
            var b = new Border { Child = g, Padding = new Thickness(0, 3, 0, 3), BorderThickness = new Thickness(0, 0, 0, 1) }; b.SetResourceReference(Border.BorderBrushProperty, "Line");
            content.Children.Add(b);
        }
    }

    // ---------------------------------------------------------------- Mes prompts
    async Task LoadPrompts()
    {
        if (main.Current is not { } s) return;
        JsonArray list;
        try { list = await main.server.Api(HttpMethod.Get, $"/api/sessions/{s.Id}/prompts") as JsonArray ?? []; } catch (Exception e) { content.Children.Clear(); content.Children.Add(Err(e.Message)); return; }
        if (s.Id != main.Current?.Id) return;
        content.Children.Clear();
        var q = Ui.Box(promptQ); q.Height = 30; q.Padding = new Thickness(8, 0, 8, 0);
        var count = Hint($"{list.Count} prompt(s)"); count.Margin = new Thickness(8, 0, 0, 0); count.VerticalAlignment = VerticalAlignment.Center;
        var head = new DockPanel { Margin = new Thickness(0, 0, 0, 8) }; DockPanel.SetDock(count, Dock.Right); head.Children.Add(count); head.Children.Add(Ui.Placeholder(q, "Chercher dans mes prompts…"));
        content.Children.Add(head);
        var items = new StackPanel(); content.Children.Add(items);
        void Render()
        {
            items.Children.Clear();
            var words = promptQ.ToLowerInvariant().Split(' ', StringSplitOptions.RemoveEmptyEntries);
            var all = list.OfType<JsonObject>().Select((p, i) => (p, i)).Where(x => words.All(w => ((string?)x.p["text"] ?? "").ToLowerInvariant().Contains(w))).Reverse().ToList();
            if (all.Count == 0) { items.Children.Add(Hint(list.Count > 0 ? "Aucun prompt ne correspond." : "Aucun prompt dans cette session pour l’instant.")); return; }
            foreach (var (p, i) in all)
            {
                var text = (string?)p["text"] ?? "";
                var meta = new DockPanel();
                var acts = new StackPanel { Orientation = Orientation.Horizontal, Opacity = 0 };
                acts.Children.Add(Btn("Copier", null, () => { try { Clipboard.SetText(text); main.ShowToast("Copié"); } catch { } return Task.CompletedTask; }));
                acts.Children.Add(Btn("Réutiliser", "Insérer dans la saisie", () => { if (main.Current is { } cur) _ = main.server.Input(cur.Id, $"\x1b[200~{text}\x1b[201~"); return Task.CompletedTask; }));
                DockPanel.SetDock(acts, Dock.Right); meta.Children.Add(acts);
                var m = Hint($"#{i + 1} · {(p["t"] is JsonValue v && v.TryGetValue<double>(out var ms) ? Time(ms, true) : "")}"); m.Margin = new Thickness(0); m.VerticalAlignment = VerticalAlignment.Center; meta.Children.Add(m);
                var tx = new TextBlock { Text = text, TextWrapping = TextWrapping.Wrap, MaxHeight = 54, TextTrimming = TextTrimming.CharacterEllipsis, FontSize = 12.5, Cursor = System.Windows.Input.Cursors.Hand, Margin = new Thickness(0, 2, 0, 0) };
                tx.MouseLeftButtonUp += (_, _) => tx.MaxHeight = double.IsInfinity(tx.MaxHeight) ? 54 : double.PositiveInfinity; // déplier / replier
                var sp = new StackPanel(); sp.Children.Add(meta); sp.Children.Add(tx);
                var b = new Border { Child = sp, Padding = new Thickness(0, 6, 0, 6), BorderThickness = new Thickness(0, 0, 0, 1), Background = Brushes.Transparent }; b.SetResourceReference(Border.BorderBrushProperty, "Line");
                b.MouseEnter += (_, _) => acts.Opacity = 1; b.MouseLeave += (_, _) => acts.Opacity = 0;
                items.Children.Add(b);
            }
        }
        q.TextChanged += (_, _) => { promptQ = q.Text; Render(); };
        Render();
    }

    // ---------------------------------------------------------------- Mémoire (fiche IA de la session)
    static readonly (string K, string Ic, string Label)[] Obs = [("todo", "☐", "À faire"), ("decision", "◆", "Décisions"), ("fix", "✔", "Corrections"), ("change", "✎", "Changements"), ("discovery", "🔎", "Découvertes"), ("preference", "★", "Préférences")];
    async Task LoadMemory()
    {
        if (main.Current is not { } s) return;
        var cid = (string?)s.Data["claudeSessionId"];
        JsonObject? d = null;
        try { if (!string.IsNullOrEmpty(cid)) d = await main.server.Api(HttpMethod.Get, $"/api/memory/ai/session/{cid}?cwd={Uri.EscapeDataString(s.Cwd)}") as JsonObject; }
        catch (Exception e) { content.Children.Clear(); content.Children.Add(Err(e.Message)); return; }
        if (s.Id != main.Current?.Id) return;
        content.Children.Clear();
        if (d != null && (bool?)d["enabled"] == false) { content.Children.Add(Hint("Mémoire IA coupée (Réglages › Mémoire).")); return; }
        var a = d?["analysis"] as JsonObject;
        var topics = (d?["topics"] as JsonArray ?? []).OfType<JsonObject>().ToList();
        var state = d == null ? "Pas encore de conversation dans cette session."
            : (bool?)a?["running"] == true ? "⏳ Analyse en cours…"
            : (bool?)a?["suspended"] == true ? "⚠ Analyses suspendues après plusieurs échecs" + ((string?)a?["lastError"] is { Length: > 0 } le ? $" : {le}" : "")
            : (bool?)a?["waiting"] == true ? "⏳ Analyse prévue : 3 minutes après la dernière réponse de Claude (20 minutes au plus)."
            : topics.Count > 0 ? "" : "Aucune fiche pour l’instant : elle est écrite 3 minutes après une réponse de Claude (20 minutes au plus si la session travaille sans arrêt).";
        var head = new DockPanel { Margin = new Thickness(0, 0, 0, 6) };
        if (!string.IsNullOrEmpty(cid))
        {
            var now = Btn("Analyser maintenant", "Analyse tout de suite la partie de la conversation pas encore analysée", async () =>
            {
                try { await main.server.Api(HttpMethod.Post, $"/api/memory/ai/analyze/{cid}"); main.ShowToast("Analyse demandée"); } catch (Exception e) { main.ShowToast(e.Message, true); }
                await LoadMemory();
            });
            DockPanel.SetDock(now, Dock.Right); head.Children.Add(now);
        }
        var stt = Hint(state); stt.Margin = new Thickness(0, 0, 8, 0); stt.VerticalAlignment = VerticalAlignment.Center; head.Children.Add(stt);
        content.Children.Add(head);
        if (topics.Count > 1) content.Children.Add(H3($"{topics.Count} sujets dans cette session"));
        for (var i = 0; i < topics.Count; i++) content.Children.Add(Topic(topics[i], i));
        var others = (d?["others"] as JsonArray ?? []).OfType<JsonObject>().ToList();
        if (others.Count > 0)
        {
            content.Children.Add(H3("Dans ce dossier"));
            foreach (var o in others)
            {
                var sp = new StackPanel { Margin = new Thickness(0, 0, 0, 8) };
                var t = new TextBlock { TextWrapping = TextWrapping.Wrap }; t.Inlines.Add(new Run((string?)o["title"] ?? "") { FontWeight = FontWeights.SemiBold });
                var sm = new Run($"  {Time((double?)o["updated"] ?? 0, true)}{((string?)o["machine"] is { Length: > 0 } mc ? " · " + mc : "")}") { FontSize = 11 }; sm.SetResourceReference(TextElement.ForegroundProperty, "Muted"); t.Inlines.Add(sm);
                sp.Children.Add(t); sp.Children.Add(new TextBlock { Text = (string?)o["state"] ?? "", TextWrapping = TextWrapping.Wrap, FontSize = 12.5 });
                if ((string?)o["next"] is { Length: > 0 } nx && nx != "rien") { var ne = new TextBlock { Text = $"Ensuite : {nx}", TextWrapping = TextWrapping.Wrap, FontSize = 12.5 }; ne.SetResourceReference(TextBlock.ForegroundProperty, "Accent"); sp.Children.Add(ne); }
                content.Children.Add(sp);
            }
        }
        content.Children.Add(Hint("Corriger ou oublier une fiche : Réglages › Mémoire."));
    }
    UIElement Topic(JsonObject e, int i)
    {
        var id = (string?)e["id"] ?? i.ToString();
        var opened = topicOpen.TryGetValue(id, out var o) ? o : i == 0;
        var box = new StackPanel();
        var h = new StackPanel { Cursor = System.Windows.Input.Cursors.Hand };
        h.Children.Add(new TextBlock { Text = (opened ? "▾ " : "▸ ") + (string?)e["title"], FontWeight = FontWeights.SemiBold, TextWrapping = TextWrapping.Wrap });
        h.Children.Add(Hint($"{((bool?)e["current"] == true ? "sujet en cours" : "sujet terminé")} · {Time((double?)e["updated"] ?? 0, true)}{((string?)e["machine"] is { Length: > 0 } m ? " · " + m : "")}{((string?)e["branch"] is { Length: > 0 } b ? " · " + b : "")}"));
        box.Children.Add(h);
        if (opened)
        {
            void Sec(string title, string? text, string? brush = null)
            {
                if (string.IsNullOrEmpty(text)) return;
                var t = new TextBlock { Text = title.ToUpperInvariant(), FontSize = 10.5, FontWeight = FontWeights.SemiBold, Margin = new Thickness(0, 6, 0, 2) }; t.SetResourceReference(TextBlock.ForegroundProperty, "Muted"); box.Children.Add(t);
                var p = new TextBlock { Text = text, TextWrapping = TextWrapping.Wrap, FontSize = 12.5 }; if (brush != null) p.SetResourceReference(TextBlock.ForegroundProperty, brush); box.Children.Add(p);
            }
            Sec("Demande", (string?)e["request"]); Sec("Où on en est", (string?)e["state"]);
            if ((string?)e["next"] is { } nx && nx != "rien") Sec("Ensuite", nx, "Accent");
            var obs = (e["obs"] as JsonArray ?? []).OfType<JsonObject>().ToList();
            foreach (var (k, ic, label) in Obs)
            {
                var l = obs.Where(x => (string?)x["type"] == k).ToList(); if (l.Count == 0) continue;
                box.Children.Add(new TextBlock { Text = $"{ic} {label}", FontWeight = FontWeights.SemiBold, FontSize = 12.5, Margin = new Thickness(0, 6, 0, 2) });
                foreach (var x in l)
                {
                    var t = new TextBlock { TextWrapping = TextWrapping.Wrap, FontSize = 12.5, Margin = new Thickness(10, 0, 0, 2) };
                    t.Inlines.Add(new Run("• " + (string?)x["title"]) { FontWeight = FontWeights.SemiBold });
                    if ((string?)x["body"] is { Length: > 0 } bd) t.Inlines.Add(new Run(" — " + bd));
                    if (x["files"] is JsonArray fl && fl.Count > 0) { var fr = new Run("\n" + string.Join(", ", fl.Select(f => (string?)f))) { FontSize = 11 }; fr.SetResourceReference(TextElement.ForegroundProperty, "Muted"); t.Inlines.Add(fr); }
                    box.Children.Add(t);
                }
            }
        }
        h.MouseLeftButtonUp += (_, _) => { topicOpen[id] = !opened; _ = LoadMemory(); };
        var card = new Border { Child = box, Padding = new Thickness(10, 8, 10, 8), Margin = new Thickness(0, 0, 0, 8), CornerRadius = new CornerRadius(8), BorderThickness = new Thickness(1) };
        card.SetResourceReference(Border.BorderBrushProperty, "Line"); card.SetResourceReference(Border.BackgroundProperty, "Bar");
        return card;
    }

    // ---------------------------------------------------------------- Consommation
    async Task LoadUsage()
    {
        content.Children.Clear(); content.Children.Add(Hint("Calcul…"));
        try
        {
            var mineTask = main.Current is { } c ? main.server.Api(HttpMethod.Get, $"/api/sessions/{c.Id}/usage") : Task.FromResult<JsonNode?>(null);
            var allTask = main.server.Api(HttpMethod.Get, "/api/usage");
            var mine = await mineTask as JsonObject; var all = await allTask as JsonObject;
            content.Children.Clear();
            Grid Table() { var g = new Grid(); foreach (var w in new[] { -1.0, 70, 60, 90 }) g.ColumnDefinitions.Add(new ColumnDefinition { Width = w < 0 ? new GridLength(1, GridUnitType.Star) : new GridLength(w) }); return g; }
            void Row(Grid g, string label, JsonObject? u, bool header = false)
            {
                var r = g.RowDefinitions.Count; g.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
                string V(string k) => u?[k] is JsonValue v && v.TryGetValue<double>(out var d) ? d.ToString() : "0";
                double D(string k) => u?[k] is JsonValue v && v.TryGetValue<double>(out var d) ? d : 0;
                var cells = header ? new[] { "", "Entrée", "Sortie", "Équivalent API" } : new[] { label, FmtN(D("in") + D("cr") + D("cw")), FmtN(D("out")), FmtD(D("cost")) };
                for (var i = 0; i < 4; i++)
                {
                    var t = new TextBlock { Text = cells[i], FontSize = 12, TextAlignment = i == 0 ? TextAlignment.Left : TextAlignment.Right, FontWeight = header ? FontWeights.SemiBold : FontWeights.Normal, TextTrimming = TextTrimming.CharacterEllipsis };
                    var b = new Border { Child = t, Padding = new Thickness(6, 4, 6, 4), BorderThickness = new Thickness(0, 0, 0, 1) }; b.SetResourceReference(Border.BorderBrushProperty, "Line");
                    Grid.SetRow(b, r); Grid.SetColumn(b, i); g.Children.Add(b);
                }
            }
            if (mine != null)
            {
                content.Children.Add(H3("Cette session"));
                var t1 = Table(); Row(t1, "", null, true); Row(t1, "Total", mine["total"] as JsonObject);
                foreach (var (m, u) in mine["models"] as JsonObject ?? []) Row(t1, m, u as JsonObject);
                content.Children.Add(t1);
            }
            content.Children.Add(H3("Toutes les sessions"));
            var t2 = Table(); Row(t2, "", null, true); Row(t2, "5 dernières heures", all?["h5"] as JsonObject); Row(t2, "Aujourd’hui", all?["today"] as JsonObject); Row(t2, "7 derniers jours", all?["d7"] as JsonObject);
            content.Children.Add(t2);
            var days = (all?["perDay"] as JsonObject ?? []).Select(kv => (kv.Key, V: kv.Value is JsonValue v && v.TryGetValue<double>(out var d) ? d : 0)).OrderBy(x => x.Key, StringComparer.Ordinal).ToList();
            var max = Math.Max(1, days.Count > 0 ? days.Max(x => x.V) : 1);
            var bars = new UniformGrid { Rows = 1, Height = 80, Margin = new Thickness(0, 12, 0, 12) };
            foreach (var (k, v) in days)
            {
                var col = new DockPanel { Margin = new Thickness(2, 0, 2, 0), ToolTip = $"{k} : {FmtN(v)} tokens", MaxWidth = 44 };
                var lab = new TextBlock { Text = k.Length >= 10 ? k[8..] : k, FontSize = 10, HorizontalAlignment = HorizontalAlignment.Center }; lab.SetResourceReference(TextBlock.ForegroundProperty, "Dim");
                DockPanel.SetDock(lab, Dock.Bottom); col.Children.Add(lab);
                var bar = new Border { Height = Math.Max(2, Math.Round(v / max * 62)), VerticalAlignment = VerticalAlignment.Bottom, CornerRadius = new CornerRadius(3, 3, 0, 0) }; bar.SetResourceReference(Border.BackgroundProperty, "Accent");
                col.Children.Add(bar); bars.Children.Add(col);
            }
            content.Children.Add(bars);
            content.Children.Add(H3("Sessions les plus gourmandes (7 jours)"));
            foreach (var x in (all?["top"] as JsonArray ?? []).OfType<JsonObject>())
            {
                var row = new DockPanel(); var c2 = new TextBlock { Text = FmtD((double?)x["cost"] ?? 0), FontWeight = FontWeights.SemiBold, FontSize = 12 }; DockPanel.SetDock(c2, Dock.Right); row.Children.Add(c2);
                row.Children.Add(new TextBlock { Text = (string?)x["name"] ?? "", FontSize = 12, TextTrimming = TextTrimming.CharacterEllipsis });
                var b = new Border { Child = row, Padding = new Thickness(0, 3, 0, 3), BorderThickness = new Thickness(0, 0, 0, 1) }; b.SetResourceReference(Border.BorderBrushProperty, "Line");
                content.Children.Add(b);
            }
            content.Children.Add(Hint("Ce que ces tokens coûteraient via l’API payante, à titre indicatif : non facturé, inclus dans un abonnement Claude. Entrée = tokens lus, cache compris."));
        }
        catch (Exception e) { content.Children.Clear(); content.Children.Add(Err(e.Message)); }
    }

    Button Btn(string text, string? tip, Func<Task> run, string? style = null)
    {
        var b = new Button { Content = text, ToolTip = tip, Height = 28, Padding = new Thickness(10, 0, 10, 0), Margin = new Thickness(0, 0, 6, 0), FontSize = 12 };
        if (style != null) b.SetResourceReference(StyleProperty, style);
        b.Click += async (_, _) => await run();
        return b;
    }
    public bool Busy => busy;
}

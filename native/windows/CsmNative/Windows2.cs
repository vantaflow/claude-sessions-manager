using System.Net.Http;
using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;

namespace CsmNative;

// ------------------------------------------------------------------ coffre : PAT, tokens de services, secrets
public sealed class VaultWindow : Screen
{
    readonly StackPanel list = new();
    readonly TextBlock sync = Ui.Hint("");
    // Types (3.99.8, comme public/vault.js) : une seule liste avec recherche ; le nom est aussi la variable (sans espace)
    sealed record VType(string Label, string Kind, string Env = "", bool NoEnv = false) { public override string ToString() => Label; }
    const string PatT = "PAT Azure DevOps", OtherT = "Autre secret", AdminT = "Back-office CSM (secret TOTP)";
    readonly ComboBox kind = new() { IsEditable = true, IsTextSearchEnabled = false, StaysOpenOnEdit = true };
    readonly TextBox name = Ui.Box();
    readonly PasswordBox value = new();
    List<VType> types = [new(PatT, "azure-pat"), new(AdminT, "secret", "CSM_ADMIN_TOTP", true), new(OtherT, "secret")];
    string lastAuto = "";

    readonly Border syncBadge = new() { CornerRadius = new CornerRadius(5), Padding = new Thickness(8, 2, 8, 2), VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(10, 0, 0, 0) };
    readonly TextBlock syncText = new() { FontSize = 12 };
    readonly Border nameBox;

    // Maquette « Vault » : en-tête avec pastille de partage, lignes à pastille-lettre, formulaire « Ajouter » en deux colonnes
    public VaultWindow(MainWindow owner) : base(owner, "Coffre", 860, 820)
    {
        sync.Visibility = Visibility.Collapsed;
        value.Height = 34; name.Height = 34; kind.Height = 34;
        name.SetResourceReference(Control.FontFamilyProperty, "MonoFont");
        foreach (var c in new Control[] { value, name }) c.Padding = new Thickness(10, 0, 10, 0);
        syncBadge.Child = syncText;
        var title = new TextBlock { Text = "Coffre", FontSize = 17, FontWeight = FontWeights.SemiBold, VerticalAlignment = VerticalAlignment.Center };
        var close = new Button { Content = new TextBlock { Text = "\uE711", FontFamily = PaletteWindow.Icons, FontSize = 12 }, Width = 30, Height = 30, Padding = new Thickness(0), Style = Ui.S("Ghost"), ToolTip = "Fermer" };
        close.Click += (_, _) => SafeClose();
        var head = new DockPanel(); DockPanel.SetDock(close, Dock.Right); head.Children.Add(close);
        head.Children.Add(Ui.Row(title, syncBadge));
        var headBand = new Border { Padding = new Thickness(22, 18, 22, 18), BorderThickness = new Thickness(0, 0, 0, 1), Child = head };
        headBand.SetResourceReference(Border.BorderBrushProperty, "Line");

        // formulaire : Type | Nom | Valeur, sur une ligne
        var grid = new Grid();
        foreach (var w in new[] { 1.2, 0, 1, 0, 1 }) grid.ColumnDefinitions.Add(new ColumnDefinition { Width = w == 0 ? new GridLength(12) : new GridLength(w, GridUnitType.Star) });
        for (var i = 0; i < 3; i++) grid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        void F(string l, UIElement c, int col) { var f = new StackPanel(); f.Children.Add(Ui.Label(l, 6)); f.Children.Add(c); Grid.SetColumn(f, col); grid.Children.Add(f); }
        var ttl = new TextBlock { Text = "Ajouter", FontWeight = FontWeights.SemiBold, Margin = new Thickness(0, 0, 0, 12) };
        F("Type", kind, 0); F("Nom (variable donnée aux sessions)", name, 2); F("Valeur", value, 4);
        var hint = Ui.Hint("Le nom est la variable d'environnement que reçoivent les sessions : lettres, chiffres et _, sans espace. Claude et les outils du service l'utilisent sans la voir écrite nulle part. Un PAT Azure DevOps et le secret du back-office ne sont pas donnés en variable.");
        hint.Margin = new Thickness(0, 10, 0, 0); Grid.SetRow(hint, 1); Grid.SetColumnSpan(hint, 5); grid.Children.Add(hint);
        var add = Ui.Btn("Ajouter au coffre", async (_, _) => await Add(), "Primary"); add.Height = 36; add.Padding = new Thickness(18, 0, 18, 0); add.HorizontalAlignment = HorizontalAlignment.Right; add.Margin = new Thickness(0, 12, 0, 0);
        Grid.SetRow(add, 2); Grid.SetColumnSpan(add, 5); grid.Children.Add(add);
        var form = new StackPanel(); form.Children.Add(ttl); form.Children.Add(grid);
        var formCard = new Border { CornerRadius = new CornerRadius(12), BorderThickness = new Thickness(1), Padding = new Thickness(16), Margin = new Thickness(22, 8, 22, 22), Child = form };
        formCard.SetResourceReference(Border.BackgroundProperty, "Bar"); formCard.SetResourceReference(Border.BorderBrushProperty, "Line");
        nameBox = null!;
        kind.ItemsSource = types; kind.Text = PatT;
        // recherche : la liste se réduit aux types qui contiennent le texte tapé
        kind.AddHandler(System.Windows.Controls.Primitives.TextBoxBase.TextChangedEvent, new TextChangedEventHandler((_, _) =>
        {
            var q = kind.Text.Trim();
            var exact = TypeOf(q);
            kind.Items.Filter = exact != null || q.Length == 0 ? null : o => ((VType)o).Label.Contains(q, StringComparison.OrdinalIgnoreCase);
            if (exact != null) SyncType(exact); else if (kind.IsKeyboardFocusWithin) kind.IsDropDownOpen = true;
        }));
        kind.SelectionChanged += (_, _) => { if (kind.SelectedItem is VType t) SyncType(t); };
        // nom = variable : majuscules, lettres, chiffres et _
        name.TextChanged += (_, _) =>
        {
            var v = new string(name.Text.ToUpperInvariant().Select(ch => ch is >= 'A' and <= 'Z' or >= '0' and <= '9' or '_' ? ch : '_').ToArray());
            if (v != name.Text) { var at = name.CaretIndex; name.Text = v; name.CaretIndex = Math.Min(at, v.Length); }
        };
        list.Margin = new Thickness(12, 8, 12, 0);
        var stack = new StackPanel(); stack.Children.Add(list); stack.Children.Add(formCard);
        var rootDock = new DockPanel(); DockPanel.SetDock(headBand, Dock.Top); rootDock.Children.Add(headBand);
        rootDock.Children.Add(new ScrollViewer { Content = stack, VerticalScrollBarVisibility = ScrollBarVisibility.Auto });
        Content = rootDock;
        Loaded += async (_, _) => await Load();
    }
    VType? TypeOf(string v) => types.FirstOrDefault(t => string.Equals(t.Label, v.Trim(), StringComparison.OrdinalIgnoreCase));
    void SyncType(VType t)
    {
        // nom rempli par un type précédent : remplacé ; nom tapé à la main : gardé
        if (name.Text.Length == 0 || name.Text == lastAuto) { name.Text = t.Env; lastAuto = t.Env; }
    }
    // même règle que varName (public/vault.js)
    static string VarName(string v)
    {
        var s = System.Text.RegularExpressions.Regex.Replace(v.Trim().ToUpperInvariant(), "[^A-Z0-9_]+", "_");
        s = System.Text.RegularExpressions.Regex.Replace(s, "^[^A-Z]+", "").TrimEnd('_');
        return s.Length > 64 ? s[..64] : s;
    }
    async Task Load()
    {
        try
        {
            var d = await main.server.Api(HttpMethod.Get, "/api/vault");
            var shared = (bool?)d?["sync"] == true;
            syncText.Text = shared ? "Partagé chiffré entre tes machines" : "Sur cette machine seulement (sans synchro, ou partage du coffre coupé)";
            syncBadge.SetResourceReference(Border.BackgroundProperty, shared ? "Bar" : "Bar");
            syncText.SetResourceReference(TextBlock.ForegroundProperty, shared ? "Ok" : "Muted");
            if (shared) { syncBadge.Background = Ui.R("Ok").Clone(); syncBadge.Background.Opacity = 0.14; }
            if (types.Count == 3 && d?["services"] is JsonArray sv && sv.Count > 0)
            {
                var txt = kind.Text;
                types = [types[0], .. sv.OfType<JsonArray>().Select(x => new VType($"{(string?)x[0]} · {(string?)x[1]}", "secret", (string?)x[1] ?? "")), types[1], types[2]];
                kind.ItemsSource = types; kind.Text = txt;
            }
            list.Children.Clear();
            foreach (var it in (d?["items"] as JsonArray ?? []).OfType<JsonObject>())
            {
                var id = (string?)it["id"];
                var isPat = (bool?)it["pat"] == true || (string?)it["kind"] == "azure-pat"; // 3.99.8 : un secret AZURE_DEVOPS_PAT est un PAT
                var kindLabel = isPat ? "PAT Azure DevOps" : "Secret";
                var target = (string?)it["targets"]?["env"] is { Length: > 0 } e ? $"variable {e}" : "";
                var sp = new StackPanel();
                var nm = (bool?)it["isDefault"] == true ? "★ " + (string?)it["name"] : (string?)it["name"];
                sp.Children.Add(new TextBlock { Text = nm, FontWeight = FontWeights.SemiBold, TextTrimming = TextTrimming.CharacterEllipsis });
                var sub = new TextBlock { FontSize = 12, Margin = new Thickness(0, 3, 0, 0), TextTrimming = TextTrimming.CharacterEllipsis }; sub.SetResourceReference(TextBlock.ForegroundProperty, "Muted");
                var envName = (string?)it["targets"]?["env"] ?? "";
                if (envName.Length > 0) { var r1 = new System.Windows.Documents.Run(envName); r1.SetResourceReference(System.Windows.Documents.TextElement.FontFamilyProperty, "MonoFont"); sub.Inlines.Add(r1); }
                sub.Inlines.Add(new System.Windows.Documents.Run((envName.Length > 0 ? " · " : "") + string.Join(" · ", new[] { kindLabel, (string?)it["origin"] }.Where(x => !string.IsNullOrEmpty(x)))));
                // résultat de « Vérifier » dans la ligne (au lieu d'une boîte d'alerte) : ✓ accepté, ✗ refusé, ? injoignable
                var check = new TextBlock { FontSize = 12, Margin = new Thickness(0, 4, 0, 0), TextWrapping = TextWrapping.Wrap, Visibility = Visibility.Collapsed };
                sp.Children.Add(sub); sp.Children.Add(check);
                var copy = Ui.Btn("Copier", async (_, _) =>
                {
                    if (MessageBox.Show(this, $"Copier la valeur de « {it["name"]} » dans le presse-papiers ?", "Coffre", MessageBoxButton.YesNo) != MessageBoxResult.Yes) return;
                    await main.Try(async () => { Clipboard.SetText((string?)(await main.server.Api(HttpMethod.Post, $"/api/vault/{id}/reveal"))?["value"] ?? ""); main.ShowToast("Valeur copiée"); });
                });
                var repl = Ui.Btn("Remplacer", async (_, _) =>
                {
                    var v = Ui.Ask(this, "Remplacer", $"Nouvelle valeur pour « {it["name"]} »");
                    if (v != null) { await main.Try(() => main.server.Api(HttpMethod.Patch, $"/api/vault/{id}", new { value = v, overwrite = true })); await Load(); }
                });
                var del = Ui.Btn("", async (_, _) =>
                {
                    if (MessageBox.Show(this, $"Supprimer « {it["name"]} » du coffre, ici et sur tes autres machines ?", "Coffre", MessageBoxButton.YesNo, MessageBoxImage.Warning) != MessageBoxResult.Yes) return;
                    await main.Try(() => main.server.Api(HttpMethod.Delete, $"/api/vault/{id}")); await Load();
                }, "Danger");
                del.Content = new TextBlock { Text = "", FontFamily = PaletteWindow.Icons, FontSize = 12 }; del.ToolTip = "Supprimer"; System.Windows.Automation.AutomationProperties.SetName(del, "Supprimer");
                var ver = Ui.Btn("Vérifier", async (_, _) =>
                {
                    check.Visibility = Visibility.Visible; check.Text = "Vérification…"; check.SetResourceReference(TextBlock.ForegroundProperty, "Muted");
                    try
                    {
                        var r = await main.server.Api(HttpMethod.Post, $"/api/vault/{id}/check", new { });
                        var res = (r?["results"] as JsonObject)?.ToList() ?? [];
                        check.Inlines.Clear();
                        if (res.Count == 0) { check.Text = "Aucune organisation connue : ouvre une session dans un dépôt Azure DevOps."; return; }
                        for (var k = 0; k < res.Count; k++)
                        {
                            var st = (string?)res[k].Value;
                            var run = new System.Windows.Documents.Run((k > 0 ? "   " : "") + (st == "ok" ? "✓ " : st == "refused" ? "✗ " : "? ") + res[k].Key + (st == "ok" ? " accepté" : st == "refused" ? " refusé" : " injoignable"));
                            run.SetResourceReference(System.Windows.Documents.TextElement.ForegroundProperty, st == "ok" ? "Ok" : "Warn");
                            check.Inlines.Add(run);
                        }
                    }
                    catch (Exception ex) { check.Text = "✗ " + ex.Message; check.SetResourceReference(TextBlock.ForegroundProperty, "Warn"); }
                });
                var def = Ui.Btn("Par défaut", async (_, _) => { await main.Try(() => main.server.Api(HttpMethod.Patch, $"/api/vault/{id}", new { isDefault = true })); await Load(); });
                def.ToolTip = "PAT donné aux sessions quand aucun autre ne correspond à l'organisation";
                // boutons en colonnes fixes, alignés d'une ligne à l'autre : Vérifier, Par défaut (PAT), Copier, Remplacer, ✕
                // Copier, Remplacer, ✕ en colonnes fixes (alignés d'une ligne à l'autre) ; Vérifier et Par défaut (PAT) collés
                // juste à leur gauche, sans case vide
                var fixedCols = new Grid();
                foreach (var w in new[] { 80.0, 102, 36 }) fixedCols.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(w) });
                var cells = new Button[] { copy, repl, del };
                for (var k = 0; k < cells.Length; k++) { var bt = cells[k]; bt.Height = 30; bt.Padding = new Thickness(0); bt.Margin = new Thickness(6, 0, 0, 0); bt.HorizontalAlignment = HorizontalAlignment.Stretch; Grid.SetColumn(bt, k); fixedCols.Children.Add(bt); }
                var extra = new StackPanel { Orientation = Orientation.Horizontal };
                foreach (var bt in new[] { ver, def }) { bt.Height = 30; bt.Padding = new Thickness(12, 0, 12, 0); bt.Margin = new Thickness(6, 0, 0, 0); }
                if (isPat) { extra.Children.Add(ver); if ((bool?)it["isDefault"] != true) extra.Children.Add(def); }
                var right = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
                right.Children.Add(extra); right.Children.Add(fixedCols);
                if ((bool?)it["pendingTargets"] == true)
                {
                    // variable reçue d'une autre machine : bandeau sous la ligne, bouton à côté du texte
                    var why = new TextBlock { Text = "Reçu avec une variable à poser sur cette machine : pas posée sans ton accord.", FontSize = 12, TextWrapping = TextWrapping.Wrap, VerticalAlignment = VerticalAlignment.Center };
                    why.SetResourceReference(TextBlock.ForegroundProperty, "WarnFg");
                    var use = Ui.Btn("Utiliser ici aussi", async (_, _) => { await main.Try(() => main.server.Api(HttpMethod.Patch, $"/api/vault/{id}", new { applyTargets = true })); await Load(); }, "Primary");
                    use.Height = 28; use.Padding = new Thickness(12, 0, 12, 0); use.Margin = new Thickness(12, 0, 0, 0);
                    var band = new DockPanel(); DockPanel.SetDock(use, Dock.Right); band.Children.Add(use); band.Children.Add(why);
                    var bb = new Border { CornerRadius = new CornerRadius(6), Padding = new Thickness(10, 6, 6, 6), Margin = new Thickness(0, 8, 0, 0), Child = band }; bb.SetResourceReference(Border.BackgroundProperty, "WarnSoft");
                    sp.Children.Add(bb);
                }
                var letter = new TextBlock { Text = ((string?)it["name"] ?? "?").TrimStart('★', ' ').Substring(0, 1).ToUpperInvariant(), FontWeight = FontWeights.Bold, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center };
                letter.SetResourceReference(TextBlock.ForegroundProperty, "Branch");
                var av = new Border { Width = 34, Height = 34, CornerRadius = new CornerRadius(8), Child = letter, Margin = new Thickness(0, 0, 14, 0), VerticalAlignment = VerticalAlignment.Top };
                av.SetResourceReference(Border.BackgroundProperty, "Panel2");
                right.VerticalAlignment = VerticalAlignment.Top; right.Margin = new Thickness(12, 2, 0, 0);
                var row = new DockPanel(); DockPanel.SetDock(right, Dock.Right); DockPanel.SetDock(av, Dock.Left); row.Children.Add(right); row.Children.Add(av); sp.VerticalAlignment = VerticalAlignment.Center; row.Children.Add(sp);
                var rowBox = new Border { Padding = new Thickness(10, 12, 10, 12), BorderThickness = new Thickness(0, 0, 0, 1), Child = row }; rowBox.SetResourceReference(Border.BorderBrushProperty, "Hover");
                list.Children.Add(rowBox);
            }
            if (list.Children.Count == 0) list.Children.Add(Ui.Hint("Le coffre est vide."));
        }
        catch (Exception e) { sync.Text = e.Message; }
    }
    async Task Add()
    {
        var ty = TypeOf(kind.Text) ?? new VType(OtherT, "secret");
        var nm = VarName(name.Text);
        if (nm.Length == 0) { MessageBox.Show(this, "Nom manquant : lettres, chiffres et _, sans espace", "Coffre"); name.Focus(); return; }
        object targets = ty.Kind == "azure-pat" || ty.NoEnv ? new { } : new { env = nm };
        var body = new { name = nm, kind = ty.Kind, value = value.Password, targets };
        try { await main.server.Api(HttpMethod.Post, "/api/vault", body); }
        catch (Exception e) when (e.Message.Contains("déjà une autre valeur"))
        {
            if (MessageBox.Show(this, "Cette variable contient déjà une autre valeur, posée par un autre outil. La remplacer ?", "Coffre", MessageBoxButton.YesNo) != MessageBoxResult.Yes) return;
            await main.Try(() => main.server.Api(HttpMethod.Post, "/api/vault", new { body.name, body.kind, body.value, body.targets, overwrite = true }));
        }
        catch (Exception e) { MessageBox.Show(this, e.Message, "Coffre"); return; }
        value.Clear(); name.Clear(); lastAuto = "";
        await Load();
    }
}

// ------------------------------------------------------------------ panneau de la session : Modifications, Chronologie, Consommation, Prompts, Mémoire
public sealed class SessionPanelWindow : Screen
{
    readonly SessionItem s;
    readonly TabControl tabs = new() { Background = Brushes.Transparent, BorderThickness = new Thickness(0), Padding = new Thickness(0) };
    readonly StackPanel files = new();
    readonly DiffView diff = new();
    readonly TextBox msg = Ui.Box("", true, 2);
    readonly TextBlock info = new();
    string? openPath;

    // Maquette « Changes » : bandeau (session, branche), onglets Modifications / Chronologie / Consommation / Prompts / Mémoire,
    // fichiers avec lettre d'état, diff coloré, message de commit
    public SessionPanelWindow(MainWindow owner, SessionItem session, string? tab = null) : base(owner, $"{session.Name} — Modifications", 760, 860)
    {
        s = session; ShowInTaskbar = true; this.SetResourceReference(BackgroundProperty, "Bg");
        info.FontSize = 12; info.FontFamily = (FontFamily)Application.Current.FindResource("MonoFont"); info.SetResourceReference(TextBlock.ForegroundProperty, "Branch"); info.VerticalAlignment = VerticalAlignment.Center;
        var chip = new Border { CornerRadius = new CornerRadius(4), Padding = new Thickness(7, 2, 7, 2), Margin = new Thickness(12, 0, 0, 0), Child = info, VerticalAlignment = VerticalAlignment.Center };
        chip.SetResourceReference(Border.BackgroundProperty, "AccentSoft");
        var name = new TextBlock { Text = session.Name, FontSize = 15, FontWeight = FontWeights.SemiBold, VerticalAlignment = VerticalAlignment.Center };
        var refresh = Ui.Btn("Actualiser", async (_, _) => await LoadGit()); refresh.Height = 30; refresh.Margin = new Thickness(0);
        var bar = new DockPanel(); DockPanel.SetDock(refresh, Dock.Right); bar.Children.Add(refresh); bar.Children.Add(Ui.Row(name, chip));
        var band = Ui.Band(bar, 16, 12); band.SetResourceReference(Border.BackgroundProperty, "Panel");
        var commit = Ui.Btn("Committer tout", async (_, _) => await Commit(), "Primary"); commit.Height = 34; commit.Margin = new Thickness(0);
        msg.ToolTip = "Message du commit"; msg.Height = 50; msg.Padding = new Thickness(10, 8, 10, 8);
        var commitRow = new StackPanel { Margin = new Thickness(0, 12, 0, 0) }; commitRow.Children.Add(msg);
        commit.HorizontalAlignment = HorizontalAlignment.Right; commit.Margin = new Thickness(0, 8, 0, 0); commitRow.Children.Add(commit);
        var changes = new DockPanel { Margin = new Thickness(0, 12, 0, 0) };
        DockPanel.SetDock(commitRow, Dock.Bottom); changes.Children.Add(commitRow);
        var filesScroll = new ScrollViewer { Content = files, MaxHeight = 220, VerticalScrollBarVisibility = ScrollBarVisibility.Auto }; DockPanel.SetDock(filesScroll, Dock.Top); changes.Children.Add(filesScroll);
        diff.Margin = new Thickness(0, 10, 0, 0); diff.Text = "Cliquer un fichier pour voir le diff."; changes.Children.Add(diff);
        tabs.Items.Add(new TabItem { Header = "Modifications", Content = changes });
        foreach (var (h, path) in new[] { ("Chronologie", "timeline"), ("Consommation", "usage"), ("Prompts", "prompts") }) tabs.Items.Add(new TabItem { Header = h, Content = JsonView($"/api/sessions/{s.Id}/{path}") });
        tabs.Items.Add(new TabItem { Header = "Mémoire", Content = JsonView((string?)s.Data["claudeSessionId"] is { Length: > 0 } cid ? $"/api/memory/ai/session/{cid}" : null) });
        tabs.Template = (ControlTemplate)Application.Current.FindResource("PanelTabs");
        foreach (TabItem ti in tabs.Items) ti.Style = Ui.S("PanelTab");
        if (tab != null) foreach (TabItem ti in tabs.Items) if ((string?)ti.Header == tab) ti.IsSelected = true; // Ctrl+Alt+G / P : onglet voulu
        var root = new DockPanel(); DockPanel.SetDock(band, Dock.Top); root.Children.Add(band);
        root.Children.Add(new Border { Padding = new Thickness(14, 12, 14, 14), Child = tabs });
        Content = root;
        Loaded += async (_, _) => await LoadGit();
    }
    UIElement JsonView(string? path)
    {
        var box = new TextBox { IsReadOnly = true, TextWrapping = TextWrapping.Wrap, VerticalScrollBarVisibility = ScrollBarVisibility.Auto, FontSize = 12, Text = path == null ? "Pas encore de conversation dans cette session." : "Chargement…", Margin = new Thickness(0, 10, 0, 0) };
        if (path != null) box.Loaded += async (_, _) => { try { box.Text = Readable(await main.server.Api(HttpMethod.Get, path)); } catch (Exception e) { box.Text = e.Message; } };
        return box;
    }
    static string Readable(JsonNode? n, int depth = 0)
    {
        var pad = new string(' ', depth * 2);
        return n switch
        {
            JsonArray a => string.Join("\n", a.Select(x => Readable(x, depth))),
            JsonObject o => string.Join("\n", o.Select(kv => kv.Value is JsonObject or JsonArray ? $"{pad}{kv.Key} :\n{Readable(kv.Value, depth + 1)}" : $"{pad}{kv.Key} : {kv.Value}")),
            _ => pad + n?.ToString(),
        };
    }
    async Task LoadGit()
    {
        try
        {
            var g = await main.server.Api(HttpMethod.Get, $"/api/sessions/{s.Id}/git");
            files.Children.Clear();
            if ((bool?)g?["repo"] != true) { info.Text = "pas un dépôt git"; return; }
            var wt = g?["worktree"] as JsonObject;
            info.Text = $"{(string?)g?["branch"]}{(wt != null ? $" · worktree dédié, base {(string?)wt["base"]}" : "")}";
            if (wt != null) files.Children.Add(Ui.Btn($"Fusionner dans {(string?)wt["base"]}", async (_, _) => { await main.Try(() => main.server.Api(HttpMethod.Post, $"/api/sessions/{s.Id}/worktree/merge")); await LoadGit(); }));
            var list = g?["files"] as JsonArray ?? [];
            if (list.Count == 0) files.Children.Add(Ui.Hint("Aucune modification dans ce dossier."));
            foreach (var f in list.OfType<JsonObject>())
            {
                var path = (string?)f["path"] ?? "";
                var state = (string?)f["state"] ?? "";
                var col = state switch { "nouveau" or "ajouté" => "Ok", "supprimé" => "Warn", _ => "Work" };
                var letter = new TextBlock { Text = state.Length > 0 ? (state is "nouveau" or "ajouté" ? "A" : state == "supprimé" ? "D" : state == "renommé" ? "R" : "M") : "?", FontWeight = FontWeights.Bold, FontSize = 12, Width = 24, VerticalAlignment = VerticalAlignment.Center };
                letter.SetResourceReference(TextBlock.ForegroundProperty, col); letter.SetResourceReference(TextBlock.FontFamilyProperty, "MonoFont");
                var label = new TextBlock { Text = path, FontSize = 12, VerticalAlignment = VerticalAlignment.Center, TextTrimming = TextTrimming.CharacterEllipsis };
                label.SetResourceReference(TextBlock.ForegroundProperty, "Fg"); label.SetResourceReference(TextBlock.FontFamilyProperty, "MonoFont");
                var undo = Ui.Btn("", async (_, _) =>
                {
                    if (MessageBox.Show(this, $"Annuler toutes les modifications de {path} ?{(state == "nouveau" ? " Le fichier (non suivi) sera supprimé." : "")}", "Modifications", MessageBoxButton.YesNo, MessageBoxImage.Warning) != MessageBoxResult.Yes) return;
                    await main.Try(() => main.server.Api(HttpMethod.Post, $"/api/sessions/{s.Id}/git/discard", new { paths = new[] { path } })); await LoadGit();
                }, "Ghost");
                undo.Content = new TextBlock { Text = "\uE777", FontFamily = PaletteWindow.Icons, FontSize = 12 }; undo.Width = 28; undo.Height = 28; undo.Padding = new Thickness(0); undo.Margin = new Thickness(0);
                undo.ToolTip = "Annuler les modifications de ce fichier";
                var rowIn = new DockPanel(); DockPanel.SetDock(undo, Dock.Right); rowIn.Children.Add(undo); DockPanel.SetDock(letter, Dock.Left); rowIn.Children.Add(letter); rowIn.Children.Add(label);
                var row = new Border { Padding = new Thickness(8, 5, 6, 5), CornerRadius = new CornerRadius(7), Cursor = System.Windows.Input.Cursors.Hand, Background = Brushes.Transparent, Child = rowIn, Margin = new Thickness(0, 1, 0, 0) };
                if (openPath == path) row.SetResourceReference(Border.BackgroundProperty, "Sel");
                row.MouseLeftButtonUp += async (_, _) => { openPath = path; try { diff.Text = (string?)(await main.server.Api(HttpMethod.Get, $"/api/sessions/{s.Id}/git/diff?path={Uri.EscapeDataString(path)}"))?["diff"] is { Length: > 0 } d ? d : "(fichier binaire ou vide)"; } catch (Exception e) { diff.Text = e.Message; } foreach (var c in files.Children.OfType<Border>()) c.Background = Brushes.Transparent; row.SetResourceReference(Border.BackgroundProperty, "Sel"); };
                files.Children.Add(row);
            }
        }
        catch (Exception e) { info.Text = e.Message; }
    }
    async Task Commit()
    {
        if (msg.Text.Trim().Length == 0) { msg.Focus(); return; }
        await main.Try(async () =>
        {
            await main.server.Api(HttpMethod.Post, $"/api/sessions/{s.Id}/git/stage", new { paths = Array.Empty<string>() });
            await main.server.Api(HttpMethod.Post, $"/api/sessions/{s.Id}/git/commit", new { message = msg.Text.Trim() });
            msg.Clear(); info.Text = "Commit créé";
        });
        await LoadGit();
    }
}

// diff coloré : lignes ajoutées en vert, supprimées en rouge, en-têtes @@ en gris
public sealed class DiffView : Border
{
    readonly StackPanel lines = new();
    public DiffView()
    {
        BorderThickness = new Thickness(1); CornerRadius = new CornerRadius(8); SetResourceReference(BackgroundProperty, "Term"); SetResourceReference(BorderBrushProperty, "Line");
        Child = new ScrollViewer { Content = lines, VerticalScrollBarVisibility = ScrollBarVisibility.Auto, HorizontalScrollBarVisibility = ScrollBarVisibility.Auto };
    }
    public string Text
    {
        set
        {
            lines.Children.Clear();
            foreach (var l in value.Replace("\r", "").Split('\n').Take(3000))
            {
                var t = new TextBlock { Text = l.Length == 0 ? " " : l, FontSize = 12, Padding = new Thickness(10, 1, 10, 1) };
                t.SetResourceReference(TextBlock.FontFamilyProperty, "MonoFont");
                string fg = "Fg"; string? bg = null;
                if (l.StartsWith("@@")) fg = "Dim2"; else if (l.StartsWith("+") && !l.StartsWith("+++")) { bg = "Ok"; } else if (l.StartsWith("-") && !l.StartsWith("---")) { bg = "Warn"; } else if (l.StartsWith("diff ") || l.StartsWith("index ") || l.StartsWith("---") || l.StartsWith("+++")) fg = "Muted";
                t.SetResourceReference(TextBlock.ForegroundProperty, fg);
                if (bg != null) { var c = Theme.C(bg); t.Background = new SolidColorBrush(Color.FromArgb(0x22, c.R, c.G, c.B)); }
                lines.Children.Add(t);
            }
        }
    }
}

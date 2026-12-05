using System.Net.Http;
using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;

namespace CsmNative;

// Base des fenêtres d'écran : sombre, centrée sur la fenêtre principale, Échap ferme.
public class Screen : Window
{
    protected readonly MainWindow main;
    protected Screen(MainWindow owner, string title, double w, double h)
    {
        main = owner; Owner = owner; Title = title; Width = w; Height = h; WindowStartupLocation = WindowStartupLocation.CenterOwner;
        Background = Ui.R("Panel"); Foreground = Ui.R("Fg"); FontFamily = (FontFamily)Application.Current.FindResource("UiFont"); FontSize = 13; ShowInTaskbar = false;
        PreviewKeyDown += (_, e) => { if (e.Key == Key.Escape) { e.Handled = true; SafeClose(); } };
    }
    // Close() pendant une fermeture déjà en cours lève une exception dans WPF (ex. Échap puis perte du focus)
    protected bool closing;
    protected override void OnClosing(System.ComponentModel.CancelEventArgs e) { closing = true; base.OnClosing(e); if (e.Cancel) closing = false; }
    public void SafeClose() { if (!closing) Close(); }
    protected static Border Card(UIElement c, double pad = 12) => new() { Background = Ui.R("Bar"), BorderBrush = Ui.R("Line"), BorderThickness = new Thickness(1), CornerRadius = new CornerRadius(10), Padding = new Thickness(pad), Margin = new Thickness(0, 4, 0, 0), Child = c };
    protected static ListBox DarkList() => new() { Background = Brushes.Transparent, BorderThickness = new Thickness(0), Foreground = Ui.R("Fg"), HorizontalContentAlignment = HorizontalAlignment.Stretch };
}

// ------------------------------------------------------------------ historique des conversations
public sealed class HistoryWindow : Screen
{
    readonly TextBox q = Ui.Box();
    readonly ListBox list = DarkList();
    JsonArray rows = [];
    // Maquette « History » : en-tête avec filtre et croix, lignes en grille (titre, date / dossier, branche / dernier message), pied d'aide
    public HistoryWindow(MainWindow owner) : base(owner, "Historique", 920, 760)
    {
        q.ToolTip = "Filtrer (titre, dossier, dernier message, branche)"; q.Height = 34; q.Padding = new Thickness(12, 0, 12, 0);
        var h = Ui.H2("Historique"); h.Margin = new Thickness(0, 0, 12, 0); DockPanel.SetDock(h, Dock.Left);
        var close = Ui.CloseBtn(this); DockPanel.SetDock(close, Dock.Right);
        var head = new DockPanel(); head.Children.Add(h); head.Children.Add(close); head.Children.Add(Ui.Placeholder(q, "Filtrer (titre, dossier, dernier message, branche)…"));
        var root = new DockPanel();
        var hb = Ui.Band(head, 20, 16); DockPanel.SetDock(hb, Dock.Top); root.Children.Add(hb);
        var f1 = new TextBlock { Text = "↑↓ choisir · Entrée reprendre", FontSize = 12 }; var f2 = new TextBlock { Text = "Clic droit : Reprendre, Renommer, Exporter, Copier le chemin, Copier l'identifiant de session", FontSize = 12, Margin = new Thickness(18, 0, 0, 0) };
        f1.SetResourceReference(TextBlock.ForegroundProperty, "Dim2"); f2.SetResourceReference(TextBlock.ForegroundProperty, "Dim2");
        var fb = Ui.Band(Ui.Row(f1, f2), 20, 10, true); DockPanel.SetDock(fb, Dock.Bottom); root.Children.Add(fb);
        list.ItemContainerStyle = Ui.S("HistItem"); list.Margin = new Thickness(10, 6, 10, 6); list.BorderThickness = new Thickness(0);
        ScrollViewer.SetHorizontalScrollBarVisibility(list, ScrollBarVisibility.Disabled);
        root.Children.Add(list);
        Content = root;
        q.TextChanged += (_, _) => Render();
        list.MouseDoubleClick += async (_, _) => await Resume();
        list.KeyDown += async (_, e) => { if (e.Key == Key.Enter) await Resume(); };
        q.PreviewKeyDown += async (_, e) => { if (e.Key == Key.Enter) await Resume(); else if (e.Key == Key.Down) { list.SelectedIndex++; e.Handled = true; } else if (e.Key == Key.Up && list.SelectedIndex > 0) { list.SelectedIndex--; e.Handled = true; } };
        list.ContextMenuOpening += (_, e) => { e.Handled = true; if (list.SelectedItem is ListBoxItem li && li.Tag is JsonObject o) Menu(o).IsOpen = true; };
        Loaded += async (_, _) => { q.Focus(); try { rows = await main.server.Api(HttpMethod.Get, "/api/history") as JsonArray ?? []; } catch { } Render(); };
    }
    void Render()
    {
        var t = q.Text.Trim();
        list.Items.Clear();
        foreach (var o in rows.OfType<JsonObject>().Where(o => t.Length == 0 || $"{o["title"]} {o["cwd"]} {o["lastPrompt"]} {o["branch"]}".Contains(t, StringComparison.OrdinalIgnoreCase)).Take(200))
        {
            TextBlock T(string s, double size, string brush, bool mono = false, bool bold = false)
            {
                var x = new TextBlock { Text = s, FontSize = size, TextTrimming = TextTrimming.CharacterEllipsis, VerticalAlignment = VerticalAlignment.Center };
                x.SetResourceReference(TextBlock.ForegroundProperty, brush); if (mono) x.SetResourceReference(TextBlock.FontFamilyProperty, "MonoFont"); if (bold) x.FontWeight = FontWeights.SemiBold; return x;
            }
            var g = new Grid(); g.ColumnDefinitions.Add(new ColumnDefinition()); g.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(120) });
            for (var i = 0; i < 3; i++) g.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            var pen = Ui.IconBtn("\uE70F", "Renommer", (_, _) => { }, 22); pen.Margin = new Thickness(0, 0, 8, 0); pen.BorderThickness = new Thickness(0); pen.SetResourceReference(Control.ForegroundProperty, "Dim2");
            pen.Click += async (_, _) => await main.Try(async () => { var n = Ui.Ask(this, "Renommer la conversation", "Nom", (string?)o["title"] ?? ""); if (n != null) { await main.server.Api(HttpMethod.Post, $"/api/history/{o["id"]}/rename", new { name = n }); o["title"] = n; Render(); } });
            var title = Ui.Row(pen, T((string?)o["title"] ?? "", 13, "Fg", false, true));
            if ((bool?)o["managed"] == true)
            {
                var badge = new Grid { Margin = new Thickness(8, 0, 0, 0), VerticalAlignment = VerticalAlignment.Center };
                var bg = new Border { CornerRadius = new CornerRadius(4), Opacity = 0.14 }; bg.SetResourceReference(Border.BackgroundProperty, "Ok");
                var bt = T("ouverte", 11, "Ok"); bt.Margin = new Thickness(6, 1, 6, 1); badge.Children.Add(bg); badge.Children.Add(bt); title.Children.Add(badge);
            }
            var date = T(o["mtime"] is JsonValue v && v.TryGetValue<double>(out var ms) ? DateTimeOffset.FromUnixTimeMilliseconds((long)ms).LocalDateTime.ToString("dd/MM HH:mm") : "", 12, "Muted"); date.HorizontalAlignment = HorizontalAlignment.Right;
            var cwd = T((string?)o["cwd"] ?? "", 12, "Muted", true); cwd.Margin = new Thickness(30, 4, 16, 0);
            var br = T((string?)o["branch"] ?? "", 12, "Branch", true); br.HorizontalAlignment = HorizontalAlignment.Right; br.Margin = new Thickness(0, 4, 0, 0);
            var last = T((string?)o["lastPrompt"] ?? "", 12, "Dim"); last.Margin = new Thickness(30, 4, 0, 0);
            Grid.SetColumn(date, 1); Grid.SetRow(cwd, 1); Grid.SetColumn(br, 1); Grid.SetRow(br, 1); Grid.SetRow(last, 2); Grid.SetColumnSpan(last, 2);
            title.Margin = new Thickness(0, 0, 16, 0);
            foreach (UIElement e in new UIElement[] { title, date, cwd, br, last }) g.Children.Add(e);
            list.Items.Add(new ListBoxItem { Content = g, Tag = o, ContextMenu = new ContextMenu() });
        }
        if (list.Items.Count > 0) list.SelectedIndex = 0;
    }
    ContextMenu Menu(JsonObject o)
    {
        var m = new ContextMenu();
        void Add(string h, Func<Task> a) { var i = new MenuItem { Header = h }; i.Click += async (_, _) => await main.Try(a); m.Items.Add(i); }
        Add((bool?)o["managed"] == true ? "Afficher" : "Reprendre", Resume);
        Add("Renommer", async () => { var n = Ui.Ask(this, "Renommer la conversation", "Nom", (string?)o["title"] ?? ""); if (n != null) { await main.server.Api(HttpMethod.Post, $"/api/history/{o["id"]}/rename", new { name = n }); o["title"] = n; Render(); } });
        Add("Exporter en Markdown…", async () =>
        {
            var r = await main.server.Api(HttpMethod.Get, $"/api/history/{o["id"]}/export");
            var d = new Microsoft.Win32.SaveFileDialog { FileName = ((string?)o["title"] ?? "conversation") + ".md", Filter = "Markdown|*.md" };
            if (d.ShowDialog(this) == true) await System.IO.File.WriteAllTextAsync(d.FileName, (string?)r?["markdown"] ?? r?.ToJsonString() ?? "");
        });
        Add("Copier le chemin", () => { Clipboard.SetText((string?)o["cwd"] ?? ""); return Task.CompletedTask; });
        Add("Copier l’identifiant de session", () => { Clipboard.SetText((string?)o["id"] ?? ""); return Task.CompletedTask; });
        return m;
    }
    async Task Resume()
    {
        if (list.SelectedItem is not ListBoxItem { Tag: JsonObject h }) return;
        Close();
        await ResumeEntry(main, h);
    }
    // conversation déjà ouverte : affichée (relancée si arrêtée) ; sinon reprise dans une nouvelle session (aussi depuis la palette)
    internal static async Task ResumeEntry(MainWindow main, JsonObject h)
    {
        var id = (string?)h["id"];
        var existing = main.items.FirstOrDefault(s => (string?)s.Data["claudeSessionId"] == id);
        if (existing != null) { main.ShowSession(existing.Id); if (!existing.Alive) await main.Try(() => main.server.Api(HttpMethod.Post, $"/api/sessions/{existing.Id}/restart")); return; }
        await main.Try(async () =>
        {
            var title = (string?)h["title"] ?? "session";
            var s = await main.server.Api(HttpMethod.Post, "/api/sessions", new { cwd = (string?)h["cwd"], name = title[..Math.Min(40, title.Length)], resume = id });
            if ((string?)s?["id"] is { } sid) main.ShowSession(sid);
        });
    }
}

// ------------------------------------------------------------------ bibliothèque de prompts
public sealed class PromptsWindow : Screen
{
    readonly StackPanel list = new();
    readonly TextBox q = Ui.Box();
    JsonArray prompts = [];
    SessionItem? target; // session visée à l'ouverture (prTarget de l'app web)
    // Maquette « Prompts » : en-tête (titre, + Nouveau, croix), filtre, cartes avec titre, étiquette, texte, Insérer / Envoyer / crayon
    public PromptsWindow(MainWindow owner, SessionItem? forSession = null) : base(owner, "Bibliothèque de prompts", 600, 720)
    {
        target = forSession ?? owner.Current;
        var h = Ui.H2("Bibliothèque de prompts"); h.Margin = new Thickness(0); h.VerticalAlignment = VerticalAlignment.Center;
        var add = Ui.Btn("+ Nouveau", (_, _) => Edit(null), "Primary"); add.Margin = new Thickness(10, 0, 0, 0);
        var close = Ui.CloseBtn(this);
        var head = new DockPanel(); DockPanel.SetDock(close, Dock.Right); head.Children.Add(close); DockPanel.SetDock(add, Dock.Right); head.Children.Add(add); head.Children.Add(h);
        q.ToolTip = "Filtrer…"; q.Height = 32; q.Padding = new Thickness(10, 0, 10, 0);
        var root = new DockPanel();
        var hb = Ui.Band(head, 20, 16); DockPanel.SetDock(hb, Dock.Top); root.Children.Add(hb);
        var fb = Ui.Band(Ui.Placeholder(q, "Filtrer…"), 20, 10); DockPanel.SetDock(fb, Dock.Top); root.Children.Add(fb);
        list.Margin = new Thickness(12, 8, 12, 8);
        root.Children.Add(new ScrollViewer { Content = list, VerticalScrollBarVisibility = ScrollBarVisibility.Auto });
        Content = root;
        q.TextChanged += (_, _) => Render();
        Loaded += async (_, _) => { q.Focus(); await Load(); };
    }
    async Task Load() { try { prompts = await main.server.Api(HttpMethod.Get, "/api/prompts") as JsonArray ?? []; } catch { } Render(); }
    // correspondance floue sur titre, étiquette et texte, meilleurs en premier (renderPrompts de palette.js)
    void Render()
    {
        list.Children.Clear();
        var t = q.Text.Trim();
        foreach (var p in prompts.OfType<JsonObject>().Select(p => (p, sc: Prompts.Score(t, $"{p["title"]} {Tags(p)} {p["text"]}"))).Where(x => x.sc > 0).OrderByDescending(x => x.sc).Select(x => x.p))
        {
            var text = (string?)p["text"] ?? "";
            var sp = new StackPanel();
            var tt = new TextBlock { Text = (string?)p["title"] ?? "", FontWeight = FontWeights.SemiBold, VerticalAlignment = VerticalAlignment.Center };
            var tg = new TextBlock { Text = Tags(p), FontSize = 11, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(8, 0, 0, 0) }; tg.SetResourceReference(TextBlock.ForegroundProperty, "Muted");
            sp.Children.Add(Ui.Row(tt, tg));
            var tx = new TextBlock { Text = (text.Length > 160 ? text[..160] : text).Replace("\n", " "), FontSize = 12, TextTrimming = TextTrimming.CharacterEllipsis, Margin = new Thickness(0, 4, 0, 0) }; tx.SetResourceReference(TextBlock.ForegroundProperty, "Muted");
            sp.Children.Add(tx);
            // Insérer : dans la saisie de Claude sans valider ; Envoyer : tout de suite, ou en file si la session travaille
            var use = Ui.Btn("Insérer", async (_, _) => { SafeClose(); await main.Try(() => Prompts.Insert(main, target, text)); }, "Primary"); use.Height = 28; use.Padding = new Thickness(10, 0, 10, 0); use.Margin = new Thickness(12, 0, 0, 0);
            var send = Ui.Btn("Envoyer", async (_, _) => { SafeClose(); if (target != null) await Prompts.SendTo(main, [target.Id], Prompts.Fill(main, target, text), true); }); send.Height = 28; send.Padding = new Thickness(10, 0, 10, 0); send.Margin = new Thickness(6, 0, 0, 0);
            var edit = Ui.IconBtn("", "Modifier", (_, _) => Edit(p)); edit.Margin = new Thickness(6, 0, 0, 0); edit.SetResourceReference(Control.BorderBrushProperty, "Line2");
            var right = Ui.Row(use, send, edit); right.VerticalAlignment = VerticalAlignment.Top;
            var row = new DockPanel(); DockPanel.SetDock(right, Dock.Right); row.Children.Add(right); row.Children.Add(sp);
            var card = new Border { CornerRadius = new CornerRadius(8), BorderThickness = new Thickness(1), Padding = new Thickness(12), Margin = new Thickness(0, 0, 0, 4), Child = row };
            card.SetResourceReference(Border.BackgroundProperty, "Bar"); card.SetResourceReference(Border.BorderBrushProperty, "Hover");
            list.Children.Add(card);
        }
        if (list.Children.Count == 0) list.Children.Add(Ui.Hint(prompts.Count > 0 ? "Aucun résultat" : "Aucun prompt. « + Nouveau » pour en créer un (ex. « Relis les modifications et propose des tests »)."));
    }
    // étiquette : texte libre (le serveur la garde en chaîne) ; tableau d'une ancienne version accepté en lecture
    static string Tags(JsonObject p) => p["tags"] is JsonArray a ? string.Join(", ", a.Select(x => (string?)x)) : (string?)p["tags"] ?? "";
    void Edit(JsonObject? p)
    {
        var w = Ui.Dialog(this, "Prompt", 520);
        var title = Ui.Box((string?)p?["title"] ?? ""); var text = Ui.Box((string?)p?["text"] ?? "", true, 7); var tags = Ui.Box(p == null ? "" : Tags(p));
        title.Height = 34; tags.Height = 34; title.Padding = tags.Padding = new Thickness(10, 0, 10, 0); text.Height = 134; text.Padding = new Thickness(10); text.FontSize = 12;
        text.SetResourceReference(Control.FontFamilyProperty, "MonoFont");
        var save = Ui.Btn("Enregistrer", async (_, _) =>
        {
            var o = p ?? new JsonObject { ["id"] = Guid.NewGuid().ToString("N")[..10] };
            o["title"] = title.Text.Trim(); o["text"] = text.Text; o["tags"] = tags.Text.Trim();
            if (p == null) prompts.Add(o);
            await main.Try(() => main.server.Api(HttpMethod.Put, "/api/prompts", prompts)); w.DialogResult = true;
        }, "Primary"); save.Height = 34; save.Padding = new Thickness(16, 0, 16, 0);
        var del = Ui.Btn("Supprimer", async (_, _) => { if (p != null) { prompts.Remove(p); await main.Try(() => main.server.Api(HttpMethod.Put, "/api/prompts", prompts)); } w.DialogResult = true; }, "Danger"); del.Height = 34; del.Padding = new Thickness(14, 0, 14, 0);
        var cancel = Ui.Btn("Annuler"); cancel.IsCancel = true; cancel.Height = 34; cancel.Padding = new Thickness(14, 0, 14, 0);
        save.Margin = new Thickness(8, 0, 0, 0);
        var foot = Ui.Footer(cancel, save); foot.Margin = new Thickness(0); if (p != null) { del.Margin = new Thickness(0); DockPanel.SetDock(del, Dock.Left); foot.Children.Add(del); }
        var vars = new TextBlock { FontSize = 12, TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, 12, 0, 0) }; vars.SetResourceReference(TextBlock.ForegroundProperty, "Muted");
        vars.Inlines.Add("Variables : ");
        var names = new[] { "{dossier}", "{branche}", "{nom}", "{selection}" };
        for (var i = 0; i < names.Length; i++)
        {
            var r = new System.Windows.Documents.Run(names[i]); r.SetResourceReference(System.Windows.Documents.TextElement.ForegroundProperty, "Branch"); r.SetResourceReference(System.Windows.Documents.TextElement.FontFamilyProperty, "MonoFont");
            vars.Inlines.Add(r); if (i < names.Length - 1) vars.Inlines.Add(", ");
        }
        vars.Inlines.Add(" (texte sélectionné dans le terminal).");
        var body = new StackPanel();
        body.Children.Add(Ui.Label("Titre", 6)); body.Children.Add(title);
        var l2 = Ui.Label("Texte", 6); l2.Margin = new Thickness(0, 12, 0, 6); body.Children.Add(l2); body.Children.Add(text); body.Children.Add(vars);
        var l3 = Ui.Label("Étiquettes", 6); l3.Margin = new Thickness(0, 12, 0, 6); body.Children.Add(l3); body.Children.Add(tags);
        var ph = new TextBlock { Text = "Prompt", FontSize = 17, FontWeight = FontWeights.SemiBold };
        w.Content = Ui.Modal(ph, body, foot, 20, 16, 16, 14);
        if (w.ShowDialog() == true) Render();
    }
}

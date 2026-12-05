using System.Globalization;
using System.Net.Http;
using System.Text;
using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;

namespace CsmNative;

// Prompts (comme public/palette.js) : correspondance floue, variables, insertion dans la saisie, envoi direct ou en file.
static class Prompts
{
    // texte en minuscules sans accents (normalize('NFD') puis retrait des diacritiques)
    internal static string Fold(string s)
    {
        var d = s.ToLowerInvariant().Normalize(NormalizationForm.FormD);
        var b = new StringBuilder(d.Length);
        foreach (var c in d) if (CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark) b.Append(c);
        return b.ToString();
    }
    // toutes les lettres de la requête, dans l'ordre ; bonus début de mot / contiguïté (score() de palette.js)
    internal static int Score(string q, string text)
    {
        if (q.Length == 0) return 1;
        var s = Fold(text); q = Fold(q);
        var direct = s.IndexOf(q, StringComparison.Ordinal);
        if (direct >= 0) return 1000 - direct + (direct == 0 || !(char.IsLetterOrDigit(s[direct - 1]) || s[direct - 1] == '_') ? 200 : 0);
        int i = 0, sc = 0, run = 0;
        foreach (var c in s) { if (c == q[i]) { i++; run++; sc += run; if (i == q.Length) return sc; } else run = 0; }
        return 0;
    }
    // {dossier} {branche} {nom} {selection} (et leurs noms anglais) : comme fill() de palette.js
    internal static string Fill(MainWindow main, SessionItem? s, string text)
    {
        var sel = s != null ? main.SelectedText(s.Id) : "";
        return text.Replace("{dossier}", s?.Cwd ?? "").Replace("{folder}", s?.Cwd ?? "")
                   .Replace("{branche}", s?.Branch ?? "").Replace("{branch}", s?.Branch ?? "")
                   .Replace("{nom}", s?.Name ?? "").Replace("{name}", s?.Name ?? "")
                   .Replace("{selection}", sel);
    }
    // dans la ligne de saisie de Claude, sans valider (l'utilisateur relit puis Entrée) : un vrai collage, comme term.paste
    internal static async Task Insert(MainWindow main, SessionItem? s, string text)
    {
        if (s == null) return;
        var t = Fill(main, s, text);
        main.ShowSession(s.Id);
        await main.server.Input(s.Id, $"\x1b[200~{t.Replace("\r\n", "\r").Replace('\n', '\r')}\x1b[201~");
        main.FocusTerm(s.Id);
    }
    // envoi direct, ou en file d'attente si la session n'est pas libre (sendTo de palette.js)
    internal static async Task SendTo(MainWindow main, IEnumerable<string> ids, string text, bool queueIfBusy)
    {
        var n = 0;
        foreach (var id in ids)
        {
            if (main.items.FirstOrDefault(x => x.Id == id) is not { } s) continue;
            try
            {
                if (queueIfBusy && s.Status != "idle") await Dialogs.Enqueue(main, s, text);
                else await main.server.Api(HttpMethod.Post, $"/api/sessions/{id}/prompt", new { text });
                n++;
            }
            catch (Exception e) { main.ShowToast($"{s.Name} : {e.Message}", true); }
        }
        if (n > 0) main.ShowToast($"Envoyé à {n} session{(n > 1 ? "s" : "")}");
    }
}

// Envoyer à plusieurs sessions (Ctrl+Alt+B) : comme dlgBroadcast de l'app web
public sealed class BroadcastWindow : Screen
{
    public BroadcastWindow(MainWindow owner) : base(owner, "Envoyer à plusieurs sessions", 560, 520)
    {
        SizeToContent = SizeToContent.Height; ResizeMode = ResizeMode.NoResize;
        var text = Ui.Box("", true, 4); text.Height = 96; text.Padding = new Thickness(10); text.FontSize = 12; text.VerticalContentAlignment = VerticalAlignment.Top;
        text.SetResourceReference(Control.FontFamilyProperty, "MonoFont");
        System.Windows.Automation.AutomationProperties.SetName(text, "Prompt à envoyer");
        var checks = new StackPanel { Margin = new Thickness(0, 12, 0, 0) };
        var visible = main.VisibleIds();
        foreach (var s in main.Sorted().Where(s => s.Alive))
        {
            var dot = new System.Windows.Shapes.Ellipse { Width = 8, Height = 8, Fill = s.Dot, Margin = new Thickness(0, 0, 8, 0), VerticalAlignment = VerticalAlignment.Center };
            var cb = new CheckBox { Tag = s.Id, IsChecked = visible.Contains(s.Id), Margin = new Thickness(0, 3, 0, 3), Content = Ui.Row(dot, new TextBlock { Text = s.Name }) };
            System.Windows.Automation.AutomationProperties.SetName(cb, s.Name);
            checks.Children.Add(cb);
        }
        if (checks.Children.Count == 0) checks.Children.Add(Ui.Hint("Aucune session active."));
        var scroll = new ScrollViewer { Content = checks, MaxHeight = 240, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
        var queue = new CheckBox { IsChecked = true, Margin = new Thickness(0, 12, 0, 0), Content = new TextBlock { Text = "Mettre en file d'attente si la session travaille (sinon envoi immédiat)", TextWrapping = TextWrapping.Wrap } };
        var cancel = Ui.Btn("Annuler", (_, _) => SafeClose()); cancel.IsCancel = true; cancel.Height = 34; cancel.Padding = new Thickness(14, 0, 14, 0);
        var send = Ui.Btn("Envoyer", async (_, _) =>
        {
            if (text.Text.Trim().Length == 0) { text.Focus(); return; } // champ requis
            var ids = checks.Children.OfType<CheckBox>().Where(c => c.IsChecked == true).Select(c => (string)c.Tag).ToList();
            var t = text.Text; var q = queue.IsChecked == true;
            SafeClose();
            if (ids.Count > 0) await Prompts.SendTo(main, ids, t, q);
        }, "Primary"); send.Height = 34; send.Padding = new Thickness(16, 0, 16, 0); send.Margin = new Thickness(8, 0, 0, 0);
        var foot = Ui.Footer(cancel, send); foot.Margin = new Thickness(0, 18, 0, 0);
        var body = new StackPanel { Margin = new Thickness(22, 18, 22, 18) };
        body.Children.Add(Ui.H2("Envoyer à plusieurs sessions"));
        body.Children.Add(Ui.Placeholder(text, "Prompt à envoyer…"));
        foreach (var e in new UIElement[] { scroll, queue, foot }) body.Children.Add(e);
        Content = body;
        Loaded += (_, _) => text.Focus();
    }
}

public partial class MainWindow
{
    // texte sélectionné dans le terminal d'une session ({selection})
    internal string SelectedText(string id) => terms.TryGetValue(id, out var t) ? t.Box.Selected() : "";
    // Le terminal est une fenêtre Win32 : lui donner le focus pendant un clic encore enfoncé dans la liste casse le
    // glisser-déposer d'une session (vers un groupe, un panneau). Focus donné au relâchement du bouton.
    bool focusPending;
    internal void FocusActiveTerm()
    {
        if (System.Windows.Input.Mouse.LeftButton == System.Windows.Input.MouseButtonState.Pressed)
        {
            if (focusPending) return;
            focusPending = true;
            void Up(object? s, System.Windows.Input.MouseButtonEventArgs e) { PreviewMouseLeftButtonUp -= Up; focusPending = false; Dispatcher.BeginInvoke(() => (paneHosts[activePane].Content as TermBox)?.Term.Focus(), System.Windows.Threading.DispatcherPriority.ContextIdle); }
            PreviewMouseLeftButtonUp += Up;
            return;
        }
        // après le traitement en cours (la ligne de la liste prend le focus en fin de sélection) : le terminal le reprend
        Dispatcher.BeginInvoke(() => (paneHosts[activePane].Content as TermBox)?.Term.Focus(), System.Windows.Threading.DispatcherPriority.ContextIdle);
    }
    // tailles des terminaux affichés renvoyées au serveur (session remise à l'écran, fenêtre réactivée)
    internal void RefitVisible() { foreach (var id in VisibleIds()) if (terms.TryGetValue(id, out var t)) _ = t.Conn.Refit(); }
    internal void FocusTerm(string id) => Dispatcher.BeginInvoke(() => { if (terms.TryGetValue(id, out var t)) t.Term.Focus(); }, System.Windows.Threading.DispatcherPriority.Input);
    // sessions affichées dans les panneaux (visibleIds de l'app web)
    internal List<string> VisibleIds() => panes.Take(layout).Where(id => id != null && items.Any(x => x.Id == id)).Select(id => id!).ToList();
    // Ctrl+Entrée dans la palette : la session dans un panneau de la vue partagée (openInPane de palette.js)
    internal void OpenInPane(string id)
    {
        if (!items.Any(x => x.Id == id)) return;
        if (layout == 1) SetLayout(2);
        var n = layout;
        if (panes.Take(n).Contains(id)) { ShowSession(id); return; }
        var k = -1;
        for (var i = 0; i < n; i++) if (panes[i] == null || !items.Any(x => x.Id == panes[i])) { k = i; break; }
        if (k < 0) k = (activePane + 1) % n;
        panes[k] = id; activePane = k; ShowSession(id);
    }
    internal void SetLayoutKey(string key) => SetLayout(key == "1" ? 1 : key == "4" ? 4 : 2, key == "2r");
    internal void ToggleFocusMode() { SideBox.Visibility = SideBox.Visibility == Visibility.Visible ? Visibility.Collapsed : Visibility.Visible; SideCol.Width = SideBox.Visibility == Visibility.Visible ? new GridLength(compact ? 64 : 288) : new GridLength(0); }
    internal Task OpenIn(SessionItem it, string target) => Post(it.Id, "open", new { target });
    internal Task Restart(SessionItem it) => Post(it.Id, "restart");
    internal Task SetMeta(SessionItem it, object body) => Meta(it.Id, body);
    internal Task SetRemote(SessionItem it, bool on) => Post(it.Id, "remote", new { on });
    internal Task Export(SessionItem it) => ExportConversation(it);
    internal void TogglePanel(string tab) => side.Toggle(tab);
    internal void OpenPanel(string tab) { if (Current is { } it) ShowPanel(it, tab); }
    internal Task ToggleCompact() => Try(async () => ApplySettings(await server.Api(HttpMethod.Put, "/api/settings", new { compactSidebar = !compact })));
    internal Task GroupAct(string g, string act) => act switch { "sub" => NewGroup(null, g), "ren" => RenameGroup(g), _ => DeleteGroup(g) };
    internal UIElement LayoutIconFor(string key) => LayoutIcon(key);
    internal void MarkRestarted() => restarted = true; // serveur relancé : terminaux refaits à la reconnexion
    static readonly string[] Days = ["dim", "lun", "mar", "mer", "jeu", "ven", "sam"];
    internal static string ResetText(double ms)
    {
        var d = DateTimeOffset.FromUnixTimeMilliseconds((long)ms).LocalDateTime;
        return d.Date == DateTime.Today ? d.ToString("HH:mm") : $"{Days[(int)d.DayOfWeek]} {d:HH:mm}";
    }
    void OnSkills(object sender, RoutedEventArgs e) => new SkillsWindow(this).ShowDialog();
    async void OnCompact(object sender, RoutedEventArgs e) => await ToggleCompact();
    // pastille de la barre des tâches : nombre de sessions qui attendent (comme csmNative.setAttention)
    int overlayN = -1;
    internal void SetTaskbarCount(int n)
    {
        if (n == overlayN) return; overlayN = n;
        TaskbarItemInfo ??= new System.Windows.Shell.TaskbarItemInfo();
        if (n <= 0) { TaskbarItemInfo.Overlay = null; return; }
        var dv = new System.Windows.Media.DrawingVisual();
        using (var dc = dv.RenderOpen())
        {
            dc.DrawEllipse(new SolidColorBrush(Color.FromRgb(0xD9, 0x4F, 0x30)), null, new Point(16, 16), 16, 16);
            var ft = new FormattedText(n > 9 ? "9+" : n.ToString(), System.Globalization.CultureInfo.InvariantCulture, FlowDirection.LeftToRight, new Typeface(new FontFamily("Segoe UI"), FontStyles.Normal, FontWeights.Bold, FontStretches.Normal), n > 9 ? 15 : 19, Brushes.White, 1.0);
            dc.DrawText(ft, new Point(16 - ft.Width / 2, 16 - ft.Height / 2));
        }
        var bmp = new System.Windows.Media.Imaging.RenderTargetBitmap(32, 32, 96, 96, PixelFormats.Pbgra32); bmp.Render(dv); bmp.Freeze();
        TaskbarItemInfo.Overlay = bmp;
    }
    // liste : crayon de la ligne et double-clic renomment la session (comme .ren et li.ondblclick)
    async void OnRowRename(object sender, RoutedEventArgs e) { e.Handled = true; if (sender is FrameworkElement { DataContext: SessionItem it }) await Rename(it); }
    async void OnListDouble(object sender, System.Windows.Input.MouseButtonEventArgs e)
    {
        var src = e.OriginalSource as DependencyObject;
        while (src != null && src is not ListBoxItem) src = VisualTreeHelper.GetParent(src);
        if (src is ListBoxItem { DataContext: SessionItem it }) { e.Handled = true; await Rename(it); }
    }
    // le serveur survit aux mises à jour de l'app : s'il tourne une autre version, les nouvelles routes manquent
    // (checkServerVersion de l'app web). Version de l'app connue seulement pour une version publiée (3.x).
    string? upgradeTried;
    System.Windows.Threading.DispatcherTimer? upgradeTimer;
    internal async Task CheckServerVersion()
    {
        var app = Updater.Current; if (app.Major < 3) { StaleBar.Visibility = Visibility.Collapsed; return; }
        var expected = app.ToString(3);
        string srv; try { srv = (string?)(await server.Api(HttpMethod.Get, "/api/version"))?["version"] ?? ""; } catch { srv = ""; }
        var stale = srv != expected;
        StaleBar.Visibility = stale ? Visibility.Visible : Visibility.Collapsed;
        // serveur plus ancien que l'app : c'est souvent celui de Claude Sessions (CSM normal) pas encore mis à jour ; le
        // redémarrer relancerait le même code, il faut d'abord le mettre à jour
        // comparaison sur 3 parties : la version de l'app a 4 parties (3.99.46.0) et 3.99.46 < 3.99.46.0 pour .NET
        var older = Version.TryParse(srv, out var sv) && new Version(sv.Major, sv.Minor, Math.Max(0, sv.Build)) < new Version(app.Major, app.Minor, Math.Max(0, app.Build));
        // l'app contient son propre serveur : elle le met à jour elle-même (une tentative par version du serveur et par
        // lancement : si un CSM normal plus ancien reprend la main, le bandeau dit de le mettre à jour)
        if (older && CsmServer.HasOwnServer && upgradeTried != srv)
        {
            if (items.Any(x => x.Status is "working" or "attention"))
            {
                StaleBar.Visibility = Visibility.Visible;
                StaleMsg.Text = $"Mise à jour du serveur ({srv} → {expected}) dès que les sessions auront fini leur tour.";
                upgradeTimer ??= new System.Windows.Threading.DispatcherTimer(TimeSpan.FromSeconds(30), System.Windows.Threading.DispatcherPriority.Background, async (_, _) => { upgradeTimer!.Stop(); await CheckServerVersion(); }, Dispatcher);
                upgradeTimer.Stop(); upgradeTimer.Start();
                return;
            }
            upgradeTried = srv;
            StaleBar.Visibility = Visibility.Visible;
            StaleMsg.Text = $"Mise à jour du serveur ({srv} → {expected})… les sessions reviennent toutes seules.";
            try { await server.UpgradeServer(); restarted = true; } catch (Exception e) { StaleMsg.Text = "Mise à jour du serveur impossible : " + e.Message; return; }
            return; // reconnexion par WatchServer, puis nouvelle vérification de la version
        }
        if (stale) StaleMsg.Text = older
            ? $"Le serveur tourne la version {srv}, plus ancienne que l'app native ({expected}) : certaines fonctions ne marchent pas. C'est en général celui de Claude Sessions (CSM normal) : mets-le à jour (icône dans la zone de notification › « Rechercher des mises à jour », puis « Quitter et installer »). Les sessions reviennent toutes seules."
            : $"Le serveur tourne {(srv.Length > 0 ? "la version " + srv : "une ancienne version")} (application : {expected}) : certaines fonctions ne marchent pas. Redémarre-le : icône de Claude Sessions dans la zone de notification › « Redémarrer le serveur » ; les sessions ouvertes reviennent toutes seules.";
    }
    // ---- connexion de Claude Code (comme public/auth.js) : bandeau quand elle expire bientôt, notification une fois par jour
    JsonObject? auth;
    System.Windows.Threading.DispatcherTimer? authTimer;
    static string AuthLeft(double ms)
    {
        if (ms <= 0) return "a expiré";
        var d = (int)Math.Floor(ms / 86400e3); var h = (int)Math.Floor(ms % 86400e3 / 3600e3);
        return d >= 1 ? $"expire dans {d} {(d > 1 ? "jours" : "jour")}" : $"expire dans {Math.Max(1, h)} h";
    }
    static double Num(JsonNode? n) => n is JsonValue v && v.TryGetValue<double>(out var d) ? d : 0;
    internal async Task LoadAuth()
    {
        authTimer ??= new System.Windows.Threading.DispatcherTimer(TimeSpan.FromMinutes(5), System.Windows.Threading.DispatcherPriority.Background, async (_, _) => { if ((bool?)auth?["renewing"] != true) await LoadAuth(); }, Dispatcher);
        try { ApplyAuth(await server.Api(HttpMethod.Get, "/api/auth") as JsonObject); } catch { /* serveur sans connexion gérée : pas de bandeau */ }
    }
    internal void ApplyAuth(JsonObject? st)
    {
        if (st == null) return;
        auth = st;
        bool B(string k) => (bool?)st[k] == true;
        var laterAt = double.TryParse(UiState.Str("authLater"), out var la) ? la : 0; // « Plus tard » : masqué 24 h
        var show = B("enabled") && (B("warn") || B("renewing")) && (B("expired") || B("renewing") || DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - laterAt > 86400e3);
        AuthBar.Visibility = show ? Visibility.Visible : Visibility.Collapsed;
        if (show)
        {
            AuthText.Text = "🔑 " + (B("renewing") ? "Connexion à Claude en cours de renouvellement…" : $"Ta connexion à Claude {AuthLeft(Num(st["msLeft"]))}.");
            AuthLater.Visibility = B("expired") || B("renewing") ? Visibility.Collapsed : Visibility.Visible;
            AuthBar.SetResourceReference(Border.BackgroundProperty, B("expired") ? "WarnLine" : "WarnSoft");
        }
        // notification système : une fois par jour quand l'expiration approche
        if (B("enabled") && B("warn") && (bool?)settings["dnd"] != true && (bool?)settings["notifications"] != false)
        {
            var last = double.TryParse(UiState.Str("authNotified"), out var l) ? l : 0;
            var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            if (now - last >= 86400e3)
            {
                UiState.Set("authNotified", now.ToString());
                tray.Toast("Claude Sessions", $"Ta connexion à Claude {AuthLeft(Num(st["msLeft"]))} — clique pour la renouveler", () => { Reveal(); new AuthWindow(this).ShowDialog(); });
            }
        }
    }
    void OnAuthRenew(object sender, RoutedEventArgs e) => new AuthWindow(this).ShowDialog();
    void OnAuthLater(object sender, RoutedEventArgs e) { UiState.Set("authLater", DateTimeOffset.UtcNow.ToUnixTimeMilliseconds().ToString()); if (auth != null) ApplyAuth(auth); }
    // recherche : session affichée et terminal amené à la ligne trouvée (sa dernière occurrence), comme palette.js ;
    // terminal recréé à l'ouverture : on attend la relecture de son historique (3 s au plus)
    internal void RevealLine(string id, string q)
    {
        ShowSession(id);
        var t0 = DateTime.UtcNow;
        async void Find()
        {
            await Task.Delay(150);
            if (!terms.TryGetValue(id, out var t)) { if ((DateTime.UtcNow - t0).TotalSeconds < 3) Find(); return; }
            var lines = tails.GetValueOrDefault(id, "").Split('\n');
            var at = Array.FindLastIndex(lines, l => l.Contains(q, StringComparison.OrdinalIgnoreCase));
            if (at < 0) { if ((DateTime.UtcNow - t0).TotalSeconds < 3) Find(); return; }
            var cols = Math.Max(1, t.Conn.Columns);
            var after = lines.Skip(at + 1).Sum(l => Math.Max(1, (int)Math.Ceiling(l.TrimEnd('\r').Length / (double)cols)));
            t.Box.ShowRowFromBottom(after, t.Conn.Rows);
        }
        Find();
    }
    // mémoire IA : message d'accueil, une fois (aiWelcome de l'app web)
    internal async Task MemAiWelcome()
    {
        await Task.Delay(2500);
        try { var st = await server.Api(HttpMethod.Get, "/api/memory/ai/status"); MemAiBar.Visibility = (bool?)st?["welcome"] == true && !OwnedWindows.OfType<WelcomeWindow>().Any() ? Visibility.Visible : Visibility.Collapsed; }
        catch { /* serveur sans mémoire IA */ }
    }
    async Task CloseMemAi(object patch) { MemAiBar.Visibility = Visibility.Collapsed; await Try(async () => ApplySettings(await server.Api(HttpMethod.Put, "/api/settings", patch))); }
    async void OnMemAiOk(object sender, RoutedEventArgs e) => await CloseMemAi(new { memoryAIWelcomed = true });
    async void OnMemAiOff(object sender, RoutedEventArgs e) { await CloseMemAi(new { memoryAIWelcomed = true, memoryAI = false }); ShowToast("Mémoire IA coupée : Réglages › Mémoire pour la remettre"); }
    // nom de cette machine dans la synchro : « ⇄ autre machine » sur les sessions venues d'ailleurs
    internal async Task LoadSyncMachine()
    {
        try { var st = await server.Api(HttpMethod.Get, "/api/sync"); SessionItem.SyncMachine = (string?)st?["machine"]; foreach (var i in items) i.Tick(); } catch { /* synchro absente : pas de ⇄ */ }
    }
    // en-tête : double-clic sur le nom pour renommer ; pastille de la file d'attente (comme #curName, #curQueue)
    async void OnTitleClick(object sender, System.Windows.Input.MouseButtonEventArgs e) { if (e.ClickCount == 2 && Current is { } it) { e.Handled = true; await Rename(it); } }
    void OnQueueBadge(object sender, System.Windows.Input.MouseButtonEventArgs e) { if (Current is { } it) Dialogs.Queue(this, it); }
    // « Plafond de quota (5 h ≥ 95 %, 7 j ≥ 90 %)… » quand un plafond est réglé (quotaStopLabel de l'app web)
    internal static string QuotaStopLabel(SessionItem it)
    {
        var q = it.Data["quotaStop"] as JsonObject;
        string P(string k, string l) => q?[k]?.ToString() is { Length: > 0 } v && v != "0" && v != "false" ? $"{l} ≥ {v} %" : "";
        var sum = string.Join(", ", new[] { P("five", "5 h"), P("seven", "7 j") }.Where(x => x.Length > 0));
        return q != null ? $"Plafond de quota ({sum})…" : "Plafond de quota…";
    }
}

using Shape = System.Windows.Shapes.Shape;
using System.Collections.ObjectModel;
using System.ComponentModel;
using System.Net.Http;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Data;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Shapes;
using Microsoft.Terminal.Wpf;

namespace CsmNative;

public partial class MainWindow : Window
{
    internal readonly CsmServer server = new();
    internal readonly ObservableCollection<SessionItem> items = [];
    readonly ICollectionView view;
    readonly Dictionary<string, (TerminalControl Term, SessionConnection Conn, TermBox Box)> terms = [];
    readonly Dictionary<string, List<string>> early = []; // sortie reçue avant l'ouverture du terminal de la session
    readonly Tray tray;
    bool quitting;
    // Panneaux : 1, 2 ou 4 sessions affichées ; la session choisie dans la liste va dans le panneau actif
    int layout = 1, activePane;
    bool stacked; // 2 panneaux l'un sous l'autre (« Deux l'une sous l'autre ») au lieu de côte à côte
    readonly string?[] panes = new string?[4];
    readonly HashSet<string> excluded = []; // panneaux décochés pour l'envoi groupé


    public MainWindow()
    {
        UiState.Load(server.Port);
        termMode = new(UiState.List("termMode").OfType<string>());
        // état de la dernière fois, lu avant que la disposition par défaut ne l'écrase
        savedLayout = UiState.Str("layout"); savedPanes = UiState.List("panes"); savedActive = UiState.Int("activePane");
        InitializeComponent();
        side = new SidePanel(this); PanelHost.Content = side;
        fullTemplate = List.ItemTemplate; List.ItemTemplate = null; // modèle choisi par ligne (SessionList.cs : RowSelector)
        Theme.Changed += () => { foreach (var (t, _, _) in terms.Values) if (t.IsLoaded) StyleTerm(t); rows.Clear(); RenderList(); RenderPaneHeaders(); ShowHeader(); };
        view = CollectionViewSource.GetDefaultView(items);
        view.GroupDescriptions.Add(new PropertyGroupDescription(nameof(SessionItem.GroupKey)));
        view.SortDescriptions.Add(new SortDescription(nameof(SessionItem.Pinned), ListSortDirection.Descending));
        view.SortDescriptions.Add(new SortDescription(nameof(SessionItem.GroupKey), ListSortDirection.Ascending));
        view.SortDescriptions.Add(new SortDescription(nameof(SessionItem.Order), ListSortDirection.Ascending));
        view.Filter = o => Matches((SessionItem)o);
        if (view is ICollectionViewLiveShaping live && live.CanChangeLiveGrouping)
        {
            live.IsLiveGrouping = live.IsLiveSorting = live.IsLiveFiltering = true;
            foreach (var p in new[] { nameof(SessionItem.GroupKey), nameof(SessionItem.Order), nameof(SessionItem.Pinned) }) { live.LiveGroupingProperties.Add(p); live.LiveSortingProperties.Add(p); }
            live.LiveFilteringProperties.Add(nameof(SessionItem.Status)); live.LiveFilteringProperties.Add(nameof(SessionItem.Alive));
        }
        InitList();
        tray = new Tray(this, () => { quitting = true; Updater.InstallOnExit(); Close(); }); // Quitter : une mise à jour prête s'installe
        Loaded += async (_, _) => await Start();
        Closing += (_, e) => { if (!quitting) { e.Cancel = true; Hide(); tray.Hint(); } }; // fermer la fenêtre : l'app reste dans la zone de notification
        Closed += async (_, _) => { tray.Dispose(); await server.DisposeAsync(); };
        PreviewKeyDown += OnKeys;
        WatchAutoLock();
        AllowDrop = true;
        Drop += (_, e) => { if (e.Data.GetData(DataFormats.FileDrop) is string[] f && f.Length > 0 && Current is { } it) { _ = server.Input(it.Id, SessionConnection.PastePaths(f)); Attached(it.Id, f); } };
        DragOver += (_, e) => { e.Effects = e.Data.GetDataPresent(DataFormats.FileDrop) ? DragDropEffects.Copy : DragDropEffects.None; e.Handled = true; };
        new System.Windows.Threading.DispatcherTimer(TimeSpan.FromSeconds(30), System.Windows.Threading.DispatcherPriority.Background, (_, _) => Reminders(), Dispatcher).Start();
        System.Windows.Interop.ComponentDispatcher.ThreadPreprocessMessage += OnThreadKey;
        // durées « depuis 4 min » de la liste : remises à jour comme dans l'app web, sans reconstruire la liste
        new System.Windows.Threading.DispatcherTimer(TimeSpan.FromSeconds(30), System.Windows.Threading.DispatcherPriority.Background, (_, _) => { if (IsVisible) foreach (var i in items) i.Tick(); }, Dispatcher).Start();
        BuildPanes();
        ShowHeader();
    }

    // Réglages d'affichage (partagés avec l'app web) : thème, police et taille du terminal, barre latérale compacte
    internal JsonObject settings = new();
    string TermFont => (string?)settings["fontFamily"] is { Length: > 0 } f ? f.Split(',')[0].Trim().Trim('"', '\'') : "Cascadia Mono";
    // taille du terminal : zoom de cette machine (Ctrl+= / − / 0, comme csm.font de l'app web), sinon le réglage
    short TermSize => (short)Math.Clamp(UiState.Int("font") ?? (settings["fontSize"] is JsonValue v && v.TryGetValue<double>(out var d) ? d : 14), 9, 28);
    void Zoom(char k)
    {
        var size = k == '0' ? 14 : Math.Clamp(TermSize + (k == '-' ? -1 : 1), 9, 28);
        UiState.Set("font", size);
        foreach (var (t, _, _) in terms.Values) if (t.IsLoaded) StyleTerm(t);
    }
    void StyleTerm(TerminalControl t) => t.SetTheme(Theme.Terminal, TermFont, TermSize, Theme.C("Term"));
    bool compact;
    void Compact(bool on)
    {
        compact = on;
        SideCol.Width = new GridLength(on ? 64 : 288);
        foreach (var e in new FrameworkElement[] { SideFilters, CountText, BtnNewGroup, BtnSkills }) e.Visibility = on ? Visibility.Collapsed : Visibility.Visible;
        BtnNew.Content = on ? "+" : "+ Nouvelle";
        SideHead.Margin = on ? new Thickness(8, 12, 8, 8) : new Thickness(14, 14, 14, 10);
        SideFoot.Columns = on ? 1 : 4;
        // liste compacte : marges réduites, barre de défilement masquée (molette toujours active) pour laisser la place aux initiales
        List.Margin = on ? new Thickness(4, 0, 4, 0) : new Thickness(8, 0, 8, 0);
        ScrollViewer.SetVerticalScrollBarVisibility(List, on ? ScrollBarVisibility.Hidden : ScrollBarVisibility.Auto);
        UpdateButtonText();
        DockPanel.SetDock(BtnCompact, on ? Dock.Bottom : Dock.Right); BtnCompact.Margin = on ? new Thickness(0, 0, 0, 6) : new Thickness(0, 0, 6, 0);
        BtnCompact.ToolTip = on ? "Barre latérale complète" : "Barre latérale compacte";
        foreach (var b in SideFoot.Children.OfType<Button>()) { b.Height = on ? 40 : 48; foreach (var t in ((Panel)b.Content).Children.OfType<TextBlock>().Where(t => (string?)t.Tag == "lbl")) t.Visibility = on ? Visibility.Collapsed : Visibility.Visible; }
        rows.Clear(); RenderList(); // modèle compact ou complet choisi par ligne, titres de groupe masqués en compact
        ExtBox.Padding = on ? new Thickness(2, 6, 2, 6) : new Thickness(8, 6, 8, 6); RenderExternal(); // sessions dans un terminal : aussi en compact
    }
    DataTemplate fullTemplate = null!;
    // pastille Sonar à droite du statut (3.85) : état de l'analyse de fin de tour, clic = analyser
    bool SonarOn(SessionItem it) => it.Data["sonar"] is JsonValue v && v.TryGetValue<bool>(out var b) ? b : (bool?)settings["sonar"] == true;
    void RenderSonar(SessionItem? it)
    {
        if (it is null || !SonarOn(it)) { BtnSonar.Visibility = Visibility.Collapsed; return; }
        var st = it.Data["sonarState"] as JsonObject; var state = (string?)st?["state"] ?? "";
        BtnSonar.Visibility = Visibility.Visible;
        // icône radar suivie de l'état (3.98.4) : … en cours, ✓, nombre de problèmes, ! en erreur ; couleur de l'état
        var tail = state switch { "running" => "…", "ok" => "✓", "issues" => $"{(int?)st?["n"] ?? 0}", "error" => "!", "none" => "–", _ => "" }; // – : rien à analyser
        var color = state switch { "ok" => "Ok", "issues" or "error" => "Warn", "running" => "Work", _ => "Muted" };
        // icône radar dans une case, l'état en pastille de coin (3.99.8)
        var row = new Grid { Width = 28, Height = 24 };
        var ic = SonarIcon(color); ic.HorizontalAlignment = HorizontalAlignment.Center; ic.VerticalAlignment = VerticalAlignment.Center; row.Children.Add(ic);
        if (tail.Length > 0)
        {
            var badge = new Border { CornerRadius = new CornerRadius(6), Padding = new Thickness(3, 0, 3, 0), MinWidth = 12, HorizontalAlignment = HorizontalAlignment.Right, VerticalAlignment = VerticalAlignment.Top, Child = new TextBlock { Text = tail, FontSize = 9, FontWeight = FontWeights.Bold, HorizontalAlignment = HorizontalAlignment.Center } };
            badge.SetResourceReference(Border.BackgroundProperty, "Panel2"); row.Children.Add(badge);
        }
        BtnSonar.Content = row;
        BtnSonar.SetResourceReference(ForegroundProperty, color);
        System.Windows.Automation.AutomationProperties.SetName(BtnSonar, "Sonar " + tail);
        BtnSonar.ToolTip = state == "issues"
            ? string.Join("\n", (st?["issues"] as JsonArray ?? []).Select(i => $"{(string?)i?["f"]}:{(int?)i?["l"]} [{(string?)i?["r"]}] {(string?)i?["m"]}")) + "\n\nCliquer pour relancer l'analyse"
            : state == "error" ? $"{(string?)st?["message"]}\n\nCliquer pour relancer l'analyse"
            : state == "none" ? $"Rien analysé à la fin du dernier tour : {(string?)st?["message"]}"
            : "Analyse Sonar du code écrit par Claude à la fin de chaque tour. Cliquer pour analyser maintenant les fichiers modifiés.";
    }
    // radar dessiné (24×24 ramené à 13 px) : 3 cercles, balayage, 3 points ; trait et remplissage de la couleur de l'état
    static Viewbox SonarIcon(string brushKey)
    {
        var c = new Canvas { Width = 24, Height = 24 };
        Shape Ring(double r) { var e = new System.Windows.Shapes.Ellipse { Width = 2 * r, Height = 2 * r, StrokeThickness = 1.8 }; Canvas.SetLeft(e, 12 - r); Canvas.SetTop(e, 12 - r); return e; }
        Shape Dot(double x, double y) { var e = new System.Windows.Shapes.Ellipse { Width = 2.6, Height = 2.6 }; Canvas.SetLeft(e, x - 1.3); Canvas.SetTop(e, y - 1.3); return e; }
        var sweep = new System.Windows.Shapes.Path { Data = Geometry.Parse("M12,2 A10,10 0 0 1 20.7,17 L12,12 Z"), Opacity = 0.18 };
        var hand = new System.Windows.Shapes.Path { Data = Geometry.Parse("M12,2 V12 L20.7,17"), StrokeThickness = 1.8, StrokeStartLineCap = PenLineCap.Round, StrokeEndLineCap = PenLineCap.Round };
        foreach (var sh in new Shape[] { sweep, Ring(10), Ring(6.5), Ring(3), hand, Dot(7, 7.5), Dot(15.6, 8.8), Dot(8.2, 15.6) })
        {
            if (sh == sweep || sh.Width == 2.6) sh.SetResourceReference(Shape.FillProperty, brushKey); else sh.SetResourceReference(Shape.StrokeProperty, brushKey);
            c.Children.Add(sh);
        }
        return new Viewbox { Width = 13, Height = 13, Child = c, VerticalAlignment = VerticalAlignment.Center };
    }

    async void OnSonar(object sender, RoutedEventArgs e)
    {
        if (Current is not { } it || (string?)it.Data["sonarState"]?["state"] == "running") return;
        await Try(() => server.Api(HttpMethod.Post, $"/api/sessions/{it.Id}/sonar"));
    }

    internal void ApplySettings(JsonNode? st)
    {
        if (st is JsonObject o) settings = (JsonObject)o.DeepClone();
        Theme.Apply((string?)settings["theme"]);
        Compact((bool?)settings["compactSidebar"] == true);
        foreach (var (t, _, _) in terms.Values) if (t.IsLoaded) StyleTerm(t);
    }

    internal SessionItem? Current => panes[activePane] is { } id ? items.FirstOrDefault(i => i.Id == id) : List.SelectedItem as SessionItem;
    internal IEnumerable<string> Groups => GroupNames(); // groupes déclarés (même vides) puis ceux des sessions, comme l'app web

    bool Matches(SessionItem it)
    {
        if (FSleep?.IsChecked == true) return !it.Alive; // « En veille » : arrêtée, en pause ou endormie
        if (FRun?.IsChecked == true) return it.Alive; // « En cours » : sessions lancées, quel que soit leur état
        if (FWork?.IsChecked == true) return it.Status == "working";
        if (FWait?.IsChecked == true) return it.Status == "attention";
        return true;
    }
    void OnFilter(object sender, RoutedEventArgs e)
    {
        // un seul filtre à la fois ; le bouton cliqué a déjà basculé : re-clic sur le filtre actif = toutes les sessions
        foreach (var t in new[] { FRun, FSleep, FWork, FWait }) if (t != sender) t.IsChecked = false;
        UiState.Set("filter", FRun.IsChecked == true ? "run" : FSleep.IsChecked == true ? "sleep" : FWork.IsChecked == true ? "work" : FWait.IsChecked == true ? "wait" : "all");
        view.Refresh(); RenderList();
    }

    async Task Start()
    {
        StatusText.Text = "Connexion au serveur CSM…";
        server.Progress += m => Dispatcher.BeginInvoke(() => { if (!connected) StatusText.Text = m; });
        // messages du serveur passés à l'interface sans attendre (BeginInvoke, dans l'ordre) : avant, chaque message
        // bloquait la réception jusqu'à son affichage, et la sortie des terminaux s'accumulait (app lente)
        server.SessionsReceived += l => Dispatcher.BeginInvoke(() => { SetList(l); _ = CheckServerVersion(); RefitVisible(); });
        Activated += (_, _) => RefitVisible(); // retour dans la fenêtre : nos tailles de terminal reprennent la main // (re)connexion : version du serveur revérifiée
        server.SessionUpdated += s => Dispatcher.BeginInvoke(() => Upsert(s));
        server.SessionRemoved += id => Dispatcher.BeginInvoke(() => Remove(id));
        server.Output += (id, d, replay) => Dispatcher.BeginInvoke(() => Feed(id, d, replay));
        server.Clear += id => Dispatcher.BeginInvoke(() => Feed(id, "\x1b[2J\x1b[3J\x1b[H", false));
        server.Quota += () => Dispatcher.BeginInvoke(async () => await LoadQuota());
        // OnRaw ne traite que des messages rares : la sortie des terminaux et les états ne lui sont plus envoyés
        server.Raw += m => { if ((string?)m["t"] is not ("out" or "replay" or "session" or "sessions" or "removed" or "clear" or "quota")) Dispatcher.BeginInvoke(() => OnRaw(m)); };
        server.Disconnected += why => Dispatcher.Invoke(() => { StatusText.Text = $"Déconnecté du serveur : {why}"; connected = false; });
        try
        {
            await server.EnsureRunningAsync();
            server.Lazy = true;
            await server.ConnectAsync();
            Subscribe(true);
            SessionItem.Shared = id => Collab.CollabOf(id).Count > 0;
            await Collab.Refresh(this);
            VersionText.Text = server.Version;
            StatusText.Text = "";
            await LoadQuota();
            _ = SyncLoop();
            _ = LoadSyncMachine();
            _ = LoadAuth();
            _ = MemAiWelcome();
            var st = await server.Api(HttpMethod.Get, "/api/settings");
            ApplySettings(st);
            _ = ExternalLoop();
            _ = Updater.Loop(this);
            connected = true;
            _ = WatchServer();
            // premier lancement (aucune session, jamais accueilli) : fenêtre Bienvenue
            if ((bool?)st?["onboarded"] != true) { if (items.Count == 0) new WelcomeWindow(this).ShowDialog(); else _ = server.Api(HttpMethod.Put, "/api/settings", new { onboarded = true }); } // déjà utilisé : pas d'assistant
            // 3.93 : nom demandé une fois aux utilisateurs de la synchro (vu par leurs contacts et l'administrateur du serveur)
            else if ((string?)st?["syncCode"] is { Length: > 0 } && (bool?)Collab.D["identity"]?["chosen"] == false)
            {
                var n = Ui.Ask(this, "Choisis ton nom", "Ton nom : celui que voient tes contacts (Réglages › Collaboration) et l'administrateur de ton serveur de synchronisation. Modifiable à tout moment.", (string?)Collab.D["identity"]?["name"] ?? "");
                if (n is { Length: >= 2 }) await Try(() => server.Api(HttpMethod.Put, "/api/salons/identity", new { name = n }));
            }
        }
        catch (Exception e) { StatusText.Text = e.Message; }
    }

    // ---------------------------------------------------------------- sessions ouvertes dans un terminal
    JsonArray external = [];
    async Task ExternalLoop()
    {
        while (IsLoaded)
        {
            try { external = await server.Api(HttpMethod.Get, "/api/external") as JsonArray ?? []; RenderExternal(); } catch { }
            await Task.Delay(5000);
        }
    }
    void RenderExternal()
    {
        // aussi en barre compacte (avant : masquée, les sessions lancées dans un terminal n'étaient plus ramenables)
        ExtBox.Visibility = external.Count > 0 ? Visibility.Visible : Visibility.Collapsed;
        ExtTitle.Text = compact ? $"⌨ {external.Count}" : $"DANS UN TERMINAL ({external.Count})";
        ExtAll.Visibility = compact ? Visibility.Collapsed : Visibility.Visible;
        ExtTitle.Margin = compact ? new Thickness(0, 2, 0, 4) : new Thickness(2, 4, 0, 4); ExtTitle.HorizontalAlignment = compact ? HorizontalAlignment.Center : HorizontalAlignment.Left;
        ExtTitle.ToolTip = $"Sessions Claude ouvertes dans un terminal ({external.Count}) : cliquer sur l'une pour la ramener dans csm";
        ExtList.Children.Clear();
        foreach (var x in external.OfType<JsonObject>())
        {
            var busy = (string?)x["status"] == "busy";
            if (compact)
            {
                // initiale dans un carré au contour pointillé (pas encore dans csm), couleur de l'état
                var title = (string?)x["title"] ?? "?";
                var sq = new Border { Width = 28, Height = 28, CornerRadius = new CornerRadius(7), BorderThickness = new Thickness(1.5), Margin = new Thickness(0, 2, 0, 2), HorizontalAlignment = HorizontalAlignment.Center,
                    Child = new TextBlock { Text = title.Trim().Length > 0 ? title.Trim()[..1].ToUpperInvariant() : "?", FontWeight = FontWeights.SemiBold, FontSize = 12, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center } };
                sq.SetResourceReference(Border.BorderBrushProperty, busy ? "Work" : "Ok");
                ((TextBlock)sq.Child).SetResourceReference(TextBlock.ForegroundProperty, busy ? "Work" : "Ok");
                var cb = new Button { Style = (Style)FindResource("Ghost"), Height = double.NaN, Padding = new Thickness(0), Content = sq, ToolTip = $"{title}\n{x["cwd"]}\n{(busy ? "travaille" : "prête")} — dans un terminal\nCliquer pour la ramener dans csm" };
                System.Windows.Automation.AutomationProperties.SetName(cb, $"Ramener {title}");
                cb.Click += async (_, _) => await ImportExternal([x]);
                ExtList.Children.Add(cb);
                continue;
            }
            var b = new Button { Style = (Style)FindResource("Ghost"), Height = double.NaN, Padding = new Thickness(6, 4, 6, 4), HorizontalContentAlignment = HorizontalAlignment.Stretch, ToolTip = $"{x["cwd"]}\nPID {x["pid"]} · {(busy ? "travaille" : "prête")}\nCliquer pour la ramener dans csm" };
            var sp = new DockPanel();
            var k = new TextBlock { Text = "ramener", FontSize = 11, Foreground = (Brush)FindResource("Accent") }; DockPanel.SetDock(k, Dock.Right); sp.Children.Add(k);
            sp.Children.Add(new TextBlock { Text = $"{(busy ? "● " : "○ ")}{x["title"]}", Foreground = (Brush)FindResource("Fg"), TextTrimming = TextTrimming.CharacterEllipsis });
            b.Content = sp;
            b.Click += async (_, _) => await ImportExternal([x]);
            ExtList.Children.Add(b);
        }
    }
    async void OnImportAll(object sender, RoutedEventArgs e) { if (external.Count > 0) await ImportExternal(external.OfType<JsonObject>().ToList()); }
    async Task ImportExternal(List<JsonObject> list)
    {
        var mode = Dialogs.ImportMode(this, list.Count == 1 ? (string?)list[0]["title"] ?? "" : $"{list.Count} sessions", list.Count(x => (string?)x["status"] == "busy"));
        if (mode == null) return;
        await Try(async () =>
        {
            var r = await server.Api(HttpMethod.Post, "/api/import", new { items = new JsonArray(list.Select(x => (JsonNode)x.DeepClone()).ToArray()), mode });
            if ((r?["done"] as JsonArray)?.FirstOrDefault() is JsonObject first && (string?)first["id"] is { } id) ShowSession(id);
            if ((r?["errors"] as JsonArray)?.Count > 0) MessageBox.Show(this, string.Join("\n", r!["errors"]!.AsArray().Select(x => (string?)x)), "Ramener dans csm");
        });
    }

    // ---------------------------------------------------------------- mise à jour de l'app native
    string? updateVersion;
    // barre compacte : bouton de mise à jour réduit à une icône (le texte entier en infobulle), sinon il était coupé
    void UpdateButtonText()
    {
        if (updateVersion == null || !BtnUpdate.IsEnabled) return;
        var full = $"Redémarrer pour installer la {updateVersion}";
        BtnUpdate.Content = compact ? new TextBlock { Text = "", FontFamily = PaletteWindow.Icons, FontSize = 14 } : full;
        BtnUpdate.ToolTip = full; BtnUpdate.Margin = compact ? new Thickness(8, 4, 8, 4) : new Thickness(14, 4, 14, 4);
        System.Windows.Automation.AutomationProperties.SetName(BtnUpdate, full);
    }
    internal void OfferUpdate(string version) { updateVersion = version; UpdateButtonText(); BtnUpdate.Visibility = Visibility.Visible; tray.Toast("Claude Sessions", $"La version {version} est prête : elle s'installera toute seule dès que la fenêtre sera en arrière-plan, ou en quittant l'application."); }
    async void OnUpdate(object sender, RoutedEventArgs e) { BtnUpdate.IsEnabled = false; BtnUpdate.Content = "Téléchargement…"; await Updater.Install(this); BtnUpdate.IsEnabled = true; }
    internal void QuitForUpdate() { quitting = true; Close(); }

    // Sessions verrouillées déverrouillées dans cette fenêtre ; sessions d'extension affichées en mode « Affichage »
    internal event Action? SchedulesChanged;
    internal readonly HashSet<string> unlocked = [];
    // session d'une extension : Affichage par défaut, Terminal si choisi (mémorisé par session, comme csm.view.<id>)
    HashSet<string> termMode = [];
    internal bool InView(string id) => !termMode.Contains(id);
    void OnRaw(JsonObject m)
    {
        switch ((string?)m["t"])
        {
            case "unlock-result":
                var id = (string?)m["id"] ?? "";
                if ((bool?)m["ok"] == true) { lock (server.Tickets) server.Tickets[id] = (string?)m["ticket"] ?? ""; unlocked.Add(id); terms.Remove(id); RenderPanes(); }
                else foreach (var h in paneHosts) if (h.Content is LockView lv && lv.Id == id) lv.Error((string?)m["error"] ?? "mot de passe incorrect");
                break;
            case "act": if ((string?)m["id"] is { } aid && aid != Current?.Id) MarkUnread(aid); break; // activité d'un terminal non suivi
            case "memai": if (side.Open && side.Tab == "memory" && (string?)m["id"] is { } mid && mid == (string?)Current?.Data["claudeSessionId"]) RefreshPanelSoon(); break;
            case "relocked": Purge((string?)m["id"] ?? ""); break; // reverrouillée par le serveur
            case "salons": // collaboration : contacts, partages, messages à valider
                _ = Collab.Refresh(this);
                break;
            case "collabFile": // fichier proposé par un contact (3.97)
                tray.Toast($"{(string?)m["who"]} t'envoie un fichier", $"📎 {(string?)m["name"]} — Réglages › Collaboration pour l'enregistrer", () => new SettingsWindow(this, "Collaboration").ShowDialog());
                _ = Collab.Refresh(this);
                break;
            case "collabAsk": // message retenu (dangereux) : Réglages › Collaboration pour décider
                tray.Toast($"{((string?)m["dir"] == "in" ? "Message de" : "Message pour")} {(string?)m["who"]} à valider", string.Join(", ", (m["why"] as JsonArray ?? []).Select(x => (string?)x)) + " — Réglages › Collaboration", () => new SettingsWindow(this, "Collaboration").ShowDialog());
                break;
            case "wipe": // effacement de cette machine (Réglages › Sécurité, ou ordre à distance) : le serveur s'arrête puis repart vierge
                StatusText.Text = (string?)m["phase"] == "done" ? "Effacé. Redémarrage…" : "Effacement en cours…";
                if ((string?)m["phase"] == "done") { items.Clear(); terms.Clear(); early.Clear(); RenderPanes(); }
                break;
            case "newdev": // une nouvelle machine a rejoint l'espace de synchro (3.95)
                tray.Toast("Nouvelle machine dans ta synchronisation", $"« {(string?)m["name"] ?? (string?)m["dev"]} » vient de rejoindre ton espace. Si ce n'est pas toi : Réglages › Sécurité, ou la page Mon compte.");
                break;
            case "remoteweb": // accès web créé depuis la page Mon compte (3.99) : signalé, même en « ne pas déranger »
                tray.Toast("Accès web créé depuis la page Mon compte", "Cette machine peut être pilotée depuis un navigateur avec le mot de passe choisi. Si ce n'est pas toi : Réglages › Synchronisation › Avancé › Pilotage à distance › Couper l'accès web, puis change de code.");
                break;
            case "view":
                foreach (var h in paneHosts) if (h.Content is ExtensionView ev && ev.Id == (string?)m["id"]) _ = ev.Load();
                break;
            case "auth": // connexion de Claude Code : état (renouvellement, expiration)
                ApplyAuth(m["status"] as JsonObject);
                if ((bool?)m["done"] == true) ShowToast("Connexion à Claude renouvelée");
                break;
            case "schedules": SchedulesChanged?.Invoke(); break; // demandes programmées changées (lancement, autre fenêtre)
            case "quotastop": // session mise en pause par son plafond de quota (comme quotastop.js)
                if (items.FirstOrDefault(x => x.Id == (string?)m["id"]) is { } qs)
                {
                    var body = $"Quota {m["quota"]} : {m["pct"]} %" + ((bool?)m["resume"] == true ? " — reprise automatique à la réinitialisation" : " — « Reprendre » pour continuer");
                    ShowToast($"{qs.Name} : en pause (plafond de quota)");
                    AlertUser(qs, "en pause (plafond de quota)", body);
                }
                break;
            case "settings": // réglages changés ailleurs (autre fenêtre, autre machine) : appliqués ici (comme l'app web)
                if (m["settings"] is JsonObject ns)
                {
                    var merged = (JsonObject)settings.DeepClone();
                    foreach (var (k, v) in ns) merged[k] = v?.DeepClone();
                    ApplySettings(merged);
                    rows.Clear(); RenderList(); // groupes créés dans une autre fenêtre
                }
                break;
        }
    }
    // ---- verrouillage (comme public/lock.js) : ticket par session déverrouillée ici, reverrouillage, purge
    internal bool HasTicket(string id) { lock (server.Tickets) return server.Tickets.ContainsKey(id); }
    // reverrouillée ici : ticket oublié, terminal retiré (son contenu ne reste pas en mémoire), écran de verrouillage
    internal void Purge(string id)
    {
        if (id.Length == 0) return;
        lock (server.Tickets) server.Tickets.Remove(id);
        unlocked.Remove(id); terms.Remove(id); early.Remove(id); tailBuf.Remove(id); tailsDirty.Remove(id); tailText.Remove(id);
        RenderPanes();
    }
    internal void LockNow(string id)
    {
        if (items.FirstOrDefault(i => i.Id == id) is not { Locked: true }) return;
        _ = server.SendAsync(new { t = "lock", id });
        Purge(id);
    }
    void LockAll() { List<string> ids; lock (server.Tickets) ids = [.. server.Tickets.Keys]; foreach (var id in ids) LockNow(id); }
    // entrées du menu d'une session (comme F.lockItems)
    internal IEnumerable<(string Label, Func<Task> Run, string? Kbd)> LockItems(SessionItem it)
    {
        if (!it.Locked) { yield return ("Verrouiller par mot de passe…", () => Dialogs.Lock(this, it), "Ctrl+Alt+L"); yield break; }
        if (HasTicket(it.Id)) yield return ("Verrouiller maintenant", () => { LockNow(it.Id); return Task.CompletedTask; }, "Ctrl+Alt+L");
        yield return ("Changer le mot de passe…", () => Dialogs.Lock(this, it), null);
        yield return ("Retirer le mot de passe…", () => Dialogs.RemovePassword(this, it), null);
    }
    // reverrouillage automatique : fenêtre réduite ou masquée (lockOnHide, actif par défaut), inactivité (autoLockMinutes)
    DateTime lastInput = DateTime.Now;
    void WatchAutoLock()
    {
        StateChanged += (_, _) => { if (WindowState == WindowState.Minimized && (bool?)settings["lockOnHide"] != false) LockAll(); };
        IsVisibleChanged += (_, _) => { if (!IsVisible && (bool?)settings["lockOnHide"] != false) LockAll(); };
        PreviewMouseDown += (_, _) => lastInput = DateTime.Now;
        new System.Windows.Threading.DispatcherTimer(TimeSpan.FromSeconds(15), System.Windows.Threading.DispatcherPriority.Background, (_, _) =>
        {
            var m = (int?)settings["autoLockMinutes"] ?? 0;
            if (m > 0 && (DateTime.Now - lastInput).TotalMinutes > m) LockAll();
        }, Dispatcher).Start();
    }
    internal Task Unlock(string id, string password) => server.SendAsync(new { t = "unlock", id, password });
    void OnViewMode(object sender, RoutedEventArgs e)
    {
        if (Current is not { } it) return;
        if (!termMode.Add(it.Id)) termMode.Remove(it.Id);
        UiState.Set("termMode", new JsonArray(termMode.Select(x => (JsonNode?)x).ToArray()));
        RenderPanes();
    }
    void OnAttention(object sender, RoutedEventArgs e) => AttentionWindow.Open(this);
    void OnUsage(object sender, System.Windows.Input.MouseButtonEventArgs e) => new UsageWindow(this).ShowDialog();
    void UpdateAttention()
    {
        var all = AttentionWindow.Items(this); var n = all.Count; // autorisations, questions et tâches terminées à relire (comme #btnAttention)
        BtnAttention.Content = $"À traiter · {n}";
        BtnAttention.Visibility = n > 0 ? Visibility.Visible : Visibility.Collapsed;
    }

    // ---------------------------------------------------------------- liste
    void SetList(JsonArray list)
    {
        var keep = Current?.Id;
        items.Clear();
        foreach (var n in list.OfType<JsonObject>()) items.Add(Make(n));
        if (!restored) RestoreUi();
        for (var i = 0; i < 4; i++) if (panes[i] != null && !items.Any(x => x.Id == panes[i])) panes[i] = null;
        if (panes[activePane] == null) panes[activePane] = keep != null && items.Any(x => x.Id == keep) ? keep : Sorted().Where(Matches).FirstOrDefault()?.Id;
        RenderPanes(); Count();
    }
    // première liste reçue : disposition, panneaux, panneau actif et filtre de la dernière fois (comme l'app web)
    bool restored;
    string? savedLayout; List<string?> savedPanes = []; int? savedActive;
    void RestoreUi()
    {
        restored = true;
        var f = "run"; // ouverture toujours sur « En cours » (le filtre choisi ensuite vaut pour cette ouverture seulement)
        FRun.IsChecked = f == "run"; FSleep.IsChecked = f == "sleep"; FWork.IsChecked = f == "work"; FWait.IsChecked = f == "wait";
        view.Refresh(); RenderList();
        var saved = savedPanes;
        for (var i = 0; i < 4 && i < saved.Count; i++) if (saved[i] is { } id && items.Any(x => x.Id == id)) panes[i] = id;
        var l = savedLayout ?? "1";
        SetLayout(l == "4" ? 4 : l is "2c" or "2r" ? 2 : 1, l == "2r");
        if (savedActive is { } ap && ap < layout && panes[ap] != null) { activePane = ap; RenderPanes(); }
    }
    static SessionItem Make(JsonObject o) { var it = new SessionItem { Id = (string?)o["id"] ?? "" }; it.Update(o); return it; }
    // Terminaux à la demande (3.84) : abonnement aux terminaux ouverts, affichés, de la session courante et des sessions
    // qui attendent une réponse (« À traiter ») ; les autres ne font transiter aucune sortie.
    string subSig = "";
    internal void Subscribe(bool force = false)
    {
        var ids = new HashSet<string>(terms.Keys);
        foreach (var p in panes) if (p is { } x) ids.Add(x);
        if (Current is { } c) ids.Add(c.Id);
        foreach (var i in items) if (i.Status == "attention") ids.Add(i.Id);
        var sig = string.Join(",", ids.OrderBy(x => x, StringComparer.Ordinal));
        if (!force && sig == subSig) return;
        subSig = sig;
        _ = server.SendAsync(new { t = "sub", ids = ids.ToArray() });
    }

    void Upsert(JsonObject s)
    {
        var id = (string?)s["id"] ?? "";
        var it = items.FirstOrDefault(i => i.Id == id);
        if (it == null) { items.Add(Make(s)); Count(); RenderList(); if (Current == null) ShowSession(id); return; }
        var before = it.Status; var wasLocked = it.Locked;
        it.Update(s);
        // verrouillée ailleurs (autre fenêtre, API) : ce qui est affiché ici est effacé ; déverrouillée : ticket oublié
        if (it.Locked && !wasLocked && !HasTicket(id)) Purge(id);
        else if (!it.Locked && wasLocked) { lock (server.Tickets) server.Tickets.Remove(id); unlocked.Remove(id); }
        if (before != it.Status && it.Status == "attention") Subscribe();
        if (id == Current?.Id && before != it.Status && it.Status is "idle" or "attention" && !side.Busy) side.Refresh(); // fin d'un tour : fichiers changés
        Notify(it, before);
        if (panes.Contains(id)) { RenderPaneHeaders(); ShowHeader(); }
        Count(); RenderList();
        if (Current == null) ShowSession(id); // aucune session affichée : celle-ci (comme « if (!active) select » de l'app web)
    }
    void Remove(string id)
    {
        var it = items.FirstOrDefault(i => i.Id == id);
        if (it != null) items.Remove(it);
        terms.Remove(id); early.Remove(id);
        for (var i = 0; i < 4; i++) if (panes[i] == id) panes[i] = null;
        if (panes[activePane] == null) panes[activePane] = Sorted().Where(Matches).FirstOrDefault(x => !panes.Contains(x.Id))?.Id;
        RenderPanes(); Count(); RenderList();
    }
    // filtre de la liste, comme l'app web : libellé gris, nombre en gras de la couleur de l'état (gris s'il vaut 0)
    static void FilterLabel(System.Windows.Controls.Primitives.ToggleButton t, string label, int n, string brush)
    {
        if (t.Content is TextBlock tb && tb.Tag as string == $"{label}{n}") return; // inchangé : rien à redessiner
        var txt = new TextBlock { Tag = $"{label}{n}" };
        txt.Inlines.Add(new System.Windows.Documents.Run(label + " "));
        var num = new System.Windows.Documents.Run(n.ToString()) { FontWeight = FontWeights.Bold };
        num.SetResourceReference(System.Windows.Documents.TextElement.ForegroundProperty, n > 0 ? brush : "Muted");
        txt.Inlines.Add(num);
        t.Content = txt;
    }
    void Count()
    {
        CountText.Text = $"SESSIONS · {items.Count}";
        var waiting = items.Count(i => i.Status == "attention");
        FilterLabel(FRun, "En cours", items.Count(i => i.Alive), "Ok");
        FilterLabel(FSleep, "En veille", items.Count(i => !i.Alive), "Muted");
        FilterLabel(FWork, "Travaillent", items.Count(i => i.Status == "working"), "Work");
        FilterLabel(FWait, "Attendent", waiting, "Warn");
        UpdateAttention();
    }

    // Notification système quand une session attend ta réponse ou a fini, si tu ne la regardes pas (alertes coupées : rien)
    // comme public/app.js (notifyTransition, alertUser, playSound, rappels) : « Ne pas déranger » et alertes coupées
    // = rien ; sinon le son choisi, puis la notification si elles sont activées
    void Notify(SessionItem it, string before)
    {
        if (before == it.Status || before.Length == 0) return;
        var focused = IsActive && panes.Take(layout).Contains(it.Id);
        var important = it.Status == "attention" || (it.Status == "idle" && before == "working");
        if (!important || focused) return;
        AlertUser(it, it.Status == "attention" ? "attend une réponse" : "terminé", it.Locked ? "Session verrouillée" : it.Message.Length > 0 ? it.Message : it.Cwd);
    }
    internal void AlertUser(SessionItem it, string what, string body)
    {
        if ((bool?)settings["dnd"] == true || it.Muted) return;
        PlaySound((string?)settings["sound"] ?? "off");
        if ((bool?)settings["notifications"] == false) return;
        tray.Toast($"{it.Name} — {what}", body, () => Reveal(it.Id));
    }
    // son synthétisé (aucun fichier) : « soft » = deux notes douces, « bell » = tintement (mêmes notes que le web)
    internal static void PlaySound(string kind)
    {
        if (kind is "" or "off") return;
        try
        {
            const int rate = 44100;
            var bell = kind == "bell";
            (double f, double at, double dur)[] notes = bell ? [(1318, 0, 0.9), (1975, 0.02, 0.6)] : [(660, 0, 0.18), (880, 0.12, 0.22)];
            var total = notes.Max(n => n.at + n.dur) + 0.05;
            var samples = new double[(int)(total * rate)];
            foreach (var (f, at, dur) in notes)
                for (int i = (int)(at * rate), end = Math.Min(samples.Length, (int)((at + dur) * rate)); i < end; i++)
                {
                    double t = i / (double)rate - at, ph = f * t % 1.0;
                    var wave = bell ? 1 - 4 * Math.Abs(ph - 0.5) : Math.Sin(2 * Math.PI * f * t); // triangle ou sinus
                    var env = t < 0.01 ? 0.0001 * Math.Pow(0.12 / 0.0001, t / 0.01) : 0.12 * Math.Pow(0.0001 / 0.12, (t - 0.01) / Math.Max(0.001, dur - 0.01));
                    samples[i] += wave * env;
                }
            using var ms = new System.IO.MemoryStream();
            using (var w = new System.IO.BinaryWriter(ms, System.Text.Encoding.ASCII, true))
            {
                var n = samples.Length;
                w.Write("RIFF"u8); w.Write(36 + n * 2); w.Write("WAVEfmt "u8); w.Write(16); w.Write((short)1); w.Write((short)1); w.Write(rate); w.Write(rate * 2); w.Write((short)2); w.Write((short)16);
                w.Write("data"u8); w.Write(n * 2);
                foreach (var x in samples) w.Write((short)Math.Clamp(x * 32767 * 2, short.MinValue, short.MaxValue));
            }
            ms.Position = 0;
            new System.Media.SoundPlayer(ms).Play();
        }
        catch { /* pas de sortie son : rien */ }
    }
    // rappels : session qui attend depuis longtemps (waitingMinutes) / qui travaille depuis trop longtemps (longRunMinutes)
    readonly Dictionary<string, string> reminded = [];
    void Reminders()
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        foreach (var it in items)
        {
            if (it.Data["statusSince"] is not JsonValue v || !v.TryGetValue<double>(out var since)) continue;
            var key = $"{it.Status}:{since}";
            if (reminded.TryGetValue(it.Id, out var k) && k == key) continue;
            var mins = (now - since) / 60000;
            var wait = (int?)settings["waitingMinutes"] ?? 10; var run = (int?)settings["longRunMinutes"] ?? 0;
            if (it.Status == "attention" && wait > 0 && mins >= wait) { reminded[it.Id] = key; AlertUser(it, "attend toujours une réponse", $"{Math.Round(mins)} min"); }
            else if (it.Status == "working" && run > 0 && mins >= run) { reminded[it.Id] = key; AlertUser(it, "travaille depuis longtemps", $"{Math.Round(mins)} min"); }
        }
    }
    public void Reveal(string? id = null)
    {
        Show(); if (WindowState == WindowState.Minimized) WindowState = WindowState.Normal; Activate();
        if (id != null) ShowSession(id);
    }
    void MarkUnread(string id) { if (items.FirstOrDefault(x => x.Id == id) is { Unread: false } it) it.SetUnread(true); }
    internal void ShowSession(string id)
    {
        items.FirstOrDefault(x => x.Id == id)?.SetUnread(false);
        var at = Array.IndexOf(panes, id);
        if (at >= 0 && at < layout) activePane = at; else panes[activePane] = id;
        RenderPanes();
        Dispatcher.BeginInvoke(RefitVisible, System.Windows.Threading.DispatcherPriority.Background); // taille du terminal reprise (une autre fenêtre a pu la changer)
        // tâche terminée affichée : marquée vue (comme select() de l'app web)
        if (items.FirstOrDefault(x => x.Id == id) is { Status: "idle", Message: "terminé" } s && !(s.Locked && !unlocked.Contains(id)))
            _ = server.Api(HttpMethod.Post, $"/api/sessions/{id}/seen").ContinueWith(_ => { }, TaskScheduler.Default);
    }

    // ---------------------------------------------------------------- terminaux et panneaux
    // Aperçu Claude Design : dernier lien claude.ai/artifact/… vu dans le terminal de chaque session ; une nouvelle
    // publication est retenue ; l'aperçu ne s'ouvre plus tout seul
    static readonly System.Text.RegularExpressions.Regex ArtifactUrl = new(@"https://claude\.ai/(?:code/)?artifact/[A-Za-z0-9-]{6,}", System.Text.RegularExpressions.RegexOptions.Compiled);
    readonly Dictionary<string, string> designUrls = [];
    readonly Dictionary<string, DesignWindow> designWindows = [];
    void WatchDesign(string id, string d, bool replay)
    {
        var plain = System.Text.RegularExpressions.Regex.Replace(d, @"\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)", "");
        var m = ArtifactUrl.Matches(plain).LastOrDefault();
        if (m == null || (designUrls.TryGetValue(id, out var old) && old == m.Value && replay)) return;
        designUrls[id] = m.Value;
        if (Current?.Id == id) ShowHeader();
        // plus d'ouverture automatique (06/12 : l'aperçu s'ouvrait sans demande) ; liens gardés pour la future liste
        // des designs de la session (native/AMELIORATIONS.md)
    }
    void OpenDesign(string id)
    {
        if (!designUrls.TryGetValue(id, out var url)) return;
        if (designWindows.TryGetValue(id, out var w) && w.IsLoaded) { w.Show(url); return; }
        var name = items.FirstOrDefault(i => i.Id == id)?.Name ?? "session";
        w = new DesignWindow(this, name, url);
        w.Closed += (_, _) => designWindows.Remove(id);
        designWindows[id] = w;
        w.Show();
    }
    void OnDesign(object sender, RoutedEventArgs e) { if (Current is { } it) OpenDesign(it.Id); }

    // Fin du texte de chaque terminal (sans couleurs), pour « À traiter » et la recherche dans les sessions
    readonly HashSet<string> tailsDirty = [];
    readonly Dictionary<string, string> tailText = [];
    // texte lu à la demande (« À traiter », recherche) : recopié seulement s'il a changé depuis
    internal IReadOnlyDictionary<string, string> tails
    {
        get
        {
            foreach (var id in tailsDirty) if (tailBuf.TryGetValue(id, out var sb)) tailText[id] = sb.Length > 60000 ? sb.ToString(sb.Length - 60000, 60000) : sb.ToString();
            tailsDirty.Clear();
            return tailText;
        }
    }
    static readonly System.Text.RegularExpressions.Regex Ansi = new(@"\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)|\x1b[()][0-9A-B]|[\x00-\x08\x0b\x0c\x0e-\x1f]", System.Text.RegularExpressions.RegexOptions.Compiled);
    // tampon par session, recopié en chaîne seulement quand il dépasse 120 000 caractères (avant : 60 000 caractères
    // recopiés à chaque morceau de sortie, des centaines de fois par seconde quand Claude travaille)
    readonly Dictionary<string, System.Text.StringBuilder> tailBuf = [];
    void Tail(string id, string d, bool replay)
    {
        var plain = Ansi.Replace(d, "").Replace("\r\n", "\n").Replace('\r', '\n');
        if (!tailBuf.TryGetValue(id, out var sb) || replay) tailBuf[id] = sb = new();
        sb.Append(plain);
        if (sb.Length > 120000) sb.Remove(0, sb.Length - 60000);
        tailsDirty.Add(id);
    }
    internal string Context(string id, int lines = 12)
    {
        var l = tails.GetValueOrDefault(id, "").Split('\n').Select(x => x.TrimEnd()).Where(x => x.Trim().Length > 0 && !System.Text.RegularExpressions.Regex.IsMatch(x, @"^[─━═╭╰│\s]+$")).ToList();
        return string.Join("\n", l.Skip(Math.Max(0, l.Count - lines)));
    }

    void Feed(string id, string d, bool replay)
    {
        if (!replay && id != Current?.Id) MarkUnread(id);
        Tail(id, d, replay);
        if (d.Contains("claude.ai/")) WatchDesign(id, d, replay);
        // terminal déjà ouvert : sortie en direct ajoutée ; relecture complète (abonnement, reconnexion) : terminal remis
        // à zéro puis rejoué, jamais en double
        if (terms.TryGetValue(id, out var t)) { if (replay) t.Conn.Feed("\x1bc"); t.Conn.Feed(d); return; }
        if (!early.TryGetValue(id, out var l)) early[id] = l = [];
        if (replay) l.Clear();
        l.Add(d);
        var size = l.Sum(x => x.Length);
        while (size > 2_000_000 && l.Count > 1) { size -= l[0].Length; l.RemoveAt(0); }
    }

    // Ctrl+V dans un terminal : le composant de Windows Terminal colle lui-même le texte du presse-papiers et ne
    // transmet jamais la touche (une image ou des fichiers copiés ne donnaient rien). La touche est donc vue ici,
    // avant lui : image ou fichiers → leur chemin collé dans la saisie de la session ; texte → collé tel quel.
    const int WM_KEYDOWN = 0x0100, VK_V = 0x56, VK_C = 0x43;
    static readonly bool AssumeCtrl = Environment.GetEnvironmentVariable("CSM_TEST_ASSUME_CTRL") == "1";
    // test : touches de modification considérées enfoncées (codes virtuels, ex. « 17,18 » = Ctrl+Alt) pour une touche envoyée par PostMessage
    static readonly HashSet<int> TestMods = [.. (Environment.GetEnvironmentVariable("CSM_TEST_MODS") ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries).Select(x => int.TryParse(x, out var v) ? v : 0)];
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern short GetKeyState(int key);
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool TranslateMessage(ref System.Windows.Interop.MSG m);
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern IntPtr DispatchMessage(ref System.Windows.Interop.MSG m);
    // clic simple (sans glisser) dans un terminal : adresse web sous le pointeur ouverte dans le navigateur (TermBox.UrlAt)
    int downX = -1, downY = -1;
    void OnTerminalClick(ref System.Windows.Interop.MSG msg)
    {
        int x = (short)((long)msg.lParam & 0xFFFF), y = (short)(((long)msg.lParam >> 16) & 0xFFFF);
        if (msg.message == 0x0201) { downX = x; downY = y; return; }
        if (Math.Abs(x - downX) > 3 || Math.Abs(y - downY) > 3) return; // sélection à la souris : pas un clic
        var hwnd = msg.hwnd;
        var hit = terms.FirstOrDefault(kv => kv.Value.Box.Owns(hwnd));
        if (hit.Key == null) return;
        var (box, conn) = (hit.Value.Box, hit.Value.Conn);
        // après le traitement du clic par le terminal
        Dispatcher.BeginInvoke(() =>
        {
            if (box.UrlAt(hwnd, x, y, conn.Rows, conn.Columns) is { } url)
                if (Environment.GetEnvironmentVariable("CSM_TEST_URL_LOG") is { Length: > 0 } log) System.IO.File.AppendAllText(log, url + "\n"); // test : rien n'est ouvert
                else try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(url) { UseShellExecute = true }); } catch { }
        }, System.Windows.Threading.DispatcherPriority.Background);
    }

    void OnThreadKey(ref System.Windows.Interop.MSG msg, ref bool handled)
    {
        if (msg.message is 0x0100 or 0x0201 or 0x020A) lastInput = DateTime.Now; // touche, clic, molette : activité (reverrouillage)
        if (!handled && (msg.message == 0x0201 || msg.message == 0x0202)) { OnTerminalClick(ref msg); return; }
        // fichiers déposés sur un terminal : chemins collés dans la saisie de sa session (comme l'app web)
        if (!handled && msg.message == 0x0233)
        {
            var dh = msg.hwnd; var hitD = terms.FirstOrDefault(kv => kv.Value.Box.Owns(dh));
            var files = TermBox.DroppedFiles(msg.wParam);
            if (hitD.Key != null && files.Count > 0) { handled = true; _ = server.Input(hitD.Key, SessionConnection.PastePaths(files)); Attached(hitD.Key, files); }
            return;
        }
        // clic droit dans un terminal : menu de l'app (le composant collait ou copiait tout seul)
        if (!handled && (msg.message == 0x0204 || msg.message == 0x0205))
        {
            var rh = msg.hwnd; var hitR = terms.FirstOrDefault(kv => kv.Value.Box.Owns(rh));
            if (hitR.Key != null) { handled = true; if (msg.message == 0x0205) { var rid = hitR.Key; Dispatcher.BeginInvoke(() => TerminalMenu(rid)); } return; }
        }
        // raccourcis de l'app quand le terminal a le focus (WM_SYSKEYDOWN : avec Alt)
        var target = msg.hwnd; // (ref msg : pas utilisable dans une lambda)
        if (!handled && (msg.message == WM_KEYDOWN || msg.message == 0x0104) && terms.Values.Any(t => t.Box.Owns(target)))
        {
            bool D(int vk) => GetKeyState(vk) < 0 || TestMods.Contains(vk);
            var mods = (D(0x11) ? ModifierKeys.Control : 0) | (D(0x12) ? ModifierKeys.Alt : 0) | (D(0x10) ? ModifierKeys.Shift : 0);
            var k = KeyInterop.KeyFromVirtualKey((int)msg.wParam);
            // AltGr (Alt droit) = Ctrl+Alt sous Windows : ses caractères (@ # € [ ] …) ne sont pas des raccourcis
            var app = (mods == (ModifierKeys.Control | ModifierKeys.Alt) && !D(0xA5)) || (mods == ModifierKeys.Control && k is Key.K or Key.OemComma or Key.OemPlus or Key.Add or Key.OemMinus or Key.Subtract or Key.D0 or Key.NumPad0) || (mods == (ModifierKeys.Control | ModifierKeys.Shift) && (k == Key.F || k is >= Key.D1 and <= Key.D9));
            if (app && k is not (Key.LeftCtrl or Key.RightCtrl or Key.LeftAlt or Key.RightAlt or Key.LeftShift or Key.RightShift))
            {
                handled = true;
                Dispatcher.BeginInvoke(async () => await Shortcut(k, mods));
                return;
            }
            // Ctrl+Entrée = « Envoyer maintenant » de Claude Code (chat:sendNow) : le terminal le transmettrait comme une
            // simple Entrée ; on envoie l'autre raccourci de la même action, Ctrl+X Ctrl+S (comme l'app web)
            if (msg.message == WM_KEYDOWN && (int)msg.wParam == 0x0D && mods == ModifierKeys.Control)
            {
                var sid = terms.FirstOrDefault(kv => kv.Value.Box.Owns(target)).Key;
                if (sid != null) { handled = true; _ = server.Input(sid, "\x18\x13"); return; }
            }
            // flèches et Tab : WPF s'en sert pour déplacer le focus entre ses contrôles (le curseur sortait du terminal
            // vers les boutons de la barre latérale). Remises directement à la fenêtre du terminal, sans passer par WPF :
            // le texte, l'historique et Maj+Tab (mode de Claude) marchent comme dans un vrai terminal.
            if (msg.message == WM_KEYDOWN && (int)msg.wParam is 0x09 or 0x25 or 0x26 or 0x27 or 0x28 && (mods & (ModifierKeys.Control | ModifierKeys.Alt)) == 0)
            {
                var m = msg;
                TranslateMessage(ref m); DispatchMessage(ref m);
                handled = true;
                return;
            }
        }
        if (handled || msg.message != WM_KEYDOWN || ((int)msg.wParam != VK_V && (int)msg.wParam != VK_C)) return;
        bool Down(int vk) => GetKeyState(vk) < 0 || (vk == 0x11 && AssumeCtrl); // AssumeCtrl : test (touche envoyée par PostMessage)
        if (!Down(0x11) || Down(0x12)) return; // Ctrl sans Alt (Ctrl+Maj+V / Ctrl+Maj+C acceptés aussi)
        var hwnd = msg.hwnd;
        var id = terms.FirstOrDefault(kv => kv.Value.Box.Owns(hwnd)).Key;
        if (id == null) return;
        // Ctrl+C : avec une sélection, copiée (comme l'app web) ; sans sélection, transmis à Claude (interrompre)
        if ((int)msg.wParam == VK_C)
        {
            var sel = terms[id].Box.Selected();
            if (sel.Length == 0) return;
            // remis en forme comme l'app web (public/copytext.js) : lignes recollées, retrait et espaces de fin retirés
            try { Clipboard.SetText(CopyText.Tidy(sel, terms[id].Conn.Columns).Replace("\n", "\r\n")); handled = true; } catch { /* presse-papiers occupé : touche transmise */ }
            return;
        }
        // texte compris : le terminal avale Ctrl+V sans rien coller (ni texte, ni image)
        if (SessionConnection.FilesOrImage(true) is not { } paths) return; // presse-papiers vide : rien à faire
        handled = true;
        _ = server.Input(id, paths);
        Attached(id, SessionConnection.LastFiles);
    }
    TerminalControl TermFor(string id)
    {
        if (terms.TryGetValue(id, out var t)) return t.Term;
        var conn = new SessionConnection(server, id);
        if (early.Remove(id, out var buf)) foreach (var d in buf) conn.Feed(d);
        var term = new TerminalControl { AutoResize = true, Focusable = true };
        term.Loaded += (_, _) => StyleTerm(term);
        term.Connection = conn;
        terms[id] = (term, conn, new TermBox(term));
        conn.EnterPressed += () => Dispatcher.BeginInvoke(() => { if (terms.TryGetValue(id, out var x)) x.Box.AttachmentsSent(); });
        return term;
    }
    // terminal avec ses boutons « Tout en haut » / « Tout en bas » (TermBox) : ce qui est posé dans un panneau
    TermBox BoxFor(string id) { TermFor(id); return terms[id].Box; }

    readonly Border[] paneBoxes = new Border[4];
    readonly ContentControl[] paneHosts = new ContentControl[4];
    readonly TextBlock[] paneTitles = new TextBlock[4], paneStates = new TextBlock[4];
    readonly Ellipse[] paneDots = new Ellipse[4];
    readonly CheckBox[] paneChecks = new CheckBox[4];
    readonly Border[] paneHeads = new Border[4], paneNums = new Border[4];
    readonly TextBlock[] paneBranches = new TextBlock[4];
    readonly StackPanel[] panePerms = new StackPanel[4];
    void OnPaneHintX(object sender, RoutedEventArgs e) { UiState.Set("paneHintOff", true); PaneHint.Visibility = Visibility.Collapsed; }

    void BuildPanes()
    {
        for (var i = 0; i < 4; i++)
        {
            var idx = i;
            var host = new ContentControl();
            var check = new CheckBox { ToolTip = "Inclure dans l'envoi groupé", Margin = new Thickness(0, 0, 8, 0), VerticalAlignment = VerticalAlignment.Center };
            check.Click += (_, _) => { if (panes[idx] is { } id) { if (check.IsChecked == true) excluded.Remove(id); else excluded.Add(id); RenderSplit(); } };
            var dot = new Ellipse { Width = 8, Height = 8, Margin = new Thickness(0, 0, 8, 0), VerticalAlignment = VerticalAlignment.Center };
            var title = new TextBlock { FontWeight = FontWeights.SemiBold, VerticalAlignment = VerticalAlignment.Center };
            var state = new TextBlock { FontSize = 12, Margin = new Thickness(8, 0, 0, 0), VerticalAlignment = VerticalAlignment.Center };
            // numéro de la session dans la liste (Ctrl+Alt+n), branche du worktree, Oui / Toujours / Non (comme .phead)
            var num = new Border { CornerRadius = new CornerRadius(4), Padding = new Thickness(4, 0, 4, 0), MinWidth = 16, Height = 16, Margin = new Thickness(0, 0, 8, 0), VerticalAlignment = VerticalAlignment.Center, Child = new TextBlock { FontSize = 10.5, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center } };
            num.SetResourceReference(Border.BackgroundProperty, "Panel2"); ((TextBlock)num.Child).SetResourceReference(TextBlock.ForegroundProperty, "Dim"); ((TextBlock)num.Child).SetResourceReference(TextBlock.FontFamilyProperty, "MonoFont");
            var branch = new TextBlock { FontSize = 12, Margin = new Thickness(8, 0, 0, 0), VerticalAlignment = VerticalAlignment.Center };
            branch.SetResourceReference(TextBlock.ForegroundProperty, "Branch"); branch.SetResourceReference(TextBlock.FontFamilyProperty, "MonoFont");
            var perm = new StackPanel { Orientation = Orientation.Horizontal, Visibility = Visibility.Collapsed, Margin = new Thickness(0, 0, 6, 0), VerticalAlignment = VerticalAlignment.Center };
            foreach (var (label, choice, style) in new[] { ("Oui", "yes", "Primary"), ("Toujours", "always", (string?)null), ("Non", "no", "Danger") })
            {
                var pb = Ui.Btn(label, (_, _) => { if (panes[idx] is { } pid && AttentionWindow.Answer(this, pid, AttentionWindow.Choice(choice))) Dispatcher.BeginInvoke(async () => { await Task.Delay(400); RenderPaneHeaders(); }); }, style);
                pb.Height = 24; pb.FontSize = 12; pb.Padding = new Thickness(9, 0, 9, 0); pb.Margin = new Thickness(4, 0, 0, 0); perm.Children.Add(pb);
            }
            var max = new Button { Content = "⤢", Width = 26, Height = 24, Padding = new Thickness(0), Style = (Style)FindResource("Ghost"), ToolTip = "Agrandir ce panneau" };
            max.Click += (_, _) => { activePane = idx; if (panes[idx] is { } id) { panes[0] = id; activePane = 0; } SetLayout(1); };
            var x = new Button { Content = "✕", Width = 26, Height = 24, Padding = new Thickness(0), Style = (Style)FindResource("Ghost"), ToolTip = "Retirer de la grille" };
            x.Click += (_, _) => { panes[idx] = null; RenderPanes(); };
            var right = new StackPanel { Orientation = Orientation.Horizontal }; right.Children.Add(perm); right.Children.Add(max); right.Children.Add(x);
            var headRow = new DockPanel(); DockPanel.SetDock(right, Dock.Right); headRow.Children.Add(right);
            var left = new StackPanel { Orientation = Orientation.Horizontal };
            foreach (var c in new UIElement[] { check, num, dot, title, branch, state }) left.Children.Add(c);
            headRow.Children.Add(left);
            state.SetResourceReference(TextBlock.ForegroundProperty, "Muted");
            var head = new Border { Height = 36, Padding = new Thickness(10, 0, 4, 0), BorderThickness = new Thickness(0, 0, 0, 1), Child = headRow };
            head.SetResourceReference(Border.BackgroundProperty, "Panel"); head.SetResourceReference(Border.BorderBrushProperty, "Line");
            var dock = new DockPanel(); DockPanel.SetDock(head, Dock.Top); dock.Children.Add(head); dock.Children.Add(host);
            var box = new Border { CornerRadius = new CornerRadius(10), BorderThickness = new Thickness(1), Margin = new Thickness(4), ClipToBounds = true, Child = dock };
            box.SetResourceReference(Border.BackgroundProperty, "Term");
            box.PreviewMouseDown += (_, _) => { if (activePane != idx) { activePane = idx; RenderPaneHeaders(); ShowHeader(); SyncListSelection(); } };
            // session glissée depuis la liste sur un panneau (en-tête ou panneau vide : le terminal est une fenêtre Win32)
            box.AllowDrop = true;
            box.DragOver += (_, e) => { if (e.Data.GetDataPresent("csm-session")) { e.Effects = DragDropEffects.Move; e.Handled = true; box.SetResourceReference(Border.BorderBrushProperty, "Accent"); } };
            box.DragLeave += (_, _) => RenderPaneHeaders();
            box.Drop += (_, e) =>
            {
                if (e.Data.GetData("csm-session") is not string sid) return;
                e.Handled = true;
                var old = Array.IndexOf(panes, sid);
                if (old >= 0 && old != idx) panes[old] = panes[idx];
                panes[idx] = sid; activePane = idx; ShowSession(sid);
            };
            paneBoxes[i] = box; paneNums[i] = num; paneBranches[i] = branch; panePerms[i] = perm; paneHosts[i] = host; paneTitles[i] = title; paneStates[i] = state; paneDots[i] = dot; paneChecks[i] = check; paneHeads[i] = head;
            Panes.Children.Add(box);
        }
        SetLayout(1);
    }

    void SetLayout(int n, bool rows2 = false)
    {
        layout = n; stacked = n == 2 && rows2;
        UiState.Set("layout", LayoutKey);
        LayoutIc.Content = LayoutIcon(LayoutKey); // icône de la vue en cours (3.99.3)
        Panes.RowDefinitions.Clear(); Panes.ColumnDefinitions.Clear();
        var cols = n == 1 || stacked ? 1 : 2; var rows = n == 4 || stacked ? 2 : 1;
        for (var c = 0; c < cols; c++) Panes.ColumnDefinitions.Add(new ColumnDefinition());
        for (var r = 0; r < rows; r++) Panes.RowDefinitions.Add(new RowDefinition());
        if (activePane >= n) activePane = 0;
        // panneaux libres : remplis avec les sessions suivantes de la liste
        foreach (var it in Sorted().Where(Matches))
        {
            var free = Array.FindIndex(panes, 0, n, p => p == null);
            if (free < 0) break;
            if (!panes.Take(n).Contains(it.Id)) panes[free] = it.Id;
        }
        RenderPanes();
    }
    string LayoutKey => layout == 1 ? "1" : layout == 4 ? "4" : stacked ? "2r" : "2c";
    // icône d'une disposition (comme l'app web) : cadre arrondi, séparation verticale, horizontale ou les deux
    static UIElement LayoutIcon(string key)
    {
        var c = new Canvas { Width = 16, Height = 16 };
        System.Windows.Shapes.Shape Add(System.Windows.Shapes.Shape s) { s.SetResourceReference(System.Windows.Shapes.Shape.StrokeProperty, "Fg"); s.StrokeThickness = 1.4; c.Children.Add(s); return s; }
        var frame = Add(new System.Windows.Shapes.Rectangle { Width = 13, Height = 13, RadiusX = 2, RadiusY = 2 }); Canvas.SetLeft(frame, 1.5); Canvas.SetTop(frame, 1.5);
        if (key is "2c" or "4") Add(new System.Windows.Shapes.Line { X1 = 8, Y1 = 1.5, X2 = 8, Y2 = 14.5 });
        if (key is "2r" or "4") Add(new System.Windows.Shapes.Line { X1 = 1.5, Y1 = 8, X2 = 14.5, Y2 = 8 });
        return c;
    }
    // disposition (3.99.3) : le bouton ouvre ses 4 choix sous lui, aligné à droite ; le choix en cours surligné
    void OnLayoutMenu(object sender, RoutedEventArgs e)
    {
        var m = new ContextMenu { PlacementTarget = BtnLayout, Placement = System.Windows.Controls.Primitives.PlacementMode.Bottom, MinWidth = 230 };
        foreach (var (key, label) in new[] { ("1", "Une session"), ("2c", "Deux côte à côte"), ("2r", "Deux l’une sous l’autre"), ("4", "Quatre (2×2)") })
        {
            var on = key == LayoutKey;
            var mi = new MenuItem { Header = label, Icon = LayoutIcon(key), FontWeight = on ? FontWeights.SemiBold : FontWeights.Normal, Padding = new Thickness(6, 6, 6, 6) };
            if (on) mi.SetResourceReference(BackgroundProperty, "Sel");
            System.Windows.Automation.AutomationProperties.SetName(mi, label + (on ? " (en cours)" : ""));
            mi.Click += (_, _) => SetLayout(key == "1" ? 1 : key == "4" ? 4 : 2, key == "2r");
            m.Items.Add(mi);
        }
        m.Loaded += (_, _) => m.HorizontalOffset = BtnLayout.ActualWidth - m.ActualWidth;
        m.IsOpen = true;
    }

    void RenderPanes()
    {
        Dispatcher.BeginInvoke(() => Subscribe()); // terminaux affichés : abonnés
        UiState.Set("panes", new JsonArray(panes.Select(x => (JsonNode?)x).ToArray())); UiState.Set("activePane", activePane);
        for (var i = 0; i < 4; i++)
        {
            var on = i < layout;
            paneBoxes[i].Visibility = on ? Visibility.Visible : Visibility.Collapsed;
            Grid.SetColumn(paneBoxes[i], layout == 1 || stacked ? 0 : i % 2);
            Grid.SetRow(paneBoxes[i], layout == 4 ? i / 2 : stacked ? i : 0);
            paneHeads[i].Visibility = layout == 1 ? Visibility.Collapsed : Visibility.Visible;
            var id = on ? panes[i] : null;
            if (paneHosts[i].Content is TermBox old && (id == null || !terms.TryGetValue(id, out var t) || t.Box != old)) paneHosts[i].Content = null;
        }
        // un terminal n'a qu'un parent : d'abord tout détacher, puis rattacher. Session verrouillée : écran de
        // verrouillage ; session d'une extension en mode « Affichage » : sa vue, dessinée en natif
        for (var i = 0; i < layout; i++)
        {
            if (panes[i] is not { } id) { paneHosts[i].Content = null; continue; }
            var it = items.FirstOrDefault(x => x.Id == id);
            if (it?.Locked == true && !unlocked.Contains(id)) { if (paneHosts[i].Content is not LockView lv || lv.Id != id) paneHosts[i].Content = new LockView(this, it); }
            else if (InView(id) && it?.Data["typeInfo"] is JsonObject) { if (paneHosts[i].Content is not ExtensionView ev || ev.Id != id) paneHosts[i].Content = new ExtensionView(this, it); }
            else paneHosts[i].Content = BoxFor(id);
        }
        RenderPaneHeaders();
        ShowHeader();
        SyncListSelection();
        _ = server.Shown(panes.Take(layout).OfType<string>()); // sessions affichées : jamais mises en veille, réveillées si elles dorment
        FocusActiveTerm(); // bouton de la souris encore enfoncé (glisser une session) : focus au relâchement
    }
    void RenderPaneHeaders()
    {
        PaneHint.Visibility = layout > 1 && !UiState.Bool("paneHintOff") ? Visibility.Visible : Visibility.Collapsed;
        var order = Sorted();
        for (var i = 0; i < layout; i++)
        {
            var it = panes[i] is { } id ? items.FirstOrDefault(x => x.Id == id) : null;
            paneTitles[i].Text = it?.Name ?? "(vide — glisser une session ici)";
            paneNums[i].Visibility = it != null ? Visibility.Visible : Visibility.Collapsed;
            ((TextBlock)paneNums[i].Child).Text = it != null ? (order.IndexOf(it) + 1).ToString() : "";
            paneBranches[i].Text = it?.Branch is { Length: > 0 } br ? "⎇ " + br : "";
            panePerms[i].Visibility = AttentionWindow.PaneAsk(this, it) ? Visibility.Visible : Visibility.Collapsed;
            paneStates[i].Text = it?.StatusLabel ?? "";
            paneDots[i].Fill = it?.Dot ?? Brushes.Transparent;
            paneChecks[i].IsChecked = it != null && !excluded.Contains(it.Id);
            paneChecks[i].IsEnabled = it != null;
            paneBoxes[i].SetResourceReference(Border.BorderBrushProperty, layout > 1 && i == activePane ? "Accent" : "Line");
        }
        RenderSplit();
    }
    bool syncing;
    void SyncListSelection()
    {
        syncing = true;
        try { List.SelectedItem = items.FirstOrDefault(x => x.Id == panes[activePane]); }
        finally { syncing = false; }
    }
    void OnSelect(object sender, RoutedEventArgs e)
    {
        if (syncing) return;
        if (List.SelectedItem is not SessionItem it) { if (List.SelectedItem != null) SyncListSelection(); return; }
        ShowSession(it.Id);
    }

    // Envoi groupé (2 ou 4 panneaux) : même message à toutes les sessions affichées cochées
    IEnumerable<SessionItem> SplitTargets => panes.Take(layout).OfType<string>().Where(id => !excluded.Contains(id)).Select(id => items.FirstOrDefault(x => x.Id == id)).OfType<SessionItem>();
    void RenderSplit()
    {
        SplitBar.Visibility = layout > 1 ? Visibility.Visible : Visibility.Collapsed;
        var n = SplitTargets.Count();
        SplitCount.Text = n == 1 ? "1 session" : $"{n} sessions";
    }
    void OnSplitKey(object sender, KeyEventArgs e) { if (e.Key == Key.Enter) { e.Handled = true; OnSplitSend(sender, e); } }
    async void OnSplitSend(object sender, RoutedEventArgs e)
    {
        var text = SplitText.Text.Trim();
        if (text.Length == 0) return;
        foreach (var it in SplitTargets.ToList())
        {
            if (it.Status is "working" or "attention" && SplitQueue.IsChecked == true) await Try(() => Dialogs.Enqueue(this, it, text));
            else await Try(() => server.Api(HttpMethod.Post, $"/api/sessions/{it.Id}/prompt", new { text }));
        }
        SplitText.Clear();
    }

    // icône de l'état (3.99.8, comme ST_ICONS de public/app.js) : prête ✓, travaille, attend !, démarre, arrêtée, pause, veille
    static string StateGlyph(SessionItem it) => it.Locked ? "\uE72E" : it.Sleeping ? "\uE708" : it.Paused ? "\uE769" : it.Status switch
    {
        "working" => "\uE895", "attention" => "\uE7BA", "idle" => "\uE73E", "starting" => "\uE823", "exited" => "\uE71A", _ => "\uE9CE",
    };

    void ShowHeader()
    {
        if (side != null && Current?.Id != panelFor) { panelFor = Current?.Id; RefreshPanelSoon(); }
        foreach (var (tid, tv) in terms) tv.Box.SetActive(tid == Current?.Id); // vignettes : session active seulement
        var it = Current;
        Title.Text = it?.Name ?? "Aucune session";
        BranchBadge.Visibility = it?.Branch.Length > 0 ? Visibility.Visible : Visibility.Collapsed;
        BranchText.Text = it != null ? $"⎇ {it.Branch}" : "";
        StateText.Text = it == null ? "" : StateGlyph(it);
        StateGrp.ToolTip = it == null ? null : (it.Message.Length > 0 && it.Message != it.StatusLabel ? $"{it.StatusLabel} · {it.Message}" : it.StatusLabel);
        System.Windows.Automation.AutomationProperties.SetName(StateBadge, it?.StatusLabel ?? "");
        RenderSonar(it);
        StateText.Foreground = it?.StateBrush ?? Brushes.Transparent;
        StateBadge.Background = it == null ? Brushes.Transparent : new SolidColorBrush(Color.FromArgb(0x24, ((SolidColorBrush)it.StateBrush).Color.R, ((SolidColorBrush)it.StateBrush).Color.G, ((SolidColorBrush)it.StateBrush).Color.B));
        Subtitle.Text = it == null ? "" : string.Join(" · ", new[] { SessionItem.Tilde(it.Cwd), it.Model, it.Mode }.Where(x => x.Length > 0));
        Subtitle.ToolTip = it == null ? null : it.Cwd + ((string?)it.Data["claudeSessionId"] is { Length: > 0 } csid ? $"\nsession {csid}" : "");
        Title.ToolTip = it == null ? null : $"{it.Name} — Double-clic pour renommer";
        var ti = it?.Data["typeInfo"] as JsonObject;
        TypeBadge.Visibility = ti != null ? Visibility.Visible : Visibility.Collapsed;
        if (ti != null)
        {
            TypeText.Text = (string?)ti["badge"] is { Length: > 0 } tb ? tb : (string?)ti["name"] ?? "";
            Brush tc = Ui.R("Accent");
            try { if ((string?)ti["color"] is { Length: > 0 } col) tc = (Brush)new BrushConverter().ConvertFromString(col)!; } catch { /* couleur illisible : accent */ }
            TypeText.Foreground = tc; TypeBadge.BorderBrush = tc;
        }
        var typed = (string?)it?.Data["typedBy"] ?? "";
        TypedTag.Visibility = typed.Length > 0 ? Visibility.Visible : Visibility.Collapsed;
        TypedTag.Text = typed.Length > 0 ? $"⌨ {typed}" : ""; TypedTag.ToolTip = typed.Length > 0 ? $"Dernière saisie depuis {typed}" : null;
        var qn = it?.QueueCount ?? 0;
        var qw = it?.Data["quotaWait"] is JsonValue qv && qv.TryGetValue<double>(out var qms) && qms > 0 ? DateTimeOffset.FromUnixTimeMilliseconds((long)qms).LocalDateTime.ToString("HH:mm") : "";
        QueueBadge.Visibility = qn > 0 || qw.Length > 0 ? Visibility.Visible : Visibility.Collapsed;
        QueueText.Text = (qw.Length > 0 ? $"quota — reprise à {qw}{(qn > 0 ? " · " : "")}" : "") + (qn > 0 ? $"{qn} en attente" : "");
        var has = it != null;
        foreach (var b in new[] { BtnRestart, BtnClose, BtnChanges, BtnOpen, BtnAttach, BtnMore }) b.IsEnabled = has;
        BtnPause.IsEnabled = it?.Alive == true;
        BtnDesign.Visibility = Visibility.Collapsed; // aperçu design retiré (absent de l'app web, non demandé)
        BtnView.Visibility = it?.Data["typeInfo"] is JsonObject ? Visibility.Visible : Visibility.Collapsed;
        BtnView.IsChecked = it != null && InView(it.Id);
        // icône de ce qu'on obtient au clic : terminal depuis l'affichage, affichage depuis le terminal
        BtnView.Content = BtnView.IsChecked == true ? "" : "";
        BtnView.ToolTip = BtnView.IsChecked == true ? "Afficher le terminal de la session" : "Afficher la vue de l'extension (Affichage)";
        BtnRestart.ToolTip = it?.Alive == true ? "Relancer la conversation" : "Reprendre la conversation";
        System.Windows.Automation.AutomationProperties.SetName(BtnRestart, it?.Alive == true ? "Relancer" : "Reprendre");
    }

    async Task LoadQuota()
    {
        try
        {
            var q = await server.Api(HttpMethod.Get, "/api/quota");
            void Set(ProgressBar bar, TextBlock txt, JsonNode? n)
            {
                if (n?["pct"] is JsonValue p && p.TryGetValue<double>(out var v)) { bar.Value = v; txt.Text = $"{Math.Round(v)} %"; }
                else { bar.Value = 0; txt.Text = "—"; }
                // heure de réinitialisation (comme sidestatus.js : « reset 18:40 », ou « jeu 09:00 » un autre jour)
                var reset = n?["resetAt"] is JsonValue r && r.TryGetValue<double>(out var ms) && ms > 0 ? ResetText(ms) : "";
                bar.ToolTip = txt.ToolTip = reset.Length > 0 ? $"{txt.Text} · reset {reset}" : null;
                System.Windows.Automation.AutomationProperties.SetName(bar, reset.Length > 0 ? $"{txt.Text}, reset {reset}" : txt.Text);
            }
            Set(Q5Bar, Q5Text, q?["five"]); Set(Q7Bar, Q7Text, q?["seven"]);
        }
        catch { }
    }
    async Task SyncLoop()
    {
        while (IsLoaded)
        {
            try
            {
                var s = await server.Api(HttpMethod.Get, "/api/sync");
                var on = (bool?)s?["enabled"] == true;
                var last = s?["lastOk"] is JsonValue l && l.TryGetValue<double>(out var t) && t > 0 ? DateTimeOffset.FromUnixTimeMilliseconds((long)t) : (DateTimeOffset?)null;
                var err = (string?)s?["lastError"] ?? "";
                SyncDot.Fill = !on ? SessionItem.OffB : err.Length > 0 ? SessionItem.WarnB : SessionItem.OkB;
                SyncText.Text = !on ? "Synchro désactivée" : err.Length > 0 ? "Synchro : " + err : last is { } d ? $"Synchro · {Ago(d)}" : "Synchro…";
            }
            catch { }
            await Task.Delay(TimeSpan.FromSeconds(10));
        }
    }
    static string Ago(DateTimeOffset d)
    {
        var s = (DateTimeOffset.Now - d).TotalSeconds;
        return s < 60 ? $"il y a {Math.Max(1, (int)s)} s" : s < 3600 ? $"il y a {(int)(s / 60)} min" : $"il y a {(int)(s / 3600)} h";
    }

    // ---------------------------------------------------------------- actions
    // Surveillance du serveur (3.94.1, comme l'app Electron) : toutes les 5 s. Connexion perdue : bandeau ; serveur qui
    // répond : reconnexion (sessions et terminaux reviennent) ; plus rien sur son port deux fois de suite : relancé
    // (sortie d'erreur gardée dans server-stderr.log) ; port tenu sans réponse (serveur figé) : on attend, sans tuer.
    bool connected, restarted;
    async Task WatchServer()
    {
        var dead = 0;
        while (!quitting)
        {
            await Task.Delay(5000);
            if (connected && server.IsConnected) { dead = 0; ServerDown.Visibility = Visibility.Collapsed; continue; }
            ServerDown.Visibility = Visibility.Visible;
            try
            {
                if (await server.IsUp())
                {
                    // serveur relancé : terminaux refaits à partir de son rejeu (sinon l'ancien contenu resterait figé)
                    if (restarted) { terms.Clear(); early.Clear(); restarted = false; }
                    await server.ConnectAsync();
                    Subscribe(true); // nouvelle connexion : abonnements à refaire
                    connected = true; dead = 0; ServerDown.Visibility = Visibility.Collapsed; StatusText.Text = "";
                    RenderPanes();
                    _ = Collab.Refresh(this); await LoadQuota();
                    continue;
                }
                if (await server.PortTaken()) { dead = 0; continue; } // figé : on attend
                if (++dead < 2) continue;
                dead = 0;
                server.Log("[serveur] arrêté sans prévenir (plus rien sur le port) : relance automatique");
                await server.EnsureRunningAsync();
                restarted = true;
            }
            catch (Exception e) { StatusText.Text = "Serveur : " + e.Message; }
        }
    }

    internal async Task Try(Func<Task> f)
    {
        try { await f(); } catch (Exception e) { StatusText.Text = e.Message; }
    }
    // collaboration (Collab.cs) : notification, nom d'une session, 🤝 redessiné quand les partages changent
    internal void Toast(string text) => tray.Toast("Claude Sessions", text);
    internal string SessionName(string id) => items.FirstOrDefault(i => i.Id == id)?.Name ?? id;
    internal void RefreshBadges() { foreach (var i in items) i.Update(i.Data); }
    Task Post(string id, string action, object? body = null) => Try(() => server.Api(HttpMethod.Post, $"/api/sessions/{id}/{action}", body));
    Task Meta(string id, object body) => Post(id, "meta", body);

    async void OnNew(object sender, RoutedEventArgs e) => await NewSession();
    internal async Task NewSession(string? group = null, JsonObject? template = null)
    {
        var dlg = new NewSessionWindow(this, group ?? Current?.Group, template);
        if (dlg.ShowDialog() != true || dlg.Result == null) return;
        if (dlg.Result is JsonObject o) { Upsert(o); ShowSession((string?)o["id"] ?? ""); }
    }
    async void OnNewGroup(object sender, RoutedEventArgs e) => await NewGroup();
    void OnGroupHeadDown(object sender, MouseButtonEventArgs e) { if (sender is FrameworkElement { DataContext: GroupRow g }) OnGroupClick(g, e); }
    void OnGroupAct(object sender, RoutedEventArgs e) { if (sender is FrameworkElement { DataContext: GroupRow g, Tag: string act }) { e.Handled = true; OnGroupAction(g, act); } }
    async void OnRestart(object sender, RoutedEventArgs e) { if (Current is { } it) await Post(it.Id, "restart"); }
    async void OnPause(object sender, RoutedEventArgs e) { if (Current is { } it) await Pause(it); }
    async void OnClose(object sender, RoutedEventArgs e) { if (Current is { } it) await CloseSession(it); }

    async Task Pause(SessionItem it)
    {
        StatusText.Text = "Mise en pause… (mémoire et synchro)";
        await Try(async () =>
        {
            var r = await server.Api(HttpMethod.Post, $"/api/sessions/{it.Id}/pause");
            var parts = new[] { (bool?)r?["memory"] switch { true => "mémoire à jour", false => "mémoire non enregistrée", _ => "" }, (bool?)r?["synced"] switch { true => "synchronisée", false => "synchro en échec (voir Réglages › Synchronisation)", _ => "" } }.Where(x => x.Length > 0);
            StatusText.Text = "En pause" + (parts.Any() ? " — " + string.Join(", ", parts) : "");
        });
    }
    // Fermer : retirée ici et sur les autres machines synchronisées ; la conversation reste dans l'Historique.
    // Session dans un worktree : garder, fusionner ou supprimer le worktree.
    internal async Task CloseSession(SessionItem it)
    {
        if (it.Worktree is { } wt)
        {
            var choice = Dialogs.CloseWorktree(this, it.Name, (string?)wt["path"] ?? "", it.Branch, (string?)wt["base"] ?? "");
            if (choice == null) return;
            await Try(async () =>
            {
                if (choice == "keep") await server.Api(HttpMethod.Delete, $"/api/sessions/{it.Id}?here=1");
                else if (choice == "merge")
                {
                    await server.Api(HttpMethod.Post, $"/api/sessions/{it.Id}/worktree/merge");
                    await server.Api(HttpMethod.Post, $"/api/sessions/{it.Id}/worktree/remove", new { deleteBranch = true });
                    StatusText.Text = $"Fusionné dans {(string?)wt["base"]}";
                }
                else if (choice == "remove")
                {
                    if (MessageBox.Show(this, $"Supprimer définitivement le worktree et la branche {it.Branch} ?", "Fermer", MessageBoxButton.YesNo, MessageBoxImage.Warning) != MessageBoxResult.Yes) return;
                    await server.Api(HttpMethod.Post, $"/api/sessions/{it.Id}/worktree/remove", new { deleteBranch = true, force = true });
                }
            });
            return;
        }
        StatusText.Text = "Fermeture… (mémoire et synchro)";
        await Try(async () =>
        {
            var r = await server.Api(HttpMethod.Delete, $"/api/sessions/{it.Id}?here=1");
            StatusText.Text = (bool?)r?["kept"] == true ? "Fermée — retirée aussi de tes autres machines" : "Fermée";
        });
    }
    internal async Task Rename(SessionItem it)
    {
        var n = Dialogs.Rename(this, it.Name);
        if (n != null) await Post(it.Id, "rename", new { name = n });
    }

    void OnOpenIn(object sender, RoutedEventArgs e)
    {
        if (Current is not { } it) return;
        var m = new ContextMenu { PlacementTarget = BtnOpen, Placement = PlacementMode.Bottom };
        void Add(string h, string target) { var mi = new MenuItem { Header = h }; mi.Click += async (_, _) => await Post(it.Id, "open", new { target }); m.Items.Add(mi); }
        Add("Dossier (Explorateur)", "folder"); Add("Terminal", "terminal"); Add("Éditeur", "editor");
        m.IsOpen = true;
    }
    async void OnAttach(object sender, RoutedEventArgs e) { if (Current is { } it) await AttachTo(it); }
    async Task AttachTo(SessionItem it)
    {
        var d = new Microsoft.Win32.OpenFileDialog { Title = "Joindre un fichier", Multiselect = true };
        if (d.ShowDialog(this) != true) return;
        // chemin(s) tapé(s) dans la saisie de Claude, entre guillemets : il lit le fichier lui-même
        await server.Input(it.Id, SessionConnection.PastePaths(d.FileNames));
        Attached(it.Id, d.FileNames);
        (paneHosts[activePane].Content as TermBox)?.Term.Focus();
    }
    void OnMore(object sender, RoutedEventArgs e)
    {
        if (Current is null) return;
        var m = BuildMenu(Current);
        m.PlacementTarget = BtnMore; m.Placement = PlacementMode.Bottom; m.IsOpen = true;
    }

    // Menu de la session (clic droit dans la liste, ⋯) : mêmes entrées que l'interface web
    // pièces jointes ajoutées : vignettes au-dessus du terminal et message court (comme attachFiles de l'app web)
    void Attached(string id, IReadOnlyCollection<string> files)
    {
        if (files.Count == 0) return;
        if (terms.TryGetValue(id, out var t)) { t.Box.AddAttachments(files); t.Box.SetActive(Current?.Id == id); }
        ShowToast(files.Count > 1 ? $"{files.Count} fichiers ajoutés" : "Ajouté — il sera envoyé avec ton message");
    }
    // message court dans l'app (comme le toast de l'app web) : fenêtre surgissante en bas au centre, au-dessus du
    // terminal (un élément WPF ordinaire passerait sous la fenêtre Win32 du terminal) ; 2,5 s, 5 s pour une erreur
    System.Windows.Controls.Primitives.Popup? toast;
    System.Windows.Threading.DispatcherTimer? toastTimer;
    internal void ShowToast(string text, bool error = false)
    {
        if (toast == null)
        {
            toast = new System.Windows.Controls.Primitives.Popup { AllowsTransparency = true, Placement = System.Windows.Controls.Primitives.PlacementMode.Relative, PlacementTarget = this, StaysOpen = true, IsHitTestVisible = false };
            toastTimer = new System.Windows.Threading.DispatcherTimer(); toastTimer.Tick += (_, _) => { toastTimer.Stop(); toast.IsOpen = false; };
        }
        var tb = new TextBlock { Text = text, TextWrapping = TextWrapping.Wrap, MaxWidth = 520, Foreground = Brushes.White };
        var b = new Border { Child = tb, CornerRadius = new CornerRadius(8), Padding = new Thickness(14, 9, 14, 9), Background = error ? new SolidColorBrush(Color.FromRgb(0xB4, 0x46, 0x2E)) : new SolidColorBrush(Color.FromArgb(0xEE, 0x22, 0x22, 0x22)) };
        toast.Child = b; b.Measure(new Size(600, 200));
        toast.HorizontalOffset = (ActualWidth - b.DesiredSize.Width) / 2; toast.VerticalOffset = ActualHeight - b.DesiredSize.Height - 70;
        toast.IsOpen = false; toast.IsOpen = true;
        toastTimer!.Interval = TimeSpan.FromMilliseconds(error ? 5000 : 2500); toastTimer.Stop(); toastTimer.Start();
    }
    // ---- panneau latéral (SidePanel.cs)
    SidePanel side = null!;
    string? panelFor;
    internal void ShowPanel(SessionItem it, string tab) { if (Current?.Id != it.Id) ShowSession(it.Id); side.SetOpen(true, tab); }
    System.Windows.Threading.DispatcherTimer? panelTimer;
    void RefreshPanelSoon()
    {
        panelTimer ??= new System.Windows.Threading.DispatcherTimer(TimeSpan.FromMilliseconds(150), System.Windows.Threading.DispatcherPriority.Background, (_, _) => { panelTimer!.Stop(); side.Refresh(); }, Dispatcher);
        panelTimer.Stop(); panelTimer.Start();
    }
    // pastille du nombre de fichiers modifiés sur l'icône Modifications (comme #btnChanges[data-n])
    internal void SetChangesBadge(int? n)
    {
        var g = new Grid { Width = 28, Height = 24 };
        g.Children.Add(new TextBlock { Text = "", FontFamily = PaletteWindow.Icons, FontSize = 14, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center });
        if (n > 0)
        {
            var b = new Border { CornerRadius = new CornerRadius(6), Padding = new Thickness(3, 0, 3, 0), MinWidth = 12, HorizontalAlignment = HorizontalAlignment.Right, VerticalAlignment = VerticalAlignment.Top, Child = new TextBlock { Text = n > 99 ? "99+" : n.ToString(), FontSize = 9, FontWeight = FontWeights.Bold, Foreground = Brushes.White, HorizontalAlignment = HorizontalAlignment.Center } };
            b.SetResourceReference(Border.BackgroundProperty, "Accent"); g.Children.Add(b);
        }
        BtnChanges.Content = g;
        BtnChanges.ToolTip = (n == null ? "Modifications" : n == 0 ? "Aucune modification" : $"{n} modification{(n > 1 ? "s" : "")}") + " (Ctrl+Alt+G)";
    }
    // export de la conversation (comme F.exportConversation) : Markdown enregistré, copié, ou imprimé / PDF
    async Task ExportConversation(SessionItem it)
    {
        var cid = (string?)it.Data["claudeSessionId"] ?? it.Id;
        JsonNode? r;
        try { r = await server.Api(HttpMethod.Get, $"/api/history/{cid}/export"); } catch (Exception e) { ShowToast(e.Message, true); return; }
        var md = (string?)r?["markdown"] ?? ""; var title = (string?)r?["title"] ?? "conversation";
        var name = System.Text.RegularExpressions.Regex.Replace(it.Name.Length > 0 ? it.Name : title, @"[^\w\- ]+", "").Trim(); if (name.Length > 60) name = name[..60]; if (name.Length == 0) name = "conversation";
        var m = new ContextMenu { Placement = PlacementMode.MousePoint };
        void Add(string h, Action a) { var mi = new MenuItem { Header = h }; mi.Click += (_, _) => a(); m.Items.Add(mi); }
        Add("Enregistrer en Markdown (.md)", () =>
        {
            var d = new Microsoft.Win32.SaveFileDialog { FileName = name + ".md", Filter = "Markdown|*.md" };
            if (d.ShowDialog(this) != true) return;
            try { System.IO.File.WriteAllText(d.FileName, md); ShowToast("Enregistré"); } catch { ShowToast("Échec de l’enregistrement", true); }
        });
        Add("Copier le Markdown", () => { try { Clipboard.SetText(md); ShowToast("Copié"); } catch { } });
        Add("Imprimer / PDF…", () => PrintMarkdown(title, md, name));
        m.IsOpen = true;
    }
    // rendu Markdown minimal (titres, code, listes, gras) imprimé par le navigateur (comme printMarkdown)
    static void PrintMarkdown(string title, string md, string name)
    {
        var h = System.Net.WebUtility.HtmlEncode(md);
        h = System.Text.RegularExpressions.Regex.Replace(h, "```[\\w-]*\\n([\\s\\S]*?)```", "<pre>$1</pre>");
        h = System.Text.RegularExpressions.Regex.Replace(h, "^### (.*)$", "<h3>$1</h3>", System.Text.RegularExpressions.RegexOptions.Multiline);
        h = System.Text.RegularExpressions.Regex.Replace(h, "^## (.*)$", "<h2>$1</h2>", System.Text.RegularExpressions.RegexOptions.Multiline);
        h = System.Text.RegularExpressions.Regex.Replace(h, "^# (.*)$", "<h1>$1</h1>", System.Text.RegularExpressions.RegexOptions.Multiline);
        h = System.Text.RegularExpressions.Regex.Replace(h, "^&gt; (.*)$", "<blockquote>$1</blockquote>", System.Text.RegularExpressions.RegexOptions.Multiline);
        h = System.Text.RegularExpressions.Regex.Replace(h, "^- (.*)$", "<li>$1</li>", System.Text.RegularExpressions.RegexOptions.Multiline);
        h = System.Text.RegularExpressions.Regex.Replace(h, "\\*\\*(.+?)\\*\\*", "<b>$1</b>");
        h = System.Text.RegularExpressions.Regex.Replace(h, "`([^`]+)`", "<code>$1</code>");
        h = System.Text.RegularExpressions.Regex.Replace(h, "\\n{2,}", "<br><br>");
        var html = $"<!doctype html><meta charset=\"utf-8\"><title>{System.Net.WebUtility.HtmlEncode(title)}</title><style>body{{font:13px/1.55 -apple-system,Segoe UI,sans-serif;max-width:780px;margin:24px auto;color:#111}}h1{{font-size:22px}}h2{{font-size:15px;margin-top:22px;border-bottom:1px solid #ddd}}pre,code{{font-family:Consolas,Menlo,monospace;font-size:12px}}pre{{background:#f5f5f5;padding:8px;white-space:pre-wrap}}blockquote{{color:#666;margin:0}}li{{margin-left:18px}}</style><body onload=\"print()\">{h}</body>";
        var f = System.IO.Path.Combine(System.IO.Path.GetTempPath(), $"{name}.html");
        System.IO.File.WriteAllText(f, html);
        System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(f) { UseShellExecute = true });
    }
    // menu du clic droit d'un terminal (comme public/app.js terminalItems), puis le menu de la session
    void TerminalMenu(string id)
    {
        if (!terms.TryGetValue(id, out var t)) return;
        var sel = t.Box.Selected();
        var m = new ContextMenu { Placement = PlacementMode.MousePoint };
        void Add(string h, Action a, bool enabled = true, string? kbd = null) { var mi = new MenuItem { Header = h, IsEnabled = enabled, InputGestureText = kbd ?? "" }; mi.Click += (_, _) => a(); m.Items.Add(mi); }
        Add("Copier", () => { try { Clipboard.SetText(CopyText.Tidy(sel, t.Conn.Columns).Replace("\n", "\r\n")); } catch { } t.Term.Focus(); }, sel.Length > 0, "Ctrl+C");
        Add("Copier tel quel", () => { try { Clipboard.SetText(sel); } catch { } t.Term.Focus(); }, sel.Length > 0);
        Add("Coller", () => { if (SessionConnection.FilesOrImage(true) is { } x) { _ = server.Input(id, x); Attached(id, SessionConnection.LastFiles); } t.Term.Focus(); }, true, "Ctrl+V");
        Add("Joindre un fichier…", () => { if (items.FirstOrDefault(i => i.Id == id) is { } it) _ = AttachTo(it); });
        Add("Tout sélectionner", () => t.Box.SelectVisible());
        Add("Effacer l’écran", () => { t.Conn.Feed("\x1b[2J\x1b[3J\x1b[H"); t.Term.Focus(); });
        m.Items.Add(new Separator());
        Add("Zoom avant", () => Zoom('+'), true, "Ctrl+=");
        Add("Zoom arrière", () => Zoom('-'), true, "Ctrl+-");
        Add("Taille normale", () => Zoom('0'), true, "Ctrl+0");
        if (items.FirstOrDefault(i => i.Id == id) is { } s)
        {
            m.Items.Add(new Separator());
            var sm = BuildMenu(s);
            foreach (var x in sm.Items.Cast<object>().ToList()) { sm.Items.Remove(x); m.Items.Add(x); }
        }
        m.IsOpen = true;
    }
    ContextMenu BuildMenu(SessionItem it)
    {
        var menu = new ContextMenu();
        MenuItem Item(string h, Func<Task> a, bool enabled = true, string? kbd = null) { var m = new MenuItem { Header = h, IsEnabled = enabled, InputGestureText = kbd ?? "" }; m.Click += async (_, _) => await a(); return m; }
        menu.Items.Add(Item("Renommer…", () => Rename(it), kbd: "Ctrl+Alt+R"));
        menu.Items.Add(Item(it.Alive ? "Relancer" : "Reprendre", () => Post(it.Id, "restart")));
        menu.Items.Add(Item("Arrêter", () => Post(it.Id, "kill"), it.Alive));
        var open = new MenuItem { Header = "Ouvrir dans…" };
        foreach (var (h, t) in new[] { ("Dossier", "folder"), ("Terminal", "terminal"), ("Éditeur", "editor") }) open.Items.Add(Item(h, () => Post(it.Id, "open", new { target = t })));
        menu.Items.Add(open);
        menu.Items.Add(Item("Copier le chemin", () => { Clipboard.SetText(it.Cwd); return Task.CompletedTask; }));
        if ((string?)it.Data["claudeSessionId"] is { Length: > 0 } cid) menu.Items.Add(Item("Copier l’identifiant de session", () => { Clipboard.SetText(cid); return Task.CompletedTask; }));
        menu.Items.Add(new Separator());
        foreach (var c in Collab.MenuItems(this, it)) menu.Items.Add(c); // collaboration (Collab.cs)
        menu.Items.Add(new Separator());
        menu.Items.Add(Item("File d'attente…", () => { Dialogs.Queue(this, it); return Task.CompletedTask; }, kbd: "Ctrl+Alt+Q"));
        menu.Items.Add(Item("Insérer un prompt…", () => { new PromptsWindow(this, it).ShowDialog(); return Task.CompletedTask; }));
        menu.Items.Add(Item("Envoyer à plusieurs sessions…", () => { new BroadcastWindow(this).ShowDialog(); return Task.CompletedTask; }, kbd: "Ctrl+Alt+B"));
        // panneau latéral et export (comme moreItems de l'app web)
        menu.Items.Add(new Separator());
        menu.Items.Add(Item("Modifications", () => { ShowPanel(it, "changes"); return Task.CompletedTask; }, kbd: "Ctrl+Alt+G"));
        menu.Items.Add(Item("Chronologie", () => { ShowPanel(it, "timeline"); return Task.CompletedTask; }));
        menu.Items.Add(Item("Consommation", () => { ShowPanel(it, "usage"); return Task.CompletedTask; }));
        menu.Items.Add(Item("Mes prompts", () => { ShowPanel(it, "prompts"); return Task.CompletedTask; }, kbd: "Ctrl+Alt+P"));
        menu.Items.Add(Item("Skills disponibles", () => { new SkillsWindow(this).ShowDialog(); return Task.CompletedTask; }, kbd: "Ctrl+Alt+K"));
        menu.Items.Add(Item("Mémoire de la session", () => { ShowPanel(it, "memory"); return Task.CompletedTask; }));
        menu.Items.Add(Item("Exporter la conversation…", () => ExportConversation(it), !string.IsNullOrEmpty((string?)it.Data["claudeSessionId"])));
        menu.Items.Add(Item("Enregistrer comme modèle…", () => Dialogs.SaveTemplate(this, it)));
        var moveTo = new MenuItem { Header = "Déplacer vers le groupe" }; AddMoveItems(moveTo, it); menu.Items.Add(moveTo); // sous-menu des groupes (comme moveItems)
        menu.Items.Add(Item(it.Pinned ? "Désépingler" : "Épingler en haut", () => Meta(it.Id, new { pinned = !it.Pinned })));
        foreach (var (label, run, kbd) in LockItems(it)) menu.Items.Add(Item(label, run, kbd: kbd));
        menu.Items.Add(Item(it.Muted ? "Réactiver les alertes" : "Couper les alertes de cette session", () => Meta(it.Id, new { alerts = new { mute = !it.Muted } })));
        menu.Items.Add(Item(it.Remote ? "Désactiver l’accès depuis l’app Claude" : "Accès depuis l’app Claude (téléphone)", () => Post(it.Id, "remote", new { on = !it.Remote })));
        menu.Items.Add(new Separator());
        menu.Items.Add(Item("Mettre en pause", () => Pause(it), it.Alive));
        menu.Items.Add(Item("Mettre en veille", () => Post(it.Id, "sleep"), it.Alive && it.Status is not ("working" or "attention")));
        menu.Items.Add(Item(it.NoSleep ? "Autoriser la mise en veille" : "Ne jamais mettre en veille", () => Meta(it.Id, new { noSleep = !it.NoSleep })));
        menu.Items.Add(Item(QuotaStopLabel(it), () => { Dialogs.QuotaStop(this, it); return Task.CompletedTask; }));
        menu.Items.Add(Item(SonarOn(it) ? "Désactiver l’analyse Sonar pour cette session" : "Activer l’analyse Sonar pour cette session", () => Meta(it.Id, new { sonar = !SonarOn(it) })));
        menu.Items.Add(new Separator());
        menu.Items.Add(Item("Fermer", () => CloseSession(it), kbd: "Ctrl+Alt+W"));
        return menu;
    }
    void OnMenu(object sender, ContextMenuEventArgs e)
    {
        var src = e.OriginalSource as DependencyObject;
        while (src != null && src is not ListBoxItem) src = VisualTreeHelper.GetParent(src);
        if (src is ListBoxItem gli && gli.DataContext is GroupRow gr) { e.Handled = true; if (!gr.Hint) OnGroupMenu(gr, gli); return; }
        if (src is not ListBoxItem li || li.DataContext is not SessionItem it) { e.Handled = true; return; }
        e.Handled = true;
        var m = BuildMenu(it);
        m.PlacementTarget = li; m.IsOpen = true;
    }

    // Écrans : chacun dans sa fenêtre (Windows/Dialogs.cs, Windows/*.cs)
    void OnPalette(object sender, RoutedEventArgs e) => new PaletteWindow(this).ShowDialog();
    void OnHistory(object sender, RoutedEventArgs e) => new HistoryWindow(this).ShowDialog();
    void OnPrompts(object sender, RoutedEventArgs e) => new PromptsWindow(this).ShowDialog();
    void OnVault(object sender, RoutedEventArgs e) => new VaultWindow(this).ShowDialog();
    void OnSettings(object sender, RoutedEventArgs e) => new SettingsWindow(this).ShowDialog();
    void OnChanges(object sender, RoutedEventArgs e) => side.Toggle("changes");

    // Raccourcis de l'interface web
    // Raccourcis (comme public/app.js : globalShortcut et Ctrl+K / Ctrl+, / Ctrl+Maj+F). Aussi quand le terminal a le
    // focus : la fenêtre Win32 du terminal ne transmet pas les touches à WPF, elles passent par OnThreadKey.
    async void OnKeys(object sender, KeyEventArgs e)
    {
        var key = e.Key == Key.System ? e.SystemKey : e.Key;
        if (OwnedWindows.OfType<Window>().Any(w => w.IsActive)) return; // une fenêtre ouverte : pas de raccourci
        if (Keyboard.FocusedElement is TextBox && Keyboard.Modifiers == (ModifierKeys.Control | ModifierKeys.Alt)) return; // AltGr dans un champ
        if (Keyboard.IsKeyDown(Key.RightAlt)) return; // AltGr : caractère, pas un raccourci
        if (await Shortcut(key, Keyboard.Modifiers)) e.Handled = true;
    }
    internal async Task<bool> Shortcut(Key key, ModifierKeys mods)
    {
        if (mods == ModifierKeys.Control && key is Key.OemPlus or Key.Add) { Zoom('+'); return true; }
        if (mods == ModifierKeys.Control && key is Key.OemMinus or Key.Subtract) { Zoom('-'); return true; }
        if (mods == ModifierKeys.Control && key is Key.D0 or Key.NumPad0) { Zoom('0'); return true; }
        if (mods == ModifierKeys.Control && key == Key.K) { OnPalette(this, new RoutedEventArgs()); return true; }
        if (mods == ModifierKeys.Control && key == Key.OemComma) { OnSettings(this, new RoutedEventArgs()); return true; }
        if (mods == (ModifierKeys.Control | ModifierKeys.Shift) && key == Key.F) { new SearchWindow(this).Show(); return true; }
        if (mods == (ModifierKeys.Control | ModifierKeys.Shift) && key is >= Key.D1 and <= Key.D9) { await SkillsWindow.RunSlot(this, key - Key.D0); return true; } // skill rangé sur Ctrl+Maj+n
        if (mods != (ModifierKeys.Control | ModifierKeys.Alt)) return false;
        var list = Sorted(); // ordre de la liste, filtre ignoré (comme sorted() de l'app web)
        var idx = Current is { } cur0 ? list.FindIndex(x => x.Id == cur0.Id) : -1;
        var digit = key >= Key.D1 && key <= Key.D9 ? key - Key.D0 : key >= Key.NumPad1 && key <= Key.NumPad9 ? key - Key.NumPad0 : 0;
        switch (key)
        {
            case Key.N: await NewSession(); return true;
            case Key.H: OnHistory(this, new RoutedEventArgs()); return true;
            case Key.R: if (Current is { } r) await Rename(r); return true;
            case Key.W: if (Current is { } c) await CloseSession(c); return true;
            case Key.Q: if (Current is { } q) Dialogs.Queue(this, q); return true;
            case Key.L: if (Current is { } l) { if (l.Locked) LockNow(l.Id); else await Dialogs.Lock(this, l); } return true;
            case Key.Down: if (list.Count > 0) ShowSession(list[(idx + 1) % list.Count].Id); return true;
            case Key.Up: if (list.Count > 0) ShowSession(list[(idx - 1 + list.Count) % list.Count].Id); return true;
            case Key.A: if (list.FirstOrDefault(x => x.Status == "attention" && x.Id != Current?.Id) is { } a) ShowSession(a.Id); return true;
            case Key.G: side.Toggle("changes"); return true;
            case Key.P: side.Toggle("prompts"); return true;
            case Key.K: new SkillsWindow(this).ShowDialog(); return true;
            case Key.E: if (Current is { } ed) await Post(ed.Id, "open", new { target = "editor" }); return true;
            case Key.I: AttentionWindow.Open(this); return true;
            case Key.U: new UsageWindow(this).ShowDialog(); return true;
            case Key.F: ToggleFocusMode(); return true; // mode focus
            case Key.B: new BroadcastWindow(this).ShowDialog(); return true;
            case Key.Left: case Key.Right:
                var n = layout; if (n < 2) return true;
                var i = activePane;
                do { i = (i + (key == Key.Right ? 1 : n - 1)) % n; } while (panes[i] == null && i != activePane);
                if (panes[i] != null) { activePane = i; RenderPaneHeaders(); ShowHeader(); SyncListSelection(); (paneHosts[i].Content as TermBox)?.Term.Focus(); }
                return true;
        }
        if (digit > 0) { if (digit <= list.Count) ShowSession(list[digit - 1].Id); return true; }
        return false;
    }}

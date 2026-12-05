using System.Collections.ObjectModel;
using System.ComponentModel;
using System.Net.Http;
using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;

namespace CsmNative;

// Titre d'un groupe dans la liste (ou ligne « Glisse une session ici » d'un groupe vide)
public sealed class GroupRow
{
    public string Key { get; init; } = "";      // chemin « Parent/Enfant », « 📌 » (épinglées) ou "" (sans groupe)
    public string Label { get; init; } = "";
    public int Depth { get; init; }
    public int Count { get; init; }
    public bool Closed { get; init; }
    public bool Hint { get; init; }             // ligne d'aide d'un groupe vide
    public bool Named => Key.Length > 0 && Key != "📌";
    public Thickness Indent => new(Depth * 14, 0, 0, 0);
    public string Caret => Closed ? "▸" : "▾";
    public Visibility ActsVisibility => Named ? Visibility.Visible : Visibility.Collapsed;
    public string CountText => Count.ToString();
    public double Opacity => Count == 0 ? 0.55 : 1;
    public override string ToString() => Hint ? Label : $"Groupe {Label}, {Count} session(s){(Closed ? ", replié" : "")}"; // lecteurs d'écran
}

// Liste des sessions comme l'app web (public/app.js : groupNames, sorted, render, groupHead, groupItems…) : épinglées,
// groupes déclarés puis portés par les sessions, sous-groupes indentés, repli mémorisé, groupes vides visibles,
// boutons + / ✎ / ✕, double-clic pour renommer, menu du groupe, glisser une session ou un groupe.
public partial class MainWindow
{
    const char GSEP = '/';
    internal readonly ObservableCollection<object> rows = [];
    readonly HashSet<string> collapsed = [];
    static string GClean(string? x) => string.Join("/", (x ?? "").Split(GSEP).Select(p => p.Trim()).Where(p => p.Length > 0)).Length is var n && n > 120 ? string.Join("/", (x ?? "").Split(GSEP).Select(p => p.Trim()).Where(p => p.Length > 0))[..120] : string.Join("/", (x ?? "").Split(GSEP).Select(p => p.Trim()).Where(p => p.Length > 0));
    static string GParent(string g) => g.Contains(GSEP) ? g[..g.LastIndexOf(GSEP)] : "";
    static string GLeaf(string g) => g[(g.LastIndexOf(GSEP) + 1)..];
    static int GDepth(string g) => g.Length > 0 && g != "📌" ? g.Split(GSEP).Length - 1 : 0;
    static bool GUnder(string x, string g) => x == g || x.StartsWith(g + GSEP, StringComparison.Ordinal);
    static string GLabel(string g) => string.Join(" › ", g.Split(GSEP));
    static string GIndent(string g) => new(' ', GDepth(g) * 3);

    List<string> DeclaredGroups() => ((string?)settings["groupList"] ?? "").Split('\n').Select(GClean).Where(x => x.Length > 0).Distinct().ToList();
    // tous les groupes, parents compris, dans l'ordre : déclarés puis portés par les sessions ; sous-groupes sous leur parent
    internal List<string> GroupNames()
    {
        var flat = DeclaredGroups().Concat(items.OrderBy(s => s.Order).Select(s => s.Group).Where(g => g.Length > 0));
        var all = new List<string>();
        foreach (var g in flat) { var p = g.Split(GSEP); for (var i = 1; i <= p.Length; i++) { var x = string.Join("/", p.Take(i)); if (!all.Contains(x)) all.Add(x); } }
        var outp = new List<string>();
        void Walk(string parent) { foreach (var x in all.Where(y => GParent(y) == parent)) { outp.Add(x); Walk(x); } }
        Walk("");
        return outp;
    }
    // ordre d'affichage : épinglées d'abord, puis par groupe (ordre des groupes), puis ordre manuel
    internal List<SessionItem> Sorted()
    {
        var groups = GroupNames(); groups.Add("");
        return items.OrderByDescending(s => s.Pinned).ThenBy(s => s.Pinned ? 0 : groups.IndexOf(s.Group)).ThenBy(s => s.Order).ToList();
    }

    bool listQueued;
    // reconstruit la liste (regroupé : un seul passage par tour de la boucle de l'interface)
    internal void RenderList()
    {
        if (listQueued) return;
        listQueued = true;
        Dispatcher.BeginInvoke(() => { listQueued = false; BuildRows(); }, System.Windows.Threading.DispatcherPriority.Background);
    }
    void BuildRows()
    {
        var full = Sorted();
        var list = full.Where(Matches).ToList();
        var names = GroupNames();
        var filtering = FRun.IsChecked == true || FSleep.IsChecked == true || FWork.IsChecked == true || FWait.IsChecked == true;
        string KeyOf(SessionItem s) => s.Pinned ? "📌" : s.Group;
        var showHeads = !compact && (names.Count > 0 || list.Any(x => x.Pinned));
        bool UnderClosed(string g) { for (var p = GParent(g); p.Length > 0; p = GParent(p)) if (collapsed.Contains(p)) return true; return false; }
        var activeId = Current?.Id;
        var outRows = new List<object>();
        foreach (var g in new[] { "📌" }.Concat(names).Append(""))
        {
            var own = list.Where(s => KeyOf(s) == g).ToList();
            var total = g == "📌" || g.Length == 0 ? own.Count : list.Count(s => !s.Pinned && GUnder(s.Group, g));
            if ((g == "📌" || g.Length == 0 || filtering) && total == 0) continue;
            var hidden = g != "📌" && UnderClosed(g); var closed = hidden || collapsed.Contains(g);
            if (showHeads && !hidden)
            {
                outRows.Add(new GroupRow { Key = g, Label = g == "📌" ? "ÉPINGLÉES" : g.Length > 0 ? GLeaf(g).ToUpperInvariant() : "SANS GROUPE", Depth = GDepth(g), Count = total, Closed = collapsed.Contains(g) });
                if (!filtering && total == 0 && !collapsed.Contains(g) && !names.Any(x => GParent(x) == g))
                    outRows.Add(new GroupRow { Key = g, Label = "Glisse une session ici", Depth = GDepth(g), Hint = true });
            }
            foreach (var s in own) if (!closed || s.Id == activeId) { s.SetListInfo(GDepth(g), full.IndexOf(s)); outRows.Add(s); }
        }
        if (filtering && list.Count == 0)
            outRows.Add(new GroupRow { Label = FRun.IsChecked == true ? "Aucune session en cours." : FSleep.IsChecked == true ? "Aucune session en veille." : FWork.IsChecked == true ? "Aucune session ne travaille." : "Aucune session n’attend de réponse.", Hint = true });
        // remplacement en place (garde la sélection et le défilement quand rien n'a bougé)
        // titre « (n) Claude Sessions » et pastille de la barre des tâches à chaque changement, même sans liste à refaire
        var attn = items.Count(s => s.Status == "attention");
        ((Window)this).Title = attn > 0 ? $"({attn}) Claude Sessions" : "Claude Sessions"; // comme document.title de l'app web
        SetTaskbarCount(attn);
        if (rows.Count == outRows.Count && rows.Zip(outRows).All(p => ReferenceEquals(p.First, p.Second) || (p.First is GroupRow a && p.Second is GroupRow b && a.Key == b.Key && a.Hint == b.Hint && a.Count == b.Count && a.Closed == b.Closed && a.Label == b.Label))) return;
        syncing = true;
        try { rows.Clear(); foreach (var r in outRows) rows.Add(r); }
        finally { syncing = false; }
        SyncListSelection();
    }

    // ---- actions sur les groupes (comme public/app.js)
    async Task SaveGroupList(IEnumerable<string> list)
    {
        var v = string.Join("\n", list.Select(GClean).Where(x => x.Length > 0).Distinct());
        await server.Api(HttpMethod.Put, "/api/settings", new { groupList = v });
        settings["groupList"] = v; RenderList();
    }
    Task MoveToGroup(string id, string g) => Try(() => server.Api(HttpMethod.Post, $"/api/sessions/{id}/meta", new { group = GClean(g) }));
    internal async Task NewGroup(string? moveId = null, string parent = "")
    {
        var name = GClean(Ui.Ask(this, parent.Length > 0 ? "Nouveau sous-groupe" : "Nouveau groupe", "Nom du groupe", "",
            (parent.Length > 0 ? $"Dans « {GLabel(parent)} ». " : "") + "Glisse ensuite des sessions sur son titre, ou clic droit sur une session › Déplacer vers le groupe."));
        if (name.Length == 0) return;
        var full = GClean(parent.Length > 0 ? $"{parent}/{name}" : name);
        await Try(async () =>
        {
            await SaveGroupList(DeclaredGroups().Append(full));
            if (moveId != null) await MoveToGroup(moveId, full);
        });
        for (var g = full; g.Length > 0; g = GParent(g)) collapsed.Remove(g);
        SaveCollapsed(); RenderList();
    }
    async Task RepathGroup(string from, string to)
    {
        to = GClean(to);
        if (to.Length == 0 || to == from) return;
        string Swap(string x) => GUnder(x, from) ? to + x[from.Length..] : x;
        var list = DeclaredGroups();
        await Try(async () =>
        {
            await SaveGroupList(list.Any(x => GUnder(x, from)) ? list.Select(Swap) : list.Append(to));
            await Task.WhenAll(items.Where(s => GUnder(s.Group, from)).ToList().Select(s => MoveToGroup(s.Id, Swap(s.Group))));
        });
        foreach (var g in collapsed.ToList()) if (GUnder(g, from)) { collapsed.Remove(g); collapsed.Add(Swap(g)); }
        SaveCollapsed(); RenderList();
    }
    async Task RenameGroup(string g)
    {
        var leaf = Ui.Ask(this, "Renommer le groupe", "Nom du groupe", GLeaf(g), "Toutes les sessions du groupe suivent.")?.Replace("/", "-").Trim();
        if (string.IsNullOrEmpty(leaf)) return;
        await RepathGroup(g, GParent(g).Length > 0 ? $"{GParent(g)}/{leaf}" : leaf);
    }
    Task MoveGroup(string g, string dest) => dest.Length > 0 && GUnder(dest, g) ? Task.CompletedTask : RepathGroup(g, dest.Length > 0 ? $"{dest}/{GLeaf(g)}" : GLeaf(g));
    async Task DeleteGroup(string g)
    {
        var members = items.Where(s => GUnder(s.Group, g)).ToList();
        var subs = GroupNames().Where(x => x != g && GUnder(x, g)).ToList();
        var dest = GParent(g);
        if ((members.Count > 0 || subs.Count > 0) && MessageBox.Show(this, $"Supprimer le groupe « {GLabel(g)} »{(subs.Count > 0 ? $" et ses sous-groupes ({subs.Count})" : "")} ?"
            + (members.Count > 0 ? $" {members.Count} session(s) passent dans « {(dest.Length > 0 ? GLabel(dest) : "Sans groupe")} » (elles ne sont pas fermées)." : ""), "Groupes", MessageBoxButton.YesNo) != MessageBoxResult.Yes) return;
        var rest = DeclaredGroups().Where(x => !GUnder(x, g)).ToList();
        if (dest.Length > 0 && !rest.Any(x => GUnder(x, dest))) rest.Add(dest); // le parent reste, même vide
        await Try(async () => { await SaveGroupList(rest); await Task.WhenAll(members.Select(s => MoveToGroup(s.Id, dest))); });
    }
    void SaveCollapsed() => UiState.Set("collapsed", new JsonArray(collapsed.Select(x => (JsonNode?)x).ToArray()));
    void ToggleGroup(string g) { if (!collapsed.Remove(g)) collapsed.Add(g); SaveCollapsed(); RenderList(); }

    // sous-menu « Déplacer vers le groupe » d'une session (comme moveItems)
    internal void AddMoveItems(ItemsControl menu, SessionItem s)
    {
        var cur = s.Group;
        foreach (var g in GroupNames())
        {
            var mi = new MenuItem { Header = (cur == g ? "✓ " : "") + GIndent(g) + GLeaf(g), IsEnabled = cur != g };
            var gg = g; mi.Click += async (_, _) => await MoveToGroup(s.Id, gg); menu.Items.Add(mi);
        }
        if (menu.Items.Count > 0) menu.Items.Add(new Separator());
        var ng = new MenuItem { Header = "Nouveau groupe…" }; ng.Click += async (_, _) => await NewGroup(s.Id); menu.Items.Add(ng);
        var none = new MenuItem { Header = "Sans groupe", IsEnabled = cur.Length > 0 }; none.Click += async (_, _) => await MoveToGroup(s.Id, ""); menu.Items.Add(none);
    }
    // menu d'un titre de groupe (comme groupItems)
    ContextMenu GroupMenu(string g)
    {
        var m = new ContextMenu();
        void Add(string h, Func<Task> a, bool enabled = true) { var mi = new MenuItem { Header = h, IsEnabled = enabled }; mi.Click += async (_, _) => await a(); m.Items.Add(mi); }
        if (g.Length == 0) { Add("Nouveau groupe…", () => NewGroup()); return m; }
        Add("Nouvelle session dans ce groupe", () => NewSession(g));
        Add("Nouveau sous-groupe…", () => NewGroup(null, g));
        Add("Renommer le groupe…", () => RenameGroup(g));
        var move = new MenuItem { Header = "Déplacer le groupe vers…" };
        var top = new MenuItem { Header = "Premier niveau", IsEnabled = GParent(g).Length > 0 }; top.Click += async (_, _) => await MoveGroup(g, ""); move.Items.Add(top);
        move.Items.Add(new Separator());
        foreach (var x in GroupNames().Where(x => !GUnder(x, g))) { var mi = new MenuItem { Header = GIndent(x) + GLeaf(x), IsEnabled = GParent(g) != x }; var xx = x; mi.Click += async (_, _) => await MoveGroup(g, xx); move.Items.Add(mi); }
        m.Items.Add(move);
        m.Items.Add(new Separator());
        var del = new MenuItem { Header = "Supprimer le groupe" }; del.SetResourceReference(ForegroundProperty, "Warn"); del.Click += async (_, _) => await DeleteGroup(g); m.Items.Add(del);
        return m;
    }

    // ---- interactions de la liste : clic sur un titre (replier, différé pour le double-clic), boutons, glisser-déposer
    System.Windows.Threading.DispatcherTimer? groupClick;
    Point dragStart; object? dragItem;
    void InitList()
    {
        foreach (var g in UiState.List("collapsed")) if (g != null) collapsed.Add(g);
        List.ItemsSource = rows;
        List.ItemTemplateSelector = new RowSelector(this);
        List.AllowDrop = true;
        List.PreviewMouseLeftButtonDown += (_, e) => { dragStart = e.GetPosition(List); dragItem = ItemAt(e.OriginalSource); };
        // clic sur une session (même déjà affichée) : la saisie de son terminal prend le focus, une fois que la liste a
        // fini de traiter le clic (sinon la ligne de la liste le reprend)
        List.PreviewMouseLeftButtonUp += (_, e) => { if (ItemAt(e.OriginalSource) is SessionItem s && !(e.OriginalSource is DependencyObject d && FindParent<Button>(d) != null)) Dispatcher.BeginInvoke(() => { if (terms.TryGetValue(s.Id, out var t)) t.Term.Focus(); }, System.Windows.Threading.DispatcherPriority.ContextIdle); };
        List.PreviewMouseMove += (_, e) =>
        {
            if (e.LeftButton != MouseButtonState.Pressed || dragItem == null) return;
            var d = e.GetPosition(List) - dragStart;
            if (Math.Abs(d.X) < 6 && Math.Abs(d.Y) < 6) return;
            var data = new DataObject();
            if (dragItem is SessionItem s) data.SetData("csm-session", s.Id);
            else if (dragItem is GroupRow { Named: true, Hint: false } gr) data.SetData("csm-group", gr.Key);
            else return;
            var src = dragItem; dragItem = null;
            DragDrop.DoDragDrop(List, data, DragDropEffects.Move);
        };
        List.DragOver += (_, e) => { e.Effects = e.Data.GetDataPresent("csm-session") || e.Data.GetDataPresent("csm-group") ? DragDropEffects.Move : DragDropEffects.None; e.Handled = true; };
        List.Drop += async (_, e) =>
        {
            var target = ItemAt(e.OriginalSource);
            if (e.Data.GetData("csm-group") is string grp)
            {
                if (target is GroupRow t && t.Key != "📌" && grp != t.Key) await MoveGroup(grp, t.Key);
                return;
            }
            if (e.Data.GetData("csm-session") is not string from) return;
            if (target is GroupRow gt) { if (gt.Key != "📌") await MoveToGroup(from, gt.Key); return; }
            if (target is not SessionItem s || s.Id == from) return;
            var src = items.FirstOrDefault(x => x.Id == from);
            if (src != null && !s.Pinned && src.Group != s.Group) await MoveToGroup(from, s.Group);
            var ids = Sorted().Select(x => x.Id).Where(x => x != from).ToList();
            ids.Insert(ids.IndexOf(s.Id), from);
            await Try(() => server.Api(HttpMethod.Post, "/api/order", new { ids }));
        };
    }
    // bouton de la ligne (crayon…) : il garde son clic, le terminal ne prend pas le focus
    static T? FindParent<T>(DependencyObject? d) where T : DependencyObject
    {
        while (d != null && d is not T) d = d is Visual or System.Windows.Media.Media3D.Visual3D ? VisualTreeHelper.GetParent(d) : LogicalTreeHelper.GetParent(d);
        return d as T;
    }
    static object? ItemAt(object? src)
    {
        var d = src as DependencyObject;
        while (d != null && d is not ListBoxItem) d = d is Visual or System.Windows.Media.Media3D.Visual3D ? VisualTreeHelper.GetParent(d) : LogicalTreeHelper.GetParent(d);
        return (d as ListBoxItem)?.DataContext;
    }
    // titre de groupe : clic = replier (différé pour laisser le double-clic renommer), double-clic = renommer
    internal void OnGroupClick(GroupRow g, MouseButtonEventArgs e)
    {
        if (g.Hint) return;
        e.Handled = true;
        groupClick?.Stop();
        if (e.ClickCount > 1) { if (g.Named) _ = RenameGroup(g.Key); return; }
        groupClick = new System.Windows.Threading.DispatcherTimer { Interval = TimeSpan.FromMilliseconds(g.Named ? 220 : 0) };
        groupClick.Tick += (_, _) => { groupClick!.Stop(); ToggleGroup(g.Key); };
        groupClick.Start();
    }
    internal void OnGroupAction(GroupRow g, string act)
    {
        groupClick?.Stop();
        _ = act switch { "sub" => NewGroup(null, g.Key), "ren" => RenameGroup(g.Key), _ => DeleteGroup(g.Key) };
    }
    internal void OnGroupMenu(GroupRow g, FrameworkElement at) { if (g.Key == "📌") return; var m = GroupMenu(g.Key); m.PlacementTarget = at; m.IsOpen = true; }

    // modèle de ligne : titre de groupe, aide d'un groupe vide, ou session (modèle de la liste, ou compact)
    sealed class RowSelector(MainWindow w) : DataTemplateSelector
    {
        public override DataTemplate? SelectTemplate(object item, DependencyObject container) =>
            item is GroupRow g ? (DataTemplate)w.List.Resources[g.Hint ? "HintRow" : "GroupHead"] : w.compact ? (DataTemplate)w.List.Resources["ItemCompact"] : w.fullTemplate;
    }
}

using System.Net.Http;
using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;

namespace CsmNative;

// ---------------------------------------------------------------- Réglages › Mémoire (comme public/settings.js)
// État de la mémoire IA (analyses, échecs, anciennes sessions), puis les 4 sources : mémoire IA, mémoire intégrée
// (ancienne), notes de Claude Code, claude-mem ; recherche, dossier, machine ; fiche modifiable sous la liste.
static class Mem
{
    static readonly Dictionary<string, string> ObsType = new() { ["decision"] = "décision", ["fix"] = "correction", ["discovery"] = "découverte", ["change"] = "changement", ["todo"] = "à faire", ["preference"] = "préférence" };
    static string When(JsonNode? n) => n is JsonValue v && v.TryGetValue<double>(out var ms) && ms > 0 ? DateTimeOffset.FromUnixTimeMilliseconds((long)ms).LocalDateTime.ToString("g") : "";
    static string S(JsonNode? n, string k) => n?[k]?.ToString() ?? "";
    static string Cut(string s, int n) => s.Length > n ? s[..n] : s;

    public static UIElement Build(MainWindow main, Window owner)
    {
        var p = new StackPanel();
        // ---- état de la mémoire IA
        var state = new StackPanel { Margin = new Thickness(0, 0, 0, 8) };
        var cmHint = Ui.Hint("claude-mem reste actif dans Claude Code lancé hors de l'app (console, terminal). Dans les sessions de l'app, il est coupé : la mémoire IA le remplace."); cmHint.Visibility = Visibility.Collapsed;
        System.Windows.Threading.DispatcherTimer? timer = null;
        async Task RenderState()
        {
            JsonNode? st; try { st = await main.server.Api(HttpMethod.Get, "/api/memory/ai/status"); } catch { return; }
            bool B(string k) => (bool?)st?[k] == true;
            state.Children.Clear();
            cmHint.Visibility = B("enabled") && B("claudeMemOn") ? Visibility.Visible : Visibility.Collapsed;
            if (!B("enabled")) { state.Children.Add(Ui.Hint("Mémoire IA coupée : la mémoire intégrée garde un simple relevé des sessions.")); return; }
            if (B("suspended"))
            {
                var resume = Ui.Btn("Reprendre", async (_, _) => { await main.Try(() => main.server.Api(HttpMethod.Post, "/api/memory/ai/resume")); await RenderState(); });
                state.Children.Add(Ui.Row(Ui.Hint($"⚠ Analyses suspendues après plusieurs échecs : {S(st, "lastError")} "), resume));
            }
            else
            {
                var run = S(st, "running").Length > 0 ? $" · analyse en cours{(S(st, "runningTitle").Length > 0 ? $" : « {S(st, "runningTitle")} »" : "…")}" : "";
                state.Children.Add(Ui.Hint($"Analyses faites depuis le démarrage : {S(st, "done")}{((int?)st?["pending"] > 0 ? $" · en attente : {S(st, "pending")}" : "")}{run}{(S(st, "lastError").Length > 0 ? $" · dernier échec : {S(st, "lastError")}" : "")}"));
            }
            var backlog = (int?)st?["backlog"] ?? 0; var available = (int?)st?["backlogAvailable"] ?? 0;
            if (backlog > 0)
            {
                var why = S(st, "backlogWait") == "quota" ? " (en pause : quota 5 h au-dessus de 70 %)" : S(st, "backlogWait") == "busy" ? " (après l’analyse en cours)" : "";
                var stop = Ui.Btn("Arrêter", async (_, _) => { await main.Try(() => main.server.Api(HttpMethod.Delete, "/api/memory/ai/backfill")); await RenderState(); });
                state.Children.Add(Ui.Row(Ui.Hint($"Anciennes sessions à analyser : {backlog}{why} "), stop));
            }
            // suivi en direct tant que la page est affichée
            timer?.Stop();
            if (S(st, "running").Length > 0 || (int?)st?["pending"] > 0 || backlog > 0)
            {
                timer ??= new System.Windows.Threading.DispatcherTimer(TimeSpan.FromSeconds(5), System.Windows.Threading.DispatcherPriority.Background, async (_, _) => { timer!.Stop(); if (p.IsVisible) await RenderState(); }, p.Dispatcher);
                timer.Start();
            }
            else if (available > 0)
            {
                var back = Ui.Btn($"Analyser les anciennes sessions ({available})", async (_, _) =>
                {
                    if (MessageBox.Show(owner, $"Faire analyser par Haiku {available} anciennes sessions ? Une à la fois, la suivante 15 s après la fin de la précédente, en pause dès que le quota 5 h dépasse 70 %. Chaque analyse prend une petite part du quota.", "Mémoire", MessageBoxButton.YesNo) != MessageBoxResult.Yes) return;
                    await main.Try(() => main.server.Api(HttpMethod.Post, "/api/memory/ai/backfill")); await RenderState();
                });
                back.HorizontalAlignment = HorizontalAlignment.Left; state.Children.Add(back);
            }
        }
        p.Children.Add(state); p.Children.Add(cmHint);

        // ---- barre : source, recherche, dossier, machine
        p.Children.Add(Ui.Hint("Ce que Claude retient d'une session à l'autre. Corrige une fiche fausse, ajoute une note « À retenir » (donnée à Claude en premier dans ce dossier), ou oublie une fiche : les changements suivent la synchro."));
        string[] srcKeys = ["ai", "cards", "notes", "cm"];
        var src = Ui.Combo(["Mémoire IA", "Mémoire intégrée (ancienne)", "Notes de Claude Code", "claude-mem"], 0); src.Width = 220;
        var q = Ui.Box(); q.Height = 32; q.Padding = new Thickness(10, 0, 10, 0); q.Width = 220;
        var project = Ui.Combo(["Tous les dossiers"], 0); project.Width = 200;
        var machine = Ui.Combo(["Toutes les machines"], 0); machine.Width = 180;
        foreach (var (c, n) in new (FrameworkElement, string)[] { (src, "Source de la mémoire"), (q, "Chercher dans la mémoire"), (project, "Dossier"), (machine, "Machine") }) { System.Windows.Automation.AutomationProperties.SetName(c, n); c.Margin = new Thickness(0, 0, 8, 6); }
        var bar = new WrapPanel { Margin = new Thickness(0, 8, 0, 4) }; bar.Children.Add(src); bar.Children.Add(Ui.Placeholder(q, "Chercher…")); bar.Children.Add(project); bar.Children.Add(machine);
        p.Children.Add(bar);
        var list = new StackPanel(); var edit = new StackPanel { Visibility = Visibility.Collapsed, Margin = new Thickness(0, 10, 0, 0) };
        p.Children.Add(list); p.Children.Add(edit);
        List<string> projects = [], machines = [];
        bool filling = false;
        void Keep(ComboBox box, List<string> into, JsonArray? from, string all)
        {
            var cur = box.SelectedIndex > 0 ? into[box.SelectedIndex - 1] : "";
            into.Clear(); into.AddRange((from ?? []).Select(x => (string?)x ?? "").Where(x => x.Length > 0));
            filling = true; box.ItemsSource = new[] { all }.Concat(into).ToList(); box.SelectedIndex = Math.Max(0, into.IndexOf(cur) + 1); filling = false;
        }
        string Sel(ComboBox box, List<string> l) => box.SelectedIndex > 0 && box.SelectedIndex - 1 < l.Count ? l[box.SelectedIndex - 1] : "";
        Border Item(string title, string sub, Action? open)
        {
            var sp = new StackPanel(); sp.Children.Add(new TextBlock { Text = title, FontWeight = FontWeights.SemiBold, TextTrimming = TextTrimming.CharacterEllipsis });
            foreach (var line in sub.Split('\n')) { var t = new TextBlock { Text = line, FontSize = 12, TextTrimming = TextTrimming.CharacterEllipsis, Margin = new Thickness(0, 2, 0, 0) }; t.SetResourceReference(TextBlock.ForegroundProperty, "Muted"); sp.Children.Add(t); }
            var b = SettingsParts.CardOf(sp); b.Margin = new Thickness(0, 0, 0, 4);
            if (open != null) { b.Cursor = Cursors.Hand; b.MouseLeftButtonUp += (_, _) => open(); }
            return b;
        }
        async Task Render()
        {
            edit.Visibility = Visibility.Collapsed;
            var s = srcKeys[Math.Max(0, src.SelectedIndex)]; var qs = Uri.EscapeDataString(q.Text.Trim());
            project.Visibility = s is "ai" or "cards" ? Visibility.Visible : Visibility.Collapsed;
            machine.Visibility = s == "cards" ? Visibility.Visible : Visibility.Collapsed;
            list.Children.Clear();
            try
            {
                if (s == "ai")
                {
                    var d = await main.server.Api(HttpMethod.Get, $"/api/memory/ai/cards?q={qs}&project={Uri.EscapeDataString(Sel(project, projects))}");
                    Keep(project, projects, d?["projects"] as JsonArray, "Tous les dossiers");
                    foreach (var e in (d?["items"] as JsonArray ?? []).OfType<JsonObject>()) { var id = S(e, "id"); list.Children.Add(Item(S(e, "title"), $"{Cut(S(e, "state"), 160)}\n{(S(e, "project") is { Length: > 0 } pr ? pr : "?")} · {(S(e, "machine") is { Length: > 0 } m ? m : "?")} · {When(e["updated"])} · {S(e, "obs")} observations", () => _ = EditAi(id))); }
                    if (list.Children.Count == 0) list.Children.Add(Ui.Hint((bool?)d?["enabled"] == true ? "Aucune session analysée pour l’instant : la fiche est écrite 3 minutes après une réponse de Claude (20 minutes au plus si la session travaille sans arrêt)." : "Mémoire IA coupée (Réglages › Mémoire)."));
                }
                else if (s == "cards")
                {
                    var d = await main.server.Api(HttpMethod.Get, $"/api/memory/cards?q={qs}&project={Uri.EscapeDataString(Sel(project, projects))}&machine={Uri.EscapeDataString(Sel(machine, machines))}");
                    Keep(project, projects, d?["projects"] as JsonArray, "Tous les dossiers"); Keep(machine, machines, d?["machines"] as JsonArray, "Toutes les machines");
                    foreach (var e in (d?["items"] as JsonArray ?? []).OfType<JsonObject>()) { var id = S(e, "id"); list.Children.Add(Item(S(e, "title"), $"{(S(e, "note").Length > 0 ? "📌 " + Cut(S(e, "note"), 80) + " · " : "")}{(S(e, "project") is { Length: > 0 } pr ? pr : "?")} · {(S(e, "machine") is { Length: > 0 } m ? m : "?")} · {When(e["updated"])} · {S(e, "prompts")} demandes", () => _ = EditCard(id))); }
                    if (list.Children.Count == 0) list.Children.Add(Ui.Hint((bool?)d?["enabled"] == true ? "Aucune fiche." : "La mémoire intégrée n’est pas la mémoire choisie (Réglages › Mémoire)."));
                }
                else if (s == "notes")
                {
                    var d = await main.server.Api(HttpMethod.Get, $"/api/memory/notes?q={qs}") as JsonArray ?? [];
                    foreach (var n in d.OfType<JsonObject>()) { var nn = n; list.Children.Add(Item(string.Join("/", S(n, "p").Split('/').Skip(3)), $"{S(n, "project")} · {When(n["mtime"])} · {Cut(S(n, "text"), 100)}", () => EditNote(nn))); }
                    if (list.Children.Count == 0) list.Children.Add(Ui.Hint("Aucune note de Claude Code."));
                }
                else
                {
                    var d = await main.server.Api(HttpMethod.Get, $"/api/memory/claude-mem?q={qs}");
                    foreach (var o in (d?["items"] as JsonArray ?? []).OfType<JsonObject>()) list.Children.Add(Item(S(o, "title") is { Length: > 0 } t ? t : S(o, "type"), $"{S(o, "project")} · {When(o["at"])} · {S(o, "text")}", null));
                    if (list.Children.Count == 0) list.Children.Add(Ui.Hint((bool?)d?["available"] == true ? "Rien trouvé." : "claude-mem n’est pas utilisé par l’app sur cette machine."));
                }
            }
            catch (Exception e) { list.Children.Add(Ui.Hint(e.Message)); }
        }
        // ---- fiche ouverte sous la liste
        Button B(string text, Func<Task> a, string? style = null) { var b = Ui.Btn(text, async (_, _) => await main.Try(a), style); b.Margin = new Thickness(0, 0, 6, 0); return b; }
        TextBlock H(string t) => new() { Text = t, FontWeight = FontWeights.SemiBold, Margin = new Thickness(0, 10, 0, 2) };
        TextBlock Small(string t) { var x = new TextBlock { Text = t, FontSize = 12, TextWrapping = TextWrapping.Wrap }; x.SetResourceReference(TextBlock.ForegroundProperty, "Muted"); return x; }
        UIElement Drop(string text, Func<Task> remove)
        {
            var tb = new TextBlock { Text = text, TextWrapping = TextWrapping.Wrap, FontSize = 12, VerticalAlignment = VerticalAlignment.Center };
            var x = Ui.IconBtn("", "Retirer", async (_, _) => await main.Try(remove), 22);
            var d = new DockPanel { Margin = new Thickness(0, 2, 0, 2) }; DockPanel.SetDock(x, Dock.Right); d.Children.Add(x); d.Children.Add(tb); return d;
        }
        void ShowEdit(params UIElement[] els)
        {
            edit.Children.Clear(); var box = new StackPanel(); foreach (var e in els) box.Children.Add(e);
            var c = SettingsParts.CardOf(box); c.SetResourceReference(Border.BorderBrushProperty, "Accent"); edit.Children.Add(c);
            edit.Visibility = Visibility.Visible; edit.BringIntoView();
        }
        async Task EditCard(string id)
        {
            var e = await main.server.Api(HttpMethod.Get, $"/api/memory/cards/{id}");
            var title = Ui.Box(S(e, "title")); title.MaxLength = 120; title.Height = 32; title.Padding = new Thickness(8, 0, 8, 0);
            var note = Ui.Box(S(e, "note"), true, 3); note.MaxLength = 4000; note.Height = 70; note.VerticalContentAlignment = VerticalAlignment.Top;
            var acts = Ui.Row(
                B("Enregistrer", async () => { await main.server.Api(HttpMethod.Patch, $"/api/memory/cards/{id}", new { title = title.Text, note = note.Text }); await Render(); }, "Primary"),
                B("Oublier cette fiche", async () => { if (MessageBox.Show(owner, "Oublier cette fiche ? Elle ne sera plus donnée à Claude, ici ni sur tes autres machines.", "Mémoire", MessageBoxButton.YesNo) != MessageBoxResult.Yes) return; await main.server.Api(HttpMethod.Patch, $"/api/memory/cards/{id}", new { forget = true }); await Render(); }, "Danger"),
                B("Fermer", () => { edit.Visibility = Visibility.Collapsed; return Task.CompletedTask; }));
            var els = new List<UIElement> { Ui.Label("Titre", 4), title, Ui.Label("À retenir (donné à Claude en premier dans ce dossier)", 4), note, acts, Small($"{S(e, "project")} · {S(e, "machine")}{(S(e, "branch").Length > 0 ? " · " + S(e, "branch") : "")} · {When(e?["updated"])}"), H("Demandes") };
            foreach (var pr in (e?["prompts"] as JsonArray ?? []).OfType<JsonObject>()) { var t = S(pr, "text"); els.Add(Drop(t, async () => { await main.server.Api(HttpMethod.Patch, $"/api/memory/cards/{id}", new { dropPrompt = t }); await EditCard(id); })); }
            els.Add(H("Réponses de Claude"));
            foreach (var a in (e?["answers"] as JsonArray ?? [])) { var t = a?.ToString() ?? ""; els.Add(Drop(t, async () => { await main.server.Api(HttpMethod.Patch, $"/api/memory/cards/{id}", new { dropAnswer = t }); await EditCard(id); })); }
            if (e?["files"] is JsonArray f && f.Count > 0) { els.Add(H("Fichiers modifiés")); els.Add(Small(string.Join(", ", f.Select(x => x?.ToString())))); }
            ShowEdit([.. els]);
        }
        async Task EditAi(string id)
        {
            var e = await main.server.Api(HttpMethod.Get, $"/api/memory/ai/cards/{id}");
            var title = Ui.Box(S(e, "title")); title.MaxLength = 120; title.Height = 32; title.Padding = new Thickness(8, 0, 8, 0);
            var acts = new WrapPanel { Margin = new Thickness(0, 8, 0, 4) };
            acts.Children.Add(B("Enregistrer", async () => { await main.server.Api(HttpMethod.Patch, $"/api/memory/ai/cards/{id}", new { title = title.Text }); await Render(); }, "Primary"));
            var again = B("Analyser maintenant", async () => { await main.server.Api(HttpMethod.Post, $"/api/memory/ai/analyze/{id}"); main.ShowToast("Analyse demandée"); await RenderState(); }); again.ToolTip = "Analyse tout de suite la partie de la conversation pas encore analysée"; acts.Children.Add(again);
            var redo = B("Réanalyser par sujets", async () =>
            {
                if (MessageBox.Show(owner, "Réanalyser toute la conversation depuis le début, avec une fiche par sujet ? Cela reprend tout le texte (une part du quota proportionnelle à sa longueur) ; la fiche actuelle est remplacée.", "Mémoire", MessageBoxButton.YesNo) != MessageBoxResult.Yes) return;
                await main.server.Api(HttpMethod.Post, $"/api/memory/ai/reanalyze/{id}"); main.ShowToast("Réanalyse lancée"); edit.Visibility = Visibility.Collapsed;
                await RenderState(); await Task.Delay(4000); await Render();
            }); redo.ToolTip = "Reprend la conversation depuis le début et en fait une fiche par sujet"; acts.Children.Add(redo);
            acts.Children.Add(B("Oublier cette session", async () => { if (MessageBox.Show(owner, "Oublier cette session ? Elle ne sera plus donnée à Claude, ici ni sur tes autres machines.", "Mémoire", MessageBoxButton.YesNo) != MessageBoxResult.Yes) return; await main.server.Api(HttpMethod.Patch, $"/api/memory/ai/cards/{id}", new { forget = true }); await Render(); }, "Danger"));
            acts.Children.Add(B("Fermer", () => { edit.Visibility = Visibility.Collapsed; return Task.CompletedTask; }));
            var els = new List<UIElement> { Ui.Label("Titre", 4), title, acts, Small($"{S(e, "project")} · {S(e, "machine")}{(S(e, "branch").Length > 0 ? " · " + S(e, "branch") : "")} · {When(e?["updated"])}"),
                H("Demande"), Small(S(e, "request")), H("Où on en est"), Small(S(e, "state")), H("Ensuite"), Small(S(e, "next")), H("Observations") };
            foreach (var o in (e?["obs"] as JsonArray ?? []).OfType<JsonObject>())
            {
                var oid = S(o, "id"); var ty = S(o, "type");
                els.Add(Drop($"[{ObsType.GetValueOrDefault(ty, ty)}] {S(o, "title")} — {S(o, "body")}", async () => { await main.server.Api(HttpMethod.Patch, $"/api/memory/ai/cards/{id}", new { dropObs = oid }); await EditAi(id); }));
            }
            ShowEdit([.. els]);
        }
        void EditNote(JsonObject n)
        {
            var text = Ui.Box(S(n, "text"), true, 12); text.Height = 220; text.VerticalContentAlignment = VerticalAlignment.Top; text.SetResourceReference(Control.FontFamilyProperty, "MonoFont");
            var path = S(n, "p");
            var acts = Ui.Row(
                B("Enregistrer", async () => { await main.server.Api(HttpMethod.Put, "/api/memory/notes", new { p = path, text = text.Text }); await Render(); }, "Primary"),
                B("Supprimer", async () => { if (MessageBox.Show(owner, "Supprimer cette note ?", "Mémoire", MessageBoxButton.YesNo) != MessageBoxResult.Yes) return; await main.server.Api(HttpMethod.Put, "/api/memory/notes", new { p = path, delete = true }); await Render(); }, "Danger"),
                B("Fermer", () => { edit.Visibility = Visibility.Collapsed; return Task.CompletedTask; }));
            acts.Margin = new Thickness(0, 8, 0, 4);
            ShowEdit(new TextBlock { Text = path, FontWeight = FontWeights.SemiBold, TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, 0, 0, 6) }, text, acts, Small("Une copie de la version actuelle est gardée 30 jours (claude-sync-backup). Le changement suit la synchro de ~/.claude."));
        }
        // filtres : recherche après 250 ms, listes aussitôt
        var deb = new System.Windows.Threading.DispatcherTimer { Interval = TimeSpan.FromMilliseconds(250) };
        deb.Tick += async (_, _) => { deb.Stop(); await Render(); };
        q.TextChanged += (_, _) => { deb.Stop(); deb.Start(); };
        foreach (var c in new[] { src, project, machine }) c.SelectionChanged += (_, _) => { if (!filling) { deb.Stop(); deb.Start(); } };
        p.Loaded += async (_, _) => { await RenderState(); await Render(); };
        p.Unloaded += (_, _) => timer?.Stop();
        return p;
    }
}

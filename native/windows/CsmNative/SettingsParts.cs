using System.IO;
using System.Net.Http;
using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;

namespace CsmNative;

// Onglets de Réglages qui gèrent des listes : extensions, modèles, tâches programmées, mémoire, transfert, machines.
static class SettingsParts
{
    static Border Card(UIElement c, double pad = 12, double radius = 10)
    {
        var b = new Border { BorderThickness = new Thickness(1), CornerRadius = new CornerRadius(radius), Padding = new Thickness(pad), Margin = new Thickness(0, 6, 0, 0), Child = c };
        b.SetResourceReference(Border.BackgroundProperty, "Bar"); b.SetResourceReference(Border.BorderBrushProperty, "Line"); return b;
    }
    static TextBlock CardTitle(string t) => new() { Text = t, FontSize = 14, FontWeight = FontWeights.SemiBold, Margin = new Thickness(0, 0, 0, 8) };
    static DockPanel RowWith(UIElement left, params UIElement[] right) { var d = new DockPanel(); var r = Ui.Row(right); DockPanel.SetDock(r, Dock.Right); d.Children.Add(r); d.Children.Add(left); return d; }
    static StackPanel Two(string a, string b) { var p = new StackPanel(); p.Children.Add(new TextBlock { Text = a, FontWeight = FontWeights.SemiBold, TextTrimming = TextTrimming.CharacterEllipsis }); if (b.Length > 0) p.Children.Add(new TextBlock { Text = b, Foreground = Ui.R("Muted"), FontSize = 12, TextTrimming = TextTrimming.CharacterEllipsis }); return p; }

    // ---------------------------------------------------------------- à propos : versions, mise à jour, dossiers
    public static UIElement About(MainWindow main)
    {
        var p = new StackPanel();
        var ico = new Image { Width = 48, Height = 48, Margin = new Thickness(0, 0, 14, 0), Source = new System.Windows.Media.Imaging.BitmapImage(new Uri("pack://application:,,,/app.ico")) };
        var head = new StackPanel();
        head.Children.Add(new TextBlock { Text = "Claude Sessions", FontSize = 18, FontWeight = FontWeights.SemiBold });
        head.Children.Add(Ui.Hint($"App native Windows {Updater.CurrentText} · serveur {main.server.Version} sur le port {main.server.Port}"));
        p.Children.Add(Card(Ui.Row(ico, head), 16));

        // mise à jour : état, recherche à la demande, installation (l'app redémarre, les sessions continuent)
        var state = Ui.Hint("");
        var install = Ui.Btn("", async (s, _) => { ((Button)s).IsEnabled = false; ((Button)s).Content = "Téléchargement…"; await Updater.Install(main); }, "Primary");
        install.Visibility = Visibility.Collapsed;
        void Show()
        {
            if (Updater.Available is { } v) { state.Text = $"La version {v} est disponible (signée et vérifiée)."; install.Content = $"Installer la {v} et redémarrer"; install.Visibility = Visibility.Visible; }
            else state.Text = Updater.LastCheck == default ? "Pas encore vérifié." : $"À jour · vérifié à {Updater.LastCheck:HH:mm}.";
        }
        var check = Ui.Btn("Rechercher une mise à jour", async (s, _) =>
        {
            var b = (Button)s; b.IsEnabled = false; state.Text = "Recherche…";
            try { if (await Updater.Check()) main.OfferUpdate(Updater.Available!); Show(); }
            catch (Exception e) { state.Text = "Recherche impossible : " + e.Message; }
            finally { b.IsEnabled = true; }
        });
        var notes = Ui.Btn("Notes de version ↗", (_, _) => System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("https://github.com/vantaflow/claude-sessions-manager/releases") { UseShellExecute = true }));
        install.Margin = check.Margin = notes.Margin = new Thickness(0, 0, 8, 0);
        var upd = new StackPanel(); upd.Children.Add(CardTitle("Mise à jour")); upd.Children.Add(state); upd.Children.Add(Ui.Row(install, check, notes));
        upd.Children.Add(Ui.Hint("Vérifiée au lancement puis toutes les heures. L'app se ferme le temps de l'installation ; les sessions continuent dans le serveur."));
        p.Children.Add(Card(upd, 16));
        Show();

        var data = Ui.Btn("Ouvrir le dossier des données", (_, _) => System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(main.server.DataDir) { UseShellExecute = true }));
        var dir = new StackPanel(); dir.Children.Add(CardTitle("Données")); dir.Children.Add(Ui.Hint(main.server.DataDir)); dir.Children.Add(Ui.Row(data));
        p.Children.Add(Card(dir, 16));
        return p;
    }

    // ---------------------------------------------------------------- extensions
    public static UIElement Extensions(MainWindow main, Window owner)
    {
        var p = new StackPanel(); var list = new StackPanel();
        var link = Ui.Box(); link.ToolTip = "Coller un lien (fichier GitHub, dossier, dépôt, gist ou https)";
        async Task Load()
        {
            list.Children.Clear();
            try
            {
                var r = await main.server.Api(HttpMethod.Get, "/api/extensions");
                // comme public/extensions.js (renderList) : case = { on } ; provenance ; description ou compteurs ;
                // « Mettre à jour » seulement si importée par lien (url) ; « Supprimer » seulement si removable
                foreach (var e in (r as JsonArray ?? []).OfType<JsonObject>())
                {
                    var id = (string?)e["id"]; var name = (string?)e["name"] ?? id;
                    var err = (string?)e["error"] ?? ""; var url = (string?)e["url"] ?? ""; var from = (string?)e["from"] ?? "";
                    var c = e["counts"] as JsonObject;
                    int N(string k) => (int?)c?[k] ?? 0;
                    var parts = new[] { N("templates") > 0 ? $"{N("templates")} modèle(s)" : "", N("sessionTypes") > 0 ? $"{N("sessionTypes")} type(s) de session" : "", N("prompts") > 0 ? $"{N("prompts")} prompt(s)" : "" }.Where(x => x.Length > 0).ToList();
                    var origin = from.Length > 0 ? $"reçue de {from}" : url.Length > 0 ? "importée par lien" : (string?)e["source"] ?? "";
                    var sub = $"{(string?)e["version"]} · {origin}{((bool?)e["toEnable"] == true ? " · désactivée : coche pour l’activer ici" : "")}";
                    var desc = err.Length > 0 ? $"Invalide : {err}" : (string?)e["description"] is { Length: > 0 } d ? d : string.Join(" · ", parts);
                    var toggle = new CheckBox { IsChecked = (bool?)e["enabled"] == true, IsEnabled = err.Length == 0, VerticalAlignment = VerticalAlignment.Top, Margin = new Thickness(0, 2, 10, 0) };
                    System.Windows.Automation.AutomationProperties.SetName(toggle, $"Activer {name}");
                    toggle.Click += async (_, _) => { await main.Try(() => main.server.Api(HttpMethod.Post, $"/api/extensions/{id}/enabled", new { on = toggle.IsChecked == true })); await Load(); };
                    var text = new StackPanel();
                    var head = new TextBlock { TextWrapping = TextWrapping.Wrap };
                    head.Inlines.Add(new System.Windows.Documents.Run(name + " ") { FontWeight = FontWeights.SemiBold });
                    var sr = new System.Windows.Documents.Run(sub); sr.SetResourceReference(System.Windows.Documents.TextElement.ForegroundProperty, "Muted"); sr.FontSize = 12; head.Inlines.Add(sr);
                    text.Children.Add(head);
                    if (desc.Length > 0) text.Children.Add(Ui.Hint(desc));
                    if ((string?)e["description"] is { Length: > 0 } && parts.Count > 0 && err.Length == 0) text.Children.Add(Ui.Hint(string.Join(" · ", parts)));
                    var left = new DockPanel(); DockPanel.SetDock(toggle, Dock.Left); left.Children.Add(toggle); left.Children.Add(text);
                    var btns = new List<UIElement>();
                    if (url.Length > 0) { var upd = Ui.Btn("Mettre à jour", async (_, _) => { await main.Try(() => main.server.Api(HttpMethod.Post, "/api/extensions", new { url })); await Load(); }); upd.ToolTip = url; btns.Add(upd); }
                    if ((bool?)e["removable"] == true) btns.Add(Ui.Btn("Supprimer", async (_, _) => { if (MessageBox.Show(owner, $"Supprimer l’extension « {name} » ?", "Extensions", MessageBoxButton.YesNo) == MessageBoxResult.Yes) { await main.Try(() => main.server.Api(HttpMethod.Delete, $"/api/extensions/{id}")); await Load(); } }, "Danger"));
                    list.Children.Add(Card(RowWith(left, btns.ToArray())));
                }
                if (list.Children.Count == 0) list.Children.Add(Ui.Hint("Aucune extension. Importe un fichier .csm.json reçu ou créé pour toi."));
            }
            catch (Exception ex) { list.Children.Add(Ui.Hint(ex.Message)); }
        }
        var file = Ui.Btn("Importer un fichier…", async (_, _) =>
        {
            var d = new Microsoft.Win32.OpenFileDialog { Filter = "Extension CSM|*.csm.json;*.json" };
            if (d.ShowDialog(owner) != true) return;
            await main.Try(async () => await main.server.Api(HttpMethod.Post, "/api/extensions", new { content = await File.ReadAllTextAsync(d.FileName) })); await Load();
        });
        file.Margin = new Thickness(0);
        var imp = Ui.Btn("Importer le lien", async (_, _) => { if (link.Text.Trim().Length > 0) { await main.Try(() => main.server.Api(HttpMethod.Post, "/api/extensions", new { url = link.Text.Trim() })); link.Clear(); await Load(); } }, "Primary");
        p.Children.Add(Ui.Hint("Une extension apporte des modèles de session, des prompts, un type de session avec son affichage et ses actions, et les secrets dont elle a besoin. Elle ne contient aucun code : c'est Claude qui fait le travail. Avec la synchro, elle est installée sur tes autres machines."));
        p.Children.Add(file);
        p.Children.Add(new DockPanel { Margin = new Thickness(0, 8, 0, 0), Children = { imp, link } });
        DockPanel.SetDock(imp, Dock.Right);
        p.Children.Add(list);
        p.Loaded += async (_, _) => await Load();
        return p;
    }

    // ---------------------------------------------------------------- modèles de session
    public static UIElement Templates(MainWindow main, Window owner)
    {
        var p = new StackPanel(); var list = new StackPanel();
        p.Children.Add(Ui.Hint("Lancer, renommer ou supprimer les modèles créés avec « Enregistrer comme modèle »."));
        p.Children.Add(list);
        async Task Load()
        {
            list.Children.Clear();
            try
            {
                var arr = await main.server.Api(HttpMethod.Get, "/api/templates") as JsonArray ?? [];
                foreach (var t in arr.OfType<JsonObject>().ToList())
                {
                    var run = Ui.Btn("Lancer", async (_, _) => await main.Try(async () =>
                    {
                        var args = string.Join(" ", new[] { (string?)t["model"] is { Length: > 0 } m ? $"--model {m}" : "", (string?)t["mode"] is { Length: > 0 } md ? $"--permission-mode {md}" : "", (string?)t["extra"] ?? "" }.Where(x => x.Length > 0));
                        var s = await main.server.Api(HttpMethod.Post, "/api/sessions", new { cwd = (string?)t["cwd"], name = (string?)t["name"], group = (string?)t["group"], args, initialPrompt = (string?)t["prompt"] is { Length: > 0 } pr ? pr : null, type = (string?)t["type"] });
                        if ((string?)s?["id"] is { } id) main.ShowSession(id);
                    }), "Primary");
                    var ren = Ui.Btn("Renommer", async (_, _) => { var n = Ui.Ask(owner, "Renommer le modèle", "Nom", (string?)t["name"] ?? ""); if (n != null) { t["name"] = n; await main.Try(() => main.server.Api(HttpMethod.Put, "/api/templates", arr)); await Load(); } });
                    var del = Ui.Btn("Supprimer", async (_, _) => { arr.Remove(t); await main.Try(() => main.server.Api(HttpMethod.Put, "/api/templates", arr)); await Load(); }, "Danger");
                    list.Children.Add(Card(RowWith(Two((string?)t["name"] ?? "modèle", string.Join(" · ", new[] { (string?)t["cwd"], (string?)t["model"], (string?)t["group"] }.Where(x => !string.IsNullOrEmpty(x)))), run, ren, del)));
                }
                if (arr.Count == 0) list.Children.Add(Ui.Hint("Aucun modèle pour l'instant."));
            }
            catch (Exception e) { list.Children.Add(Ui.Hint(e.Message)); }
        }
        p.Loaded += async (_, _) => await Load();
        return p;
    }

    // ---------------------------------------------------------------- tâches programmées
    public static UIElement Schedules(MainWindow main, Window owner)
    {
        var p = new StackPanel(); var list = new StackPanel();
        JsonArray arr = [];
        async Task Save() { await main.Try(async () => arr = await main.server.Api(HttpMethod.Put, "/api/schedules", arr) as JsonArray ?? arr); Render(); }
        void Render()
        {
            list.Children.Clear();
            foreach (var x in arr.OfType<JsonObject>().ToList())
            {
                var on = new CheckBox { Content = "Active", IsChecked = (bool?)x["enabled"] != false, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 10, 0) };
                on.Click += async (_, _) => { x["enabled"] = on.IsChecked == true; await Save(); };
                var run = Ui.Btn("Lancer maintenant", async (_, _) => await main.Try(() => main.server.Api(HttpMethod.Post, $"/api/schedules/{x["id"]}/run")));
                var del = Ui.Btn("Supprimer", async (_, _) => { arr.Remove(x); await Save(); }, "Danger");
                var sess = main.items.FirstOrDefault(s => s.Id == (string?)x["session"])?.Name ?? (string?)x["sessionName"] ?? "";
                var when = $"{(string?)x["time"]} {(x["days"] is JsonArray d && d.Count > 0 ? string.Join(",", d) : (string?)x["date"] ?? "chaque jour")}";
                list.Children.Add(Card(RowWith(Two((string?)x["text"] ?? "", $"⏰ {when} · {sess}"), on, run, del)));
            }
            if (arr.Count == 0) list.Children.Add(Ui.Hint("Aucune tâche programmée."));
        }
        var text = Ui.Box(); text.ToolTip = "Demande à envoyer";
        var time = Ui.Box("08:00"); time.Width = 80;
        var target = Ui.Combo(main.items.Select(s => s.Name), 0); target.Width = 220;
        var add = Ui.Btn("Ajouter", async (_, _) =>
        {
            if (text.Text.Trim().Length == 0 || target.SelectedIndex < 0) return;
            var s = main.items[target.SelectedIndex];
            arr.Add(new JsonObject { ["id"] = Guid.NewGuid().ToString("N")[..10], ["text"] = text.Text.Trim(), ["time"] = time.Text.Trim(), ["session"] = s.Id, ["sessionName"] = s.Name, ["enabled"] = true, ["days"] = new JsonArray() });
            text.Clear(); await Save();
        }, "Primary");
        p.Children.Add(Ui.Hint("Une demande envoyée à une session à heure fixe (chaque jour). En veille, la session est réveillée."));
        p.Children.Add(list);
        p.Children.Add(Ui.Label("Nouvelle tâche"));
        var row = new DockPanel(); var right = Ui.Row(time, target, add); DockPanel.SetDock(right, Dock.Right); right.Margin = new Thickness(8, 0, 0, 0); row.Children.Add(right); row.Children.Add(text);
        p.Children.Add(row);
        p.Loaded += async (_, _) => { try { var r = await main.server.Api(HttpMethod.Get, "/api/schedules"); arr = r as JsonArray ?? r?["list"] as JsonArray ?? []; } catch { } Render(); };
        return p;
    }

    // ---------------------------------------------------------------- mémoire IA : fiches, « À retenir », oublier
    public static UIElement Memory(MainWindow main, Window owner)
    {
        var p = new StackPanel(); var list = new StackPanel(); var q = Ui.Box(); q.ToolTip = "Chercher dans la mémoire…";
        p.Children.Add(Ui.Hint("Ce que Claude retient d'une session à l'autre. Corrige une fiche fausse, ajoute une note « À retenir » (donnée à Claude en premier dans ce dossier), ou oublie une fiche : les changements suivent la synchro."));
        p.Children.Add(q); p.Children.Add(list);
        async Task Load()
        {
            list.Children.Clear();
            try
            {
                var path = q.Text.Trim().Length > 0 ? $"/api/memory/ai/search?q={Uri.EscapeDataString(q.Text.Trim())}" : "/api/memory/ai/cards";
                var r = await main.server.Api(HttpMethod.Get, path);
                var arr = r as JsonArray ?? r?["cards"] as JsonArray ?? r?["results"] as JsonArray ?? r?["items"] as JsonArray ?? [];
                foreach (var c in arr.OfType<JsonObject>().Take(100))
                {
                    var id = (string?)c["id"] ?? (string?)c["sessionId"];
                    var open = Ui.Btn("Ouvrir", async (_, _) => await Card(main, owner, id!, Load));
                    open.IsEnabled = id != null;
                    list.Children.Add(Card(RowWith(Two((string?)c["title"] ?? (string?)c["subject"] ?? "fiche", string.Join(" · ", new[] { (string?)c["cwd"], (string?)c["machine"], (string?)c["date"] }.Where(x => !string.IsNullOrEmpty(x)))), open)));
                }
                if (arr.Count == 0) list.Children.Add(Ui.Hint("Aucune fiche."));
            }
            catch (Exception e) { list.Children.Add(Ui.Hint(e.Message)); }
        }
        q.TextChanged += async (_, _) => await Load();
        p.Loaded += async (_, _) => await Load();
        return p;
    }
    static async Task Card(MainWindow main, Window owner, string id, Func<Task> reload)
    {
        JsonObject? c;
        try { c = await main.server.Api(HttpMethod.Get, $"/api/memory/ai/cards/{id}") as JsonObject; } catch (Exception e) { MessageBox.Show(owner, e.Message); return; }
        if (c == null) return;
        var w = Ui.Dialog(owner, "Fiche mémoire", 720);
        var title = Ui.Box((string?)c["title"] ?? ""); var note = Ui.Box((string?)c["note"] ?? "", true, 3);
        var detail = new TextBox { Text = string.Join("\n\n", c.Where(kv => kv.Value is JsonValue && kv.Key is not ("id" or "title" or "note")).Select(kv => $"{kv.Key} : {kv.Value}")), IsReadOnly = true, TextWrapping = TextWrapping.Wrap, Height = 260, VerticalScrollBarVisibility = ScrollBarVisibility.Auto, FontSize = 12 };
        var save = Ui.Btn("Enregistrer", async (_, _) => { await main.Try(() => main.server.Api(HttpMethod.Patch, $"/api/memory/ai/cards/{id}", new { title = title.Text, note = note.Text })); w.DialogResult = true; }, "Primary");
        var forget = Ui.Btn("Oublier cette fiche", async (_, _) => { if (MessageBox.Show(w, "Oublier cette fiche ?", "Mémoire", MessageBoxButton.YesNo) == MessageBoxResult.Yes) { await main.Try(() => main.server.Api(HttpMethod.Patch, $"/api/memory/ai/cards/{id}", new { forget = true })); w.DialogResult = true; } }, "Danger");
        var close = Ui.Btn("Fermer"); close.IsCancel = true;
        var foot = Ui.Footer(close, save); forget.Margin = new Thickness(0); DockPanel.SetDock(forget, Dock.Left); foot.Children.Add(forget);
        w.Content = Ui.Body(Ui.H2("Fiche mémoire"), Ui.Label("Titre"), title, Ui.Label("À retenir (donné à Claude en premier dans ce dossier)"), note, Ui.Label("Contenu"), detail, foot);
        if (w.ShowDialog() == true) await reload();
    }

    // ---------------------------------------------------------------- transfert (.csmx)
    public static UIElement Transfer(MainWindow main, Window owner)
    {
        var p = new StackPanel();
        p.Children.Add(Ui.Hint("Pour changer d’ordinateur sans synchronisation : un fichier avec toutes les sessions de cette machine (noms, dossiers, groupes, options), leurs conversations, les groupes, les modèles, les extensions importées et la mémoire des sessions. Copie-le sur le nouvel ordinateur (clé USB, cloud…) et importe-le ici. Rien n’est envoyé sur internet."));
        var withTx = new CheckBox { Content = "Avec les conversations (reprises avec « Reprendre » sur l’autre ordinateur)", IsChecked = true, Margin = new Thickness(0, 8, 0, 0) };
        var pw = new PasswordBox { Height = 36 }; var pw2 = new PasswordBox { Height = 36 };
        var exp = Ui.Btn("Exporter les sessions…", async (_, _) =>
        {
            if (pw.Password != pw2.Password) { MessageBox.Show(owner, "Les deux mots de passe ne correspondent pas."); return; }
            var d = new Microsoft.Win32.SaveFileDialog { Filter = "Sessions CSM|*.csmx", FileName = $"sessions-{Environment.MachineName.ToLowerInvariant()}.csmx" };
            if (d.ShowDialog(owner) != true) return;
            await main.Try(async () => { var r = await main.server.Api(HttpMethod.Post, "/api/transfer/export", new { path = d.FileName, password = pw.Password, transcripts = withTx.IsChecked == true }); MessageBox.Show(owner, $"Exporté : {(string?)r?["path"]}", "Transfert"); });
        }, "Primary");
        exp.Margin = new Thickness(0, 10, 0, 0); exp.HorizontalAlignment = HorizontalAlignment.Left;
        var ex = new StackPanel(); ex.Children.Add(CardTitle("Exporter")); ex.Children.Add(withTx);
        ex.Children.Add(Ui.Label("Mot de passe")); ex.Children.Add(pw); ex.Children.Add(Ui.Label("Confirmer")); ex.Children.Add(pw2);
        ex.Children.Add(Ui.Hint("Mot de passe conseillé : le fichier contient tes conversations. Il sera demandé à l’import.")); ex.Children.Add(exp);
        var two = new Grid { Margin = new Thickness(0, 14, 0, 0) }; two.ColumnDefinitions.Add(new ColumnDefinition()); two.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(18) }); two.ColumnDefinitions.Add(new ColumnDefinition());
        var cEx = Card(ex, 18, 12); cEx.Margin = new Thickness(0); two.Children.Add(cEx); p.Children.Add(two);

        var ipw = new PasswordBox { Height = 36 }; var info = Ui.Hint("");
        var choose = Ui.Btn("Choisir un fichier .csmx…", async (_, _) =>
        {
            var d = new Microsoft.Win32.OpenFileDialog { Filter = "Sessions CSM|*.csmx" };
            if (d.ShowDialog(owner) != true) return;
            await main.Try(async () =>
            {
                using var content = new StreamContent(File.OpenRead(d.FileName));
                await main.server.Upload("/api/transfer/upload", content);
                info.Text = $"{Path.GetFileName(d.FileName)} reçu. Saisis son mot de passe puis « Ouvrir ».";
            });
        });
        var open = Ui.Btn("Ouvrir", async (_, _) => await main.Try(async () => { var r = await main.server.Api(HttpMethod.Post, "/api/transfer/preview", new { password = ipw.Password }); info.Text = $"{r?["sessions"]?.ToString() ?? "?"} session(s) dans ce fichier."; }));
        var imp = Ui.Btn("Importer", async (_, _) => await main.Try(async () => { var r = await main.server.Api(HttpMethod.Post, "/api/transfer/import", new { password = ipw.Password }); info.Text = "Importé : " + r?.ToJsonString(); }), "Primary");
        var im = new StackPanel(); im.Children.Add(CardTitle("Importer")); choose.Margin = new Thickness(0, 8, 0, 0); choose.HorizontalAlignment = HorizontalAlignment.Left; im.Children.Add(choose);
        im.Children.Add(Ui.Label("Mot de passe du fichier")); im.Children.Add(ipw); var r2 = Ui.Row(open, imp); r2.Margin = new Thickness(-6, 10, 0, 0); im.Children.Add(r2); im.Children.Add(info);
        im.Children.Add(Ui.Hint("Une session déjà présente ici (même conversation) n’est pas ajoutée en double, et une conversation déjà présente n’est jamais remplacée. Dossier introuvable sur cet ordinateur : la session s’ouvre dans le dossier personnel. Les réglages et le code de synchro ne sont pas exportés."));
        var cIm = Card(im, 18, 12); cIm.Margin = new Thickness(0); Grid.SetColumn(cIm, 2); two.Children.Add(cIm);
        return p;
    }

    // ---------------------------------------------------------------- machines synchronisées (et pilotage)
    public static UIElement Machines(MainWindow main, Window owner)
    {
        var p = new StackPanel(); var list = new StackPanel();
        p.Children.Add(CardTitle("Machines")); p.Children.Add(list);
        async Task Load()
        {
            list.Children.Clear();
            try
            {
                var r = await main.server.Api(HttpMethod.Get, "/api/sync/machines");
                JsonArray pilots = [];
                try { pilots = await main.server.Api(HttpMethod.Get, "/api/remote/machines") as JsonArray ?? []; } catch { }
                foreach (var m in (r?["machines"] as JsonArray ?? []).OfType<JsonObject>())
                {
                    var seen = m["seen"] is JsonValue v && v.TryGetValue<double>(out var t) && t > 0 ? DateTimeOffset.FromUnixTimeMilliseconds((long)t).LocalDateTime.ToString("dd/MM HH:mm") : "jamais";
                    var me = (bool?)m["me"] == true;
                    var pilot = pilots.OfType<JsonObject>().FirstOrDefault(x => (string?)x["name"] == (string?)m["name"] && (bool?)x["remote"] == true);
                    var btns = new List<UIElement>();
                    if (pilot != null) btns.Add(Ui.Btn("Piloter", async (_, _) => await main.Try(async () =>
                    {
                        var o = await main.server.Api(HttpMethod.Post, "/api/remote/open", new { dev = (string?)pilot["dev"] });
                        if ((string?)o?["url"] is { } u) System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(u) { UseShellExecute = true });
                    }), "Primary"));
                    if (!me) btns.Add(Ui.Btn("Oublier", async (_, _) => { await main.Try(() => main.server.Api(HttpMethod.Delete, $"/api/sync/machines/{m["id"]}")); await Load(); }, "Danger"));
                    list.Children.Add(Card(RowWith(Two($"{m["name"]}{(me ? " (cette machine)" : "")}", $"{m["platform"]} · {m["version"]} · vue {seen}"), btns.ToArray())));
                }
                if (list.Children.Count == 0) list.Children.Add(Ui.Hint("Synchronisation désactivée."));
            }
            catch (Exception e) { list.Children.Add(Ui.Hint(e.Message)); }
        }
        p.Loaded += async (_, _) => await Load();
        return p;
    }
}

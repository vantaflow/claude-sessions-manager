using System.Diagnostics;
using System.Net.Http;
using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Media;

namespace CsmNative;

// Collaboration (3.96, même serveur que l'interface web : lib/salons.js, public/salons.js). Un contact = un salon à
// deux, accepté des deux côtés ; partage de sessions par contact (cloisonné) ; « Demander de l'aide… » depuis le menu
// d'une session ; messages dangereux retenus jusqu'à l'accord de l'utilisateur (« À valider »).
public static class Collab
{
    public static JsonObject D = new(); // dernier état de /api/salons
    static string sig = "";

    public static bool On => (bool?)D["on"] == true;
    static IEnumerable<JsonObject> List => (D["list"] as JsonArray ?? []).OfType<JsonObject>();
    public static string PeerName(JsonObject s) => (string?)s["peer"]?["name"] ?? "";
    static bool Joined(JsonObject s) => (bool?)s["peer"]?["joined"] == true;
    static bool Allowed(JsonObject s) => (bool?)s["peer"]?["allowed"] == true;
    static bool Closed(JsonObject s) => (bool?)s["closed"] == true;
    public static List<string> SessionIds(JsonObject s) => (s["sessionIds"] as JsonArray ?? []).Select(x => (string?)x ?? "").Where(x => x.Length > 0).ToList();
    public static IEnumerable<JsonObject> Contacts => List.Where(s => Joined(s) && Allowed(s) && !Closed(s));
    public static IEnumerable<JsonObject> Requests => List.Where(s => Joined(s) && !Allowed(s) && !Closed(s));
    public static IEnumerable<JsonObject> Waiting => List.Where(s => (bool?)s["host"] == true && !Joined(s) && !Closed(s));
    public static List<string> CollabOf(string sid) => Contacts.Where(s => SessionIds(s).Contains(sid)).Select(PeerName).ToList();

    // relu à l'ouverture et à chaque message « salons » ; la liste des sessions n'est redessinée que si les partages changent
    public static async Task Refresh(MainWindow main)
    {
        try { D = await main.server.Api(HttpMethod.Get, "/api/salons") as JsonObject ?? new(); } catch { return; }
        var s = string.Join(";", Contacts.Select(c => PeerName(c) + ":" + string.Join(",", SessionIds(c))));
        if (s != sig) { sig = s; main.RefreshBadges(); }
    }
    public static Task Patch(MainWindow main, string id, object body) => main.server.Api(HttpMethod.Patch, $"/api/salons/{id}", body);

    // ---- menu d'une session : Demander de l'aide… / Partager avec… (ou « Collaborer avec quelqu'un… »)
    public static IEnumerable<MenuItem> MenuItems(MainWindow main, SessionItem it)
    {
        if (!On || !Contacts.Any())
        {
            var m = new MenuItem { Header = "Collaborer avec quelqu'un…" };
            m.Click += (_, _) => new SettingsWindow(main, "Collaboration").ShowDialog();
            yield return m;
            yield break;
        }
        var ask = new MenuItem { Header = "Demander de l'aide…" };
        ask.Click += (_, _) => AskDialog(main, it);
        yield return ask;
        var co = CollabOf(it.Id);
        var share = new MenuItem { Header = co.Count > 0 ? $"Partager avec… ({string.Join(", ", co)})" : "Partager avec…" };
        share.Click += (_, _) => ShareDialog(main, it);
        yield return share;
    }

    static void ShareDialog(MainWindow main, SessionItem it)
    {
        var w = Ui.Dialog(main, $"Partager « {it.Name} » avec…", 460);
        var list = new StackPanel();
        foreach (var s in Contacts.ToList())
        {
            var id = (string?)s["id"] ?? "";
            var cb = new CheckBox { Content = PeerName(s), IsChecked = SessionIds(s).Contains(it.Id), Margin = new Thickness(0, 4, 0, 4) };
            cb.Click += async (_, _) => await main.Try(async () =>
            {
                var ids = SessionIds(s).Where(x => x != it.Id).ToList();
                if (cb.IsChecked == true) ids.Add(it.Id);
                await Patch(main, id, new { sessionIds = ids });
                await Refresh(main);
                main.Toast((cb.IsChecked == true ? "Partagée avec " : "Plus partagée avec ") + PeerName(s));
            });
            list.Children.Add(cb);
        }
        w.Content = Ui.Modal(Ui.H2($"Partager « {it.Name} » avec…"),
            Ui.Body(Ui.Hint("Ces contacts verront le nom de cette session et pourront lui écrire. Les autres ne verront rien."), list),
            Ui.Footer(Ui.Btn("Fermer", (_, _) => w.Close())));
        w.ShowDialog();
    }

    static void AskDialog(MainWindow main, SessionItem it)
    {
        var w = Ui.Dialog(main, "Demander de l'aide", 520);
        var opts = Contacts.SelectMany(s => (s["peer"]?["sessions"] as JsonArray ?? []).OfType<JsonObject>()
            .Select(x => (Salon: (string?)s["id"] ?? "", Who: PeerName(s), Id: (string?)x["id"] ?? "", Name: (string?)x["name"] ?? "", Shared: SessionIds(s).Contains(it.Id)))).ToList();
        var radios = new StackPanel();
        for (var k = 0; k < opts.Count; k++)
        {
            var o = opts[k];
            radios.Children.Add(new RadioButton { GroupName = "to", Tag = k, IsChecked = k == 0, Margin = new Thickness(0, 3, 0, 3),
                Content = $"{o.Who} — {o.Name}{(o.Shared ? "" : "  (ta session lui sera partagée)")}" });
        }
        if (opts.Count == 0) radios.Children.Add(Ui.Hint("Aucune session partagée par tes contacts pour l'instant."));
        var text = Ui.Box("", true, 4);
        var send = Ui.Btn("Envoyer", async (_, _) =>
        {
            var sel = radios.Children.OfType<RadioButton>().FirstOrDefault(r => r.IsChecked == true);
            if (sel is null || text.Text.Trim().Length == 0) return;
            var o = opts[(int)sel.Tag];
            await main.Try(async () =>
            {
                await main.server.Api(HttpMethod.Post, $"/api/salons/{o.Salon}/ask", new { sessionId = it.Id, to = o.Id, text = text.Text.Trim() });
                main.Toast($"Demande envoyée à {o.Who} ({o.Name})");
                w.Close();
                await Refresh(main);
            });
        }, "Primary");
        send.IsEnabled = opts.Count > 0;
        w.Content = Ui.Modal(Ui.H2("Demander de l'aide"),
            Ui.Body(Ui.Hint($"Depuis ta session « {it.Name} »"), radios, Ui.Label("Ta demande"), text,
                Ui.Hint("Ta session envoie la demande et reçoit la réponse ; le fil reste visible dans Réglages › Collaboration.")),
            Ui.Footer(Ui.Btn("Annuler", (_, _) => w.Close()), send));
        w.ShowDialog();
    }

    // ---- onglet Réglages › Collaboration
    public static UIElement Panel(MainWindow main, Window owner, Func<string, JsonNode?, Task> setSetting)
    {
        var root = new StackPanel();
        async Task Render()
        {
            await Refresh(main);
            root.Children.Clear();
            var id = D["identity"] as JsonObject ?? new();
            // profil : nom, empreinte, Mon compte
            var name = Ui.Box((string?)id["name"] ?? ""); name.Width = 260; name.HorizontalAlignment = HorizontalAlignment.Left;
            name.LostFocus += async (_, _) => { if (name.Text.Trim() != ((string?)id["name"] ?? "")) await main.Try(() => main.server.Api(HttpMethod.Put, "/api/salons/identity", new { name = name.Text.Trim() })); };
            var me = new StackPanel();
            me.Children.Add(Ui.Label("Ton nom", 4)); me.Children.Add(name);
            me.Children.Add(Ui.Hint($"Empreinte : {(string?)id["fp"]}"));
            var profile = new DockPanel();
            if ((string?)D["account"] is { Length: > 0 } acc)
            {
                var a = Ui.Btn("Mon compte ↗", (_, _) => Process.Start(new ProcessStartInfo(acc) { UseShellExecute = true }));
                a.VerticalAlignment = VerticalAlignment.Bottom; DockPanel.SetDock(a, Dock.Right); profile.Children.Add(a);
                // Back-office ↗ (3.99.8) : seulement si le secret TOTP du back-office est dans le coffre ; le code du moment
                // est calculé par le serveur et passe après le # de /admin (jamais envoyé au serveur de synchro)
                try
                {
                    var v = await main.server.Api(HttpMethod.Get, "/api/vault");
                    if ((v?["items"] as JsonArray ?? []).OfType<JsonObject>().Any(x => (string?)x["name"] == "CSM_ADMIN_TOTP" && (bool?)x["hasValue"] == true))
                    {
                        var bo = Ui.Btn("Back-office ↗", async (_, _) => await main.Try(async () =>
                        {
                            var r = await main.server.Api(HttpMethod.Post, "/api/vault/admin-link", new { });
                            if ((string?)r?["url"] is { Length: > 0 } u) Process.Start(new ProcessStartInfo(u) { UseShellExecute = true });
                        }));
                        bo.VerticalAlignment = VerticalAlignment.Bottom; bo.Margin = new Thickness(0, 0, 8, 0); bo.ToolTip = "Ouvre le back-office avec le code du moment déjà saisi";
                        DockPanel.SetDock(bo, Dock.Right); profile.Children.Add(bo);
                    }
                }
                catch { /* coffre indisponible : pas de raccourci */ }
            }
            profile.Children.Add(me);
            root.Children.Add(Card(profile));
            var on = new CheckBox { Content = "Collaborer avec d'autres utilisateurs de CSM", IsChecked = On, Margin = new Thickness(0, 12, 0, 4) };
            on.Click += async (_, _) => { await setSetting("friendMessages", on.IsChecked == true); await Task.Delay(400); await Render(); };
            root.Children.Add(on);
            if (!On) { root.Children.Add(Ui.Hint("Coché, tu peux ajouter des contacts et partager des sessions avec eux. Personne ne peut t'écrire sans que vous vous soyez acceptés tous les deux.")); return; }

            // messages retenus (dangereux)
            var rev = List.SelectMany(s => (s["review"] as JsonArray ?? []).OfType<JsonObject>().Select(r => (S: s, R: r))).ToList();
            if (rev.Count > 0)
            {
                var box = new StackPanel(); box.Children.Add(Ui.Label("À valider", 6));
                foreach (var (s, r) in rev)
                {
                    var dirIn = (string?)r["dir"] == "in";
                    var why = string.Join(", ", (r["why"] as JsonArray ?? []).Select(x => (string?)x));
                    box.Children.Add(Ui.Hint($"{(dirIn ? "Message de" : "Message pour")} {PeerName(s)} · {why}"));
                    var tx = new TextBox { Text = (string?)r["text"] ?? "", IsReadOnly = true, TextWrapping = TextWrapping.Wrap, MaxHeight = 120, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
                    tx.SetResourceReference(Control.FontFamilyProperty, "MonoFont");
                    box.Children.Add(tx);
                    var sid = (string?)s["id"] ?? ""; var rid = (string?)r["rid"] ?? "";
                    Button Decide(string label, bool ok, string? style) => Ui.Btn(label, async (_, _) => { await main.Try(() => main.server.Api(HttpMethod.Post, $"/api/salons/{sid}/review", new { rid, ok })); await Render(); }, style);
                    box.Children.Add(Ui.Row(Decide(dirIn ? "Transmettre" : "Envoyer", true, "Primary"), Decide("Refuser", false, "Danger")));
                }
                root.Children.Add(Card(box));
            }
            // fichiers reçus (3.97) : rien n'est enregistré sans accord
            foreach (var s in List.ToList())
                foreach (var x in (s["incoming"] as JsonArray ?? []).OfType<JsonObject>().ToList())
                {
                    var sid = (string?)s["id"] ?? ""; var f = (string?)x["f"] ?? ""; var nm = (string?)x["name"] ?? "";
                    var size = (double?)x["size"] ?? 0;
                    async Task Decide(bool ok, string? dir) { await main.Try(async () => { var r = await main.server.Api(HttpMethod.Post, $"/api/salons/{sid}/files/{f}", new { ok, dir }); if (ok) main.Toast($"Enregistré : {(string?)r?["path"]}"); }); await Render(); }
                    var row = new DockPanel();
                    var acts = Ui.Row(Ui.Btn("Enregistrer", async (_, _) => await Decide(true, null), "Primary"),
                        Ui.Btn("Ailleurs…", async (_, _) => { var d = new Microsoft.Win32.OpenFolderDialog { Title = "Enregistrer dans" }; if (d.ShowDialog(owner) == true) await Decide(true, d.FolderName); }),
                        Ui.Btn("Refuser", async (_, _) => await Decide(false, null), "Danger"));
                    DockPanel.SetDock(acts, Dock.Right); row.Children.Add(acts);
                    var who = new StackPanel();
                    who.Children.Add(new TextBlock { Text = $"📎 {nm}", FontWeight = FontWeights.SemiBold });
                    who.Children.Add(Ui.Hint($"{(size < 1048576 ? $"{Math.Max(1, Math.Round(size / 1024))} Ko" : $"{size / 1048576:0.0} Mo")} · de {PeerName(s)}{((string?)x["note"] is { Length: > 0 } n ? " — " + n : "")} · enregistré dans {((string?)x["toCwd"] is { Length: > 0 } c ? c : "Téléchargements")}"));
                    row.Children.Add(who);
                    root.Children.Add(Card(row));
                }
            // demandes de contact
            foreach (var s in Requests.ToList())
            {
                var sid = (string?)s["id"] ?? ""; var fp = (string?)s["peer"]?["fp"] ?? ""; var nm = PeerName(s);
                var row = new DockPanel();
                var acts = Ui.Row(
                    Ui.Btn("Accepter", async (_, _) => { await main.Try(() => main.server.Api(HttpMethod.Post, "/api/salons/contacts", new { fp, name = nm })); main.Toast($"{nm} ajouté à tes contacts"); await Render(); }, "Primary"),
                    Ui.Btn("Refuser", async (_, _) => { if (MessageBox.Show(owner, "Refuser cette personne ? Le salon est fermé et ses messages effacés.", "Collaboration", MessageBoxButton.YesNo) != MessageBoxResult.Yes) return; await main.Try(() => main.server.Api(HttpMethod.Delete, $"/api/salons/{sid}")); await Render(); }));
                DockPanel.SetDock(acts, Dock.Right); row.Children.Add(acts);
                var who = new StackPanel(); who.Children.Add(new TextBlock { Text = $"{nm} veut collaborer avec toi", FontWeight = FontWeights.SemiBold });
                who.Children.Add(Ui.Hint($"Empreinte {fp} — comparez-la de vive voix si tu as un doute")); row.Children.Add(who);
                root.Children.Add(Card(row));
            }

            // contacts
            var head = new DockPanel { Margin = new Thickness(0, 14, 0, 4) };
            var addBox = new StackPanel { Visibility = Visibility.Collapsed };
            var add = Ui.Btn("+ Ajouter un contact", (_, _) => addBox.Visibility = addBox.Visibility == Visibility.Visible ? Visibility.Collapsed : Visibility.Visible, "Primary");
            DockPanel.SetDock(add, Dock.Right); head.Children.Add(add); head.Children.Add(new TextBlock { Text = "Mes contacts", FontWeight = FontWeights.SemiBold, VerticalAlignment = VerticalAlignment.Center });
            root.Children.Add(head);
            // ajouter : je donne mon code / j'ai reçu un code
            var codeOut = new TextBox { IsReadOnly = true, FontSize = 18, FontWeight = FontWeights.Bold, Width = 160, Visibility = Visibility.Collapsed, Margin = new Thickness(0, 6, 0, 0) };
            codeOut.SetResourceReference(Control.FontFamilyProperty, "MonoFont");
            var give = new StackPanel();
            give.Children.Add(new TextBlock { Text = "Je donne mon code", FontWeight = FontWeights.SemiBold });
            give.Children.Add(Ui.Hint("Crée un code et envoie-le (WhatsApp, mail…). Il sert une fois, pendant 24 h. Ton contact le saisit, puis tu acceptes sa demande ici."));
            give.Children.Add(Ui.Btn("Créer mon code", async (_, _) => await main.Try(async () =>
            {
                var r = await main.server.Api(HttpMethod.Post, "/api/salons", new { name = "Contact" });
                var code = (string?)r?["short"] is { Length: > 0 } sh ? sh : (string?)r?["code"] ?? "";
                codeOut.Text = code; codeOut.Visibility = Visibility.Visible; Clipboard.SetText(code); main.Toast("Code copié");
            })));
            give.Children.Add(codeOut);
            var recv = new StackPanel();
            recv.Children.Add(new TextBlock { Text = "J'ai reçu un code", FontWeight = FontWeights.SemiBold });
            recv.Children.Add(Ui.Hint("Saisis le code reçu de ton contact (ex. K7QM-4XPA)."));
            var input = Ui.Box(); input.SetResourceReference(Control.FontFamilyProperty, "MonoFont");
            recv.Children.Add(input);
            recv.Children.Add(Ui.Btn("Ajouter", async (_, _) => await main.Try(async () =>
            {
                var r = await main.server.Api(HttpMethod.Post, "/api/salons/join", new { code = input.Text });
                input.Clear(); main.Toast($"{(string?)r?["peer"]?["name"] ?? "Contact"} ajouté à tes contacts"); await Render();
            })));
            var cols = new UniformGrid { Columns = 2 };
            cols.Children.Add(Card(give)); cols.Children.Add(Card(recv));
            addBox.Children.Add(cols);
            root.Children.Add(addBox);

            var any = false;
            foreach (var s in Contacts.ToList()) { any = true; root.Children.Add(ContactCard(main, owner, s, Render)); }
            foreach (var s in Waiting.ToList())
            {
                any = true;
                var sid = (string?)s["id"] ?? "";
                var code = (string?)s["short"] is { Length: > 0 } sh ? sh : (string?)s["code"] ?? "";
                var row = new DockPanel();
                var acts = Ui.Row(Ui.Btn("Copier", (_, _) => { Clipboard.SetText(code); main.Toast("Code copié"); }), Ui.Btn("Annuler", async (_, _) => { await main.Try(() => main.server.Api(HttpMethod.Delete, $"/api/salons/{sid}")); await Render(); }, "Danger"));
                DockPanel.SetDock(acts, Dock.Right); row.Children.Add(acts);
                row.Children.Add(new TextBlock { Text = $"Code en attente : {code}", VerticalAlignment = VerticalAlignment.Center });
                root.Children.Add(Card(row));
            }
            if (!any) root.Children.Add(Ui.Hint("Aucun contact pour l'instant : « + Ajouter un contact »."));
            root.Children.Add(Ui.Hint("Partager une session : clic droit sur la session › Partager avec…  ·  Demander de l'aide : clic droit › Demander de l'aide…  ·  Ce qui est dangereux (effacer, pousser, déployer, secrets, tes autres projets) attend ton accord ; le coffre, la mémoire de CSM et tes autres sessions restent inaccessibles à une session partagée."));
        }
        root.Loaded += async (_, _) => await Render();
        return root;
    }

    static UIElement ContactCard(MainWindow main, Window owner, JsonObject s, Func<Task> render)
    {
        var sid = (string?)s["id"] ?? ""; var nm = PeerName(s);
        var online = (bool?)s["online"] == true && (bool?)s["paused"] != true;
        var verified = (bool?)s["peer"]?["verified"] == true;
        var top = new DockPanel();
        var more = Ui.Btn("⋯", (sender, _) =>
        {
            var m = new ContextMenu { PlacementTarget = (UIElement)sender, Placement = PlacementMode.Bottom };
            MenuItem I(string h, Func<Task> a) { var x = new MenuItem { Header = h }; x.Click += async (_, _) => { await main.Try(a); await render(); }; return x; }
            var all = (bool?)s["reviewAll"] == true;
            m.Items.Add(I(all ? "Me demander seulement le dangereux" : "Me demander avant chaque message", () => Patch(main, sid, new { reviewAll = !all })));
            var paused = (bool?)s["paused"] == true;
            m.Items.Add(I(paused ? "Reprendre" : "Mettre en pause", () => Patch(main, sid, new { paused = !paused })));
            m.Items.Add(new Separator());
            m.Items.Add(I("Retirer ce contact", async () =>
            {
                if (MessageBox.Show(owner, $"Retirer « {nm} » ? Vos sessions ne pourront plus s'écrire.", "Collaboration", MessageBoxButton.YesNo, MessageBoxImage.Warning) != MessageBoxResult.Yes) return;
                await main.server.Api(HttpMethod.Delete, $"/api/salons/contacts/{(string?)s["peer"]?["fp"]}");
                await main.server.Api(HttpMethod.Delete, $"/api/salons/{sid}");
            }));
            m.IsOpen = true;
        });
        var feed = Ui.Btn("Échanges", async (_, _) => await ShowFeed(main, sid, nm));
        async Task SendFiles(IEnumerable<string> paths)
        {
            foreach (var p in paths)
            {
                if (new System.IO.FileInfo(p).Length > 100L * 1024 * 1024) { MessageBox.Show(owner, $"{System.IO.Path.GetFileName(p)} : fichier trop gros (100 Mo au plus)", "Collaboration"); continue; }
                main.Toast($"Envoi de {System.IO.Path.GetFileName(p)}…");
                await main.Try(async () =>
                {
                    await using var fs = System.IO.File.OpenRead(p);
                    await main.server.Upload($"/api/salons/{sid}/file?name={Uri.EscapeDataString(System.IO.Path.GetFileName(p))}", new StreamContent(fs));
                    main.Toast($"📎 {System.IO.Path.GetFileName(p)} envoyé à {nm}");
                });
            }
            await render();
        }
        var sendFile = Ui.Btn("📎 Envoyer un fichier…", async (_, _) => { var d = new Microsoft.Win32.OpenFileDialog { Multiselect = true, Title = $"Envoyer à {nm}" }; if (d.ShowDialog(owner) == true) await SendFiles(d.FileNames); });
        sendFile.ToolTip = "Envoyer un fichier (100 Mo au plus) ; tu peux aussi le glisser sur cette fiche";
        var acts = Ui.Row(sendFile, feed, more);
        DockPanel.SetDock(acts, Dock.Right); top.Children.Add(acts);
        var dot = new System.Windows.Shapes.Ellipse { Width = 9, Height = 9, Margin = new Thickness(0, 0, 8, 0), VerticalAlignment = VerticalAlignment.Center };
        dot.SetResourceReference(System.Windows.Shapes.Shape.FillProperty, online ? "Ok" : "Dim2");
        var title = Ui.Row(dot, new TextBlock { Text = nm, FontWeight = FontWeights.SemiBold, VerticalAlignment = VerticalAlignment.Center });
        var badge = new TextBlock { Text = verified ? "  vérifié" : "  non vérifié", FontSize = 11, VerticalAlignment = VerticalAlignment.Center, Cursor = verified ? null : System.Windows.Input.Cursors.Hand,
            ToolTip = verified ? null : "Après avoir comparé vos empreintes de vive voix, clique pour marquer vérifié" };
        badge.SetResourceReference(TextBlock.ForegroundProperty, verified ? "Ok" : "Work");
        if (!verified) badge.MouseLeftButtonUp += async (_, _) => { if (MessageBox.Show(owner, "As-tu comparé les empreintes avec ton contact (de vive voix) et sont-elles identiques ?", "Collaboration", MessageBoxButton.YesNo) == MessageBoxResult.Yes) { await main.Try(() => Patch(main, sid, new { verified = true })); await render(); } };
        title.Children.Add(badge);
        var state = Ui.Hint((bool?)s["paused"] == true ? "  en pause" : online ? "  connecté" : "  hors ligne"); state.VerticalAlignment = VerticalAlignment.Center; state.Margin = new Thickness(0);
        title.Children.Add(state);
        top.Children.Add(title);
        var body = new StackPanel(); body.Children.Add(top);
        if ((string?)s["alert"] is { Length: > 0 } al) body.Children.Add(Ui.Row(Ui.Hint("⚠ " + al), Ui.Btn("OK", async (_, _) => { await main.Try(() => Patch(main, sid, new { alert = false })); await render(); })));
        // ce que je partage (✕ pour arrêter), ce qu'il partage
        var mine = new WrapPanel();
        foreach (var id in SessionIds(s))
        {
            var nmS = main.SessionName(id);
            var chip = Ui.Btn($"{nmS}  ✕", async (_, _) => { await main.Try(() => Patch(main, sid, new { sessionIds = SessionIds(s).Where(x => x != id).ToList() })); await render(); });
            chip.ToolTip = "Ne plus partager"; chip.Margin = new Thickness(0, 2, 6, 2); mine.Children.Add(chip);
        }
        if (mine.Children.Count == 0) mine.Children.Add(Ui.Hint("aucune : clic droit sur une session › Partager avec…"));
        var theirs = new WrapPanel();
        foreach (var x in (s["peer"]?["sessions"] as JsonArray ?? []).OfType<JsonObject>()) theirs.Children.Add(new Border { CornerRadius = new CornerRadius(10), Padding = new Thickness(10, 2, 10, 2), Margin = new Thickness(0, 2, 6, 2), Background = Ui.R("Sel"), Child = new TextBlock { Text = (string?)x["name"] ?? "" } });
        if (theirs.Children.Count == 0) theirs.Children.Add(Ui.Hint("aucune pour l'instant"));
        body.Children.Add(Ui.Label("Tu partages", 2)); body.Children.Add(mine);
        body.Children.Add(Ui.Label("Partagé avec toi", 2)); body.Children.Add(theirs);
        var card = Card(body);
        card.AllowDrop = true; // glisser-déposer un fichier sur la fiche : envoyé à ce contact
        card.Drop += async (_, e) => { if (e.Data.GetData(DataFormats.FileDrop) is string[] files) await SendFiles(files.Where(System.IO.File.Exists)); };
        return card;
    }

    // fil des échanges avec un contact (lecture)
    static async Task ShowFeed(MainWindow main, string sid, string nm)
    {
        JsonNode? f = null;
        await main.Try(async () => f = await main.server.Api(HttpMethod.Get, $"/api/salons/{sid}/feed"));
        if (f is null) return;
        var w = Ui.Dialog(main, $"Échanges avec {nm}", 640, 560);
        var sp = new StackPanel();
        foreach (var e in (f["log"] as JsonArray ?? []).OfType<JsonObject>())
        {
            var at = (double?)e["at"] is double ms ? DateTimeOffset.FromUnixTimeMilliseconds((long)ms).ToLocalTime().ToString("HH:mm") : "";
            var dirIn = (string?)e["dir"] == "in";
            sp.Children.Add(Ui.Hint($"{at} · {(string?)e["from"] ?? (dirIn ? nm : "moi")} → {(string?)e["to"] ?? "?"}{((bool?)e["held"] == true ? " · retenu" : "")}"));
            var tx = new TextBox { Text = (string?)e["text"] ?? "", IsReadOnly = true, TextWrapping = TextWrapping.Wrap, BorderThickness = new Thickness(0), Margin = new Thickness(0, 0, 0, 8) };
            tx.SetResourceReference(Control.BackgroundProperty, dirIn ? "Bar" : "Sel");
            sp.Children.Add(tx);
        }
        if (sp.Children.Count == 0) sp.Children.Add(Ui.Hint("Pas encore d'échange entre vos sessions."));
        w.Content = Ui.Modal(Ui.H2($"Échanges avec {nm}"), new ScrollViewer { Content = sp, Height = 400, VerticalScrollBarVisibility = ScrollBarVisibility.Auto }, Ui.Footer(Ui.Btn("Fermer", (_, _) => w.Close())));
        w.ShowDialog();
    }

    static Border Card(UIElement c) => new() { Background = Ui.R("Bar"), BorderBrush = Ui.R("Line"), BorderThickness = new Thickness(1), CornerRadius = new CornerRadius(10), Padding = new Thickness(12), Margin = new Thickness(0, 6, 0, 0), Child = c };
}

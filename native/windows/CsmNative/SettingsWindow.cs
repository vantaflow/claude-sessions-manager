using System.Globalization;
using System.Net.Http;
using System.Text;
using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Media;

namespace CsmNative;

// Réglages (organisation de la 3.98, comme l'interface web) : barre latérale en 4 groupes, pages en cartes (un réglage
// par ligne, aide grise dessous, commande à droite), options rares repliées sous « Avancé », Bibliothèque et Maintenance
// en sous-onglets, recherche dans tous les réglages. Enregistré à chaque changement (PUT /api/settings).
public sealed class SettingsWindow : Screen
{
    // (page, carte, clé, titre, type, options « valeur=libellé|… » ou bornes, aide) ; carte « Avancé » = repliée
    static readonly (string Page, string Card, string Key, string Label, string Kind, string Opts, string Hint)[] Defs =
    [
        ("Général", "Langue et apparence", "lang", "Langue", "enum", "auto=Automatique|fr=Français|en=English", ""),
        ("Général", "Langue et apparence", "replyLanguage", "Langue des réponses de Claude", "enum", "app=Celle de l'interface|fr=Français|en=English|es=Español|ar=العربية|de=Deutsch|it=Italiano|pt=Português|claude=Réglage de Claude Code", ""),
        ("Général", "Langue et apparence", "theme", "Thème", "enum", "system=Système (suit Windows / macOS)|light=Clair|dark=Sombre", ""),
        ("Général", "Langue et apparence", "compactSidebar", "Barre latérale compacte", "bool", "", ""),
        ("Général", "Application", "closeToTray", "Garder l'app dans la zone de notification à la fermeture", "bool", "", "Sinon l'app se ferme ; les sessions continuent dans tous les cas."),
        ("Général", "Application", "autoUpdate", "Mises à jour automatiques", "bool", "", ""),
        ("Général", "Application", "autoRestart", "Installer la mise à jour et redémarrer tout seul", "bool", "", "Fenêtre réduite, en arrière-plan ou après 5 min d'inactivité ; jamais pendant qu'une session travaille."),

        ("Sessions", "Nouvelle session", "defaultModel", "Modèle par défaut", "enum", "opus=opus|sonnet=sonnet|haiku=haiku|=défaut Claude Code", ""),
        ("Sessions", "Nouvelle session", "defaultMode", "Mode par défaut", "enum", "=par défaut|acceptEdits=acceptEdits|plan=plan|bypassPermissions=bypassPermissions", ""),
        ("Sessions", "Nouvelle session", "worktreeDefault", "Proposer un worktree git par défaut dans un dépôt", "bool", "", ""),
        ("Sessions", "Nouvelle session", "editor", "Éditeur pour « Ouvrir dans »", "enum", "auto=Automatique|code=VS Code|cursor=Cursor|windsurf=Windsurf|zed=Zed|idea=IntelliJ IDEA|subl=Sublime Text|custom=Commande personnalisée", ""),
        ("Sessions", "Nouvelle session", "editorCommand", "Commande personnalisée", "text", "", "Avec {path} pour le dossier."),
        ("Sessions", "Veille", "sleepMinutes", "Mettre en veille une session au repos depuis", "enum", "0=Jamais|15=15 min|30=30 min|60=1 h|120=2 h|240=4 h", "Une session en veille libère la mémoire de son Claude et reste dans la liste ; elle reprend sa conversation dès que tu l'affiches."),
        ("Sessions", "Veille", "sleepOnPressure", "Mémoire presque pleine : mettre en veille sans attendre", "bool", "", "Les sessions au repos depuis le plus longtemps d'abord."),
        ("Sessions", "Claude Code", "trustFolders", "Faire confiance au dossier de chaque session", "bool", "", "Plus de « Do you trust the files in this folder? » au lancement."),
        ("Sessions", "Claude Code", "autoCompactWindow", "Compactage automatique", "enum", "model=Fenêtre complète du modèle (recommandé)|400000=Vers 400 000 tokens|200000=Vers 200 000 tokens|claude=Réglage de Claude Code", "Compactage en boucle : souvent une fenêtre trop petite imposée par CLAUDE_CODE_AUTO_COMPACT_WINDOW."),
        ("Sessions", "Claude Code", "chromeAll", "Claude in Chrome dans toutes les sessions", "bool", "", "Lance chaque session avec --chrome (extension Claude in Chrome requise)."),
        ("Sessions", "Claude Code", "remoteAll", "Rendre toutes les sessions joignables (Remote Control)", "bool", "", "Chaque session apparaît dans l'app Claude (onglet Code) et sur claude.ai/code."),
        ("Sessions", "Avancé", "peerMessages", "Accepter les messages entre sessions", "bool", "", "Même si leurs modes d'autorisation diffèrent."),
        ("Sessions", "Avancé", "peerMachines", "Aussi avec les sessions de mes autres machines", "bool", "", "Avec la synchronisation : écrire à une session d'une autre machine, ou la réveiller."),
        ("Sessions", "Avancé", "csmContext", "Dire à chaque session qu'elle tourne dans CSM", "bool", "", "Avec ses règles : autres sessions en parallèle, ne jamais arrêter CSM, veille, mémoire, coffre."),
        ("Sessions", "Avancé", "rtk", "RTK : moins de tokens sur les commandes de Claude", "bool", "", ""),
        ("Sessions", "Avancé", "commitSignature", "Signer les commits et les PR faits par Claude", "bool", "", "Co-Authored-By: Claude…, « Generated with Claude Code ». Décoché : aucune signature."),
        ("Sessions", "Avancé", "spinnerDarija", "Messages d'attente de Claude en darija", "bool", "", "« Kan-khemem a sahbi… » au lieu de « Thinking… »."),

        ("Terminal", "Texte", "fontSize", "Taille du texte", "int", "9,28", ""),
        ("Terminal", "Texte", "fontFamily", "Police", "text", "", "Par exemple Cascadia Mono, Consolas. Vide : Cascadia Mono."),
        ("Terminal", "Affichage", "classicTerminal", "Affichage classique de Claude Code", "bool", "", "Molette, historique gardé et recherche dans le terminal ; décoché : son affichage plein écran."),
        ("Terminal", "Affichage", "keepScrollback", "Garder l'historique quand Claude efface l'écran", "bool", "", "Compaction, /clear : il reste en remontant dans le terminal."),

        ("Notifications", "Alertes", "notifications", "Notifications système", "bool", "", "Quand une session attend ta réponse ou a fini (seulement si tu ne la regardes pas)."),
        ("Notifications", "Alertes", "sound", "Son", "enum", "off=Aucun|soft=Discret|bell=Clochette", ""),
        ("Notifications", "Alertes", "dnd", "Ne pas déranger", "bool", "", "Ni notification ni son."),
        ("Notifications", "Rappels", "waitingMinutes", "Rappel si une session attend depuis (min)", "int", "0,240", "0 = jamais."),
        ("Notifications", "Rappels", "longRunMinutes", "Alerte si une session travaille plus de (min)", "int", "0,600", "0 = jamais."),

        ("Quotas", "Affichage", "statusLine", "Quotas sous chaque session", "bool", "", "5 h et 7 jours, avec l'heure de réinitialisation (si tu n'as pas ta propre barre d'état Claude Code)."),
        ("Quotas", "File d’attente", "queueQuotaPause", "Mettre la file d'attente en pause près de la limite", "bool", "", "Limite des 5 h ; reprise à la réinitialisation."),
        ("Quotas", "File d’attente", "queueQuotaThreshold", "Seuil de la pause", "enum", "80=80 %|90=90 %|95=95 %|99=99 %", ""),
        ("Quotas", "File d’attente", "queueResumeAfterLimit", "Relancer les sessions coupées par la limite", "bool", "", "À la réinitialisation, elles reçoivent « continue »."),
        ("Quotas", "Connexion à Claude", "authReminder", "Prévenir avant l'expiration de la connexion à Claude", "bool", "", "Et la renouveler en un clic."),
        ("Quotas", "Connexion à Claude", "authWarnDays", "Prévenir combien de jours avant", "int", "1,30", ""),
        ("Quotas", "Connexion à Claude", "authAutoRenew", "Renouveler tout seul une connexion expirée", "bool", "", "Le navigateur s’ouvre sur la page de Claude : il ne reste qu’à autoriser."),

        ("Synchronisation", "Quoi synchroniser", "syncTranscripts", "Conversations", "bool", "", "Historique et contexte, chiffrés."),
        ("Synchronisation", "Quoi synchroniser", "syncGroups", "Groupes", "bool", "", "Groupes vides compris, dans l'ordre."),
        ("Synchronisation", "Quoi synchroniser", "syncTemplates", "Modèles de session", "bool", "", "Chiffrés."),
        ("Synchronisation", "Quoi synchroniser", "syncPlugins", "Plugins Claude Code", "bool", "", "Les mêmes sur toutes les machines."),
        ("Synchronisation", "Quoi synchroniser", "syncUsage", "Usage de Claude", "bool", "", "Temps, coût et tokens, chiffrés ; jamais de conversation."),
        ("Synchronisation", "Quoi synchroniser", "syncExtensions", "Extensions importées", "bool", "", "Installées sur les autres machines, chiffrées."),
        ("Synchronisation", "Quoi synchroniser", "syncSessionMemory", "Mémoire des sessions", "bool", "", "Chiffrée."),
        ("Synchronisation", "Quoi synchroniser", "syncSecrets", "Coffre", "bool", "", "PAT et tokens de services, chiffrés de bout en bout."),
        ("Synchronisation", "Quoi synchroniser", "syncClaudeRules", "Règles de Claude", "bool", "", "~/.claude/CLAUDE.md, ~/.claude/rules."),
        ("Synchronisation", "Quoi synchroniser", "syncClaudeSkills", "Skills de Claude", "bool", "", "~/.claude/skills."),
        ("Synchronisation", "Quoi synchroniser", "syncClaudeAgents", "Agents et commandes", "bool", "", "~/.claude/agents, ~/.claude/commands."),
        ("Synchronisation", "Quoi synchroniser", "syncClaudeMemory", "Notes de Claude Code", "bool", "", "Dossiers memory/ de ~/.claude/projects."),
        ("Synchronisation", "Avancé", "syncMinutes", "Synchroniser automatiquement toutes les", "enum", "5=5 min|10=10 min|30=30 min|60=1 h", "Tes changements partent tout de suite ; l'intervalle règle la récupération de ceux des autres machines."),
        ("Synchronisation", "Avancé", "claudeSyncReview", "Me demander avant d'appliquer les règles, skills, agents et plugins reçus", "bool", "", ""),
        ("Synchronisation", "Avancé", "syncMachine", "Nom de cette machine", "text", "", ""),
        ("Synchronisation", "Avancé", "syncRoots", "Racines de dossiers (une par ligne, alias=chemin)", "lines", "", "Le dossier personnel est reconnu tout seul ({home}). Même alias sur chaque machine (ex. code=D:\\dev sur le PC, code=~/dev sur le Mac)."),
        ("Synchronisation", "Avancé", "syncServer", "Serveur de synchro", "text", "", "Vide = serveur par défaut."),
        ("Synchronisation", "Avancé", "remoteControl", "Autoriser le pilotage de cette machine depuis mes autres machines", "bool", "", ""),

        ("Sécurité", "Verrouillage", "lockOnHide", "Reverrouiller les sessions quand la fenêtre est réduite ou masquée", "bool", "", ""),
        ("Sécurité", "Verrouillage", "autoLockMinutes", "Reverrouiller après une inactivité de (min)", "int", "0,240", "0 = jamais."),

        ("Mémoire", "Mémoire IA", "memoryAI", "Mémoire IA (recommandé)", "bool", "", "À la fin de chaque session, Haiku écrit un résumé fiable et retient décisions, corrections et choses à faire ; la session suivante du dossier le reçoit. Coût : une petite part de ton quota."),

        ("Qualité du code", "Sonar", "sonar", "Analyser le code écrit par Claude à la fin de chaque tour", "bool", "", "Règles Sonar, sur cette machine ; Claude corrige les problèmes avant de rendre la main. Le moteur s'installe à la première activation (environ 250 Mo)."),
        ("Qualité du code", "Sonar", "sonarMaxTries", "Corrections demandées à Claude au plus, par tour", "int", "1,10", ""),
        ("Qualité du code", "Sonar", "sonarIgnore", "Règles ignorées", "text", "", "Par exemple S1220,S3903."),
    ];

    // barre latérale : (groupe, page, icône Segoe) ; Bibliothèque et Maintenance regroupent des sous-pages
    static readonly (string Group, string Page, string Icon)[] Nav =
    [
        ("Préférences", "Général", "\uE713"), ("Préférences", "Sessions", "\uE8A9"), ("Préférences", "Terminal", "\uE756"), ("Préférences", "Notifications", "\uEA8F"), ("Préférences", "Quotas", "\uEC48"),
        ("Données et partage", "Synchronisation", "\uE895"), ("Données et partage", "Collaboration", "\uE716"), ("Données et partage", "Sécurité", "\uE72E"), ("Données et partage", "Mémoire", "\uE8F1"),
        ("Outils", "Qualité du code", "\uE73E"), ("Outils", "Bibliothèque", "\uE8F1"),
        ("Aide", "Maintenance", "\uE90F"), ("Aide", "À propos", "\uE946"),
    ];
    static readonly Dictionary<string, string[]> Groups = new()
    {
        ["Bibliothèque"] = ["Modèles de session", "Prompts", "Extensions", "Tâches programmées"],
        ["Maintenance"] = ["Export / import", "Diagnostic", "Journaux"],
    };
    static readonly Dictionary<string, string> Leads = new()
    {
        ["Général"] = "L’essentiel : langue, apparence, mises à jour.",
        ["Sessions"] = "Comment les nouvelles sessions démarrent et vivent.",
        ["Terminal"] = "Lecture et confort du terminal.",
        ["Notifications"] = "Être prévenu sans être dérangé.",
        ["Quotas"] = "Tes limites Claude et ce que fait la file d’attente.",
        ["Synchronisation"] = "Tes sessions sur toutes tes machines, chiffrées.",
        ["Sécurité"] = "Verrouillage des sessions et que faire si un ordinateur est perdu.",
        ["Mémoire"] = "Ce que tes sessions retiennent d’une fois sur l’autre.",
        ["Qualité du code"] = "Sonar analyse le code écrit par Claude à la fin de chaque tour ; Claude corrige avant de rendre la main.",
        ["Bibliothèque"] = "Modèles de session, prompts, extensions et tâches programmées.",
        ["Maintenance"] = "Changer d’ordinateur sans synchronisation, diagnostiquer un problème.",
    };
    // anciens noms d'onglets (appels existants : palette, notifications, Collab.cs)
    static readonly Dictionary<string, string> Aliases = new() { ["Transfert"] = "Export / import", ["Modèles"] = "Modèles de session", ["Alertes"] = "Notifications" };

    JsonObject st = new();
    readonly StackPanel nav = new();
    readonly List<(Border Box, TextBlock Text, TextBlock Ic, string Page)> navItems = [];
    readonly List<(TextBlock H, string Group)> navHeads = [];
    readonly ContentControl pane = new();
    readonly ScrollViewer scroller;
    readonly TextBox search = Ui.Box();
    string current = "Général";

    public SettingsWindow(MainWindow owner, string? tab = null) : base(owner, "Réglages", 1100, 820)
    {
        // hauteur adaptée à l'écran (3.98.2) : jamais plus haute que la zone de travail
        var work = SystemParameters.WorkArea;
        Height = Math.Min(820, work.Height - 32); Width = Math.Min(1100, work.Width - 32);
        current = Resolve(tab ?? "Général");
        this.SetResourceReference(BackgroundProperty, "Bg");
        string? group = null;
        foreach (var (g, page, icon) in Nav)
        {
            if (g != group)
            {
                group = g;
                var h = new TextBlock { Text = g.ToUpperInvariant(), FontSize = 11, FontWeight = FontWeights.SemiBold, Margin = new Thickness(12, navHeads.Count == 0 ? 2 : 14, 0, 4) };
                h.SetResourceReference(TextBlock.ForegroundProperty, "Muted");
                navHeads.Add((h, g)); nav.Children.Add(h);
            }
            var ic = new TextBlock { Text = icon, FontFamily = PaletteWindow.Icons, FontSize = 13, Width = 22, VerticalAlignment = VerticalAlignment.Center };
            var tx = new TextBlock { Text = page, VerticalAlignment = VerticalAlignment.Center };
            var b = new Border { Height = 34, CornerRadius = new CornerRadius(7), Padding = new Thickness(10, 0, 10, 0), Margin = new Thickness(0, 0, 0, 2), Cursor = System.Windows.Input.Cursors.Hand, Background = Brushes.Transparent, Child = Ui.Row(ic, tx) };
            var p = page;
            b.MouseLeftButtonUp += (_, _) => { search.Text = ""; Select(Groups.TryGetValue(p, out var sub) ? sub[0] : p); };
            navItems.Add((b, tx, ic, page)); nav.Children.Add(b);
        }
        // barre latérale : tout s'affiche sans barre de défilement ; elle se resserre quand la fenêtre est basse
        var navScroll = new ScrollViewer { Content = nav, VerticalScrollBarVisibility = ScrollBarVisibility.Hidden };
        var side = new Border { Width = 230, Padding = new Thickness(8, 10, 8, 10), BorderThickness = new Thickness(0, 0, 1, 0), Child = navScroll };
        side.SetResourceReference(Border.BackgroundProperty, "Panel"); side.SetResourceReference(Border.BorderBrushProperty, "Line");
        side.SizeChanged += (_, _) => FitNav(side.ActualHeight - 20);

        var title = new TextBlock { Text = "Réglages", FontSize = 16, FontWeight = FontWeights.SemiBold, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 20, 0) };
        search.Width = 380; search.Height = 32; search.VerticalContentAlignment = VerticalAlignment.Center;
        search.TextChanged += (_, _) => { if (Fold(search.Text).Trim().Length >= 2) ShowSearch(); else Select(current); };
        search.PreviewKeyDown += (_, e) => { if (e.Key == System.Windows.Input.Key.Escape && search.Text.Length > 0) { e.Handled = true; search.Text = ""; } };
        var header = new Border { Height = 56, Padding = new Thickness(20, 0, 20, 0), BorderThickness = new Thickness(0, 0, 0, 1), Child = Ui.Row(title, Ui.Placeholder(search, "Rechercher un réglage (ex. veille, quota, langue)…")) };
        header.SetResourceReference(Border.BackgroundProperty, "Panel"); header.SetResourceReference(Border.BorderBrushProperty, "Line");
        scroller = new ScrollViewer { Content = pane, VerticalScrollBarVisibility = ScrollBarVisibility.Auto, Padding = new Thickness(32, 22, 32, 24) };
        var root = new DockPanel();
        DockPanel.SetDock(header, Dock.Top); root.Children.Add(header);
        DockPanel.SetDock(side, Dock.Left); root.Children.Add(side);
        root.Children.Add(scroller);
        Content = root;
        Loaded += async (_, _) => { try { st = await main.server.Api(HttpMethod.Get, "/api/settings") as JsonObject ?? new(); } catch { } Select(current); };
    }

    static string Resolve(string tab)
    {
        if (Aliases.TryGetValue(tab, out var a)) tab = a;
        return Nav.Any(n => n.Page == tab) || Groups.Values.Any(v => v.Contains(tab)) ? tab : "Général";
    }
    static string NavPageOf(string page) => Groups.FirstOrDefault(g => g.Value.Contains(page)).Key ?? page;

    // hauteur des entrées selon la place : 34 px, puis 28, puis 24 ; titres de groupe resserrés
    void FitNav(double have)
    {
        foreach (var h in new[] { 34.0, 30, 27, 24 })
        {
            var need = navItems.Count * (h + 2) + navHeads.Count * (h >= 30 ? 32 : 22);
            if (need <= have || h == 24)
            {
                foreach (var (b, _, _, _) in navItems) b.Height = h;
                for (var i = 0; i < navHeads.Count; i++) navHeads[i].H.Margin = new Thickness(12, i == 0 ? 2 : (h >= 30 ? 14 : 6), 0, h >= 30 ? 4 : 2);
                return;
            }
        }
    }

    void Select(string page)
    {
        current = page;
        var navPage = NavPageOf(page);
        foreach (var (b, t, ic, p) in navItems)
        {
            var on = p == navPage;
            if (on) b.SetResourceReference(Border.BackgroundProperty, "Sel"); else { b.ClearValue(Border.BackgroundProperty); b.Background = Brushes.Transparent; }
            t.SetResourceReference(TextBlock.ForegroundProperty, on ? "Fg" : "Dim"); ic.SetResourceReference(TextBlock.ForegroundProperty, on ? "Fg" : "Muted");
            t.FontWeight = on ? FontWeights.SemiBold : FontWeights.Normal;
        }
        Show(page);
        scroller.ScrollToTop();
    }

    Border? editorCmdRow;
    bool fillingEditors;
    async Task FillEditors(ComboBox combo, List<string[]> opts, string cur)
    {
        JsonArray eds; try { eds = await main.server.Api(HttpMethod.Get, "/api/editors") as JsonArray ?? []; } catch { return; }
        fillingEditors = true;
        try
        {
            opts.Clear(); opts.Add(["auto", "Automatique"]);
            foreach (var e in eds.OfType<JsonObject>()) opts.Add([(string?)e["id"] ?? "", (string?)e["label"] ?? (string?)e["id"] ?? ""]);
            opts.Add(["custom", "Commande personnalisée…"]);
            combo.ItemsSource = opts.Select(o => o[1]).ToList();
            combo.SelectedIndex = Math.Max(0, opts.FindIndex(o => o[0] == (cur.Length > 0 ? cur : "auto")));
        }
        finally { fillingEditors = false; }
    }
    // réglages lus par Claude Code au démarrage : proposer de relancer les sessions ouvertes (offerApply de l'app web)
    static readonly string[] StartupKeys = ["replyLanguage", "memoryEngine", "memoryAI", "autoCompactWindow", "statusLine", "commitSignature", "classicTerminal", "rtk"];
    async Task OfferApply()
    {
        await Task.Delay(400);
        JsonNode? s; try { s = await main.server.Api(HttpMethod.Get, "/api/apply-settings"); } catch { return; }
        var n = (int?)s?["count"] ?? 0; if (n == 0) return;
        if (MessageBox.Show(this, $"{n} session(s) ouverte(s) utilisent encore l’ancien réglage (Claude Code ne le lit qu’au démarrage). Les relancer maintenant ? La conversation reprend là où elle en était ; une session en plein travail sera relancée dès qu’elle aura fini.", "Réglages", MessageBoxButton.YesNo) != MessageBoxResult.Yes) return;
        await main.Try(async () => { var r = await main.server.Api(HttpMethod.Post, "/api/apply-settings"); main.ShowToast($"{r?["now"]} relancée(s), {r?["later"]} à la fin de leur tour"); });
    }
    async Task Set(string key, JsonNode? value)
    {
        if (fillingEditors) return;
        st[key] = value?.DeepClone();
        await main.Try(async () => main.ApplySettings(await main.server.Api(HttpMethod.Put, "/api/settings", new JsonObject { [key] = value?.DeepClone() })));
        if (key == "editor" && editorCmdRow != null) editorCmdRow.Visibility = (string?)value == "custom" ? Visibility.Visible : Visibility.Collapsed;
        if (StartupKeys.Contains(key)) _ = OfferApply();
        if (key == "rtk") _ = RenderRtk((bool?)value == true ? 4000 : 300);
        if (key == "sonar") _ = RenderSonar();
    }
    // états des programmes installés par l'app (renderRtk / renderSonar de l'app web)
    TextBlock rtkState = Ui.Hint(""), sonarState = Ui.Hint("");
    async Task RenderRtk(int delay = 0)
    {
        if (delay > 0) await Task.Delay(delay);
        JsonNode? r; try { r = await main.server.Api(HttpMethod.Get, "/api/rtk"); } catch { rtkState.Text = ""; return; }
        bool B(string k) => (bool?)r?[k] == true;
        var err = (string?)r?["error"] ?? "";
        rtkState.SetResourceReference(TextBlock.ForegroundProperty, err.Length > 0 ? "Warn" : "Muted");
        rtkState.Text = !B("on") ? "" : err.Length > 0 ? $"RTK : erreur : {err}" : B("busy") || (!B("installed") && r?["at"] == null) ? "RTK : installation en cours…"
            : B("installed") ? $"RTK actif · {(string?)r?["version"]}{(B("userHook") ? " · ton hook RTK est déjà dans ~/.claude/settings.json : celui de l’app n’est pas ajouté" : "")}" : "";
    }
    async Task RenderSonar()
    {
        JsonNode? s; try { s = await main.server.Api(HttpMethod.Get, "/api/sonar"); } catch { return; }
        bool B(string k) => (bool?)s?[k] == true;
        if (!B("supported")) { sonarState.Text = "Pas disponible sur ce système."; return; }
        var csharp = B("dotnet") ? "" : " C# : SDK .NET introuvable (dotnet), les fichiers C# ne sont pas analysés.";
        sonarState.Text = B("installing") ? $"Installation du moteur… {s?["progress"]} %"
            : (string?)s?["error"] is { Length: > 0 } e ? $"⚠ {e}"
            : B("installed") ? $"Moteur installé (SonarQube for IDE {s?["version"]}, règles C# {s?["csharp"]}). Langages : C#, JavaScript, TypeScript, Python, Java, Go, PHP, HTML, XML. Kotlin n’est pas couvert.{csharp}"
            : "Le moteur s’installe à la première activation (environ 250 Mo, une seule fois).";
    }

    static TextBlock PageTitle(string t) => new() { Text = t, FontSize = 20, FontWeight = FontWeights.SemiBold, Margin = new Thickness(0, 0, 0, 2) };
    static TextBlock Lead(string t) { var l = new TextBlock { Text = t, TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, 0, 0, 16) }; l.SetResourceReference(TextBlock.ForegroundProperty, "Muted"); return l; }

    void Show(string page)
    {
        var navPage = NavPageOf(page);
        var blocks = new List<UIElement> { PageTitle(navPage) };
        if (Leads.TryGetValue(navPage, out var lead)) blocks.Add(Lead(lead));
        if (Groups.TryGetValue(navPage, out var subs)) blocks.Add(SubTabs(subs, page));
        switch (page)
        {
            case "Collaboration": blocks.Add(Collab.Panel(main, this, Set)); break; // contacts, partages, messages à valider (Collab.cs)
            case "Synchronisation": blocks.Add(SyncBox()); break;
            case "Notifications": // comme public/settings.js (soundTest, notifTest)
                {
                    var res = Ui.Hint("");
                    blocks.Add(WrapRow(
                        Ui.Btn("▶ Tester le son", (_, _) => MainWindow.PlaySound((string?)st["sound"] ?? "off")),
                        Ui.Btn("Tester la notification", (_, _) => { main.Toast("Notification de test : si tu la vois, tout fonctionne."); res.Text = "Envoyée. Rien ne s’affiche ? Vérifie les notifications de Claude Sessions dans les réglages du système (et le mode Ne pas déranger / Concentration)."; })));
                    blocks.Add(res);
                    break;
                }
            case "Mémoire": break;
        }
        // cartes de la page, dans l'ordre des définitions ; « Avancé » replié
        foreach (var card in Defs.Where(d => d.Page == page).Select(d => d.Card).Distinct())
        {
            var rows = Defs.Where(d => d.Page == page && d.Card == card).ToList();
            var c = Card(card == "Avancé" ? null : card, rows);
            if (card == "Quoi synchroniser") c = Card(card, rows, ("syncClaudeRules", "Configuration de Claude (chiffrée, la plus récente gagne)"));
            blocks.Add(card == "Avancé" ? Fold("Avancé", c) : c);
        }
        switch (page)
        {
            case "Quotas":
                var ic = new TextBlock { Text = "\uE192", FontFamily = PaletteWindow.Icons, Margin = new Thickness(0, 0, 8, 0), VerticalAlignment = VerticalAlignment.Center };
                var login = Ui.Btn("", (_, _) => new AuthWindow(main).ShowDialog()); login.Content = Ui.Row(ic, new TextBlock { Text = "Se connecter à Claude…", VerticalAlignment = VerticalAlignment.Center });
                login.HorizontalAlignment = HorizontalAlignment.Left; blocks.Add(login); break;
            case "Général": blocks.Add(NativeEngine()); break;
            case "Sessions": rtkState = Ui.Hint(""); rtkState.Margin = new Thickness(4, 6, 0, 0); blocks.Add(rtkState); _ = RenderRtk(); break;
            case "Qualité du code":
                sonarState = Ui.Hint(""); sonarState.Margin = new Thickness(4, 6, 0, 0); blocks.Add(sonarState); _ = RenderSonar();
                var retry = Ui.Btn("Réessayer l’installation du moteur", async (_, _) => { await main.Try(() => main.server.Api(HttpMethod.Post, "/api/sonar/install")); await RenderSonar(); }); retry.HorizontalAlignment = HorizontalAlignment.Left;
                blocks.Add(retry); break;
            case "Sécurité": blocks.Add(Security.Panel(main, this)); break; // ordinateur perdu, Mon compte, Tout effacer (replié)
            case "Mémoire": blocks.Add(SettingsParts.Memory(main, this)); break;
            case "Modèles de session": blocks.Add(SettingsParts.Templates(main, this)); break;
            case "Prompts": blocks.Add(Ui.Btn("Ouvrir la bibliothèque de prompts", (_, _) => new PromptsWindow(main).ShowDialog())); break;
            case "Extensions": blocks.Add(SettingsParts.Extensions(main, this)); blocks.Add(Ui.Btn("Skills disponibles…", (_, _) => new SkillsWindow(main).ShowDialog())); break;
            case "Tâches programmées": blocks.Add(SettingsParts.Schedules(main, this)); break;
            case "Export / import": blocks.Add(SettingsParts.Transfer(main, this)); break;
            case "Diagnostic": blocks.Add(Diag()); break;
            case "Journaux": blocks.Add(Logs()); break;
            case "À propos": blocks.Add(SettingsParts.About(main)); break;
        }
        var p = new StackPanel { MaxWidth = page is "Synchronisation" or "Export / import" or "Mémoire" or "Collaboration" ? 1000 : 780, HorizontalAlignment = HorizontalAlignment.Left };
        foreach (var e in blocks) { if (p.Children.Count > 2 && e is FrameworkElement f && f.Margin.Top < 14) f.Margin = new Thickness(f.Margin.Left, 14, f.Margin.Right, f.Margin.Bottom); p.Children.Add(e); }
        pane.Content = p;
    }

    UIElement SubTabs(string[] subs, string page)
    {
        var row = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 0, 0, 6) };
        foreach (var s in subs)
        {
            var on = s == page;
            var t = new TextBlock { Text = s, FontWeight = on ? FontWeights.SemiBold : FontWeights.Normal };
            t.SetResourceReference(TextBlock.ForegroundProperty, on ? "Fg" : "Muted");
            var b = new Border { Padding = new Thickness(12, 8, 12, 8), BorderThickness = new Thickness(0, 0, 0, 2), Cursor = System.Windows.Input.Cursors.Hand, Background = Brushes.Transparent, Child = t };
            if (on) b.SetResourceReference(Border.BorderBrushProperty, "Accent"); else b.BorderBrush = Brushes.Transparent;
            var target = s; b.MouseLeftButtonUp += (_, _) => Select(target);
            row.Children.Add(b);
        }
        var line = new Border { BorderThickness = new Thickness(0, 0, 0, 1), Child = row };
        line.SetResourceReference(Border.BorderBrushProperty, "Line");
        return line;
    }

    static Expander Fold(string title, UIElement body, bool danger = false)
    {
        var h = new TextBlock { Text = title, FontWeight = FontWeights.SemiBold };
        h.SetResourceReference(TextBlock.ForegroundProperty, danger ? "Warn" : "Muted");
        return new Expander { Header = h, Content = body, IsExpanded = false, Margin = new Thickness(0, 14, 0, 0) };
    }
    internal static Expander Folded(string title, UIElement body) => Fold(title, body, true);

    // carte : titre, puis une ligne par réglage (titre, aide grise dessous, commande à droite) ; sous-titre optionnel avant une clé
    Border Card(string? title, List<(string Page, string Card, string Key, string Label, string Kind, string Opts, string Hint)> rows, (string Key, string Text)? sub = null)
    {
        var col = new StackPanel();
        if (title != null)
        {
            var h = new TextBlock { Text = title.ToUpperInvariant(), FontSize = 11, FontWeight = FontWeights.SemiBold, Margin = new Thickness(16, 10, 16, 10) };
            h.SetResourceReference(TextBlock.ForegroundProperty, "Muted");
            var hb = new Border { BorderThickness = new Thickness(0, 0, 0, 1), Child = h }; hb.SetResourceReference(Border.BorderBrushProperty, "Line");
            col.Children.Add(hb);
        }
        for (var i = 0; i < rows.Count; i++)
        {
            var d = rows[i];
            if (sub is { } s && s.Key == d.Key)
            {
                var sh = new TextBlock { Text = s.Text.ToUpperInvariant(), FontSize = 11, FontWeight = FontWeights.SemiBold, Margin = new Thickness(16, 14, 16, 4) };
                sh.SetResourceReference(TextBlock.ForegroundProperty, "Muted"); col.Children.Add(sh);
            }
            col.Children.Add(Row(d, i > 0));
        }
        var card = new Border { CornerRadius = new CornerRadius(12), BorderThickness = new Thickness(1), Child = col };
        card.SetResourceReference(Border.BackgroundProperty, "Panel"); card.SetResourceReference(Border.BorderBrushProperty, "Line");
        return card;
    }

    FrameworkElement Row((string Page, string Card, string Key, string Label, string Kind, string Opts, string Hint) d, bool sep)
    {
        var left = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
        left.Children.Add(new TextBlock { Text = d.Label, FontWeight = FontWeights.Medium, TextWrapping = TextWrapping.Wrap });
        if (d.Hint.Length > 0) { var h = new TextBlock { Text = d.Hint, FontSize = 12, LineHeight = 17, TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, 3, 0, 0) }; h.SetResourceReference(TextBlock.ForegroundProperty, "Muted"); left.Children.Add(h); }
        var g = new Grid(); g.ColumnDefinitions.Add(new ColumnDefinition()); g.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        g.Children.Add(left);
        if (d.Kind == "lines")
        {
            // zone de texte sous le titre, sur toute la largeur
            var ml = new TextBox { Text = (string?)st[d.Key] ?? "", AcceptsReturn = true, TextWrapping = TextWrapping.NoWrap, Height = 86, Margin = new Thickness(0, 8, 0, 0), VerticalScrollBarVisibility = ScrollBarVisibility.Auto, FontFamily = (FontFamily)Application.Current.FindResource("MonoFont") };
            ml.LostFocus += async (_, _) => await Set(d.Key, ml.Text);
            left.Children.Add(ml);
        }
        else
        {
            var ctl = Control(d); ctl.Margin = new Thickness(16, 0, 0, 0); ctl.VerticalAlignment = VerticalAlignment.Center;
            Grid.SetColumn(ctl, 1); g.Children.Add(ctl);
        }
        var row = new Border { Padding = new Thickness(16, 12, 16, 12), BorderThickness = new Thickness(0, sep ? 1 : 0, 0, 0), Child = g };
        row.SetResourceReference(Border.BorderBrushProperty, "Hover");
        if (d.Key == "editorCommand") { editorCmdRow = row; row.Visibility = (string?)st["editor"] == "custom" ? Visibility.Visible : Visibility.Collapsed; } // comme #editorCmdRow
        return row;
    }

    FrameworkElement Control((string Page, string Card, string Key, string Label, string Kind, string Opts, string Hint) d)
    {
        var v = st[d.Key];
        switch (d.Kind)
        {
            case "bool":
                var sw = new ToggleButton { Style = Ui.S("Switch"), IsChecked = v is JsonValue b && b.TryGetValue<bool>(out var x) && x };
                sw.Click += async (_, _) => await Set(d.Key, sw.IsChecked == true);
                return sw;
            case "enum":
                var opts = d.Opts.Split('|').Select(o => o.Split('=', 2)).ToList();
                var cur = v?.ToString() ?? "";
                var combo = Ui.Combo(opts.Select(o => o[1]), Math.Max(0, opts.FindIndex(o => o[0] == cur))); combo.Height = 32; combo.Width = 240; combo.SetResourceReference(BackgroundProperty, "Panel2");
                if (d.Key == "editor") _ = FillEditors(combo, opts, cur); // éditeurs réellement installés (/api/editors)
                combo.SelectionChanged += async (_, _) =>
                {
                    if (fillingEditors || combo.SelectedIndex < 0 || combo.SelectedIndex >= opts.Count) return; // liste en cours de remplissage
                    var raw = opts[combo.SelectedIndex][0];
                    await Set(d.Key, v is JsonValue nv && nv.TryGetValue<double>(out _) && double.TryParse(raw, NumberStyles.Any, CultureInfo.InvariantCulture, out var num) ? JsonValue.Create(num) : JsonValue.Create(raw));
                };
                return combo;
            case "int":
                var t = Ui.Box(v?.ToString() ?? ""); t.Width = 90;
                t.LostFocus += async (_, _) => { if (int.TryParse(t.Text, out var n)) await Set(d.Key, n); };
                return t;
            default:
                var tb = Ui.Box((string?)v ?? ""); tb.Width = 240;
                tb.LostFocus += async (_, _) => await Set(d.Key, tb.Text);
                return tb;
        }
    }

    // Recherche (3.98) : réglages dont le titre ou l'aide contient tous les mots tapés, regroupés par page
    static string Fold(string s)
    {
        var sb = new StringBuilder();
        foreach (var c in s.ToLowerInvariant().Normalize(NormalizationForm.FormD))
            if (CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark) sb.Append(c);
        return sb.ToString();
    }
    void ShowSearch()
    {
        var words = Fold(search.Text).Split(' ', StringSplitOptions.RemoveEmptyEntries);
        var hits = Defs.Where(d => words.All(w => Fold(d.Label + " " + d.Hint + " " + d.Card).Contains(w))).ToList();
        var p = new StackPanel { MaxWidth = 780, HorizontalAlignment = HorizontalAlignment.Left };
        foreach (var page in hits.Select(d => d.Page).Distinct())
        {
            var t = PageTitle(page); t.FontSize = 15; t.Margin = new Thickness(0, p.Children.Count > 0 ? 20 : 0, 0, 8); t.SetResourceReference(TextBlock.ForegroundProperty, "Muted");
            p.Children.Add(t);
            p.Children.Add(Card(null, hits.Where(d => d.Page == page).ToList()));
        }
        if (hits.Count == 0) p.Children.Add(Lead("Aucun réglage ne correspond."));
        pane.Content = p;
    }

    static WrapPanel WrapRow(params UIElement[] els) { var w = new WrapPanel { Margin = new Thickness(0, 6, 0, 0) }; foreach (var e in els) { if (e is FrameworkElement f && f is Button) f.Margin = new Thickness(0, 0, 8, 6); w.Children.Add(e); } return w; }

    // état, code et machines en haut de la page Synchronisation
    UIElement SyncBox()
    {
        // comme public/settings.js (renderSync, syncNew, syncJoin, syncOff) et index.html (syncSetup / syncOn)
        var p = new StackPanel();
        var status = new TextBlock { TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, 8, 0, 0) };
        var setup = new StackPanel(); var on = new StackPanel { Visibility = Visibility.Collapsed };
        var codeText = new TextBlock { VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 10, 0), FontSize = 13 };
        var shown = false; var codeVal = ""; Button? reveal = null; var recv = Ui.Hint("");
        // ---- pas encore de synchro : guide, première machine, j'ai déjà un code
        var guide = new Expander { Header = "Première utilisation : comment faire", IsExpanded = true, Margin = new Thickness(0, 0, 0, 8) };
        var steps = new StackPanel();
        foreach (var (n, t) in new[] {
            ("1.", "Sur une seule de tes machines (la première) : clique « Créer un code »."),
            ("2.", "Le code s'affiche en haut de cette page : clique « Copier » (envoie-le-toi, ou recopie-le : 20 caractères, XXXX-XXXX-XXXX-XXXX-XXXX)."),
            ("3.", "Sur ton autre machine : Réglages › Synchronisation, colle le code dans « J'ai déjà un code », puis « Activer ». Ne crée pas un second code : chaque code est un espace séparé."),
            ("4.", "C'est fait quand chaque machine affiche « ✓ Synchronisé » et que « Machines » les liste toutes les deux. Les sessions de l'autre machine apparaissent avec le badge ⇄ ; « Reprendre » continue leur conversation.") })
            steps.Children.Add(new TextBlock { Text = $"{n} {t}", TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, 2, 0, 2) });
        steps.Children.Add(Ui.Hint("Avant d'ouvrir une session sur l'autre machine, laisse la synchro se faire (quelques secondes, ou « Synchroniser maintenant »). En quittant l'app, la dernière synchro part d'elle-même."));
        guide.Content = steps; setup.Children.Add(guide);
        TextBlock Bold(string b, string rest) { var x = new TextBlock { TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, 8, 0, 6) }; x.Inlines.Add(new System.Windows.Documents.Run(b) { FontWeight = FontWeights.SemiBold }); x.Inlines.Add(new System.Windows.Documents.Run(rest)); return x; }
        setup.Children.Add(Bold("Première machine", " : crée un code, puis saisis-le sur tes autres machines."));
        Button? create = null;
        create = Ui.Btn("Créer un code", async (_, _) =>
        {
            create!.IsEnabled = false; status.Text = "Création du code…";
            try { var r = await main.server.Api(HttpMethod.Post, "/api/sync/code"); await UseCode((string?)r?["code"] ?? ""); }
            catch (Exception e) { status.Text = "✗ " + e.Message; status.SetResourceReference(TextBlock.ForegroundProperty, "Warn"); }
            finally { create.IsEnabled = true; }
        }, "Primary");
        create.HorizontalAlignment = HorizontalAlignment.Left; setup.Children.Add(create);
        setup.Children.Add(Bold("J'ai déjà un code", " (créé sur une autre machine) :"));
        var join = Ui.Box(); join.SetResourceReference(System.Windows.Controls.Control.FontFamilyProperty, "MonoFont"); join.Height = 32; join.Padding = new Thickness(8, 0, 8, 0);
        System.Windows.Automation.AutomationProperties.SetName(join, "Code de synchro créé sur une autre machine");
        var activate = Ui.Btn("Activer", async (_, _) => { var c = join.Text.Trim(); if (c.Length == 0) { join.Focus(); return; } await UseCode(c); if (on.Visibility == Visibility.Visible) join.Clear(); }, "Primary");
        join.KeyDown += (_, e) => { if (e.Key == System.Windows.Input.Key.Enter) activate.RaiseEvent(new RoutedEventArgs(System.Windows.Controls.Primitives.ButtonBase.ClickEvent)); };
        var joinRow = new DockPanel(); DockPanel.SetDock(activate, Dock.Right); activate.Margin = new Thickness(8, 0, 0, 0); joinRow.Children.Add(activate); joinRow.Children.Add(Ui.Placeholder(join, "Colle ou tape le code ici : XXXX-XXXX-XXXX-XXXX-XXXX"));
        setup.Children.Add(joinRow);
        // ---- synchro active : code masqué, Afficher / Copier, Synchroniser maintenant, Désactiver
        on.Children.Add(Ui.Label("Ton code de synchro", 6));
        codeText.SetResourceReference(TextBlock.FontFamilyProperty, "MonoFont");
        void ShowCode() => codeText.Text = shown ? codeVal : new string('•', Math.Max(8, codeVal.Length));
        reveal = Ui.Btn("Afficher", (_, _) => { shown = !shown; reveal!.Content = shown ? "Masquer" : "Afficher"; ShowCode(); });
        var copy = Ui.Btn("Copier", (_, _) => { if (codeVal.Length > 0) { Clipboard.SetText(codeVal); status.Text = "Code copié : saisis-le dans Réglages › Synchronisation sur ton autre machine. Ne le partage avec personne d’autre."; } });
        on.Children.Add(WrapRow(codeText, reveal, copy));
        on.Children.Add(Ui.Hint("Saisis ce code sur tes autres machines (Réglages › Synchronisation › J'ai déjà un code). Ne le partage avec personne d'autre : qui a le code voit tes sessions."));
        on.Children.Add(WrapRow(
            Ui.Btn("Synchroniser maintenant", async (_, _) => await SyncNow(), "Primary"),
            Ui.Btn("Désactiver", async (_, _) => { if (MessageBox.Show(this, "Désactiver la synchronisation sur cette machine ? Les sessions restent ici. Garde ton code si tu veux la réactiver.", "Synchronisation", MessageBoxButton.YesNo) == MessageBoxResult.Yes) await UseCode(""); }, "Danger")));
        on.Children.Add(recv);
        p.Children.Add(setup); p.Children.Add(on); p.Children.Add(status);

        async Task UseCode(string c) { await Set("syncCode", c); await SyncNow(); }
        async Task SyncNow()
        {
            status.Text = "Synchronisation…"; status.ClearValue(TextBlock.ForegroundProperty);
            try { Render(await main.server.Api(HttpMethod.Post, "/api/sync/now") as JsonObject); } catch (Exception e) { status.Text = e.Message; }
        }
        void Render(JsonObject? s)
        {
            if (s == null) return;
            var enabled = (bool?)s["enabled"] == true;
            setup.Visibility = enabled ? Visibility.Collapsed : Visibility.Visible;
            on.Visibility = enabled ? Visibility.Visible : Visibility.Collapsed;
            codeVal = (string?)s["code"] ?? ""; if (!enabled) { shown = false; reveal!.Content = "Afficher"; } ShowCode();
            int I(string k) => (int?)s[k] ?? 0;
            var got = I("received") + I("memReceived") + I("nmReceived") + I("cfReceived");
            recv.Text = enabled && got > 0 ? $"{got} éléments reçus" : "";
            var lastOk = (long?)s["lastOk"] ?? 0; var err = (string?)s["lastError"] ?? "";
            var when = lastOk > 0 ? DateTimeOffset.FromUnixTimeMilliseconds(lastOk).LocalDateTime.ToString("HH:mm:ss") : "";
            var bad = (bool?)s["invalid"] == true || err.Length > 0;
            status.Text = (bool?)s["invalid"] == true ? "Code de synchro invalide : vérifie qu’il a bien 20 caractères (XXXX-XXXX-XXXX-XXXX-XXXX)."
                : !enabled ? "Synchronisation désactivée."
                : err.Length > 0 ? "✗ " + err
                : lastOk > 0 ? $"✓ Synchronisé · {when}{(I("pending") > 0 ? $" · {I("pending")} en attente" : "")}"
                : "Synchronisation…";
            if (bad) status.SetResourceReference(TextBlock.ForegroundProperty, "Warn"); else status.ClearValue(TextBlock.ForegroundProperty);
        }
        async Task Refresh()
        {
            try { st = await main.server.Api(HttpMethod.Get, "/api/settings") as JsonObject ?? st; Render(await main.server.Api(HttpMethod.Get, "/api/sync") as JsonObject); }
            catch (Exception e) { status.Text = e.Message; }
        }        _ = Refresh();
        var two = new Grid(); two.ColumnDefinitions.Add(new ColumnDefinition()); two.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(16) }); two.ColumnDefinitions.Add(new ColumnDefinition());
        var left = Card(p, 16); left.CornerRadius = new CornerRadius(12); left.Margin = new Thickness(0);
        var right = Card(SettingsParts.Machines(main, this), 16); right.CornerRadius = new CornerRadius(12); right.Margin = new Thickness(0); Grid.SetColumn(right, 2);
        two.Children.Add(left); two.Children.Add(right);
        return two;
    }

    // Moteur de l'app native : séparé de CSM normal (port, données) ; option compte Claude séparé
    UIElement NativeEngine()
    {
        var p = new StackPanel();
        var title = new TextBlock { Text = "MOTEUR DE L'APP NATIVE", FontSize = 11, FontWeight = FontWeights.SemiBold, Margin = new Thickness(0, 0, 0, 6) }; title.SetResourceReference(TextBlock.ForegroundProperty, "Muted");
        p.Children.Add(title);
        p.Children.Add(Ui.Hint($"L'app native a son propre serveur (port {main.server.Port}) et ses propres données ({main.server.DataDir}) : sessions, réglages, coffre et mémoire à part. Elle tourne en même temps que CSM normal sans le gêner."));
        var sep = new CheckBox { IsChecked = NativeConfig.SeparateAccount, Margin = new Thickness(0, 10, 0, 0), Content = new TextBlock { TextWrapping = TextWrapping.Wrap, Text = $"Compte Claude séparé : les sessions de l'app native utilisent leur propre connexion à Claude ({NativeConfig.ClaudeDir}), indépendante de CSM normal et du terminal." } };
        var hint = Ui.Hint(""); hint.Margin = new Thickness(0, 6, 0, 0);
        var restart = Ui.Btn("Redémarrer le moteur du natif", async (_, _) =>
        {
            hint.Text = "Redémarrage… les sessions reviennent toutes seules.";
            await main.Try(async () => { await main.server.UpgradeServer(); main.MarkRestarted(); });
            hint.Text = NativeConfig.SeparateAccount ? "Moteur relancé avec le compte séparé : connecte-le (Réglages › Quotas › Se connecter à Claude)." : "Moteur relancé.";
        });
        restart.HorizontalAlignment = HorizontalAlignment.Left; restart.Margin = new Thickness(0, 10, 0, 0);
        sep.Click += (_, _) => { NativeConfig.SeparateAccount = sep.IsChecked == true; hint.Text = "Pris en compte au prochain démarrage du moteur : « Redémarrer le moteur du natif »."; };
        p.Children.Add(sep); p.Children.Add(restart); p.Children.Add(hint);
        // Windows plus fluide : exclusions de l'antivirus Defender (lib/windefender.js), avec l'autorisation de Windows
        var defTitle = new TextBlock { Text = "WINDOWS : PLUS FLUIDE", FontSize = 11, FontWeight = FontWeights.SemiBold, Margin = new Thickness(0, 18, 0, 6) }; defTitle.SetResourceReference(TextBlock.ForegroundProperty, "Muted");
        var defHint = Ui.Hint("L’antivirus Defender examine chaque programme que lancent CSM et Claude Code, et chaque fichier qu’ils lisent ou écrivent : c’est ce qui ralentit le plus sous Windows. Windows demande ton autorisation (administrateur).");
        var defState = Ui.Hint("");
        var def = Ui.Btn("Exclure CSM et Claude Code de l’examen de l’antivirus…", async (_, _) =>
        {
            defState.Text = "Autorise la demande de Windows (fenêtre administrateur)…";
            try
            {
                var r = await main.server.Api(HttpMethod.Post, "/api/win/defender");
                defState.Text = (bool?)r?["ok"] == true ? "Exclusions ajoutées : CSM et Claude Code ne sont plus ralentis par l’antivirus." : $"Non fait : {(string?)r?["error"]}";
            }
            catch (Exception e) { defState.Text = e.Message; }
        });
        def.HorizontalAlignment = HorizontalAlignment.Left; def.Margin = new Thickness(0, 8, 0, 0);
        foreach (var e in new UIElement[] { defTitle, defHint, def, defState }) p.Children.Add(e);
        _ = Task.Run(async () => { try { var d = await main.server.Api(HttpMethod.Get, "/api/win/defender"); if (d?["doneAt"] is JsonValue v && v.TryGetValue<double>(out var ms) && ms > 0) await Dispatcher.InvokeAsync(() => defState.Text = $"Exclusions ajoutées le {DateTimeOffset.FromUnixTimeMilliseconds((long)ms).LocalDateTime:g}."); } catch { } });
        return SettingsParts.CardOf(p);
    }
    // Diagnostic (loadDiag de l'app web) : rapport lisible, Actualiser, Copier pour une issue GitHub
    UIElement Diag()
    {
        var box = new TextBox { IsReadOnly = true, TextWrapping = TextWrapping.Wrap, FontFamily = (FontFamily)Application.Current.FindResource("MonoFont"), FontSize = 12, MinHeight = 400, Padding = new Thickness(10), VerticalScrollBarVisibility = ScrollBarVisibility.Auto, VerticalContentAlignment = VerticalAlignment.Top };
        var text = "";
        async Task Load()
        {
            box.Text = "Chargement…";
            try
            {
                var d = await main.server.Api(HttpMethod.Get, "/api/diag");
                string S(string p) { JsonNode? n = d; foreach (var k in p.Split('.')) n = n?[k]; return n?.ToString() ?? ""; }
                bool B(string p) => S(p) == "true";
                var app = Updater.Current.Major >= 3 ? Updater.Current.ToString(3) : S("app");
                var up = double.TryParse(S("uptime"), NumberStyles.Any, CultureInfo.InvariantCulture, out var u) ? Math.Round(u / 60) : 0;
                text = string.Join("\n", new[]
                {
                    $"Claude Sessions {app} (serveur {S("app")}, {S("runtime")}) — app native Windows",
                    $"Système : {S("platform")}",
                    $"claude : {(B("claude.ok") ? "✓ " + S("claude.version") : "✗ introuvable ou en erreur")} — {S("claude.path")}",
                    $"git : {(B("git.ok") ? "✓ " + S("git.version") : "✗ introuvable (worktrees et panneau Modifications indisponibles)")}",
                    $"hooks : {(B("hooks.ok") ? "✓" : "✗")} {S("hooks.file")}",
                    $"Données : {S("data")}", $"Code : {S("code")}",
                    $"Sessions : {S("sessions.alive")}/{S("sessions.total")} actives · mémoire {S("memory")} Mo · en service depuis {up} min",
                    "", "— dernières lignes du journal —", S("logTail"),
                });
                box.Text = text;
                box.SetResourceReference(System.Windows.Controls.Control.ForegroundProperty, B("claude.ok") ? "Fg" : "Warn");
            }
            catch (Exception e) { box.Text = e.Message; }
        }
        var refresh = Ui.Btn("Actualiser", async (_, _) => await Load());
        var copy = Ui.Btn("Copier le rapport", (_, _) => { try { Clipboard.SetText("```\n" + text + "\n```"); main.ShowToast("Rapport copié — à coller dans une issue GitHub"); } catch { /* presse-papiers occupé */ } });
        copy.Margin = new Thickness(8, 0, 0, 0);
        var p = new StackPanel(); p.Children.Add(Ui.Row(refresh, copy)); box.Margin = new Thickness(0, 10, 0, 0); p.Children.Add(box);
        box.Loaded += async (_, _) => await Load();
        return p;
    }
    // Journaux (loadLogs de l'app web) : 2 000 dernières lignes, filtre, erreurs en couleur, défilé jusqu'en bas
    UIElement Logs()
    {
        var filter = Ui.Box(); filter.Height = 32; filter.Padding = new Thickness(10, 0, 10, 0); filter.Width = 320;
        var view = new TextBlock { FontFamily = (FontFamily)Application.Current.FindResource("MonoFont"), FontSize = 12, TextWrapping = TextWrapping.Wrap, Padding = new Thickness(10) };
        var sv = new ScrollViewer { Content = view, Height = 460, VerticalScrollBarVisibility = ScrollBarVisibility.Auto, Margin = new Thickness(0, 10, 0, 0) };
        sv.SetResourceReference(BackgroundProperty, "Panel2");
        var log = "";
        void Render()
        {
            var q = filter.Text.ToLowerInvariant();
            view.Inlines.Clear();
            foreach (var l in log.Split('\n').Where(l => q.Length == 0 || l.ToLowerInvariant().Contains(q)))
            {
                var r = new System.Windows.Documents.Run(l + "\n");
                if (System.Text.RegularExpressions.Regex.IsMatch(l, "erreur|error|uncaught|échec|✗", System.Text.RegularExpressions.RegexOptions.IgnoreCase)) r.SetResourceReference(System.Windows.Documents.TextElement.ForegroundProperty, "Warn");
                else if (l.Contains("[maj]")) r.SetResourceReference(System.Windows.Documents.TextElement.ForegroundProperty, "Accent");
                view.Inlines.Add(r);
            }
            sv.ScrollToBottom();
        }
        async Task Load() { try { log = (string?)(await main.server.Api(HttpMethod.Get, "/api/logs?lines=2000"))?["text"] ?? ""; } catch (Exception e) { log = e.Message; } Render(); }
        filter.TextChanged += (_, _) => Render();
        var refresh = Ui.Btn("Actualiser", async (_, _) => await Load()); refresh.Margin = new Thickness(8, 0, 0, 0);
        var p = new StackPanel(); p.Children.Add(Ui.Row(Ui.Placeholder(filter, "Filtrer…"), refresh)); p.Children.Add(sv);
        sv.Loaded += async (_, _) => await Load();
        return p;
    }
    UIElement TextFrom(string path)
    {
        var box = new TextBox { IsReadOnly = true, TextWrapping = TextWrapping.Wrap, FontFamily = (FontFamily)Application.Current.FindResource("MonoFont"), FontSize = 12, MinHeight = 400, Text = "Chargement…" };
        box.Loaded += async (_, _) => { try { var r = await main.server.Api(HttpMethod.Get, path); box.Text = (string?)r?["text"] ?? r?.ToJsonString(new System.Text.Json.JsonSerializerOptions { WriteIndented = true }) ?? ""; } catch (Exception e) { box.Text = e.Message; } };
        return box;
    }
}

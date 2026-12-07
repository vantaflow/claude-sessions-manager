using System.Net.Http;
using System.Text.RegularExpressions;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;

namespace CsmNative;

// ------------------------------------------------------------------ Centre d'attention (comme public/attention.js)
// Toutes les demandes des sessions au même endroit : autorisations (Autoriser, Toujours pour ce projet, Refuser),
// questions (réponse directe) et tâches terminées à relire. Les réponses sont des frappes envoyées à la session,
// comme au clavier dans son terminal (1 = oui, 2 = oui pour ce projet, Échap = non). Sessions verrouillées : rien.
public sealed class AttentionWindow : Screen
{
    static readonly Regex Risk = new(@"\b(git\s+push|push\s+--force|rm\s+-rf?|rmdir|del\s+/|drop\s+(table|database)|delete\s+from|truncate|deploy|publish|npm\s+publish|wrangler\s+deploy|kubectl|terraform\s+apply|format\s+[a-z]:|shutdown|curl[^|]*\|\s*(ba)?sh)\b", RegexOptions.IgnoreCase);
    static readonly Regex ReadOnly = new(@"(?:^\s*(?:Read|Glob|Grep|LS|WebFetch|WebSearch|NotebookRead)\b)|(?:\b(?:Read|Glob|Grep|LS)\()", RegexOptions.Multiline);
    static readonly Regex Perm = new("permission|autoris|approv|proceed|Do you want", RegexOptions.IgnoreCase);
    static readonly Regex Ask = new("Do you want|proceed|permission|autoris|approv", RegexOptions.IgnoreCase);
    static readonly Regex Tool = new(@"^\s*(?:(?:Bash|Read|Edit|Write|Update|MultiEdit|NotebookEdit|Glob|Grep|WebFetch|WebSearch|Task)\(.*(?:[\r\n  ]\s*)?|[A-Z][\w ]*(?:command|file)\s*)$");
    static readonly Regex Call = new(@"^\s*(\w+)\((.*)\)\s*$");
    internal sealed record Item(SessionItem S, string Kind, string Ctx, bool Risky, bool ReadOnly);

    static bool IsPerm(SessionItem s, string ctx) => Perm.IsMatch($"{s.Message} {ctx[Math.Max(0, ctx.Length - 400)..]}");
    // demande d'autorisation en attente dans un panneau : Oui / Toujours / Non dans son en-tête (paneAsk)
    internal static bool PaneAsk(MainWindow main, SessionItem? s) => s is { Locked: false, Status: "attention" } && IsPerm(s, main.Context(s.Id));
    static double Since(SessionItem s) => s.Data["statusSince"] is System.Text.Json.Nodes.JsonValue v && v.TryGetValue<double>(out var d) ? d : 0;
    // autorisations à risque d'abord, puis autorisations, questions, relectures (items() de attention.js)
    internal static List<Item> Items(MainWindow main)
    {
        var o = new List<Item>();
        foreach (var s in main.Sorted())
        {
            if (s.Locked) continue;
            if (s.Status == "attention")
            {
                var ctx = main.Context(s.Id); var perm = IsPerm(s, ctx);
                o.Add(new(s, perm ? "perm" : "question", ctx, perm && Risk.IsMatch(ctx), perm && ReadOnly.IsMatch(ctx) && !Risk.IsMatch(ctx)));
            }
            else if (s.Status == "idle" && s.Message == "terminé" && s.Unread) o.Add(new(s, "review", main.Context(s.Id, 6), false, false));
        }
        static int Rank(Item x) => x.Kind == "perm" ? (x.Risky ? 0 : 1) : x.Kind == "question" ? 2 : 3;
        return o.OrderBy(Rank).ThenBy(x => Since(x.S)).ToList();
    }
    // phrase de la demande, outil et commande concernés, reste du contexte (splitPerm)
    static (string Ask, string Tool, string Cmd, string Other) SplitPerm(string ctx)
    {
        var l = ctx.Split('\n');
        var q = -1; for (var i = l.Length - 1; i >= 0; i--) if (Ask.IsMatch(l[i])) { q = i; break; }
        if (q < 0) return ("", "", "", ctx);
        var h = -1; for (var i = q - 1; i >= Math.Max(0, q - 8); i--) if (Tool.IsMatch(l[i])) { h = i; break; }
        if (h < 0) return (l[q].Trim(), "", "", string.Join("\n", l.Where((_, i) => i != q)));
        var call = Call.Match(l[h]);
        var body = string.Join("\n", l[(h + 1)..q].Select(x => Regex.Replace(x, "^ {1,4}", ""))).Trim();
        return (l[q].Trim(), call.Success ? call.Groups[1].Value : l[h].Trim(), call.Success ? call.Groups[2].Value : body, string.Join("\n", l[..h].Concat(l[(q + 1)..])));
    }
    static string AgoText(double ts)
    {
        var m = Math.Max(0, (int)Math.Round((DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - ts) / 60000));
        return m < 1 ? "à l’instant" : m < 60 ? $"il y a {m} min" : $"il y a {(int)Math.Round(m / 60.0)} h";
    }
    // réponse seulement si la session attend toujours (la demande a pu être réglée dans le terminal entre-temps)
    internal static bool Answer(MainWindow main, string id, string keys)
    {
        if (main.items.FirstOrDefault(x => x.Id == id)?.Status != "attention") return false;
        _ = main.server.Input(id, keys);
        return true;
    }
    internal static string Choice(string c) => c switch { "yes" => "1", "always" => "2", _ => "\x1b" };

    static AttentionWindow? open;
    public static void Open(MainWindow main)
    {
        if (open is { IsLoaded: true }) { open.Render(true); open.Activate(); return; }
        open = new AttentionWindow(main); open.Show();
    }

    readonly StackPanel list = new();
    readonly TextBlock count = new() { FontSize = 17, FontWeight = FontWeights.SemiBold, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(6, 0, 0, 0) };
    readonly Button readOnlyBtn;
    readonly Dictionary<string, string> drafts = []; // réponse en cours de saisie, par session (survit aux reconstructions)
    readonly System.Windows.Threading.DispatcherTimer timer;

    internal AttentionWindow(MainWindow owner) : base(owner, "À traiter", 820, 760)
    {
        ShowInTaskbar = true;
        var title = Ui.H2("À traiter"); title.Margin = new Thickness(0); title.VerticalAlignment = VerticalAlignment.Center;
        readOnlyBtn = Ui.Btn("", (_, _) => { foreach (var x in Items(main).Where(y => y.ReadOnly)) Answer(main, x.S.Id, "1"); Later(); }); readOnlyBtn.Height = 30; readOnlyBtn.Margin = new Thickness(0, 0, 8, 0);
        var close = Ui.Btn("Fermer", (_, _) => SafeClose()); close.Height = 30; close.Margin = new Thickness(0);
        var right = Ui.Row(readOnlyBtn, close);
        var top = new DockPanel(); DockPanel.SetDock(right, Dock.Right); top.Children.Add(right); top.Children.Add(Ui.Row(title, count));
        var hint = new TextBlock { Text = "Les demandes de toutes tes sessions : autorise, réponds ou relis sans changer de session. Les réponses sont envoyées comme au clavier (1 = oui, 2 = oui pour ce projet, Échap = non).", FontSize = 12, LineHeight = 18, TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, 8, 0, 0) };
        hint.SetResourceReference(TextBlock.ForegroundProperty, "Muted");
        var hs = new StackPanel(); hs.Children.Add(top); hs.Children.Add(hint);
        var root = new DockPanel();
        var hb = Ui.Band(hs, 20, 16); DockPanel.SetDock(hb, Dock.Top); root.Children.Add(hb);
        root.Children.Add(new ScrollViewer { Content = new Border { Padding = new Thickness(20, 12, 20, 20), Child = list }, VerticalScrollBarVisibility = ScrollBarVisibility.Auto });
        Content = root;
        Render(true);
        // changement d'une session : liste refaite (sauf pendant une saisie) ; toutes les 5 s pour « il y a N min »
        main.items.CollectionChanged += OnChange;
        foreach (var it in main.items) it.PropertyChanged += OnChange;
        timer = new System.Windows.Threading.DispatcherTimer(TimeSpan.FromSeconds(5), System.Windows.Threading.DispatcherPriority.Background, (_, _) => Render(), Dispatcher);
        Closed += (_, _) => { timer.Stop(); main.items.CollectionChanged -= OnChange; foreach (var it in main.items) it.PropertyChanged -= OnChange; if (open == this) open = null; };
    }
    void OnChange(object? s, EventArgs e) => Dispatcher.BeginInvoke(() => Render());
    void Later() => Dispatcher.BeginInvoke(async () => { await Task.Delay(400); Render(true); });

    void Render(bool force = false)
    {
        var items = Items(main);
        count.Text = items.Count.ToString();
        var ro = items.Count(x => x.ReadOnly);
        readOnlyBtn.Visibility = ro > 0 ? Visibility.Visible : Visibility.Collapsed;
        readOnlyBtn.Content = $"Autoriser les lectures seules ({ro})";
        // saisie en cours dans la liste : pas de reconstruction périodique ; après une réponse, saisie et focus rétablis
        var typing = Keyboard.FocusedElement is TextBox f && list.IsAncestorOf(f) ? f : null;
        if (!force && typing != null) return;
        var sid = typing?.Tag as string; var caret = typing?.CaretIndex ?? 0;
        list.Children.Clear();
        if (items.Count == 0) { var e = Ui.Hint("Rien à traiter. Tes sessions travaillent."); e.Margin = new Thickness(0, 20, 0, 0); e.HorizontalAlignment = HorizontalAlignment.Center; list.Children.Add(e); }
        foreach (var x in items) list.Children.Add(Card(x));
        foreach (var id in drafts.Keys.ToList()) if (!items.Any(x => x.S.Id == id && x.Kind != "perm")) drafts.Remove(id);
        if (sid != null && FindInput(sid) is { } box) { box.Focus(); box.CaretIndex = Math.Min(caret, box.Text.Length); }
    }
    TextBox? FindInput(string sid)
    {
        TextBox? r = null;
        void Walk(DependencyObject d) { if (r != null) return; if (d is TextBox { Tag: string t } tb && t == sid) { r = tb; return; } foreach (var c in LogicalTreeHelper.GetChildren(d).OfType<DependencyObject>()) Walk(c); }
        Walk(list); return r;
    }
    static TextBlock Pre(string text, string bg)
    {
        var t = new TextBlock { Text = text, FontSize = 12, TextWrapping = TextWrapping.Wrap, Padding = new Thickness(10, 8, 10, 8), Margin = new Thickness(0, 8, 0, 0) };
        t.SetResourceReference(TextBlock.FontFamilyProperty, "MonoFont"); t.SetResourceReference(TextBlock.BackgroundProperty, bg);
        return t;
    }
    Border Card(Item x)
    {
        var s = x.S; var p = new StackPanel();
        var dot = new System.Windows.Shapes.Ellipse { Width = 8, Height = 8, Fill = s.Dot, Margin = new Thickness(0, 0, 9, 0), VerticalAlignment = VerticalAlignment.Center };
        var who = new TextBlock { Text = s.Name, FontWeight = FontWeights.SemiBold, VerticalAlignment = VerticalAlignment.Center };
        var kindText = x.Kind == "perm" ? (x.Risky ? "autorisation · risque" : x.ReadOnly ? "autorisation · lecture" : "autorisation") : x.Kind == "question" ? "question" : "à relire";
        var kind = new Border { CornerRadius = new CornerRadius(4), Padding = new Thickness(6, 1, 6, 1), Margin = new Thickness(8, 0, 0, 0), VerticalAlignment = VerticalAlignment.Center, Child = new TextBlock { Text = kindText, FontSize = 11 } };
        kind.SetResourceReference(Border.BackgroundProperty, x.Risky ? "WarnSoft" : x.Kind == "review" ? "AccentSoft" : "Panel2");
        ((TextBlock)kind.Child).SetResourceReference(TextBlock.ForegroundProperty, x.Risky ? "WarnFg" : "Fg2");
        var when = new TextBlock { Text = AgoText(Since(s)), FontSize = 12, VerticalAlignment = VerticalAlignment.Center }; when.SetResourceReference(TextBlock.ForegroundProperty, "Muted");
        var head = new DockPanel(); DockPanel.SetDock(when, Dock.Right); head.Children.Add(when); head.Children.Add(Ui.Row(dot, who, kind));
        p.Children.Add(head);
        if (x.Kind != "review" && s.Message.Length > 0 && s.Message != "attend une réponse") p.Children.Add(new TextBlock { Text = s.Message, Margin = new Thickness(0, 10, 0, 0), TextWrapping = TextWrapping.Wrap });
        if (x.Kind == "perm")
        {
            var (ask, tool, cmd, rest) = SplitPerm(x.Ctx);
            if (ask.Length > 0) p.Children.Add(new TextBlock { Text = ask, FontWeight = FontWeights.SemiBold, Margin = new Thickness(0, 10, 0, 0), TextWrapping = TextWrapping.Wrap });
            if (cmd.Length > 0)
            {
                var box = new StackPanel();
                if (tool.Length > 0) { var tl = new TextBlock { Text = tool, FontSize = 11, FontWeight = FontWeights.SemiBold, Margin = new Thickness(0, 8, 0, 0) }; tl.SetResourceReference(TextBlock.ForegroundProperty, x.Risky ? "Warn" : "Muted"); box.Children.Add(tl); }
                var c = Pre(cmd, "Term"); c.Margin = new Thickness(0, 4, 0, 0); box.Children.Add(c);
                p.Children.Add(box);
            }
            if (rest.Trim().Length > 0) { var r = Pre(rest, "Panel2"); r.SetResourceReference(TextBlock.ForegroundProperty, "Muted"); p.Children.Add(r); }
        }
        else if (x.Ctx.Length > 0) { var r = Pre(x.Ctx, "Panel2"); r.SetResourceReference(TextBlock.ForegroundProperty, "Muted"); p.Children.Add(r); }
        var acts = new WrapPanel { Margin = new Thickness(0, 12, 0, 0) };
        Button B(string label, Action a, string? style = null) { var b = Ui.Btn(label, (_, _) => a(), style); b.Height = 30; b.Margin = new Thickness(0, 0, 8, 0); acts.Children.Add(b); return b; }
        if (x.Kind == "perm")
        {
            B("Autoriser", () => { if (Answer(main, s.Id, "1")) Later(); else Render(true); }, "Primary");
            B("Toujours pour ce projet", () => { if (Answer(main, s.Id, "2")) Later(); else Render(true); });
            B("Refuser", () => { if (Answer(main, s.Id, "\x1b")) Later(); else Render(true); }, "Danger");
        }
        else
        {
            // question : réponse à la demande ; à relire : message suivant à la session (tour fini, elle attend une
            // nouvelle consigne), sans l'ouvrir
            var review = x.Kind == "review";
            var inp = Ui.Box(drafts.GetValueOrDefault(s.Id, "")); inp.Tag = s.Id; inp.Width = 320; inp.Height = 30; inp.Padding = new Thickness(10, 0, 10, 0); inp.Margin = new Thickness(0, 0, 8, 0);
            System.Windows.Automation.AutomationProperties.SetName(inp, $"Réponse à {s.Name}");
            inp.TextChanged += (_, _) => drafts[s.Id] = inp.Text;
            void Go()
            {
                // texte libre : ni échappement (sortie du collage encadré) ni caractère de contrôle
                var v = Regex.Replace(inp.Text, @"[\x00-\x1f\x7f-\x9f]", "").Trim(); if (v.Length == 0) return;
                var paste = $"\x1b[200~{v}\x1b[201~";
                if (review)
                {
                    if (s.Status != "idle") { Render(true); return; } // la session a repris entre-temps
                    _ = main.server.Input(s.Id, paste);
                    s.SetUnread(false); _ = main.server.Api(HttpMethod.Post, $"/api/sessions/{s.Id}/seen");
                }
                else if (!Answer(main, s.Id, paste)) { Render(true); return; }
                Dispatcher.BeginInvoke(async () => { await Task.Delay(120); await main.server.Input(s.Id, "\r"); });
                inp.Text = ""; drafts.Remove(s.Id); Later();
            }
            inp.KeyDown += (_, e) => { if (e.Key == Key.Enter) { e.Handled = true; Go(); } };
            acts.Children.Add(Ui.Placeholder(inp, review ? "Répondre à la session…" : "Ta réponse…"));
            B("Répondre", Go, "Primary");
        }
        if (x.Kind == "review")
        {
            B("Voir les modifications", () => { SafeClose(); main.ShowPanel(s, "changes"); main.Activate(); });
            B("Marquer comme vu", () => { s.SetUnread(false); _ = main.server.Api(HttpMethod.Post, $"/api/sessions/{s.Id}/seen"); Render(true); });
        }
        var openB = B("Ouvrir la session", () => { SafeClose(); main.ShowSession(s.Id); main.Activate(); }); openB.Background = Brushes.Transparent;
        p.Children.Add(acts);
        var card = Card(p, 14); card.Margin = new Thickness(0, 0, 0, 10); card.CornerRadius = new CornerRadius(12);
        if (x.Risky) card.SetResourceReference(Border.BorderBrushProperty, "WarnLine");
        return card;
    }
}

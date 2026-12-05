using System.Reflection;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using Microsoft.Terminal.Wpf;

namespace CsmNative;

// Terminal d'une session avec, à sa droite, « Tout en haut » et « Tout en bas » : visibles seulement quand la
// conversation dépasse l'écran. Le terminal est une fenêtre Win32 intégrée (rien ne peut s'afficher par-dessus),
// d'où une fine colonne à côté de sa barre de défilement. Le défilement passe par la barre et la fonction interne
// UserScroll du composant de Windows Terminal (pas d'API publique pour défiler).
public sealed class TermBox : Grid
{
    public TerminalControl Term { get; }
    readonly ScrollBar? bar;
    readonly object? container;
    readonly MethodInfo? userScroll;
    readonly Button top, bottom;
    readonly StackPanel strip;

    public TermBox(TerminalControl term)
    {
        Term = term;
        ColumnDefinitions.Add(new ColumnDefinition());
        ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // vignettes des pièces jointes
        RowDefinitions.Add(new RowDefinition());
        SetRow(term, 1);
        Children.Add(term);
        thumbs.Visibility = Visibility.Collapsed; SetColumnSpan(thumbs, 2);
        Children.Add(thumbs);
        term.Loaded += (_, _) => Dispatcher.BeginInvoke(AcceptDrops, System.Windows.Threading.DispatcherPriority.Background);
        const BindingFlags F = BindingFlags.Instance | BindingFlags.NonPublic;
        bar = typeof(TerminalControl).GetField("scrollbar", F)?.GetValue(term) as ScrollBar;
        container = typeof(TerminalControl).GetField("termContainer", F)?.GetValue(term);
        userScroll = container?.GetType().GetMethod("UserScroll", F | BindingFlags.Public);
        top = Btn("", "Tout en haut de la conversation", () => ScrollTo(0));
        bottom = Btn("", "Tout en bas (dernier message)", () => ScrollTo(bar?.Maximum ?? 0));
        strip = new StackPanel { VerticalAlignment = VerticalAlignment.Bottom, Margin = new Thickness(2, 0, 2, 6), Visibility = Visibility.Collapsed };
        strip.Children.Add(top); strip.Children.Add(bottom);
        SetColumn(strip, 1); SetRow(strip, 1);
        Children.Add(strip);
        if (bar != null)
        {
            bar.ValueChanged += (_, _) => Update();
            System.ComponentModel.DependencyPropertyDescriptor.FromProperty(RangeBase.MaximumProperty, typeof(ScrollBar))?.AddValueChanged(bar, (_, _) => Update());
        }
    }

    // texte sélectionné à la souris dans le terminal ("" sans sélection) : fonction interne du composant
    public string Selected()
    {
        try { return container?.GetType().GetMethod("GetSelectedText", BindingFlags.Instance | BindingFlags.NonPublic | BindingFlags.Public)?.Invoke(container, null) as string ?? ""; }
        catch { return ""; }
    }

    // ---- clic sur une adresse web : le composant n'ouvre pas les liens et ne donne pas le texte affiché, seulement la
    // sélection. Au relâchement d'un clic simple, la ligne cliquée est sélectionnée en coulisse (glisser d'un bord à
    // l'autre, messages envoyés directement à la fenêtre du terminal), lue, puis la sélection est retirée ; l'adresse
    // sous le pointeur est ouverte dans le navigateur (suite recollée si elle passe à la ligne).
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h, out RECT r);
    struct RECT { public int L, T, R, B; }
    static IntPtr Pt(int x, int y) => (IntPtr)((y << 16) | (x & 0xFFFF));
    static readonly System.Text.RegularExpressions.Regex Url = new(@"https?://[^\s""'<>`]+", System.Text.RegularExpressions.RegexOptions.Compiled);

    string LineAt(IntPtr hwnd, int row, int cellH, int width)
    {
        var y = row * cellH + cellH / 2;
        SendMessage(hwnd, 0x0201, (IntPtr)1, Pt(1, y));          // bouton enfoncé au début de la ligne
        SendMessage(hwnd, 0x0200, (IntPtr)1, Pt(width / 2, y));  // glissé…
        SendMessage(hwnd, 0x0200, (IntPtr)1, Pt(width - 2, y));  // …jusqu'au bord droit
        SendMessage(hwnd, 0x0202, IntPtr.Zero, Pt(width - 2, y));
        var t = Selected().Replace("\r", "").Replace("\n", "");
        SendMessage(hwnd, 0x0201, (IntPtr)1, Pt(1, y)); SendMessage(hwnd, 0x0202, IntPtr.Zero, Pt(1, y)); // sélection retirée
        return t;
    }

    // glisser-déposer de fichiers sur le terminal (fenêtre Win32 : WPF ne voit pas le dépôt) : la fenêtre du terminal
    // accepte les fichiers, MainWindow traite WM_DROPFILES (chemins collés comme l'app web)
    [System.Runtime.InteropServices.DllImport("shell32.dll")] static extern void DragAcceptFiles(IntPtr hwnd, bool accept);
    [System.Runtime.InteropServices.DllImport("shell32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)] static extern uint DragQueryFile(IntPtr hDrop, uint i, System.Text.StringBuilder? buf, uint len);
    [System.Runtime.InteropServices.DllImport("shell32.dll")] static extern void DragFinish(IntPtr hDrop);
    public void AcceptDrops() { if (container is System.Windows.Interop.HwndHost h && h.Handle != IntPtr.Zero) DragAcceptFiles(h.Handle, true); }
    public static List<string> DroppedFiles(IntPtr hDrop)
    {
        var list = new List<string>();
        var n = DragQueryFile(hDrop, 0xFFFFFFFF, null, 0);
        for (uint i = 0; i < n; i++) { var len = DragQueryFile(hDrop, i, null, 0); var sb = new System.Text.StringBuilder((int)len + 1); DragQueryFile(hDrop, i, sb, len + 1); list.Add(sb.ToString()); }
        DragFinish(hDrop);
        return list;
    }

    // « Tout sélectionner » : l'écran visible du terminal (le composant n'a pas de sélection de tout l'historique)
    public void SelectVisible()
    {
        if (container is not System.Windows.Interop.HwndHost h || !GetClientRect(h.Handle, out var rc)) return;
        SendMessage(h.Handle, 0x0201, (IntPtr)1, Pt(1, 1));
        SendMessage(h.Handle, 0x0200, (IntPtr)1, Pt(rc.R - 2, rc.B - 2));
        SendMessage(h.Handle, 0x0202, IntPtr.Zero, Pt(rc.R - 2, rc.B - 2));
    }

    // adresse web à la position cliquée (coordonnées dans la fenêtre du terminal), ou null
    public string? UrlAt(IntPtr hwnd, int x, int y, int rows, int cols)
    {
        if (!GetClientRect(hwnd, out var rc) || rows <= 0 || cols <= 0) return null;
        int width = rc.R - rc.L, cellH = Math.Max(1, (rc.B - rc.T) / rows), cellW = Math.Max(1, width / cols);
        int row = y / cellH, col = x / cellW;
        var line = LineAt(hwnd, row, cellH, width);
        foreach (System.Text.RegularExpressions.Match m in Url.Matches(line))
        {
            if (col < m.Index || col > m.Index + m.Length) continue;
            var url = m.Value;
            // adresse coupée en fin de ligne : suite au début de la ligne suivante
            if (m.Index + m.Length >= line.TrimEnd().Length && line.TrimEnd().Length >= cols - 2 && row + 1 < rows)
            {
                var next = LineAt(hwnd, row + 1, cellH, width);
                var cont = System.Text.RegularExpressions.Regex.Match(next, @"^[^\s""'<>`]+");
                if (cont.Success) url += cont.Value;
            }
            return url.TrimEnd('.', ',', ';', ':', ')', ']', '}', '»', '!', '?');
        }
        return null;
    }

    // fenêtre Win32 du terminal (ou une de ses filles) : pour reconnaître la cible d'une touche dans la boucle de messages
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool IsChild(IntPtr parent, IntPtr child);
    public bool Owns(IntPtr hwnd)
    {
        if (container is not System.Windows.Interop.HwndHost h || h.Handle == IntPtr.Zero) return false;
        return hwnd == h.Handle || IsChild(h.Handle, hwnd);
    }

    // ---- pièces jointes du message en cours (comme public/app.js addAttachments / renderAttachments) : vignettes
    // au-dessus du terminal, 8 au plus, vidées à l'envoi (Entrée) ; visibles seulement sur la session active
    readonly WrapPanel thumbs = new() { Margin = new Thickness(6, 6, 6, 4) };
    readonly List<string> attached = [];
    bool thumbsClosed, isActive;
    static readonly string[] ImageExt = [".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"];
    public void AddAttachments(IEnumerable<string> files)
    {
        attached.AddRange(files);
        while (attached.Count > 8) attached.RemoveAt(0);
        thumbsClosed = false; RenderThumbs();
    }
    public void AttachmentsSent() { if (attached.Count == 0) return; attached.Clear(); RenderThumbs(); }
    public void SetActive(bool on) { if (isActive == on) return; isActive = on; RenderThumbs(); }
    void RenderThumbs()
    {
        thumbs.Children.Clear();
        thumbs.Visibility = attached.Count > 0 && !thumbsClosed && isActive ? Visibility.Visible : Visibility.Collapsed;
        foreach (var f in attached)
        {
            var img = ImageExt.Contains(System.IO.Path.GetExtension(f).ToLowerInvariant());
            UIElement content;
            if (img)
            {
                var bi = new System.Windows.Media.Imaging.BitmapImage();
                try { bi.BeginInit(); bi.UriSource = new Uri(f); bi.DecodePixelHeight = 96; bi.CacheOption = System.Windows.Media.Imaging.BitmapCacheOption.OnLoad; bi.EndInit(); content = new Image { Source = bi, Stretch = System.Windows.Media.Stretch.UniformToFill }; }
                catch { content = new TextBlock { Text = "📄", HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center }; }
            }
            else content = new TextBlock { Text = "📄", FontSize = 18, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center };
            var b = new Button { Width = 48, Height = 48, Padding = new Thickness(0), Margin = new Thickness(0, 0, 6, 0), Content = content, ToolTip = System.IO.Path.GetFileName(f), Cursor = System.Windows.Input.Cursors.Hand };
            b.SetResourceReference(System.Windows.Controls.Control.BorderBrushProperty, "Accent");
            var file = f;
            b.Click += (_, _) => { if (img) ViewImage(file); };
            thumbs.Children.Add(b);
        }
        var close = new Button { Content = "✕", Width = 26, Height = 26, Padding = new Thickness(0), VerticalAlignment = VerticalAlignment.Center, ToolTip = "Masquer" };
        close.SetResourceReference(StyleProperty, "Ghost");
        close.Click += (_, _) => { thumbsClosed = true; RenderThumbs(); Term.Focus(); };
        thumbs.Children.Add(close);
    }
    static void ViewImage(string file)
    {
        var w = new Window { Title = System.IO.Path.GetFileName(file), Width = 900, Height = 700, WindowStartupLocation = WindowStartupLocation.CenterOwner, Owner = Application.Current.MainWindow };
        w.SetResourceReference(BackgroundProperty, "Bg");
        var bi = new System.Windows.Media.Imaging.BitmapImage(); bi.BeginInit(); bi.UriSource = new Uri(file); bi.CacheOption = System.Windows.Media.Imaging.BitmapCacheOption.OnLoad; bi.EndInit();
        var p = new DockPanel { Margin = new Thickness(12) };
        var cap = new TextBlock { Text = System.IO.Path.GetFileName(file), Margin = new Thickness(0, 8, 0, 0), HorizontalAlignment = HorizontalAlignment.Center };
        DockPanel.SetDock(cap, Dock.Bottom); p.Children.Add(cap); p.Children.Add(new Image { Source = bi, Stretch = System.Windows.Media.Stretch.Uniform });
        w.Content = p; w.KeyDown += (_, e) => { if (e.Key == System.Windows.Input.Key.Escape) w.Close(); };
        w.ShowDialog();
    }
    static Button Btn(string glyph, string tip, Action click)
    {
        // bouton bordé (style par défaut de l'app) : visible sans chercher, à côté de la barre de défilement
        var b = new Button { Content = glyph, ToolTip = tip, Width = 30, Height = 30, Margin = new Thickness(0, 4, 0, 0), Padding = new Thickness(0), FontSize = 13 };
        b.FontFamily = PaletteWindow.Icons;
        System.Windows.Automation.AutomationProperties.SetName(b, tip);
        b.Click += (_, _) => click();
        return b;
    }

    void ScrollTo(double row)
    {
        if (bar == null || userScroll == null || container == null) return;
        var r = (int)Math.Clamp(row, 0, bar.Maximum);
        try { userScroll.Invoke(container, [r]); bar.Value = r; } catch { /* composant d'une autre version : bouton sans effet */ }
        Term.Focus();
        Update();
    }

    // recherche : ligne placée en haut de l'écran avec 5 lignes de contexte au-dessus (comme scrollToLine(y - 5)).
    // rowsFromBottom : nombre de lignes affichées après elle (lignes repliées comptées)
    public void ShowRowFromBottom(int rowsFromBottom, int viewRows)
    {
        if (bar == null) return;
        ScrollTo(bar.Maximum + viewRows - 1 - rowsFromBottom - 5);
    }

    void Update()
    {
        if (bar == null || userScroll == null) return;
        var scrollable = bar.Maximum > 0;
        strip.Visibility = scrollable ? Visibility.Visible : Visibility.Collapsed;
        top.IsEnabled = bar.Value > 0;
        bottom.IsEnabled = bar.Value < bar.Maximum;
    }
}

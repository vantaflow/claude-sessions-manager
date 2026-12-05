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
        Children.Add(term);
        const BindingFlags F = BindingFlags.Instance | BindingFlags.NonPublic;
        bar = typeof(TerminalControl).GetField("scrollbar", F)?.GetValue(term) as ScrollBar;
        container = typeof(TerminalControl).GetField("termContainer", F)?.GetValue(term);
        userScroll = container?.GetType().GetMethod("UserScroll", F | BindingFlags.Public);
        top = Btn("", "Tout en haut de la conversation", () => ScrollTo(0));
        bottom = Btn("", "Tout en bas (dernier message)", () => ScrollTo(bar?.Maximum ?? 0));
        strip = new StackPanel { VerticalAlignment = VerticalAlignment.Bottom, Margin = new Thickness(2, 0, 2, 6), Visibility = Visibility.Collapsed };
        strip.Children.Add(top); strip.Children.Add(bottom);
        SetColumn(strip, 1);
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

    void Update()
    {
        if (bar == null || userScroll == null) return;
        var scrollable = bar.Maximum > 0;
        strip.Visibility = scrollable ? Visibility.Visible : Visibility.Collapsed;
        top.IsEnabled = bar.Value > 0;
        bottom.IsEnabled = bar.Value < bar.Maximum;
    }
}

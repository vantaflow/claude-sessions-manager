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

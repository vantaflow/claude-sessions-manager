using System.IO;
using Microsoft.Terminal.Wpf;

namespace CsmNative;

// Pont entre le moteur de Windows Terminal (TerminalControl) et une session du serveur CSM :
// la frappe part par le WebSocket (« input »), la sortie du pty arrive par « out »/« replay ».
public sealed class SessionConnection(CsmServer server, string id) : ITerminalConnection
{
    public event EventHandler<TerminalOutputEventArgs>? TerminalOutput;
    bool started;
    readonly List<string> pending = [];

    public void Start()
    {
        started = true;
        foreach (var d in pending) TerminalOutput?.Invoke(this, new TerminalOutputEventArgs(d));
        pending.Clear();
    }

    public void Feed(string data)
    {
        if (!started) { pending.Add(data); return; }
        TerminalOutput?.Invoke(this, new TerminalOutputEventArgs(data));
    }

    // Ctrl+V : le terminal envoie le caractère 0x16 tel quel, et Claude Code sous Windows ne colle pas d'image par
    // Ctrl+V. Comme l'app web : image du presse-papiers enregistrée en PNG et son chemin tapé dans la saisie (Claude
    // la lit), fichiers copiés = leurs chemins, texte = collé (collage « bracketed », sans exécution ligne par ligne).
    // Entrée tapée : message envoyé, vignettes des pièces jointes vidées (comme attachmentsSent de l'app web)
    public event Action? EnterPressed;
    public void WriteInput(string data)
    {
        if (data.Contains('\r')) EnterPressed?.Invoke();
        if (data == "\x16" && PasteFromClipboard() is { } paste) data = paste;
        _ = server.Input(id, data);
    }

    // guillemets seulement si le chemin a une espace : Claude Code reconnaît mieux un chemin d'image nu ([Image #1])
    static string Quote(string f) => f.Contains(' ') ? $"\"{f}\"" : f;
    // comme l'app Electron (term.paste) : un vrai collage. Claude Code reconnaît alors le chemin d'une image et
    // l'affiche « [Image #1] » ; tapé comme une frappe ordinaire, le chemin restait affiché en clair
    static string Bracketed(string t) => $"\x1b[200~{t}\x1b[201~";
    // chemins de fichiers déposés ou copiés, collés comme l'app web (guillemets si espace)
    internal static string PastePaths(IEnumerable<string> files) => Bracketed(string.Join(" ", files.Select(Quote)) + " ");

    static string? PasteFromClipboard() => FilesOrImage(true);

    // Image ou fichiers du presse-papiers → chemins à taper (null s'il n'y en a pas). Appelée aussi par la fenêtre
    // sur Ctrl+V (MainWindow.OnThreadKey) : le terminal colle lui-même le texte et ne transmet jamais Ctrl+V.
    // fichiers (ou image enregistrée) du dernier collage : vignettes des pièces jointes
    internal static List<string> LastFiles = [];
    internal static string? FilesOrImage(bool withText = false)
    {
        LastFiles = [];
        string? Read()
        {
            try
            {
                if (System.Windows.Clipboard.ContainsFileDropList())
                {
                    var files = System.Windows.Clipboard.GetFileDropList().Cast<string>().ToList();
                    if (files.Count > 0) { LastFiles = files; return Bracketed(string.Join(" ", files.Select(Quote)) + " "); }
                }
                if (System.Windows.Clipboard.ContainsImage() && System.Windows.Clipboard.GetImage() is { } img)
                {
                    var dir = Path.Combine(Path.GetTempPath(), "csm-collages");
                    Directory.CreateDirectory(dir);
                    var file = Path.Combine(dir, $"image-{DateTime.Now:yyyyMMdd-HHmmss-fff}.png");
                    var enc = new System.Windows.Media.Imaging.PngBitmapEncoder();
                    enc.Frames.Add(System.Windows.Media.Imaging.BitmapFrame.Create(img));
                    using (var fs = File.Create(file)) enc.Save(fs);
                    LastFiles = [file];
                    return Bracketed(Quote(file) + " ");
                }
                if (withText && System.Windows.Clipboard.ContainsText())
                {
                    var t = System.Windows.Clipboard.GetText().Replace("\r\n", "\r").Replace('\n', '\r');
                    return t.Length == 0 ? null : $"\x1b[200~{t}\x1b[201~";
                }
            }
            catch { /* presse-papiers occupé par une autre appli : Ctrl+V transmis tel quel */ }
            return null;
        }
        var app = System.Windows.Application.Current;
        return app == null || app.Dispatcher.CheckAccess() ? Read() : app.Dispatcher.Invoke(Read);
    }
    // taille du terminal en cases (lue par TermBox pour savoir quelle ligne, quelle colonne a été cliquée)
    public int Rows { get; private set; } = 30;
    public int Columns { get; private set; } = 120;
    public void Resize(uint rows, uint columns) { Rows = (int)rows; Columns = (int)columns; _ = server.Resize(id, (int)columns, (int)rows); }
    // Le serveur garde la taille envoyée en dernier (autre fenêtre, CSM normal, téléphone) : on renvoie la nôtre quand la
    // session revient à l'écran, avec un aller-retour lignes-1 → lignes pour forcer Claude à tout repeindre (comme
    // fitOne(id, true) de l'app web) ; sinon il reste dessiné sur moins de lignes et un vide apparaît en bas.
    public async Task Refit()
    {
        if (Rows < 5 || Columns < 10) return;
        await server.Resize(id, Columns, Rows - 1);
        await Task.Delay(80);
        await server.Resize(id, Columns, Rows);
    }
    public void Close() { }
}

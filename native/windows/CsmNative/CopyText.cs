using System.Text.RegularExpressions;

namespace CsmNative;

// Texte copié depuis le terminal (port exact de public/copytext.js). Claude Code coupe lui-même ses lignes à la largeur
// du terminal (vrais retours à la ligne, suite décalée de deux espaces) : copié tel quel, un paragraphe arrive haché,
// indenté, avec des espaces en fin de ligne. Ici : espaces de fin retirés, lignes coupées par le retour automatique
// recollées (la ligne remplit presque toute la largeur et le premier mot de la suivante n'y tenait pas), indentation
// commune retirée.
public static class CopyText
{
    static string TrimEndSpaces(string l)
    {
        var e = l.Length;
        while (e > 0 && (l[e - 1] == ' ' || l[e - 1] == '\t' || l[e - 1] == ' ')) e--;
        return l[..e];
    }
    static int Ind(string l) { var n = 0; while (n < l.Length && l[n] == ' ') n++; return n; }
    static readonly Regex Bullet = new(@"^([-*+•●⎿│|]|\d+[.)])\s", RegexOptions.Compiled);
    static readonly Regex FirstWord = new(@"^\S+", RegexOptions.Compiled);

    public static string Tidy(string? text, int cols)
    {
        var lines = (text ?? "").Replace("\r\n", "\n").Replace('\r', '\n').Split('\n').Select(TrimEndSpaces).ToList();
        if (lines.Count < 2) return string.Join("\n", lines);
        // indentation commune des lignes suivantes (la première commence souvent au milieu d'une ligne, sans retrait)
        var rest = lines.Skip(1).Where(l => l.Trim().Length > 0).ToList();
        var common = rest.Count > 0 ? rest.Min(Ind) : 0;
        var out_ = new List<string> { lines[0][Math.Min(common, Ind(lines[0]))..] };
        for (var i = 1; i < lines.Count; i++)
        {
            string prev = lines[i - 1], line = lines[i], body = line.TrimStart();
            var word = FirstWord.Match(body).Value;
            // retour automatique : ligne précédente pleine (à 3 colonnes près) et suite indentée au moins autant que le texte
            var wrapped = cols > 20 && prev.Trim().Length > 0 && body.Length > 0 && prev.Length + 1 + word.Length > cols - 3
                && Ind(line) >= common && !Bullet.IsMatch(body);
            if (wrapped) out_[^1] += " " + body;
            else out_.Add(line[Math.Min(common, Ind(line))..]);
        }
        return string.Join("\n", out_);
    }
}

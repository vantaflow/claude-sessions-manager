using System.Diagnostics;
using System.Net.Http;
using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Controls;

namespace CsmNative;

// Réglages › Sécurité (3.92 à 3.95, même serveur que l'interface web : lib/wipe.js, public/wipe.js) : effacement à
// distance d'une autre machine de l'espace de synchro, page Mon compte, « Tout effacer » sur cette machine.
public static class Security
{
    public static UIElement Panel(MainWindow main, Window owner)
    {
        var root = new StackPanel();
        var machines = new StackPanel();
        async Task Load()
        {
            machines.Children.Clear();
            JsonNode? d = null;
            try { d = await main.server.Api(HttpMethod.Get, "/api/wipe/machines"); } catch (Exception e) { machines.Children.Add(Ui.Hint(e.Message)); return; }
            if ((bool?)d?["sync"] != true) { machines.Children.Add(Ui.Hint("Synchronisation désactivée : pas d'effacement à distance.")); return; }
            var me = (string?)d?["me"] ?? "";
            var wipes = (d?["wipes"] as JsonArray ?? []).OfType<JsonObject>().ToList();
            var others = (d?["devices"] as JsonArray ?? []).OfType<JsonObject>().Where(x => (string?)x["dev"] != me).ToList();
            if (others.Count == 0) machines.Children.Add(Ui.Hint("Aucune autre machine vue par le serveur de synchro."));
            foreach (var x in others)
            {
                var dev = (string?)x["dev"] ?? ""; var name = (string?)x["name"] is { Length: > 0 } n ? n : dev;
                var w = wipes.FirstOrDefault(y => (string?)y["dev"] == dev);
                var pending = w != null && w["done"] is null;
                var seen = (double?)x["seen"] is double ms ? DateTimeOffset.FromUnixTimeMilliseconds((long)ms).ToLocalTime().ToString("g") : "";
                var row = new DockPanel { Margin = new Thickness(0, 4, 0, 4) };
                var act = pending
                    ? Ui.Btn("Annuler", async (_, _) => { await main.Try(() => main.server.Api(HttpMethod.Delete, $"/api/wipe/remote/{dev}")); await Load(); })
                    : Ui.Btn("Effacer à distance", async (_, _) =>
                    {
                        var c = Ui.Ask(owner, "Effacer à distance", $"Effacer « {name} » à sa prochaine connexion (données de CSM et conversations de ses sessions) ? Tape EFFACER pour confirmer.");
                        if (c != "EFFACER") return;
                        await main.Try(() => main.server.Api(HttpMethod.Post, "/api/wipe/remote", new { dev, confirm = c })); await Load();
                    }, "Danger");
                DockPanel.SetDock(act, Dock.Right); row.Children.Add(act);
                var info = new StackPanel();
                info.Children.Add(new TextBlock { Text = name, FontWeight = FontWeights.SemiBold });
                info.Children.Add(Ui.Hint(pending ? "effacement en attente de sa connexion" : w?["done"] is JsonValue dn && dn.TryGetValue<double>(out var dms) ? $"effacée le {DateTimeOffset.FromUnixTimeMilliseconds((long)dms).ToLocalTime():g}" : $"vue le {seen}"));
                row.Children.Add(info);
                machines.Children.Add(row);
            }
            if ((string?)d?["account"] is { Length: > 0 } acc && acc.StartsWith("http"))
                machines.Children.Add(Ui.Row(Ui.Hint("Plus aucune machine sous la main ? Depuis n'importe quel navigateur, avec ton code de synchro : "),
                    Ui.Btn("Ouvrir la page Mon compte ↗", (_, _) => Process.Start(new ProcessStartInfo(acc) { UseShellExecute = true }))));
        }
        root.Children.Add(Title("Ordinateur perdu ou volé"));
        root.Children.Add(Ui.Hint("Depuis une autre de tes machines, efface celle qui t'a été prise : elle s'efface à sa prochaine connexion (données de CSM et conversations de ses sessions), les autres ne sont pas touchées."));
        root.Children.Add(machines);
        // « Tout effacer » replié (3.98), comme dans l'interface web
        var wipe = new StackPanel();
        wipe.Children.Add(Ui.Hint("Efface uniquement cette machine : sessions, conversations Claude Code de ces sessions, coffre (et les secrets que CSM a rangés dans les variables), mémoire, salons, identité, code de synchro, journaux. Tes dossiers de code, ta connexion à Claude et le reste de ~/.claude ne sont pas touchés. Irréversible."));
        var online = new CheckBox { Content = "Effacer aussi mes données en ligne (toutes mes machines perdent alors la synchronisation de ces données)", Margin = new Thickness(0, 4, 0, 6) };
        var confirm = Ui.Box(); confirm.Width = 160;
        var go = Ui.Btn("Tout effacer sur cette machine", async (_, _) =>
        {
            if (confirm.Text.Trim() != "EFFACER") return;
            await main.Try(() => main.server.Api(HttpMethod.Post, "/api/wipe", new { confirm = "EFFACER", online = online.IsChecked == true }));
        }, "Danger");
        go.IsEnabled = false;
        confirm.TextChanged += (_, _) => go.IsEnabled = confirm.Text.Trim() == "EFFACER";
        wipe.Children.Add(online);
        wipe.Children.Add(Ui.Row(Ui.Placeholder(confirm, "Tape EFFACER"), go));
        root.Children.Add(SettingsWindow.Folded("Tout effacer sur cette machine", wipe));
        root.Loaded += async (_, _) => await Load();
        return root;
    }
    static TextBlock Title(string t) => new() { Text = t.ToUpperInvariant(), FontSize = 12, FontWeight = FontWeights.SemiBold, Margin = new Thickness(0, 18, 0, 6) };
}

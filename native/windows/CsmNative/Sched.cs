using System.Net.Http;
using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Controls;

namespace CsmNative;

// ---------------------------------------------------------------- demandes programmées (lib/schedule.js), comme settings.js
// Un prompt envoyé à une session, ou un modèle de session lancé, à une heure donnée : jours de la semaine ou une date.
static class Sched
{
    static readonly string[] Days = ["dim", "lun", "mar", "mer", "jeu", "ven", "sam"];

    public static UIElement Build(MainWindow main, Window owner)
    {
        var p = new StackPanel(); var list = new StackPanel { Margin = new Thickness(0, 8, 0, 0) };
        JsonArray arr = [], tpls = [];
        // ---- formulaire
        var name = Ui.Box(); name.MaxLength = 80;
        var target = Ui.Combo(["Prompt dans une session", "Lancer un modèle de session"], 0); target.Width = 260;
        var session = Ui.Combo(Array.Empty<string>()); session.Width = 260;
        var template = Ui.Combo(Array.Empty<string>()); template.Width = 260;
        var text = Ui.Box("", true, 3); text.Height = 70; text.MaxLength = 20000; text.VerticalContentAlignment = VerticalAlignment.Top; text.Padding = new Thickness(8);
        var time = Ui.Box("09:00"); time.Width = 90;
        var date = new DatePicker { SelectedDate = DateTime.Today, Width = 160 };
        var dayBoxes = new[] { 1, 2, 3, 4, 5, 6, 0 }.Select(d => new CheckBox { Content = Days[d], Tag = d, Margin = new Thickness(0, 0, 12, 0) }).ToList();
        StackPanel Field(string label, UIElement c) { if (c is FrameworkElement fe && fe is not TextBox && fe.Width > 0) fe.HorizontalAlignment = HorizontalAlignment.Left; var s = new StackPanel { Margin = new Thickness(0, 8, 0, 0) }; s.Children.Add(Ui.Label(label, 4)); s.Children.Add(c); return s; }
        var fSession = Field("Session", session); var fTemplate = Field("Modèle de session", template);
        var daysRow = new WrapPanel(); foreach (var b in dayBoxes) daysRow.Children.Add(b);
        var fDate = Field("Date", date);
        void Toggle()
        {
            var tpl = target.SelectedIndex == 1;
            fSession.Visibility = tpl ? Visibility.Collapsed : Visibility.Visible;
            fTemplate.Visibility = tpl ? Visibility.Visible : Visibility.Collapsed;
            fDate.Visibility = dayBoxes.Any(b => b.IsChecked == true) ? Visibility.Collapsed : Visibility.Visible;
        }
        target.SelectionChanged += (_, _) => Toggle();
        foreach (var b in dayBoxes) b.Click += (_, _) => Toggle();
        List<SessionItem> sess = [];

        async Task Save(JsonArray next) { await main.Try(async () => arr = await main.server.Api(HttpMethod.Put, "/api/schedules", next) as JsonArray ?? next); await Render(); }
        async Task Render()
        {
            try { arr = await main.server.Api(HttpMethod.Get, "/api/schedules") as JsonArray ?? []; } catch { }
            try { tpls = await main.server.Api(HttpMethod.Get, "/api/templates") as JsonArray ?? []; } catch { }
            sess = main.items.ToList();
            var si = session.SelectedIndex; session.ItemsSource = sess.Select(s => s.Name).ToList(); session.SelectedIndex = si >= 0 && si < sess.Count ? si : (sess.Count > 0 ? 0 : -1);
            var ti = template.SelectedIndex; template.ItemsSource = tpls.OfType<JsonObject>().Select(x => (string?)x["name"] ?? "").ToList(); template.SelectedIndex = ti >= 0 && ti < tpls.Count ? ti : (tpls.Count > 0 ? 0 : -1);
            Toggle();
            list.Children.Clear();
            var items = arr.OfType<JsonObject>().ToList();
            for (var i = 0; i < items.Count; i++)
            {
                var x = items[i]; var idx = i;
                var what = (string?)x["target"] == "template"
                    ? "▶ " + ((string?)tpls.OfType<JsonObject>().FirstOrDefault(y => (string?)y["id"] == (string?)x["template"])?["name"] ?? "modèle supprimé")
                    : "→ " + (main.items.FirstOrDefault(s => s.Id == (string?)x["session"])?.Name ?? "session supprimée");
                var days = (x["days"] as JsonArray ?? []).Select(d => (int?)d ?? 0).ToList();
                var when = $"{(string?)x["time"]} · {(days.Count > 0 ? string.Join(" ", days.Select(d => Days[d])) : (string?)x["date"])}";
                var next = x["next"] is JsonValue nv && nv.TryGetValue<double>(out var nms) && nms > 0 ? " · prochaine " + DateTimeOffset.FromUnixTimeMilliseconds((long)nms).LocalDateTime.ToString("g") : "";
                var last = (string?)x["lastResult"] is { Length: > 0 } lr ? " · " + lr : "";
                var title = (string?)x["name"] is { Length: > 0 } n ? n : ((string?)x["text"] ?? "") is { Length: > 0 } tx ? tx[..Math.Min(60, tx.Length)] : "Sans nom";
                var on = new CheckBox { IsChecked = (bool?)x["enabled"] == true, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 10, 0), ToolTip = "Active" };
                System.Windows.Automation.AutomationProperties.SetName(on, "Active");
                on.Click += async (_, _) => { var c = (JsonArray)arr.DeepClone(); ((JsonObject)c[idx]!)["enabled"] = on.IsChecked == true; await Save(c); };
                var run = Ui.Btn("Lancer", async (_, _) => { await main.Try(() => main.server.Api(HttpMethod.Post, $"/api/schedules/{x["id"]}/run")); await Render(); });
                var del = Ui.Btn("Supprimer", async (_, _) => { var c = (JsonArray)arr.DeepClone(); c.RemoveAt(idx); await Save(c); }, "Danger"); del.Margin = new Thickness(6, 0, 0, 0);
                list.Children.Add(SettingsParts.CardOf(SettingsParts.RowOf(SettingsParts.TwoOf(title, $"{when} · {what}{next}{last}"), on, run, del)));
            }
            if (items.Count == 0) list.Children.Add(Ui.Hint("Aucune demande programmée."));
        }
        var add = Ui.Btn("Ajouter", async (_, _) =>
        {
            var tpl = target.SelectedIndex == 1;
            if (!tpl && text.Text.Trim().Length == 0) { MessageBox.Show(owner, "Écris le prompt à envoyer.", "Tâches programmées"); return; }
            if (!System.Text.RegularExpressions.Regex.IsMatch(time.Text.Trim(), @"^\d{1,2}:\d{2}$")) { MessageBox.Show(owner, "Heure au format HH:MM.", "Tâches programmées"); return; }
            var days = dayBoxes.Where(b => b.IsChecked == true).Select(b => (JsonNode)(int)b.Tag).ToArray();
            var x = new JsonObject
            {
                ["name"] = name.Text.Trim(), ["target"] = tpl ? "template" : "session",
                ["session"] = session.SelectedIndex >= 0 && session.SelectedIndex < sess.Count ? sess[session.SelectedIndex].Id : "",
                ["template"] = template.SelectedIndex >= 0 ? (string?)tpls[template.SelectedIndex]?["id"] ?? "" : "",
                ["text"] = text.Text, ["time"] = time.Text.Trim().PadLeft(5, '0'), ["days"] = new JsonArray(days),
                ["date"] = (date.SelectedDate ?? DateTime.Today).ToString("yyyy-MM-dd"), ["enabled"] = true,
            };
            var c = (JsonArray)arr.DeepClone(); c.Add(x);
            name.Text = ""; text.Text = "";
            await Save(c);
        }, "Primary");
        add.HorizontalAlignment = HorizontalAlignment.Left; add.Margin = new Thickness(0, 12, 0, 0);

        p.Children.Add(Ui.Hint("Envoyer un prompt à une session, ou lancer un modèle de session, à une heure donnée. Session occupée ou en pause de quota : le prompt attend dans sa file. L'app doit être ouverte (une échéance manquée depuis moins de 2 h est rattrapée au démarrage)."));
        p.Children.Add(list);
        var form = new StackPanel();
        form.Children.Add(Field("Nom", Ui.Placeholder(name, "Revue du matin")));
        form.Children.Add(Field("Quoi", target));
        form.Children.Add(fSession); form.Children.Add(fTemplate);
        form.Children.Add(Field("Prompt", Ui.Placeholder(text, "Relis les modifications d'hier et résume ce qui reste à faire.")));
        form.Children.Add(Field("Heure", time));
        form.Children.Add(Field("Jours (aucun = une seule fois)", daysRow));
        form.Children.Add(fDate);
        form.Children.Add(add);
        var fc = SettingsParts.CardOf(form); fc.Margin = new Thickness(0, 12, 0, 0);
        p.Children.Add(Ui.Label("Nouvelle demande programmée")); p.Children.Add(fc);
        p.Loaded += async (_, _) => await Render();
        // mise à jour venue du serveur (lancement, autre fenêtre) : comme l'événement csm:schedules
        main.SchedulesChanged += OnChanged;
        p.Unloaded += (_, _) => main.SchedulesChanged -= OnChanged;
        void OnChanged() => p.Dispatcher.BeginInvoke(async () => await Render());
        return p;
    }
}

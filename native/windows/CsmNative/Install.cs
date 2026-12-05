using System.Diagnostics;
using System.IO;
using Microsoft.Win32;

namespace CsmNative;

// Deux variantes du même programme, publiées côte à côte :
// - portable : CSM-natif-Windows-x64-vX.exe, tourne là où il est, n'installe rien ;
// - installable : CSM-natif-Setup-x64-vX.exe (ou --install), se copie dans %LOCALAPPDATA%\Programs\claude-sessions-native,
//   crée « Claude Sessions (natif) » dans le menu Démarrer et une entrée dans Paramètres › Applications (désinstallation),
//   puis lance la copie installée. Les mises à jour automatiques remplacent le fichier qui tourne (installé ou portable).
static class Install
{
    internal static readonly string Dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "claude-sessions-native");
    internal static readonly string Exe = Path.Combine(Dir, "CSM.exe");
    static string Shortcut => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "Claude Sessions (natif).lnk");
    const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\ClaudeSessionsNative";

    internal static bool IsInstalledCopy => string.Equals(Path.GetFullPath(Environment.ProcessPath ?? ""), Path.GetFullPath(Exe), StringComparison.OrdinalIgnoreCase);

    // true : cette instance a fini son travail (installation, désinstallation) et doit s'arrêter
    internal static bool Handle(string[] args)
    {
        var me = Environment.ProcessPath ?? "";
        if (args.Contains("--uninstall")) { Uninstall(args.Contains("--quiet")); return true; }
        var setup = args.Contains("--install") || Path.GetFileName(me).Contains("setup", StringComparison.OrdinalIgnoreCase);
        if (IsInstalledCopy) { Register(); return false; } // copie installée : entrée des programmes à jour (version)
        if (!setup) return false; // portable : rien à installer
        if (!string.IsNullOrEmpty(typeof(Install).Assembly.Location)) return false; // compilation de développement (CSM.exe + CSM.dll) : pas copiable seule
        try
        {
            Directory.CreateDirectory(Dir);
            // l'instance installée tourne : on lui laisse la main au lieu de remplacer son fichier
            var running = Process.GetProcessesByName("CSM").Any(p => { try { return string.Equals(p.MainModule?.FileName, Exe, StringComparison.OrdinalIgnoreCase); } catch { return false; } });
            if (!running) File.Copy(me, Exe, true);
            Register();
            Process.Start(new ProcessStartInfo(Exe) { UseShellExecute = true, WorkingDirectory = Dir });
            return true;
        }
        catch (Exception e)
        {
            System.Windows.MessageBox.Show($"Installation impossible : {e.Message}\nL'app reste utilisable en version portable.", "Claude Sessions (natif)");
            return false;
        }
    }

    static void Register()
    {
        try
        {
            if (!File.Exists(Shortcut))
            {
                var t = Type.GetTypeFromProgID("WScript.Shell");
                if (t != null)
                {
                    dynamic sh = Activator.CreateInstance(t)!;
                    dynamic lnk = sh.CreateShortcut(Shortcut);
                    lnk.TargetPath = Exe; lnk.WorkingDirectory = Dir; lnk.IconLocation = Exe + ",0";
                    lnk.Description = "Claude Sessions — app native Windows";
                    lnk.Save();
                }
            }
            using var k = Registry.CurrentUser.CreateSubKey(UninstallKey);
            k.SetValue("DisplayName", "Claude Sessions (natif)");
            k.SetValue("DisplayVersion", Updater.Current.ToString(3));
            k.SetValue("Publisher", "Claude Sessions");
            k.SetValue("DisplayIcon", Exe + ",0");
            k.SetValue("InstallLocation", Dir);
            k.SetValue("UninstallString", $"\"{Exe}\" --uninstall");
            k.SetValue("QuietUninstallString", $"\"{Exe}\" --uninstall --quiet");
            k.SetValue("NoModify", 1, RegistryValueKind.DWord); k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
            try { k.SetValue("EstimatedSize", (int)(new FileInfo(Exe).Length / 1024), RegistryValueKind.DWord); } catch { /* taille facultative */ }
        }
        catch { /* entrée des programmes facultative */ }
    }

    // désinstallation : raccourci et entrée retirés, dossier effacé une fois l'app fermée. Les sessions, le serveur et
    // les données (%APPDATA%) restent : ils appartiennent aussi à CSM normal.
    static void Uninstall(bool quiet)
    {
        if (!quiet && System.Windows.MessageBox.Show("Désinstaller Claude Sessions (natif) ? Tes sessions et tes données sont gardées (elles servent aussi à CSM normal).", "Claude Sessions (natif)", System.Windows.MessageBoxButton.YesNo) != System.Windows.MessageBoxResult.Yes) return;
        foreach (var p in Process.GetProcessesByName("CSM")) { try { if (p.Id != Environment.ProcessId && string.Equals(p.MainModule?.FileName, Exe, StringComparison.OrdinalIgnoreCase)) p.Kill(); } catch { } }
        try { File.Delete(Shortcut); } catch { }
        try { Registry.CurrentUser.DeleteSubKeyTree(UninstallKey, false); } catch { }
        // le fichier qui tourne ne peut pas s'effacer lui-même : cmd attend 2 s puis efface le dossier
        try { Process.Start(new ProcessStartInfo("cmd.exe", $"/c timeout /t 2 /nobreak >nul & rmdir /s /q \"{Dir}\"") { CreateNoWindow = true, UseShellExecute = false }); } catch { }
    }
}

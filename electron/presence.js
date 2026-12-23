'use strict';
// Preuve de présence de l'utilisateur, demandée avant d'ordonner l'effacement complet d'une autre machine (lib/wipe.js) :
// Touch ID (macOS) ou Windows Hello. Absente ou refusée : le mot de passe maître la remplace, jamais rien d'autre.
const path = require('node:path');
const { execFile } = require('node:child_process');
const { psEnv } = require('../lib/psenv');

const HELLO = `$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Security.Credentials.UI.UserConsentVerifier,Windows.Security.Credentials.UI,ContentType=WindowsRuntime]
$m = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
function Await($op, $type) { $t = $m.MakeGenericMethod($type).Invoke($null, @($op)); $null = $t.Wait(); $t.Result }
`;
const CHECK = HELLO + 'Await ([Windows.Security.Credentials.UI.UserConsentVerifier]::CheckAvailabilityAsync()) ([Windows.Security.Credentials.UI.UserConsentVerifierAvailability])';
const ASK = HELLO + 'Await ([Windows.Security.Credentials.UI.UserConsentVerifier]::RequestVerificationAsync($env:CSM_WHY)) ([Windows.Security.Credentials.UI.UserConsentVerificationResult])';
const run = (script, why, timeout) => new Promise(resolve => {
  execFile(path.join(process.env.SystemRoot || String.raw`C:\Windows`, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', script], { timeout, windowsHide: true, env: psEnv({ ...process.env, CSM_WHY: why }) }, (e, out) => resolve(e ? '' : String(out).trim()));
});

// prefs : systemPreferences d'Electron ; ps : exécution de PowerShell (faux dans les tests)
const presence = ({ platform = process.platform, prefs, ps = run }) => ({
  // 'touchid', 'hello' ou '' (rien de disponible)
  async kind() {
    if (platform === 'darwin') { try { return prefs.canPromptTouchID() ? 'touchid' : ''; } catch { return ''; } }
    return platform === 'win32' && await ps(CHECK, '', 20000) === 'Available' ? 'hello' : '';
  },
  async verify(why) {
    if (platform === 'darwin') { try { await prefs.promptTouchID(why); return true; } catch { return false; } }
    return platform === 'win32' && await ps(ASK, why, 120000) === 'Verified';
  },
});
module.exports = presence;

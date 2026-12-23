'use strict';
// Windows : exclusions de l'antivirus Defender pour CSM et Claude Code (examen en temps réel de chaque processus lancé
// et de chaque fichier lu ou écrit : c'est ce qui rend CSM moins fluide sous Windows). Jamais tout seul : l'utilisateur
// clique, Windows demande l'autorisation administrateur (UAC), puis Add-MpPreference ajoute les dossiers et programmes.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { psEnv } = require('./psenv');


module.exports = function windefender(ctx) {
  const { route, json, IS_WIN, DATA, ROOT } = ctx;
  const exists = p => { try { return !!p && fs.existsSync(p); } catch { return false; } };
  // dossiers : données de CSM (et du natif), Claude Code, app installée ; programmes : claude, node, l'app
  function targets() {
    const home = os.homedir(), la = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    const claude = ctx.claudePath?.() || '';
    const paths = [DATA, path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'claude-sessions-native'),
      path.join(la, 'claude-sessions-native'), path.join(home, '.claude'), path.join(home, '.local', 'bin'),
      path.join(la, 'Programs', 'claude-sessions-manager'), path.join(la, 'Programs', 'claude-sessions-native'), ROOT,
      claude ? path.dirname(claude) : ''].filter(exists);
    const procs = [claude, process.execPath, ctx.sysNode?.() || ''].filter(exists);
    return { paths: [...new Set(paths)], procs: [...new Set(procs)] };
  }
  const q = s => `'${String(s).replace(/'/g, "''")}'`; // chaîne PowerShell entre apostrophes
  let running = false;

  route('GET', /^\/api\/win\/defender$/, async ({ res }) => {
    const st = ctx.getSettings?.() || {};
    json(res, 200, { supported: IS_WIN, doneAt: st.winDefenderAt || 0, running, ...(IS_WIN ? targets() : { paths: [], procs: [] }) });
  });

  route('POST', /^\/api\/win\/defender$/, async ({ req, res }) => {
    if (!IS_WIN) return json(res, 400, { error: 'Windows seulement' });
    if (req.headers['x-csm-remote']) return json(res, 403, { error: 'réservé à cette machine' });
    if (running) return json(res, 409, { error: 'déjà en cours' });
    const { paths, procs } = targets();
    const inner = `Add-MpPreference -ExclusionPath ${paths.map(q).join(',')}${procs.length ? ` -ExclusionProcess ${procs.map(q).join(',')}` : ''}`;
    // PowerShell élevé (fenêtre UAC) lancé par un PowerShell ordinaire : refus de l'utilisateur = code 5
    const outer = `try { $p = Start-Process powershell -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList @('-NoProfile','-NonInteractive','-Command',${q(inner)}); exit $p.ExitCode } catch { exit 5 }`;
    running = true;
    const code = await new Promise(resolve => {
      const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      const p = spawn(ps, ['-NoProfile', '-NonInteractive', '-Command', outer], { windowsHide: true, env: psEnv() });
      p.on('close', c => resolve(c)); p.on('error', () => resolve(-1));
    });
    running = false;
    if (code === 0) { ctx.patchSettings?.({ winDefenderAt: Date.now() }); return json(res, 200, { ok: true, paths, procs }); }
    json(res, 200, { ok: false, error: code === 5 ? 'autorisation refusée' : `échec (code ${code})` });
  });
};

'use strict';
// Connexion de Claude Code à claude.ai (« Your login expires in 3 days · run /login to renew »).
// Surveille la date d'expiration de la connexion et propose de la renouveler en un clic, sans quitter l'app :
// `claude auth login` tourne dans un terminal caché, le navigateur s'ouvre sur la page de connexion, et le code
// éventuellement demandé se colle dans l'app. Rien n'est lu ni stocké d'autre que la date d'expiration.
//
// Date d'expiration : fichier de connexion de Claude Code (~/.claude/.credentials.json, Windows / Linux) ; sur
// macOS il est dans le trousseau, que l'app ne lit pas (cela demanderait une autorisation) : l'expiration est
// alors déduite des avertissements que Claude affiche dans les sessions.
const fs = require('fs');
const os = require('os');
const path = require('path');
const pty = require('node-pty');
const { execFile } = require('child_process');

const DAY = 86400e3;
const ESC = String.fromCharCode(27), BEL = String.fromCharCode(7);
const OSC_RE = new RegExp(`${ESC}\\][^${BEL}${ESC}]*(?:${BEL}|${ESC}\\\\)`, 'g');
const CSI_RE = new RegExp(`${ESC}\\[[0-9;?]*[ -/]*[@-~]`, 'g');
const OSC8_RE = new RegExp(`${ESC}\\]8;[^;]*;(https://[^${BEL}${ESC}]+)`);
const strip = s => s.replace(OSC_RE, ' ').replace(CSI_RE, '');
const WARN = /login expires in (\d+) (minute|hour|day)s?/i;
// avertissement de Claude Code 2.1.3xx : « this sign-in ends between 2026-12-18 and 2026-12-21 (in 6 days at the earliest) »
const WARN_RANGE = /sign-in ends between (\d{4}-\d{2}-\d{2})/i;
const EXPIRED = /(OAuth token has expired|login has expired|Please run \/login|Invalid API key · Please run \/login)/i;

module.exports = function (ctx) {
  const { route, json, readBody, sessions, broadcast } = ctx;
  const credFile = () => path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), '.credentials.json');
  const st = { expiresAt: 0, source: '', renewing: false, url: '', prompt: false, error: '', renewedAt: 0, seenAt: 0 };

  function fromFile() {
    try {
      const o = JSON.parse(fs.readFileSync(credFile(), 'utf8')).claudeAiOauth || {};
      // refreshTokenExpiresAt : fin de la connexion (le jeton d'accès, lui, se renouvelle tout seul)
      const t = Number(o.refreshTokenExpiresAt) || 0;
      return t > 0 ? t : 0;
    } catch { return 0; }
  }
  // Avertissement de Claude dans une session (fin du tampon) : « expires in N days », ou connexion expirée.
  function fromOutput() {
    if (Date.now() - st.renewedAt < 20 * 3600e3) return 0; // ancien message encore à l'écran après un renouvellement
    let best = 0;
    for (const s of sessions.values()) {
      if (!s.buf) continue;
      const tail = strip(s.buf.slice(-6000));
      const m = [...tail.matchAll(new RegExp(WARN, 'gi'))].pop();
      const r = [...tail.matchAll(new RegExp(WARN_RANGE, 'gi'))].pop();
      if (r) { const at = Date.parse(r[1] + 'T00:00:00'); if (at && (!best || at < best)) best = at; }
      else if (m) {
        const n = Number(m[1]), unit = m[2].toLowerCase();
        const at = Date.now() + n * (unit === 'day' ? DAY : unit === 'hour' ? 3600e3 : 60e3);
        if (!best || at < best) best = at;
      } else if (EXPIRED.test(tail)) best = Date.now() - 1;
    }
    return best;
  }
  // `claude auth status --json` : loginExpiresAt (fin de la connexion), aussi sous macOS (le trousseau n'est pas lu
  // par CSM) ; relu au démarrage puis toutes les 6 h, et après un renouvellement
  let statusAt = 0, statusRead = 0;
  function readStatus() {
    return new Promise(resolve => {
      try {
        execFile(ctx.CLAUDE, [...ctx.splitArgs(process.env.CSM_CLAUDE_ARGS || ''), 'auth', 'status', '--json'], { timeout: 15000, windowsHide: true, encoding: 'utf8' }, (err, out) => {
          try { const t = Date.parse(JSON.parse(out).loginExpiresAt); statusAt = Number.isFinite(t) ? t : 0; } catch { /* version sans cette date */ }
          statusRead = Date.now();
          resolve(statusAt);
        });
      } catch { resolve(0); }
    });
  }
  function refresh() {
    const f = fromFile() || statusAt;
    const o = f ? 0 : fromOutput();
    const next = f || o || 0;
    const changed = next !== st.expiresAt;
    st.expiresAt = next; st.source = f ? 'file' : o ? 'output' : '';
    if (changed) broadcast({ t: 'auth', status: view() });
    autoRenew();
  }
  // connexion expirée : renouvellement lancé tout seul (le navigateur s'ouvre sur la page de Claude, il ne reste qu'à
  // autoriser). Un essai abandonné ou en échec n'est pas relancé avant 2 h ; réglage authAutoRenew pour le couper.
  let autoAt = 0;
  // Au lancement de CSM (3.109) : connexion qui finit dans moins de authWarnDays jours (5 par défaut) → nouvelle
  // connexion lancée tout de suite, une seule fois (« Renewing it does not move those dates » : seule une nouvelle
  // connexion repousse la date, d'où `claude auth login`).
  // Seulement juste après le lancement (première minute) : une lecture tardive (machine lente) ne la déclenche pas
  // en cours de route ; distincte de la relance d'une connexion expirée (son délai de 2 h n'est pas consommé).
  let startupDone = false;
  const bootAt = Date.now();
  // dernière nouvelle connexion lancée au lancement (gardée entre deux lancements) : au plus une par 24 h, et pas de
  // nouvel essai si la date de fin n'a pas bougé depuis (fin imposée par l'organisation)
  const lastFile = path.join(ctx.DATA || os.tmpdir(), 'auth-startup.json');
  const lastTry = () => { try { return JSON.parse(fs.readFileSync(lastFile, 'utf8')); } catch { return {}; } };
  function autoRenew() {
    if (ctx.getSettings?.().authAutoRenew === false || ctx.getSettings?.().authReminder === false) return;
    if (!startupDone && statusRead) {
      startupDone = true;
      const last = lastTry();
      const again = !last.at || (Date.now() - last.at > DAY && last.expiresAt !== st.expiresAt);
      if (again && statusRead - bootAt < 60e3 && !proc && st.expiresAt && st.expiresAt > Date.now() && st.expiresAt - Date.now() < warnDays() * DAY) {
        try { fs.writeFileSync(lastFile, JSON.stringify({ at: Date.now(), expiresAt: st.expiresAt })); } catch { }
        ctx.log?.('connexion à Claude bientôt terminée : nouvelle connexion lancée au démarrage');
        return renew();
      }
    }
    if (proc || !st.expiresAt || st.expiresAt > Date.now() || Date.now() - autoAt < 2 * 3600e3) return;
    autoAt = Date.now();
    ctx.log?.('connexion à Claude expirée : renouvellement lancé automatiquement');
    renew();
  }
  const warnDays = () => Math.max(1, Number(ctx.getSettings?.().authWarnDays) || 5);
  const view = () => {
    const left = st.expiresAt ? st.expiresAt - Date.now() : null;
    return {
      expiresAt: st.expiresAt, source: st.source, msLeft: left,
      warn: left !== null && left < warnDays() * DAY, expired: left !== null && left <= 0,
      renewing: st.renewing, url: st.url, prompt: st.prompt, error: st.error, renewedAt: st.renewedAt,
      enabled: ctx.getSettings?.().authReminder !== false,
    };
  };
  ctx.authStatus = () => { refresh(); return view(); };

  // ---------------------------------------------------------------- renouvellement
  let proc = null;
  function renew() {
    if (proc) return;
    const env = { ...process.env };
    for (const k of Object.keys(env)) if (/^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_PID$|ELECTRON_RUN_AS_NODE$)/.test(k)) delete env[k];
    require('./config').ptyColors(env);
    const args = [...ctx.splitArgs(process.env.CSM_CLAUDE_ARGS || ''), 'auth', 'login'];
    let out = '';
    Object.assign(st, { renewing: true, url: '', prompt: false, error: '' });
    try {
      proc = pty.spawn(ctx.CLAUDE, args, { name: 'xterm-256color', cols: 4000, rows: 30, cwd: os.homedir(), env });
    } catch (e) {
      Object.assign(st, { renewing: false, error: 'lancement impossible : ' + e.message });
      broadcast({ t: 'auth', status: view() });
      return;
    }
    const p = proc;
    const timer = setTimeout(() => { try { p.kill(); } catch { } }, 15 * 60e3); // abandon après 15 min
    p.onData(d => {
      out = (out + d).slice(-20000);
      const plain = strip(out);
      const osc = out.match(OSC8_RE);
      const url = osc ? osc[1] : (plain.match(/https:\/\/\S*oauth\S*/) || [])[0];
      const prompt = /paste code/i.test(plain);
      if ((url && url !== st.url) || prompt !== st.prompt) { st.url = url || st.url; st.prompt = prompt; broadcast({ t: 'auth', status: view() }); }
    });
    p.onExit(({ exitCode }) => {
      clearTimeout(timer);
      proc = null;
      readStatus().then(refresh).catch(() => { });
      refresh();
      const ok = exitCode === 0 && !/error|failed|invalid/i.test(strip(out).slice(-400));
      Object.assign(st, { renewing: false, url: '', prompt: false, error: ok ? '' : (strip(out).trim().split('\n').pop() || `code ${exitCode}`).slice(0, 200) });
      if (ok) st.renewedAt = Date.now();
      if (ok && st.source !== 'file') { st.expiresAt = 0; st.source = ''; } // macOS : plus d'avertissement à suivre
      broadcast({ t: 'auth', status: view(), done: ok });
    });
    broadcast({ t: 'auth', status: view() });
  }

  route('GET', /^\/api\/auth$/, async ({ res }) => { refresh(); json(res, 200, view()); });
  route('POST', /^\/api\/auth\/renew$/, async ({ res }) => { renew(); json(res, 200, view()); });
  route('POST', /^\/api\/auth\/code$/, async ({ req, res }) => {
    const code = String((await readBody(req)).code || '').trim();
    if (!proc) return json(res, 409, { error: 'aucune connexion en cours' });
    if (!/^[\w#.~-]{4,400}$/.test(code)) return json(res, 400, { error: 'code invalide' });
    proc.write(code + '\r');
    json(res, 200, view());
  });
  route('POST', /^\/api\/auth\/cancel$/, async ({ res }) => {
    if (proc) { try { proc.kill(); } catch { } }
    json(res, 200, view());
  });

  setTimeout(() => { readStatus().then(refresh).catch(() => { }); }, Number(process.env.CSM_AUTH_STATUS_DELAY) || 3000);
  setInterval(() => { readStatus().then(refresh).catch(() => { }); }, 6 * 3600e3).unref?.();
  setInterval(refresh, 10 * 60e3).unref?.();
  // un avertissement vient d'apparaître dans une session : relu vite (sans attendre 10 min)
  setInterval(() => { if (st.source !== 'file') refresh(); }, 60e3).unref?.();
};

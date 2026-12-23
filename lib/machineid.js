'use strict';
// Empreinte matérielle de cette machine, pour un serveur de synchro privé (3.129 ; sync-worker/src/signup.js) : numéro de
// série et UUID du matériel, passés dans un HMAC avec le sel de ce serveur (GET /signup). Seule cette empreinte part : les
// numéros ne sont ni envoyés, ni écrits, ni journalisés (une erreur de lecture ne dit que « illisible »). Serveur ouvert, ou
// d'avant la 3.129 : rien n'est lu ni envoyé.
const crypto = require('crypto');
const fs = require('fs');
const { execFile } = require('child_process');
const { psEnv } = require('./psenv');

const HOUR = 3600e3, SALT = /^[0-9a-f]{64}$/;
// valeurs laissées par des fabricants : les mêmes sur beaucoup de machines, donc inutilisables
const GENERIC = /^(?:o\.?e\.?m\.?|none|null|n\/?a|unknown|invalid|default ?string|system ?(?:serial ?number|product ?name)|serial ?number|to ?be ?filled.*|not ?(?:specified|applicable|available|present).*|chassis ?serial.*|not ?settable|empty|test|standard|system ?(?:serial|manufacturer|version|uuid)|base ?board ?serial.*|type\d*(?:sku|serial|family).*|0?123456789.*|123-?1234-?123)$/i;
const GENERIC_UUID = new Set(['03000200040005000006000700080009', '12345678123456781234567812345678', '12345678123412341234123456789ABC', '00020003000400050006000700080009', '030201000504070608090A0B0C0D0E0F', '000102030405060708090A0B0C0D0E0F']);
function useful(v) {
  const s = String(v || '').trim().replace(/\s+/g, ' ').toUpperCase().slice(0, 200), bare = s.replace(/[^A-Z0-9]/g, '');
  return bare.length < 4 || /^(.)\1*$/.test(bare) || /^(..)\1{3,}$/.test(bare) || GENERIC.test(s) || GENERIC_UUID.has(bare) ? '' : s;
}
const parseMac = out => ['IOPlatformSerialNumber', 'IOPlatformUUID'].map(k => new RegExp(`"${k}" = "([^"]*)"`).exec(out)?.[1] || '');
const parseWin = out => { const l = String(out).split(/\r?\n/); return [l[0] || '', l[1] || ''].map(x => x.trim()); };

const run = (cmd, args) => new Promise((resolve, reject) => {
  execFile(cmd, args, { env: psEnv(), timeout: 30e3, windowsHide: true, encoding: 'utf8', maxBuffer: 4 << 20 }, (e, out) => (e ? reject(new Error('illisible')) : resolve(String(out))));
});
async function hardware() {
  if (process.env.CSM_HARDWARE_FILE) return parseWin(fs.readFileSync(process.env.CSM_HARDWARE_FILE, 'utf8')); // tests
  if (process.platform === 'darwin') return parseMac(await run('/usr/sbin/ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice']));
  if (process.platform === 'win32') return parseWin(await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "$ErrorActionPreference = 'Stop'; [string](Get-CimInstance Win32_BIOS).SerialNumber; [string](Get-CimInstance Win32_ComputerSystemProduct).UUID"]));
  try { return ['', fs.readFileSync('/etc/machine-id', 'utf8').trim()]; } catch { return ['', '']; }
}

module.exports = function ({ read = hardware } = {}) {
  const servers = new Map(); // adresse → { mode, contact, salt, at, next, busy }
  let hw = null, retryAt = 0, reading = null;
  const os = { darwin: 'mac', win32: 'win' }[process.platform] || 'linux';
  const digest = v => crypto.createHash('sha256').update(v).digest('hex');

  // lu une fois par processus ; lecture impossible : nouvel essai une minute plus tard
  function load() {
    if (hw || Date.now() < retryAt) return Promise.resolve();
    reading ||= Promise.resolve().then(read).then(v => { hw = v.map(useful); }, () => { retryAt = Date.now() + 60e3; }).finally(() => { reading = null; });
    return reading;
  }
  async function ask(url, s) {
    try {
      const r = await fetch(url + '/signup', { signal: AbortSignal.timeout(10000), redirect: 'manual' });
      const j = r.status === 200 ? await r.json().catch(() => null) : null;
      if (!j && r.status !== 404 && r.status !== 401 && r.status !== 405) throw new Error('réponse inattendue');
      Object.assign(s, { mode: ['invite', 'closed'].includes(j?.mode) ? j.mode : 'open', contact: String(j?.contact || '').slice(0, 200), salt: SALT.test(j?.salt || '') ? j.salt : '', known: true, next: Date.now() + HOUR });
    } catch { s.next = Date.now() + 60e3; }
    if (s.salt) await load();
    s.tried = true;
  }
  // fresh : relu maintenant (création d'un code) ; sinon au plus une fois par heure, sans faire attendre une requête
  async function prepare(url, { fresh = false } = {}) {
    let s = servers.get(url); if (!s) servers.set(url, s = { mode: 'open', contact: '', salt: '', next: 0 });
    if (fresh || Date.now() >= s.next) {
      s.busy ||= ask(url, s).finally(() => { s.busy = null; });
      if (fresh || !s.known) await s.busy;
    } else if (s.busy && !s.known) await s.busy;
    if (s.salt && !hw) await load();
  }
  const fp = url => { const s = servers.get(url)?.salt; if (!s || !hw) return ''; return hw.some(Boolean) ? crypto.createHmac('sha256', s).update('csm-machine-v1\n' + hw.join('\n')).digest('hex') : '-'; };
  return {
    prepare, ready: url => !!servers.get(url)?.tried,
    headers: url => { const v = fp(url); return v ? { 'x-csm-fp': v, 'x-csm-os': os } : {}; },
    // « Identifiant de cette machine », à donner au propriétaire du serveur : même calcul que le serveur ; ne permet pas de se
    // faire passer pour elle
    id: url => { const v = fp(url); return SALT.test(v) ? digest('csm-fp|' + v).slice(0, 16).toUpperCase().match(/.{4}/g).join('-') : ''; },
    unreadable: url => !!servers.get(url)?.salt && !hw,
    async info(url) { await prepare(url); const s = servers.get(url); return { mode: s.mode, contact: s.contact, known: s.known === true }; },
    // matériel jugé différent par le serveur : tout est relu
    forget() { hw = null; retryAt = 0; for (const s of servers.values()) s.next = 0; },
  };
};
Object.assign(module.exports, { useful, parseMac, parseWin });

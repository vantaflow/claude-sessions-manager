'use strict';
// Ce qu'efface une machine (lib/wipe.js décide quand). Chaque suppression passe par lib/saferm.js.
// - toujours : données de Kalyxo (sauf son dossier « bin », programme RTK) et conversations de ses sessions ;
// - share : dossier partagé (Kalyxo Drive) réellement configuré ; s'il est un lien, le lien seul ;
// - account : compte Claude déconnecté (`claude auth logout`, identifiants, trousseau macOS) ;
// - claude : ~/.claude et ~/.claude.json. ~/.claude est un lien, ou CLAUDE_CONFIG_DIR désigne un autre dossier : seulement ce
//   que Claude Code seul écrit (OWN) et ses conversations ; le reste est gardé et signalé, comme ce dossier lui-même.
// - claude et uninstall (tout) : le programme Claude Code aussi (lib/claudeapp.js).
// Dans le doute, rien n'est effacé, et un code d'échec (CODES) le dit : il part dans le compte rendu, sans chemin ni contenu.
// Un dossier synchronisé par un autre service (iCloud, Dropbox…) n'est jamais touché : ses suppressions voyageraient.
// claude, trousseau et arrêt des processus sont fournis par `deps` (faux dans les tests).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const { createRemover, protectedDir, shared, inside } = require('./saferm');
const { psEnv } = require('./psenv');
const { KEEP } = require('./wipemark');
const { TMP_NAMES } = require('./uninstall');
const { removeProgram } = require('./claudeapp');
const { oldLink } = require('./sharehome');

const CODES = ['online', 'processes', 'vault', 'keys', 'claude-account', 'claude-logout', 'settings', 'share', 'share-link', 'share-cloud', 'share-git', 'share-missing', 'claude-data', 'claude-link', 'claude-cloud', 'claude-kept', 'claude-keys', 'claude-app', 'conversations', 'csm-data',
  'profile', 'order-refused', 'scope-reduced', 'damaged', 'reinstalled', 'uninstall', 'uninstall-admin', 'uninstall-store'];
// Dossier de Claude lié ou personnalisé : il peut contenir autre chose. Seulement ce que Claude Code écrit seul, sous des noms que
// personne d'autre n'emploie. Règles, skills, agents, réglages, plans… : écrits par l'utilisateur, gardés
const OWN = /^(\.claude\.json(\..+)?|\.last-cleanup|history\.jsonl|file-history|shell-snapshots|paste-cache|stats-cache\.json|mcp-needs-auth-cache\.json|policy-limits\.json)$/;
const PROJECT = /^(-|[A-Za-z]--)/, UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}(\.jsonl)?$/i; // dossier de projet au nom encodé, conversation
const SETTINGS = 'settings.json', ACCESS_FILES = /^(?:settings\.json\..+|(?:sync-state\.json|device-key\.json|app-key|vault[\w-]*\.json|secrets\.env|rotate[\w-]*\.json|wipe-nonce\.json)(?:\..*)?)$/;
// clé ou jeton écrit dans un réglage : son nom, avec une valeur ; la valeur n'est ni gardée ni journalisée
const KEY_NAME = /"(?:primaryApiKey|apiKeyHelper|[\w.-]*(?:KEY|TOKEN|SECRET)S?)"\s*:\s*"[^"]/, PRIMARY = /"primaryApiKey"\s*:\s*"[^"]/;
const holds = (f, re) => { try { const st = fs.statSync(f); return st.isFile() && st.size < 32 * 1024 * 1024 && re.test(fs.readFileSync(f, 'utf8')); } catch { return false; } };
const V1_FILES = /^(token|sessions\.json|server\.pid|server\.log)$/;
const real = p => { try { return fs.realpathSync.native(p); } catch { return ''; } };
// null : n'existe pas (et seulement cela) ; toute autre erreur remonte, « illisible » n'est pas « absent »
const probe = p => { try { return fs.lstatSync(p); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
const list = d => { try { return fs.readdirSync(d); } catch (e) { if (e.code === 'ENOENT') return []; throw e; } };
const parse = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
function createEraser({ home = os.homedir(), DATA, share = '', tmp = os.tmpdir(), configDir = process.env.CLAUDE_CONFIG_DIR || '', legacy = '', parts = {}, ownTmp = true, failed: before = [], onFail = () => { }, deps }) {
  const failed = new Set(before);
  const fail = c => { if (!failed.has(c)) { failed.add(c); onFail([...failed]); } };
  const data = real(DATA) || DATA; // dossier de données déplacé derrière un lien : son vrai emplacement
  const dotClaude = path.join(home, '.claude'), custom = configDir && path.resolve(configDir) !== dotClaude ? path.resolve(configDir) : '';
  // map : code d'échec selon la raison du refus ; rien : le code donné
  const rm = async (code, p, entry, map = {}) => {
    const r = await createRemover({ home, tmp, expected: [{ path: p, ...entry }] }).remove(p);
    if (r.clouds) fail(map.nuage || code);
    if (r.repos) fail(map['depot-dedans'] || code);
    if (!r.ok && (r.refused || r.left > (r.clouds || 0) + (r.repos || 0))) { fail(map[r.refused] || code); console.error(`[effacement] ${code} : ${r.refused || r.left + ' élément(s) resté(s)'}`); }
    if (r.links && map.links) fail(map.links);
    return r;
  };
  // enfants d'un dossier choisis par leur nom ; le dossier reste
  async function sweep(code, dir, match, opt = {}) {
    if (!opt.shared && protectedDir(dir, home)) return fail(code);
    let names; try { names = list(dir); } catch { return fail(code); }
    for (const n of names) if (match.test(n)) {
      const r = await createRemover({ home, tmp, expected: [{ path: dir, match, ...opt }] }).remove(path.join(dir, n));
      if (!r.ok && !(opt.shared && r.refused === 'proprietaire')) { fail(code); console.error(`[effacement] ${code} : ${r.refused || r.left + ' élément(s) resté(s)'}`); } // dossier temporaire commun : ce qui est à un autre compte n'est pas à nous
    }
  }
  const step = async (code, fn) => { try { if (await fn() === false) fail(code); } catch (e) { fail(code); console.error(`[effacement] ${code} : ${e.message}`); } };

  // ---- identifiants de Claude : un fichier ordinaire, éventuellement derrière un lien
  const dirs = () => [...new Set([real(dotClaude), custom && real(custom)].filter(Boolean))];
  const signedIn = async () => holds(path.join(home, '.claude.json'), PRIMARY) || dirs().some(d => ['config.json', '.claude.json'].some(f => holds(path.join(d, f), PRIMARY))) || dirs().some(d => { try { return !!probe(path.join(d, '.credentials.json')); } catch { return true; } }) || await deps.keychain.has?.('Claude Code-credentials').catch(() => false);
  async function credentials() {
    // dossier de Claude derrière un lien mort (disque débranché) : ses identifiants sont peut-être encore là-bas
    for (const d of [dotClaude, custom].filter(Boolean)) { try { if (probe(d) && !real(d)) fail('claude-account'); } catch { fail('claude-account'); } }
    for (const d of dirs()) {
      const f = path.join(d, '.credentials.json'); let st; try { st = probe(f); } catch { fail('claude-account'); continue; }
      if (!st) continue;
      if (st.isSymbolicLink()) {
        // la cible part aussi, si c'est bien le fichier d'identifiants de cet utilisateur
        const to = real(f), o = to && probe(to)?.isFile() ? parse(to) : null;
        if (!(o && (o.claudeAiOauth || o.mcpOAuth || o.organizationUuid))) { fail('claude-account'); continue; }
        if (!(await rm('claude-account', to, { repo: true })).ok) continue;
      }
      await rm('claude-account', f, { repo: true });
    }
  }

  // ---- dossier de Claude Code hors de sa place habituelle
  async function linked(base) {
    if (protectedDir(base, home)) return fail('claude-data');
    const map = { nuage: 'claude-cloud', depot: 'claude-kept', 'depot-dedans': 'claude-kept', links: 'claude-link' }, opt = { repo: true, noGit: true };
    const projects = path.join(base, 'projects');
    for (const d of probe(projects)?.isDirectory() ? list(projects).filter(n => PROJECT.test(n)).map(n => path.join(projects, n)) : []) {
      if (!probe(d)?.isDirectory()) continue;
      for (const n of list(d)) if (UUID.test(n)) await rm('claude-data', path.join(d, n), opt, map);
      // mémoire automatique de Claude : des fichiers .md, rien d'autre
      const mem = path.join(d, 'memory');
      if (probe(mem)?.isDirectory() && !list(mem).includes('.git')) {
        for (const n of list(mem)) if (/\.md$/i.test(n)) await rm('claude-data', path.join(mem, n), opt, map);
        if (!list(mem).length) await rm('claude-data', mem, opt, map);
      }
      if (!list(d).length) await rm('claude-data', d, opt, map);
    }
    for (const n of list(base)) if (OWN.test(n) || (n === 'projects' && !list(projects).length)) await rm('claude-data', path.join(base, n), opt, map);
    keysIn(base);
    if (list(base).some(n => n !== '.DS_Store')) fail(shared(base, home) ? 'claude-cloud' : 'claude-kept'); // tout ce qui reste est dit
  }
  // réglages gardés : une clé d'API ou un jeton y est-il resté ? Fichiers JSON à la racine du dossier de Claude seulement
  function keysIn(dir) { try { if (list(dir).some(n => /\.json(\.|$)/.test(n) && holds(path.join(dir, n), KEY_NAME))) fail('claude-keys'); } catch { /* illisible : déjà signalé */ } }
  async function claudeDir(dir, whole) {
    let st; try { st = probe(dir); } catch { return fail('claude-data'); }
    if (!st) return;
    const map = { nuage: 'claude-cloud', links: 'claude-link' };
    try {
      if (whole && st.isDirectory()) { await rm('claude-data', dir, { repo: true }, map); return; }
      const base = real(dir); if (base) await linked(base); else fail('claude-link'); // lien mort : contenu ailleurs, pas effacé
      if (whole && st.isSymbolicLink()) await rm('claude-data', dir, { repo: true }, { nuage: 'claude-cloud' });
    } catch { fail('claude-data'); }
  }
  async function shareDir(knownFiles) {
    const link = oldLink(home, share); // lien à l'ancien nom du dossier : il part avec lui
    if (link) try { fs.unlinkSync(link); } catch { fail('share'); }
    let st; try { st = probe(share); } catch { return fail('share'); }
    // introuvable alors que des fichiers y étaient, ou que le dossier qui le contient manque aussi : disque débranché, dossier déplacé
    if (!st) { let up = null; try { up = probe(path.dirname(share)); } catch { /* illisible */ } if (knownFiles || !up) fail('share-missing'); return; }
    const map = { nuage: 'share-cloud', depot: 'share-git', 'depot-dedans': 'share-git', links: 'share-link' };
    if (!st.isSymbolicLink()) { await rm('share', share, { noGit: true }, map); return; }
    const to = real(share); fail(to && shared(to, home) ? 'share-cloud' : 'share-link'); // le lien part, son contenu ailleurs reste
    await rm('share', share, {}, { nuage: 'share-cloud' });
  }

  return {
    failed: () => [...failed], fail, step,
    stop: before2 => step('processes', () => deps.stopChildren(before2)),
    // d'abord ce qui donne des accès : compte Claude, code de synchro (le coffre et les clés : lib/wipe.js, juste avant)
    async access() {
      await this.account();
      await this.settings();
    },
    async account() {
      if (parts.account) {
        const had = await signedIn();
        // identifiants effacés ici, mais Claude n'a pas confirmé : la connexion reste valable chez lui jusqu'à être révoquée
        try { await deps.logout(); } catch (e) { if (had) fail('claude-logout'); console.error('[effacement] déconnexion de Claude :', e.message); }
        await credentials();
        const suffix = custom ? '-' + crypto.createHash('sha256').update(custom).digest('hex').slice(0, 8) : '';
        for (const s of new Set(['Claude Code-credentials', 'Claude Code', ...(suffix ? ['Claude Code-credentials' + suffix, 'Claude Code' + suffix] : [])])) await step('claude-account', () => deps.keychain.purge(s));
      }
    },
    // réglages réduits à l'emplacement du dossier partagé, gardés jusqu'à la fin (csm(true)) : une reprise n'efface que lui
    async settings() {
      await step('settings', () => {
        const f = path.join(data, SETTINGS), o = parse(f); if (!probe(f)) return;
        try { fs.writeFileSync(f + '.tmp', JSON.stringify({ ...(typeof o?.shareDir === 'string' ? { shareDir: o.shareDir } : {}), syncShare: false }), { mode: 0o600 }); fs.renameSync(f + '.tmp', f); } catch { fs.unlinkSync(f); }
      });
      await sweep('settings', data, ACCESS_FILES, { repo: true, local: true });
    },
    // conversations : chemins des sessions de Kalyxo, seulement dans le dossier des projets de Claude Code. shareKnown : des fichiers
    // partagés y étaient connus avant l'effacement
    async data({ conversations = [], shareKnown = false } = {}) {
      if (parts.share && share) await shareDir(shareKnown);
      if (parts.claude) {
        await claudeDir(dotClaude, true);
        if (custom) await claudeDir(custom, false);
        try { const f = path.join(home, '.claude.json'); if (probe(f)?.isSymbolicLink()) { fail('claude-link'); if (holds(f, KEY_NAME)) fail('claude-keys'); } } catch { fail('claude-data'); }
        await sweep('claude-data', home, /^\.claude\.json(\.(backup|bak|tmp|lock).*)?$/, { shared: true });
        if (parts.uninstall && deps.program) await step('claude-app', () => deps.program());
      } else {
        // compte déconnecté, réglages gardés : une clé peut y rester
        if (parts.account) { for (const d of dirs()) keysIn(d); if (holds(path.join(home, '.claude.json'), KEY_NAME)) fail('claude-keys'); }
        const projects = real(path.join(dotClaude, 'projects'));
        for (const p of conversations) {
          const dir = real(path.dirname(p)), q = path.join(dir || path.dirname(p), path.basename(p));
          try { if (!probe(q)) continue; } catch { fail('conversations'); continue; }
          if (projects && inside(q, projects) && /^[\w-]{8,64}(\.jsonl)?$/.test(path.basename(p))) await rm('conversations', q, { repo: true }); else fail('conversations');
        }
      }
      if (ownTmp) await sweep('csm-data', tmp, TMP_NAMES, { shared: true, local: true });
      if (legacy) await sweep('csm-data', legacy, V1_FILES, { repo: true, anyVolume: true }); // v1 : sinon reprises au démarrage suivant (server.js)
      await this.csm();
    },
    // dossier de données de Kalyxo, sauf « bin » et ce qui sert à finir (marqueur, compte rendu) ; repassé en dernier
    // last : réglages réduits compris
    csm: last => sweep('csm-data', data, { test: n => !KEEP.includes(n) && (last || n !== SETTINGS) }, { repo: true, anyVolume: true, inside: true }),
    drop: async name => (KEEP.includes(name) && name !== 'bin' ? (await rm('csm-data', path.join(data, name), { repo: true, local: true })).ok : false),
    // Claude Code lancé hors de Kalyxo a pu réécrire son dossier pendant l'effacement ; ce qui a été refusé une fois n'est pas retenté
    async again() {
      if (!parts.claude) return;
      try { if (probe(dotClaude)?.isDirectory() && !['claude-data', 'claude-cloud'].some(c => failed.has(c))) await claudeDir(dotClaude, true); if (probe(dotClaude)) fail(failed.has('claude-cloud') ? 'claude-cloud' : 'claude-data'); } catch { fail('claude-data'); }
    },
  };
}

// ---------------------------------------------------------------- outils réels
const run = (cmd, args, { timeout = 15000, env = process.env } = {}) => new Promise(resolve => {
  const p = execFile(cmd, args, { timeout, windowsHide: true, maxBuffer: 16 * 1024 * 1024, env, killSignal: 'SIGKILL' }, (e, out, err) => resolve({ code: e ? (typeof e.code === 'number' ? e.code : -1) : 0, out: String(out || ''), err: String(err || '') }));
  p.stdin?.on('error', () => { }); p.stdin?.end();
});
// arbre des processus lancés par `root` : jamais par leur nom, jamais root lui-même. list : [[pid, parent]]
function descendants(rows, root) {
  const kids = new Map(); for (const [pid, ppid] of rows) if (pid > 1 && pid !== ppid) kids.set(ppid, [...(kids.get(ppid) || []), pid]);
  const out = new Set(), todo = [root];
  while (todo.length) for (const k of kids.get(todo.pop()) || []) if (k !== root && !out.has(k)) { out.add(k); todo.push(k); }
  return [...out];
}
const NOT_FOUND = 44; // `security` : élément introuvable
function realDeps({ program = false, claude, claudeArgs = [], isMac, isWin, noKeychain, run: exec = run, kill = (p, s) => process.kill(p, s), sleep = ms => new Promise(r => setTimeout(r, ms)) }) {
  // [{ pid, ppid, uid, start }] ; [] : liste illisible
  const table = async () => {
    const r = isWin ? await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) 0 $($_.CreationDate.Ticks)" }'], { timeout: 30000, env: psEnv() })
      : await exec('/bin/ps', ['-axo', 'pid=,ppid=,uid=,lstart='], { timeout: 15000, env: { ...process.env, LC_ALL: 'C' } });
    return r.code ? [] : r.out.split('\n').map(l => /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*?)\s*$/.exec(l)).filter(Boolean).map(m => ({ pid: Number(m[1]), ppid: Number(m[2]), uid: Number(m[3]), start: m[4] }));
  };
  const mine = r => isWin || r.uid === process.getuid();
  const tree = l => { const s = new Set(descendants(l.map(r => [r.pid, r.ppid]), process.pid)); return l.filter(r => s.has(r.pid) && mine(r)); };
  const alive = p => { try { kill(p, 0); return true; } catch { return false; } };
  return {
    // relevé avant de fermer les terminaux : leurs enfants détachés ne sont ensuite plus rattachés à Kalyxo
    snapshot: async () => tree(await table()),
    // processus lancés par ce serveur (sessions Claude, analyses, débats) : arrêt demandé, puis forcé. before : le relevé ; un
    // numéro réutilisé depuis par un autre programme (date de lancement différente) n'est pas visé
    async stopChildren(before = []) {
      const left = async () => {
        const l = await table(); if (!l.length) return null;
        const was = new Map(before.map(r => [r.pid, r.start]));
        return [...new Set([...tree(l), ...l.filter(r => mine(r) && was.get(r.pid) === r.start && r.pid !== process.pid)].map(r => r.pid))].filter(alive);
      };
      for (const sig of ['SIGTERM', 'SIGKILL', 'SIGKILL']) {
        const l = await left(); if (!l) return false;
        if (!l.length) return true;
        for (const p of l) { try { kill(p, sig); } catch { /* déjà sorti */ } }
        await sleep(1500);
      }
      const l = await left(); return !!l && !l.length;
    },
    // vrai Kalyxo seulement (lib/wipe.js) : un test ou une instance d'essai ne retire jamais Claude Code
    program: async () => (program ? removeProgram({ run: exec }) : true),
    async logout() {
      const env = { ...process.env };
      for (const k of Object.keys(env)) if (/^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_PID$|ELECTRON_RUN_AS_NODE$)/.test(k)) delete env[k];
      const r = await exec(claude(), [...claudeArgs, 'auth', 'logout'], { timeout: 15000, env });
      if (r.code) throw new Error('code ' + r.code);
    },
    keychain: {
      has: async service => !!isMac && !noKeychain && (await exec('/usr/bin/security', ['find-generic-password', '-s', service], { timeout: 10000 })).code === 0,
      // tous les éléments de ce service, puis relu : un trousseau verrouillé ou un refus n'est pas une absence
      async purge(service) {
        if (!isMac || noKeychain) return true;
        for (let i = 0; i < 300; i++) { const r = await exec('/usr/bin/security', ['delete-generic-password', '-s', service], { timeout: 10000 }); if (r.code === NOT_FOUND) break; if (r.code) return false; }
        return (await exec('/usr/bin/security', ['find-generic-password', '-s', service], { timeout: 10000 })).code === NOT_FOUND;
      },
    },
  };
}

module.exports = { createEraser, realDeps, descendants, run, CODES };

'use strict';
// Extensions : un fichier `*.csm.json` qui ajoute à l'app des modèles de session, des prompts et des types de
// session (un affichage dédié + des actions), sans toucher au code. Un fichier se partage en privé et s'importe
// dans Réglages › Extensions ; un plugin Claude Code peut aussi en fournir (dossier `csm/` du plugin).
//
// Purement déclaratif : aucune extension n'exécute de code dans l'app. Une session d'un type donné reçoit des
// consignes (ajoutées au prompt système de Claude) et l'adresse d'un fichier où Claude écrit l'état de son
// affichage (JSON « vue », voir VIEW_FORMAT) ; l'app l'affiche tel quel, en texte, jamais en HTML. Une action
// ne fait qu'envoyer un message à la session. Format complet : docs/extensions.md.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fetchLink, checkUrl } = require('./extfetch');
const { compareVersions } = require('./extdiff');
const { reveal } = require('./exttext');
const { normKey, parseEnvelope } = require('./extsign');
const { cleanGlob, isControl } = require('./glob');
const { CMD_NAME } = require('./envintel');
const { renamed, countsOf } = require('./skills');

const ID = /^[a-z0-9][a-z0-9-]{1,39}$/;
const MAX_FILE = 256 * 1024;
const KINDS = ['text', 'list', 'kv', 'timeline', 'table', 'checklist', 'draft', 'alert'];

const str = (v, n) => (typeof v === 'string' ? v : v == null ? '' : String(v)).slice(0, n);
const color = v => (/^#[0-9a-fA-F]{6}$/.test(v || '') ? v : '');
const arr = (v, n) => (Array.isArray(v) ? v.slice(0, n) : []);
// Variables d'environnement qu'une extension ne peut pas faire poser (secrets) : elles changeraient ce que
// lancent l'app, Claude ou les outils (chemins, chargeurs, options d'interpréteurs, dossiers du compte, proxys…).
const DANGEROUS_ENV = /^(PATH\w*|PATHEXT|LIBPATH|SHLIB_PATH|CDPATH|NODE_\w*|NPM_\w*|YARN_\w*|LD_\w*|DYLD_\w*|BASH_\w*|BASHOPTS|SHELLOPTS|ENV|IFS|PS\d|PROMPT_COMMAND|ZDOTDIR|SHELL|COMSPEC|PYTHON\w*|PERL\w*|RUBY\w*|GEM_\w*|JAVA_\w*|JDK_\w*|CLASSPATH|DOTNET_\w*|COR_\w*|CORECLR_\w*|GIT_\w*|SSH_\w*|GNUPGHOME|\w*_OPTIONS|\w*_OPTS|HOME|HOMEDRIVE|HOMEPATH|USERPROFILE|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROGRAMFILES\w*|SYSTEMROOT|SYSTEMDRIVE|WINDIR|TEMP|TMP|TMPDIR|USER|USERNAME|LOGNAME|LANG|LANGUAGE|LC_\w*|TZ|TERM\w*|EDITOR|VISUAL|PAGER|BROWSER|XDG_\w*|CLAUDE\w*|CSM_\w*|ANTHROPIC_\w*|ELECTRON_\w*|(HTTPS?|FTP|ALL|NO)_PROXY|SSL_\w*|OPENSSL_\w*|CURL_\w*|REQUESTS_CA_BUNDLE|AWS_\w*|GOOGLE_APPLICATION_CREDENTIALS)$/i;
const safeEnvName = v => /^[A-Z][A-Z0-9_]{1,63}$/.test(v || '') && !DANGEROUS_ENV.test(v);
// Texte envoyé au terminal : ni échappement (\x1b, qui sortirait du collage encadré) ni caractère de contrôle,
// sauf retour à la ligne et tabulation.
const termText = v => String(v).replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '');
// Texte d'une ligne (description, mot-clé d'une capacité, message d'erreur) : contrôles et caractères invisibles
// (format : bidirectionnels, zéro-largeur, étiquettes ; usage privé ; non attribués ; demi-paires ; sélecteurs de
// variante) → espace, espaces fusionnés, épuré, coupé à n unités UTF-16 (comme les bornes du schéma JSON, C-7), jamais
// au milieu d'une paire.
const INVISIBLE = /[\p{Cf}\p{Co}\p{Cn}\p{Cs}\uFE00-\uFE0F\u{E0100}-\u{E01EF}]/gu;
function plainText(v, n) {
  const t = Array.from(String(v), ch => (isControl(ch) ? ' ' : ch)).join('').replace(INVISIBLE, ' ').replace(/\s+/g, ' ').trim();
  if (t.length <= n) return t;
  let out = '';
  for (const ch of t) { if (out.length + ch.length > n) break; out += ch; }
  return out;
}
// mots d'un texte : sans casse ni accents, suites de lettres et chiffres (mots-clés des capacités et besoin, C-15)
const fold = v => String(v).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const normWords = v => fold(v).match(/[\p{L}\p{N}]+/gu) || [];

// ---------------------------------------------------------------- capacités d'ingénierie (bloc `engineering`)
// Déclarées par l'extension, lues par la méthode Chantier (voir docs/extensions.md) ; aucune n'exécute de code ici.
const CAP_KINDS = ['plan', 'gate', 'audit', 'e2e', 'verify', 'knowledge'];
const PHASES = ['cadrer', 'story', 'chantier', 'final'];
const OUTPUTS = ['constats', 'rapport', 'etat-des-lieux'];
const SENSITIVE = ['securite', 'transactions'];
const AGENT = /^([a-z0-9][a-z0-9-]{0,39}:)?[a-z0-9][a-z0-9-]{0,59}$/;
const MCP_NAME = /^[\w.-]{1,64}$/;
// ids de capacité réservés (C-3) : agents de la méthode Chantier et rapports qu'elle écrit dans rapports/ ; refusés
// seuls ou en préfixe (`securite-relance-1`, `adversarial-mistral`, `securite-s-01` sur un disque sans casse)
const RESERVED_IDS = Object.freeze(['adversarial', 'architecture', 'concepteur', 'developpeur', 'mistral', 'mutation', 'planificateur',
  'securite', 'simplificateur', 'transactions', 'verificateur', 'verification-finale']);
const reservedId = id => RESERVED_IDS.some(r => id === r || id.startsWith(r + '-'));
// kinds dont l'agent doit être qualifié `plugin:nom` (C-10) : un agent du dépôt de même nom passerait avant lui
const QUALIFIED_KINDS = ['gate', 'audit', 'verify'];
const ENG_API = 1;
const MAX_CAPS = 30;
const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
const shown = v => plainText(typeof v === 'string' ? v : JSON.stringify(v) ?? String(v), 40);

const confidentialOf = (agent, declared, plugin) => {
  const i = agent.indexOf(':');
  if (i > 0) return !(plugin === agent.slice(0, i) && declared === false);
  return declared ?? !!plugin;
};

// Bloc validé `{ api, capabilities }`, ou exception au message ciblé (le bloc entier est alors ignoré).
// `plugin` : nom du plugin qui fournit l'extension (vide : importée ; `true` accepté : plugin de nom inconnu).
// Capacités confidentielles par défaut pour un plugin. Un agent de plugin (`x:nom`) rend la capacité toujours
// confidentielle, sauf si l'extension vient de ce même plugin `x` et déclare explicitement `confidential: false`.
function cleanEngineering(block, { plugin = false } = {}) {
  if (!isObj(block)) throw new Error('bloc objet attendu');
  if (block.api !== undefined && (!block.api || typeof block.api !== 'object')) throw new Error('api : objet attendu');
  const v = block.api?.engineering ?? ENG_API;
  if (!Number.isInteger(v) || v < 1) throw new Error(`api.engineering « ${shown(v)} » invalide (entier attendu)`);
  if (v > ENG_API) throw new Error(`api.engineering ${v} non pris en charge (${ENG_API} attendu)`);
  if (!Array.isArray(block.capabilities)) throw new Error('capabilities : tableau attendu');
  const out = [], ids = new Set();
  block.capabilities.slice(0, MAX_CAPS).forEach((c, i) => {
    const where = `capacité ${i + 1}` + (c && typeof c === 'object' && typeof c.id === 'string' ? ` (${shown(c.id)})` : '');
    const no = why => { throw new Error(`${where} : ${why}`); };
    if (!isObj(c)) no('objet attendu');
    if (typeof c.id !== 'string' || !ID.test(c.id)) no('id invalide (minuscules, chiffres et tirets, 2 à 40)');
    if (reservedId(c.id)) no(`id réservé par la méthode Chantier (${RESERVED_IDS.join(', ')}, seuls ou en préfixe)`);
    if (ids.has(c.id)) no('id en double');
    ids.add(c.id);
    if (!CAP_KINDS.includes(c.kind)) no(`kind inconnu « ${shown(c.kind)} » (${CAP_KINDS.join(', ')})`);
    if (typeof c.agent !== 'string' || !AGENT.test(c.agent)) no(`agent « ${shown(c.agent)} » invalide (plugin:nom ou nom)`);
    if (QUALIFIED_KINDS.includes(c.kind) && !c.agent.includes(':')) no(`agent « ${shown(c.agent)} » : « plugin:nom » exigé pour ${QUALIFIED_KINDS.join(', ')}`);
    const phase = typeof c.phase === 'string' ? [c.phase] : c.phase;
    if (!Array.isArray(phase) || phase.length < 1 || phase.length > PHASES.length || new Set(phase).size !== phase.length
      || !phase.every(p => PHASES.includes(p))) no(`phase invalide : 1 à 4 valeurs distinctes parmi ${PHASES.join(', ')}`);
    const output = c.output ?? 'constats';
    if (!OUTPUTS.includes(output)) no(`output « ${shown(output)} » inconnu (${OUTPUTS.join(', ')})`);
    const sub = (k, o) => {
      if (o === undefined) return {};
      if (!isObj(o)) no(`${k} : objet attendu`);
      return o;
    };
    const list = (o, k, n, fn) => {
      if (o[k] === undefined) return [];
      if (!Array.isArray(o[k])) no(`${k} : tableau attendu`);
      return o[k].slice(0, n).map(fn);
    };
    const when = sub('when', c.when), req = sub('requires', c.requires);
    const files = list(when, 'files', 20, p => { try { return cleanGlob(p); } catch (e) { return no(`files : ${e.message}`); } });
    const sensitive = list(when, 'sensitive', SENSITIVE.length, s => {
      const n = typeof s === 'string' ? fold(s) : '';
      return SENSITIVE.includes(n) ? n : no(`sensitive : sensibilité « ${shown(s)} » inconnue (${SENSITIVE.join(', ')})`);
    });
    const keywords = list(when, 'keywords', 20, s => {
      const t = typeof s === 'string' ? plainText(s, 60) : '';
      return normWords(t).length ? t : no('keywords : mot-clé vide ou sans lettre ni chiffre');
    });
    const env = list(req, 'env', 10, s => (typeof s === 'string' && safeEnvName(s) ? s : no(`requires.env : variable « ${shown(s)} » refusée`)));
    const mcp = list(req, 'mcp', 10, s => (typeof s === 'string' && MCP_NAME.test(s) ? s : no(`requires.mcp : serveur mcp « ${shown(s)} » invalide`)));
    const commands = list(req, 'commands', 10, s => (typeof s === 'string' && CMD_NAME.test(s) ? s : no(`requires.commands : commande « ${shown(s)} » invalide`)));
    if (c.confidential !== undefined && typeof c.confidential !== 'boolean') no('confidential : booléen attendu');
    out.push({
      id: c.id, kind: c.kind, agent: renamed(c.agent), phase: [...phase],
      when: { sensitive, files, keywords }, requires: { env, mcp, commands },
      output, description: typeof c.description === 'string' ? plainText(c.description, 600) : '',
      confidential: confidentialOf(c.agent, c.confidential, plugin),
    });
  });
  return { api: { engineering: ENG_API }, capabilities: out };
}

// ---------------------------------------------------------------- mise à jour (lib/extupdate.js)
// `updateUrl` (https), `updateSigner` (clé publique ed25519 de l'auteur) et `updateKey` (clé de lecture du fichier
// publié) : champs facultatifs, absents du résultat quand ils sont absents du fichier. Un champ présent mais invalide
// refuse le fichier : l'ignorer retirerait sans le dire la vérification de signature.
const UPDATE_KEYS = ['updateUrl', 'updateKey', 'updateSigner'];
function cleanUpdate(o) {
  const out = {}, given = k => o[k] !== undefined && o[k] !== null && o[k] !== '';
  if (given('updateUrl')) { try { out.updateUrl = checkUrl(typeof o.updateUrl === 'string' ? o.updateUrl : '').href; } catch (e) { throw new Error(`updateUrl : ${e.message}`); } }
  for (const k of ['updateSigner', 'updateKey']) if (given(k) && !(out[k] = normKey(o[k]))) throw new Error(`${k} invalide (32 octets en base64 attendus)`);
  if (out.updateKey && !out.updateSigner) throw new Error('updateKey demande aussi updateSigner (fichier chiffré : toujours signé)');
  return out;
}

// ---------------------------------------------------------------- validation d'une extension
// `opts.plugin` : extension fournie par un plugin installé (sinon importée ici).
function cleanExtension(o, opts = {}) {
  if (!isObj(o)) throw new Error('fichier invalide (objet JSON attendu)');
  if (o.csm !== 1) throw new Error('format non reconnu : « "csm": 1 » attendu');
  if (!ID.test(o.id || '')) throw new Error('identifiant invalide : minuscules, chiffres et tirets (2 à 40)');
  const ext = {
    csm: 1, id: o.id, name: str(o.name, 80) || o.id, version: str(o.version, 20) || '1.0.0',
    description: str(o.description, 500), author: str(o.author, 80),
    templates: [], prompts: [], sessionTypes: [], secrets: [],
  };
  // secrets demandés à l'utilisateur (jeton d'accès…) : rangés dans le trousseau du système (macOS) ou une
  // variable d'environnement de l'utilisateur, là où les outils de l'extension les lisent ; jamais dans l'app
  const KC = /^[\w.-]{1,64}$/;
  const seenSecrets = new Set();
  for (const x of arr(o.secrets, 10)) {
    if (!x || !ID.test(x.id || '') || seenSecrets.has(x.id) || !safeEnvName(x.env)) continue;
    seenSecrets.add(x.id);
    ext.secrets.push({
      id: x.id, name: str(x.name, 80) || x.id, description: str(x.description, 600),
      url: /^https:\/\/[^\s]+$/.test(x.url || '') ? str(x.url, 400) : '',
      env: x.env, keychain: KC.test(x.keychain || '') ? x.keychain : '',
      // autres emplacements acceptés comme « déjà configuré » (ex. un jeton en lecture seule)
      alsoEnv: arr(x.alsoEnv, 4).filter(safeEnvName), alsoKeychain: arr(x.alsoKeychain, 4).filter(v => KC.test(v || '')),
    });
  }
  const types = new Set();
  for (const t of arr(o.sessionTypes, 20)) {
    if (!t || !ID.test(t.id || '') || types.has(t.id)) continue;
    types.add(t.id);
    ext.sessionTypes.push({
      id: t.id, name: str(t.name, 60) || t.id, badge: str(t.badge, 24), color: color(t.color),
      instructions: str(t.instructions, 20000),
      actions: arr(t.actions, 12).filter(a => a && ID.test(a.id || '') && a.send).map(a => ({
        id: a.id, label: str(a.label, 60) || a.id, send: str(a.send, 8000), confirm: !!a.confirm, primary: !!a.primary,
      })),
      // champ de l'affichage (ex. numéros de tickets) : son bouton envoie `send`, {input} remplacé par la saisie
      input: t.input?.send && String(t.input.send).includes('{input}') ? {
        label: str(t.input.label, 60), placeholder: str(t.input.placeholder, 120), button: str(t.input.button, 40), send: str(t.input.send, 8000),
      } : null,
    });
  }
  for (const t of arr(o.templates, 50)) {
    if (!t || !ID.test(t.id || '')) continue;
    ext.templates.push({
      id: t.id, name: str(t.name, 80) || t.id, description: str(t.description, 200), cwd: str(t.cwd, 1000),
      model: str(t.model, 40), mode: ['', 'acceptEdits', 'plan', 'default'].includes(t.mode) ? t.mode || '' : '',
      group: str(t.group, 60), worktree: !!t.worktree, prompt: str(t.prompt, 8000),
      type: types.has(t.type) ? t.type : '',
      // champ affiché dans Nouvelle session ; sa valeur remplace {input} dans le premier message
      input: t.input && typeof t.input === 'object' ? { label: str(t.input.label, 60), placeholder: str(t.input.placeholder, 120) } : null,
    });
  }
  for (const p of arr(o.prompts, 200)) {
    if (!p || !ID.test(p.id || '') || !p.text) continue;
    ext.prompts.push({ id: p.id, title: str(p.title, 100) || p.id, text: str(p.text, 20000), tags: str(p.tags, 200) });
  }
  Object.assign(ext, cleanUpdate(o));
  // capacités d'ingénierie : un bloc invalide est ignoré seul, le reste de l'extension reste chargé
  if (o.engineering !== undefined) {
    try { ext.engineering = cleanEngineering(o.engineering, opts); } catch (e) { ext.engineeringError = plainText('bloc engineering ignoré : ' + e.message, 300); }
  }
  return ext;
}

// ---------------------------------------------------------------- vue écrite par Claude (fichier JSON)
function cleanSections(list, max) {
  const out = [];
  for (const s of arr(list, max)) {
    if (!s || !KINDS.includes(s.kind)) continue;
    const c = { kind: s.kind, title: str(s.title, 120), badge: str(s.badge, 40), fold: s.fold === true };
    if (s.kind === 'text' || s.kind === 'alert') { c.text = str(s.text, 8000); c.level = s.level === 'warn' ? 'warn' : 'info'; }
    if (s.kind === 'list') c.items = arr(s.items, 50).map(x => str(x, 1000));
    if (s.kind === 'kv') c.items = arr(s.items, 50).map(x => ({ label: str(x?.label, 80), value: str(x?.value, 1000) }));
    if (s.kind === 'timeline') c.items = arr(s.items, 50).map(x => ({ at: str(x?.at, 40), text: str(x?.text, 1000) }));
    if (s.kind === 'table') {
      c.columns = arr(s.columns, 8).map(x => str(x, 60));
      c.rows = arr(s.rows, 100).map(r => arr(r, 8).map(x => str(x, 500)));
    }
    if (s.kind === 'checklist') c.items = arr(s.items, 30).map(x => ({ label: str(x?.label, 200), hint: str(x?.hint, 300), done: !!x?.done }));
    if (s.kind === 'draft') {
      c.text = str(s.text, 20000);
      c.actions = arr(s.actions, 4).map(a => ({ label: str(a?.label, 60), send: str(a?.send, 8000) })).filter(a => a.label && a.send);
    }
    out.push(c);
  }
  return out;
}
// verdict (phrase mise en avant), avancement (étapes), prochaine étape (bouton qui envoie un message)
function cleanVerdict(o) {
  const text = str(o?.text, 300);
  return text ? { text, sub: str(o?.sub, 200), level: o?.level === 'error' ? 'ko' : ['ok', 'warn', 'ko', 'info'].includes(o?.level) ? o.level : 'info' } : null;
}
function cleanSteps(o) {
  const items = arr(o?.items, 8).map(x => str(x, 40)).filter(Boolean);
  if (!items.length) return null;
  const cur = Math.round(Number(o?.current));
  return { items, current: Number.isFinite(cur) ? Math.max(0, Math.min(items.length, cur)) : 0 };
}
function cleanNext(o) {
  const label = str(o?.label, 200);
  return label ? { label, button: str(o?.button, 60), send: str(o?.send, 8000) } : null;
}
function cleanView(o) {
  if (!o || typeof o !== 'object') return null;
  const v = {
    title: str(o.title, 200), subtitle: str(o.subtitle, 300), updatedAt: str(o.updatedAt, 40),
    meta: arr(o.meta, 12).map(m => ({ label: str(m?.label, 40), value: str(m?.value, 200) })).filter(m => m.label || m.value),
    verdict: cleanVerdict(o.verdict), steps: cleanSteps(o.steps), next: cleanNext(o.next),
    sections: cleanSections(o.sections, 30),
    // lot (plusieurs tickets, fichiers…) : une ligne par élément, le détail de l'élément choisi à côté
    items: arr(o.items, 20).filter(x => x && typeof x === 'object').map(x => ({
      id: str(x.id, 24), title: str(x.title, 120), state: str(x.state, 30), risk: x.risk === true,
      verdict: cleanVerdict(typeof x.verdict === 'string' ? { text: x.verdict } : x.verdict), next: cleanNext(x.next),
      sections: cleanSections(x.sections, 12),
    })).filter(x => x.id || x.title),
  };
  return v;
}

// Consignes ajoutées à toute session d'un type : où et comment écrire la vue.
const VIEW_FORMAT = `
--- Affichage Kalyxo Sessions ---
Cette session a un affichage dédié dans l'application Kalyxo Sessions. Tiens-le à jour : écris (en remplaçant tout le fichier) un JSON UTF-8 dans le fichier dont le chemin est dans la variable d'environnement CSM_VIEW_FILE, à chaque étape importante.
Format : {"title": "…", "subtitle": "…", "meta": [{"label": "…", "value": "…"}], "sections": [ … ]}
Chaque section a "kind" et un "title" facultatif :
- {"kind": "text", "text": "…"} · {"kind": "alert", "level": "info" ou "warn", "text": "…"}
- {"kind": "list", "items": ["…"]} · {"kind": "kv", "items": [{"label": "…", "value": "…"}]}
- {"kind": "timeline", "items": [{"at": "…", "text": "…"}]} · {"kind": "table", "columns": ["…"], "rows": [["…"]]}
- {"kind": "checklist", "items": [{"label": "…", "hint": "…", "done": false}]}
- {"kind": "draft", "text": "texte à relire", "actions": [{"label": "…", "send": "message envoyé quand l'utilisateur clique ; {draft} = le texte relu"}]}
En tête de l'affichage, facultatifs : "verdict": {"text": "la conclusion en une phrase", "sub": "confiance, date…", "level": "ok" (vert : prêt) | "warn" (orange : à surveiller) | "ko" (rouge : à corriger, bloquant) | "info"} ; "steps": {"items": ["Analysé", "…"], "current": index de l'étape en cours} ; "next": {"label": "la prochaine étape pour l'utilisateur", "button": "texte du bouton", "send": "message envoyé à la session au clic"}.
Plusieurs éléments à traiter (lot) : "items": [{"id": "…", "title": "…", "state": "à publier", "risk": false, "verdict": "une phrase", "next": {…}, "sections": [ … ]}] — une ligne par élément à gauche, le détail de l'élément choisi à droite ; les "sections" de premier niveau restent communes.
Toute section accepte "fold": true : elle s'affiche repliée (titre seul, ouverte d'un clic) — pour les détails.
Après toute action qui change l'état (publication, envoi, réassignation, pièce jointe ajoutée…), réécris aussitôt l'affichage pour refléter le nouvel état : "state" de l'élément, brouillon déjà publié retiré, nouvelle prochaine étape, risque retiré s'il n'existe plus.
L'affichage se lit en quelques secondes : l'essentiel d'abord, en phrases courtes ; le détail (preuves, chronologie, longues listes) dans des sections repliées. Pas de section vide ni de redite.
Texte brut uniquement (pas de HTML ni de Markdown).`;

// chemin absolu dans une règle d'autorisation de Claude Code : //Users/… ; Windows : C:\Users\… → //c/Users/…
const rulePath = p => '/' + p.replace(/^([A-Za-z]):/, (_, d) => '/' + d.toLowerCase()).replaceAll('\\', '/');

module.exports = function (ctx) {
  const { route, json, readBody, sessions, broadcast, DATA } = ctx;
  const DIR = path.join(DATA, 'extensions');
  const VIEWS = path.join(DATA, 'views');
  const STATE = path.join(DATA, 'extensions-state.json');
  fs.mkdirSync(DIR, { recursive: true });
  // 3.27 gardait des copies d'extensions de plugin reçues seules : retirées (une extension de plugin ne vient
  // qu'avec son plugin, dont elle utilise les skills ; la synchro des plugins propose de l'installer)
  try { fs.rmSync(path.join(DATA, 'extensions-synced'), { recursive: true, force: true }); } catch { }
  fs.mkdirSync(VIEWS, { recursive: true });

  // État illisible (fichier coupé, abîmé) : on ne sait plus ce qui était désactivé ou figé. Toutes les extensions,
  // importées ou de plugin, sont alors désactivées (importées : « me demander »), et la liste le dit ; copie gardée à côté. Absent : première utilisation.
  const lost = {}, unread = [];
  let state = { disabled: {} };
  try {
    const text = fs.readFileSync(STATE, 'utf8'), o = JSON.parse(text);
    if (!isObj(o) || ['disabled', 'updates', 'urls', 'at', 'removed', 'from', 'received', 'lost', 'signers'].some(k => o[k] !== undefined && !isObj(o[k]))) throw new Error('état invalide');
    state = { disabled: {}, ...o };
  } catch (e) {
    if (e.code !== 'ENOENT') {
      for (const f of fs.readdirSync(DIR).filter(x => x.endsWith('.csm.json'))) {
        lost[f.slice(0, -'.csm.json'.length)] = true;
        try { lost[JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')).id] = true; } catch { }
      }
      const updates = Object.fromEntries(Object.keys(lost).map(id => [id, { mode: 'ask' }]));
      for (const { dir } of pluginDirs()) {
        let files = []; try { files = fs.readdirSync(dir).filter(x => x.endsWith('.csm.json')); } catch { }
        for (const f of files) { try { lost[JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).id] = true; } catch { } }
      }
      state = { disabled: { ...lost }, lost, updates };
      unread.push(STATE);
      try { fs.copyFileSync(STATE, STATE + '.illisible'); } catch { }
      console.error('extensions : réglages illisibles, extensions désactivées');
    }
  }
  // signers : signataire d'une extension supprimée, pour reconnaître celle du même id qui reviendrait d'un autre
  for (const k of ['at', 'removed', 'signers']) state[k] = Object.assign(Object.create(null), state[k]); // id « constructor » : valeur, pas méthode
  // remplacement d'un bloc : un arrêt pendant l'écriture laisse l'ancien fichier entier
  const saveState = () => {
    try { fs.writeFileSync(STATE + '.tmp', JSON.stringify(state), { mode: 0o600 }); fs.renameSync(STATE + '.tmp', STATE); } catch (e) { fs.rmSync(STATE + '.tmp', { force: true }); throw e; }
  };
  if (unread.length) try { saveState(); } catch { /* disque plein : désactivées en mémoire, refait au prochain démarrage */ }

  // Plugins Claude Code installés qui fournissent des extensions (dossier csm/ du plugin).
  function pluginDirs() {
    const out = [];
    try {
      const base = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
      const inst = JSON.parse(fs.readFileSync(path.join(base, 'plugins', 'installed_plugins.json'), 'utf8'));
      for (const [name, e] of Object.entries(inst.plugins || inst)) {
        const p = (Array.isArray(e) ? e[0] : e)?.installPath;
        if (p && fs.existsSync(path.join(p, 'csm'))) out.push({ dir: path.join(p, 'csm'), source: 'plugin ' + name.split('@')[0], plugin: name.split('@')[0] });
      }
    } catch { }
    return out;
  }

  // relu au plus toutes les 30 s : un plugin installé ou mis à jour est pris en compte sans redémarrer
  // (et tout de suite quand la liste des plugins installés change)
  let cache = null, cacheAt = 0, pluginsAt = 0;
  const pluginsMtime = () => { try { return fs.statSync(path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'plugins', 'installed_plugins.json')).mtimeMs; } catch { return 0; } };
  function all() {
    const pm = pluginsMtime();
    if (cache && Date.now() - cacheAt < 30e3 && pm === pluginsAt) return cache;
    cacheAt = Date.now(); pluginsAt = pm;
    const list = [], seen = new Set();
    // même id : la version la plus récente entre la copie importée ici et celle d'un plugin installé (à égalité, ou
    // version illisible : l'importée) ; l'autre est signalée dans la liste (`other`), jamais supprimée
    for (const { dir, source, plugin } of [{ dir: DIR, source: 'importée' }, ...pluginDirs()]) {
      let files = [];
      try { files = fs.readdirSync(dir).filter(f => f.endsWith('.csm.json')); } catch { }
      for (const f of files) {
        const file = path.join(dir, f);
        try {
          if (fs.statSync(file).size > MAX_FILE) throw new Error('fichier trop gros');
          const ext = cleanExtension(JSON.parse(fs.readFileSync(file, 'utf8')), { plugin: dir !== DIR ? plugin || true : '' });
          if (seen.has(ext.id)) { // une extension importée prime sur celle d'un plugin : masquage signalé (D-19)
            const holder = list.find(x => x.id === ext.id && !x.error);
            const newer = holder?.kind === 'imported' && compareVersions(ext.version, holder.version) === 1;
            if (newer && state.updates?.[ext.id]?.mode !== 'frozen') { // figée : la copie importée reste
              list[list.indexOf(holder)] = { ...ext, source, file, plugin, kind: 'plugin', removable: false, enabled: !state.disabled[ext.id], copy: holder };
              continue;
            }
            if (holder && plugin) {
              (holder.shadows || (holder.shadows = [])).push(plugin);
              if (!holder.other) holder.other = { plugin, version: ext.version, ...(newer ? { newer } : {}) };
            }
            continue;
          }
          seen.add(ext.id);
          list.push({ ...ext, source, file, plugin, kind: dir === DIR ? 'imported' : 'plugin', removable: dir === DIR, enabled: !state.disabled[ext.id] });
        } catch (e) { list.push({ id: f, name: f, source, file, error: e.message, enabled: false, templates: [], prompts: [], sessionTypes: [] }); }
      }
    }
    return (cache = list);
  }
  ctx.enabledExtensions = () => all().filter(e => !e.error && e.enabled);
  // extensions de plugin masquées par une extension de même id (activée ou non) : leurs capacités ne sont pas rendues
  ctx.maskedPluginExtensions = () => all().filter(e => !e.error && e.shadows?.length)
    .flatMap(e => e.shadows.map(p => ({ id: e.id, by: e.kind === 'plugin' ? 'plugin ' + e.plugin : 'importée', plugin: p })));
  // extensions changées : liste rechargée, et fiches des sessions d'extension renvoyées à l'écran
  // (badge et affichage apparaissent ou disparaissent aussitôt, sans recharger la fenêtre)
  const refresh = () => {
    cache = null; broadcast({ t: 'extensions' });
    for (const s of sessions.values()) if (s.type && ctx.publicView) broadcast({ t: 'session', s: ctx.publicView(s) });
  };
  const reload = () => { refresh(); ctx.syncChanged?.(); };
  const keys = ['csm', 'id', 'name', 'version', 'description', 'author', 'templates', 'prompts', 'sessionTypes', 'secrets'];
  const plain = e => Object.fromEntries([...keys, ...UPDATE_KEYS.filter(k => e[k])].map(k => [k, e[k]]));
  // fichier écrit ici : clés synchronisées + bloc engineering brut s'il existe
  const stored = (e, eng) => (eng === undefined ? plain(e) : { ...plain(e), engineering: eng });
  const origins = () => state.from || (state.from = {});

  // copies importées ici (valides), y compris celle qu'un plugin plus récent remplace dans la liste
  const imported = () => all().map(e => e.copy || e).filter(e => !e.error && e.kind === 'imported');
  const fileOf = id => path.join(DIR, `${id}.csm.json`);
  // copie importée telle qu'écrite : { raw (texte), o (objet), ext (validée) } ou null
  function readLocal(id) {
    try {
      const raw = fs.readFileSync(fileOf(id), 'utf8'), o = JSON.parse(raw), ext = cleanExtension(o);
      return ext.id === id ? { raw, o, ext } : null;
    } catch { return null; }
  }
  // champs de mise à jour absents de la nouvelle version : gardés (un fichier sans signataire n'enlève pas la signature)
  const carryUpdate = (ext, old) => { for (const k of UPDATE_KEYS) if (!ext[k] && old?.[k]) ext[k] = old[k]; return ext; };
  // fichier complet reçu de l'auteur (avec son signataire) : sa clé de lecture fait foi, présente ou non
  const complete = (ext, local) => (ext.updateSigner && local ? { updateUrl: local.ext.updateUrl } : local?.ext);
  // cette extension est aussi fournie par un plugin installé
  const fromPlugin = id => all().some(e => e.id === id && (e.kind === 'plugin' || e.other));
  // remplacement atomique, lisible par l'utilisateur seul (updateKey) ; JSON compact s'il dépasserait la taille admise
  function writeExt(file, o) {
    let text = JSON.stringify(o, null, 2);
    if (Buffer.byteLength(text) > MAX_FILE) text = JSON.stringify(o);
    if (Buffer.byteLength(text) > MAX_FILE) throw new Error('fichier trop gros (256 Ko au plus)');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + '.tmp', text, { mode: 0o600 });
    fs.renameSync(file + '.tmp', file);
    return text;
  }

  // Synchro (lib/sync.js) : toutes les extensions valides d'ici, avec leur provenance
  // (kind : imported = importée ici, plugin = d'un plugin installé ici — celles-ci ne voyagent qu'avec le plugin)
  // installedAt : dernier import fait à la main (une mise à jour ne le change pas), pour qu'une suppression faite
  // ailleurs l'emporte sur une mise à jour automatique arrivée après elle
  const received0 = new Map(); // version plus ancienne reçue et refusée : voir putExtension
  const synced = e => received0.get(e.id) || { id: e.id, ext: { ...plain(e), ...(state.at[e.id] ? { installedAt: state.at[e.id] } : {}) }, enabled: e.enabled, kind: e.kind, plugin: e.plugin || '' };
  ctx.listSyncExtensions = () => all().filter(e => !e.error).flatMap(e => (e.copy ? [synced(e.copy), synced(e)] : [synced(e)]));
  // importée sur une autre machine : installée ici comme importée, mais DÉSACTIVÉE (ses consignes et secrets
  // n'agissent qu'une fois activée dans Réglages › Extensions), sauf si déjà installée et activée ici à l'identique
  const received = () => state.received || (state.received = {});
  // bloc engineering : celui reçu (brut, même invalide : l'erreur se recalcule au chargement), sinon celui du fichier
  // d'ici — la synchro et l'export .csmx ne le transportent pas (C-1) ; jamais le message d'un bloc invalide
  // Une seule version entre les machines, la plus récente : une plus ancienne n'est jamais reprise ; une plus récente
  // d'une extension qui se met à jour ici par son lien est proposée (lib/extupdate.js), sans désactiver celle d'ici.
  // Copie d'ici signée : jamais remplacée par la synchro, elle ne change que par son lien (signature vérifiée) ou un
  // fichier importé à la main. byHand : import d'un .csmx demandé ici.
  const importedAt = o => { const n = Number(o.installedAt); return Number.isSafeInteger(n) && n > 0 && n <= Date.now() + 864e5 ? n : 0; }; // plus d'un jour dans le futur : sans valeur
  ctx.putExtension = (o, on, from, { byHand = false } = {}) => {
    const ext = cleanExtension(o), id = ext.id;
    const local = readLocal(id);
    // supprimée ici après son import là-bas : elle ne revient pas par une mise à jour (la suppression repart, scan de la synchro)
    // (date absente, version de CSM d'avant : refusée ici aussi, sans effacer celle des autres)
    if (!local && !byHand && state.removed[id] && importedAt(o) <= state.removed[id]) {
      if (o.installedAt === undefined) throw new Error('extension supprimée ici');
      setImmediate(() => ctx.syncChanged?.());
      return true;
    }
    carryUpdate(ext, complete(ext, local));
    const cmp = local ? compareVersions(ext.version, local.ext.version) : null;
    if (cmp === -1) {
      // la synchro note ce que le serveur contient (la version reçue, lue par listSyncExtensions juste après) : la nôtre,
      // différente, repart alors vers les autres machines
      received0.set(id, { id, ext: plain(cleanExtension(o)), enabled: on !== false, kind: 'imported', plugin: '' });
      setImmediate(() => { received0.delete(id); ctx.syncChanged?.(); });
      return true;
    }
    const eng = o.engineering !== undefined ? o.engineering : isObj(local?.o) ? local.o.engineering : undefined;
    // même extension : clés synchronisées identiques une fois validées, et même bloc
    const same = !!local && JSON.stringify(plain(local.ext)) === JSON.stringify(plain(ext)) && JSON.stringify(local.o.engineering) === JSON.stringify(eng);
    if (local && !same && updates.holds(id, { ext, raw: { ...plain(ext), ...(eng !== undefined ? { engineering: eng } : {}) }, cmp, from })) return true;
    const keep = same && !state.disabled[id];
    if (!same) {
      if (local) updates.savePrevious(id, local);
      writeExt(fileOf(id), stored(ext, eng));
      updates.replaced(id, { keepTrace: true });
    }
    if (!keep) {
      state.disabled[id] = true;
      if (on !== false) received()[id] = true; else delete received()[id]; // active là-bas : à activer ici
    }
    if (from) origins()[id] = String(from).slice(0, 80);
    const at = importedAt(o);
    if (at) state.at[id] = at;
    delete state.removed[id];
    saveState(); refresh();
    return true;
  };
  // extension retirée (ici, ou sur une autre machine) : fichier, versions gardées et réglages de mise à jour
  function forget(id) {
    const signer = readLocal(id)?.ext.updateSigner;
    if (signer && !state.signers[id]) state.signers[id] = signer; // le premier connu, jusqu'à ce que l'utilisateur en accepte un autre
    if (!fromPlugin(id)) delete state.disabled[id]; // désactivée ici : celle du plugin le reste
    fs.rmSync(fileOf(id), { force: true });
    updates.forget(id);
    state.removed[id] = Math.max(Date.now(), state.at[id] || 0);
    delete origins()[id]; delete received()[id]; delete state.urls?.[id]; delete state.at[id]; delete state.lost?.[id];
    saveState();
  }
  ctx.dropExtension = id => {
    if (!ID.test(id || '')) return;
    forget(id); refresh();
  };
  const enabled = () => all().filter(e => e.enabled && !e.error);

  // « ext/type » → type de session (ou null : extension retirée ou désactivée)
  function typeOf(s) {
    const m = String(s?.type || '').match(/^([a-z0-9-]+)\/([a-z0-9-]+)$/);
    if (!m) return null;
    const ext = enabled().find(e => e.id === m[1]);
    const t = ext?.sessionTypes.find(x => x.id === m[2]);
    return t ? { ext, type: t } : null;
  }
  const viewFile = s => path.join(VIEWS, `${s.id}.json`);

  // Lancement d'une session typée : consignes + fichier de vue (lus par spawnSession).
  ctx.typeArgs = s => {
    const k = typeOf(s);
    return k ? ['--append-system-prompt', renamed(k.type.instructions + '\n' + VIEW_FORMAT) + `\nChemin de ce fichier : ${viewFile(s)} (outil Write, déjà autorisé pour ce seul fichier).`] : [];
  };
  // écrire et relire son propre affichage sans demande d'accord, et rien d'autre (sinon il restait vide)
  ctx.typeAllow = s => (typeOf(s) ? [`Edit(${rulePath(viewFile(s))})`, `Read(${rulePath(viewFile(s))})`] : []);
  ctx.typeEnv = s => (typeOf(s) ? { CSM_VIEW_FILE: viewFile(s) } : {});
  ctx.typeInfo = s => {
    const k = typeOf(s);
    return k ? { ext: k.ext.id, id: k.type.id, name: k.type.name, badge: k.type.badge, color: k.type.color, actions: k.type.actions.map(({ id, label, confirm, primary }) => ({ id, label, confirm, primary })),
      input: k.type.input ? { label: k.type.input.label, placeholder: k.type.input.placeholder, button: k.type.input.button } : null } : null;
  };

  // Vue mise à jour par Claude : relue quand le fichier change.
  const seenAt = new Map();
  function readView(s) {
    try { return cleanView(JSON.parse(fs.readFileSync(viewFile(s), 'utf8'))); } catch { return null; }
  }
  setInterval(() => {
    for (const s of sessions.values()) {
      if (!s.type) continue;
      let m = 0; try { m = fs.statSync(viewFile(s)).mtimeMs; } catch { }
      if (m && m !== seenAt.get(s.id)) { seenAt.set(s.id, m); broadcast({ t: 'view', id: s.id }); }
    }
  }, 1500).unref?.();

  // ---------------------------------------------------------------- routes
  // revenue après une suppression sans son signataire d'avant : 'other' (un autre), 'none' (aucun)
  const signerChanged = (id, ext) => (!state.signers[id] || state.signers[id] === ext?.updateSigner ? '' : ext?.updateSigner ? 'other' : 'none');
  const pub = e => ({
    signerChanged: e.kind === 'imported' && !e.error ? signerChanged(e.id, e) : '',
    ...(e.copy ? { copy: { version: e.copy.version } } : {}), ...(e.other ? { other: e.other } : {}),
    ...(e.kind === 'imported' && !e.error ? { update: updates.view(e) } : {}),
    id: e.id, name: reveal(e.name), version: reveal(e.version), description: reveal(e.description), author: reveal(e.author), source: e.source, stateLost: !e.enabled && !!state.lost?.[e.id],
    removable: e.removable, enabled: e.enabled, error: e.error || '', from: origins()[e.id] || '',
    toEnable: !e.enabled && !!(state.received || {})[e.id], // reçue d'une autre machine, à activer ici
    url: e.removable ? (state.urls || {})[e.id] || '' : '',
    counts: { templates: e.templates.length, prompts: e.prompts.length, sessionTypes: e.sessionTypes.length },
    ...(e.engineeringError ? { engineeringError: e.engineeringError } : {}),
    ...(e.kind === 'plugin' && e.file ? { adds: countsOf(path.dirname(path.dirname(e.file))) } : {}), // skills et agents du même plugin
  });
  route('GET', /^\/api\/extensions$/, async ({ res }) => json(res, 200, all().map(pub)));
  // import : { content } (fichier choisi) ou { url } (lien GitHub, gist ou https : lib/extfetch.js)
  function install(content, { url = '', file = '', confirmed = false } = {}) {
    if (typeof content !== 'string' || Buffer.byteLength(content) > MAX_FILE) throw new Error('fichier manquant ou trop gros (256 Ko au plus)');
    if (parseEnvelope(content)) throw new Error('fichier signé : importe d’abord le fichier .csm.json reçu de l’auteur, il se mettra à jour depuis cette adresse');
    let ext, o;
    try { o = JSON.parse(content); ext = cleanExtension(o); } catch (e) { throw new Error(e instanceof SyntaxError ? 'JSON invalide' : e.message); }
    const id = ext.id, local = readLocal(id), signer = local?.ext.updateSigner;
    const cmp = local ? compareVersions(ext.version, local.ext.version) : null;
    const known = signer || state.signers[id], newSigner = !!known && !!ext.updateSigner && ext.updateSigner !== known;
    if (url && signer) throw new Error('extension signée : elle ne se remplace pas depuis un lien, utilise « Mettre à jour »');
    if (url && cmp === -1) throw new Error(`version plus ancienne (${ext.version}) que celle installée (${local.ext.version}) : refusée`);
    if (newSigner && !confirmed) throw Object.assign(new Error('l’auteur qui signe cette extension change'), { confirm: 'signer' });
    if (!url) carryUpdate(ext, complete(ext, local)); // depuis un lien (jamais une copie signée) : c'est lui qui est suivi désormais
    const replaced = fs.existsSync(fileOf(id));
    if (local) updates.savePrevious(id, local);
    // bloc engineering écrit tel que reçu, même invalide (l'erreur se recalcule au chargement), sans son message (C-2)
    writeExt(fileOf(id), stored(ext, o.engineering));
    delete state.disabled[id]; delete origins()[id]; delete received()[id]; delete state.removed[id]; delete state.lost?.[id]; delete state.signers[id];
    state.at[id] = Date.now();
    const urls = state.urls || (state.urls = {});
    if (url) urls[id] = url; else delete urls[id];
    // version plus ancienne choisie à la main : la plus récente ne revient pas toute seule
    updates.replaced(id, { file: url ? file : '', fromLink: !!url, back: cmp === -1 ? local.ext.version : '' });
    saveState(); cache = null;
    return { id, name: ext.name, replaced };
  }
  const updates = require('./extupdate')(ctx, {
    DATA, state, saveState, cleanExtension, cleanEngineering, stored, plain, readLocal, fileOf, writeExt, carryUpdate, imported, reload, refresh,
  });
  require('./extshop')(ctx, { install, reload, plain: plainText, installed: id => fs.existsSync(fileOf(id)) || all().some(e => e.id === id) });
  route('POST', /^\/api\/extensions$/, async ({ req, res }) => {
    const { content, url, confirmed } = await readBody(req);
    if (url) {
      let files;
      try { ({ files } = await fetchLink(url, { azurePat: org => ctx.vault?.azurePat?.(org, { probe: true }) })); } catch (e) { return json(res, 400, { error: e.message }); }
      const done = [], errors = [];
      for (const f of files) { try { done.push(install(f.content, { url: String(url).trim(), file: f.name })); } catch (e) { errors.push(`${f.name} : ${e.message}`); } }
      if (!done.length) return json(res, 400, { error: errors[0] || 'aucun fichier .csm.json à cette adresse' });
      reload();
      return json(res, 200, { imported: done, errors });
    }
    let r;
    try { r = install(content, { confirmed: confirmed === true }); } catch (e) { return json(res, e.confirm ? 409 : 400, { error: e.message, ...(e.confirm ? { confirm: e.confirm } : {}) }); }
    reload();
    json(res, 200, { ...pub(all().find(e => e.id === r.id)), replaced: r.replaced });
  });
  // la copie importée est supprimée ; une extension fournie par un plugin reste (désinstaller le plugin)
  route('DELETE', /^\/api\/extensions\/([a-z0-9-]+)$/, async ({ res, m }) => {
    const e = all().map(x => x.copy || x).find(x => x.id === m[1] && x.removable);
    if (!e) return json(res, 404, { error: 'extension inconnue (ou fournie par un plugin : désinstaller le plugin)' });
    forget(e.id);
    fs.rmSync(e.file, { force: true });
    reload();
    json(res, 200, { ok: true });
  });
  route('POST', /^\/api\/extensions\/([a-z0-9-]+)\/enabled$/, async ({ req, res, m }) => {
    const { on, confirmed } = await readBody(req);
    const local = on && readLocal(m[1]);
    if (local && signerChanged(m[1], local.ext) && confirmed !== true) return json(res, 409, { error: 'signataire différent de celui d’avant la suppression', confirm: 'signer' });
    if (local) delete state.signers[m[1]];
    if (on) delete state.disabled[m[1]]; else state.disabled[m[1]] = true;
    delete received()[m[1]]; delete state.lost?.[m[1]];
    saveState(); reload();
    json(res, 200, { ok: true });
  });
  // Modèles et prompts des extensions actives (lecture seule, préfixés par l'extension)
  route('GET', /^\/api\/extensions\/templates$/, async ({ res }) => json(res, 200, enabled().flatMap(e => e.templates.map(t => ({
    ...t, ...(t.prompt ? { prompt: renamed(t.prompt) } : {}), id: `${e.id}/${t.id}`, ext: e.id, extName: e.name, type: t.type ? `${e.id}/${t.type}` : '',
  })))));
  route('GET', /^\/api\/extensions\/prompts$/, async ({ res }) => json(res, 200, enabled().flatMap(e => e.prompts.map(p => ({
    ...p, text: renamed(p.text), id: `${e.id}/${p.id}`, ext: e.id, extName: e.name,
  })))));

  // Vue d'une session typée, et ses actions
  route('GET', /^\/api\/sessions\/(\w+)\/view$/, async ({ res, m }) => {
    const s = sessions.get(m[1]); if (!s) return json(res, 404, { error: 'session inconnue' });
    json(res, 200, { type: ctx.typeInfo(s), view: readView(s) });
  });
  route('POST', /^\/api\/sessions\/(\w+)\/view-action$/, async ({ req, res, m }) => {
    const s = sessions.get(m[1]); if (!s) return json(res, 404, { error: 'session inconnue' });
    const { action, section, index, draft, item, next, input } = await readBody(req);
    let text = '';
    if (input != null) {
      const v = str(input, 2000).trim(), k = typeOf(s);
      if (!v) return json(res, 400, { error: 'champ vide' });
      text = k?.type.input ? k.type.input.send.replace(/\{input\}/g, () => v) : '';
    } else if (action) {
      const k = typeOf(s);
      text = k?.type.actions.find(a => a.id === action)?.send || '';
    } else {
      // action d'une section « draft » de la vue (ou d'un élément du lot), ou bouton « prochaine étape »
      const v = readView(s), it = item != null ? v?.items?.[Number(item)] : null, src = item != null ? it : v;
      if (next) text = src?.next?.send || '';
      else {
        const sec = src?.sections?.[Number(section)];
        text = sec?.kind === 'draft' ? sec.actions[Number(index)]?.send || '' : '';
      }
    }
    if (!text) return json(res, 404, { error: 'action inconnue' });
    // fonction de remplacement : un « $& » ou « $' » du brouillon reste tel quel
    text = termText(text.replace(/\{draft\}/g, () => str(draft, 20000)));
    if (!text.trim()) return json(res, 400, { error: 'texte vide' });
    if (!s.pty) return json(res, 409, { error: 'session arrêtée : relance-la d’abord' });
    s.pty.write(`\x1b[200~${text}\x1b[201~`);
    setTimeout(() => { if (s.pty) s.pty.write('\r'); }, 150);
    actedAt.set(s.id, { at: Date.now(), worked: false });
    json(res, 200, { ok: true });
  });
  // Action lancée depuis l'affichage (publier, réassigner…) : si Claude finit son tour sans avoir réécrit
  // l'affichage, il lui est demandé une fois de le mettre à jour (l'affichage ne reste pas sur « à publier »).
  const actedAt = new Map();
  const VIEW_REFRESH = "[Kalyxo Sessions] Mets à jour l'affichage de cette session (fichier CSM_VIEW_FILE) pour refléter ce qui vient d'être fait : état, brouillon déjà publié retiré, prochaine étape, risque. Ne fais aucune autre action.";
  ctx.on('working', s => { const a = actedAt.get(s.id); if (a) a.worked = true; });
  ctx.on('idle', s => {
    const a = actedAt.get(s.id);
    if (!a?.worked) return; // fin d'un tour commencé avant l'action
    actedAt.delete(s.id);
    const at = a.at;
    let m = 0; try { m = fs.statSync(viewFile(s)).mtimeMs; } catch { }
    if (m >= at || !s.pty || !typeOf(s)) return;
    setTimeout(() => {
      if (!s.pty) return;
      s.pty.write(`\x1b[200~${VIEW_REFRESH}\x1b[201~`);
      setTimeout(() => { if (s.pty) s.pty.write('\r'); }, 150);
    }, 600);
  });
};

module.exports.cleanExtension = cleanExtension;
module.exports.cleanEngineering = cleanEngineering;
module.exports.cleanView = cleanView;
module.exports.safeEnvName = safeEnvName;
module.exports.plainText = plainText;
module.exports.PHASES = PHASES;
module.exports.CAP_KINDS = CAP_KINDS;
module.exports.OUTPUTS = OUTPUTS;
module.exports.AGENT = AGENT;
module.exports.ID = ID;
module.exports.SENSITIVE = SENSITIVE;
module.exports.RESERVED_IDS = RESERVED_IDS;
module.exports.isObj = isObj;
module.exports.ENG_API = ENG_API;
module.exports.normWords = normWords;
module.exports.fold = fold;
module.exports.termText = termText;
module.exports.VIEW_FORMAT = VIEW_FORMAT;
module.exports.rulePath = rulePath;

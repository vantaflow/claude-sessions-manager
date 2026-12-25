'use strict';
// Facteur des brouillons : seule sortie du serveur vers GitHub. Une session du Kalyxo hébergé pousse une branche « vps/… » dans un
// dépôt local (INBOX) ; ce programme, sous un autre compte Linux, la contrôle puis l'envoie par une application GitHub privée, dont elle ne peut pas lire la clé. Pas de clé de dépôt : elle vaudrait le
// compte qui l'a créée et passerait les règles de main et des versions.
// Rien n'arrive ici sur main : la branche devient une proposition (.github/workflows/brouillon.yml), approuvée par l'utilisateur.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const BRANCH = /^vps\/[a-z0-9][a-z0-9-]{0,48}$/;
const COMMITS_MAX = 100, FILES_MAX = 300, RESULTS_MAX = 50;
// changés depuis l'ordinateur seulement : ce qui publie, ce qui garde l'entrée, et ces règles elles-mêmes
const CLOSED = [/^\.github\//i, /^session-server\//i, /(^|\/)\.git(attributes|modules)$/i, /^test\/(porte|brouillons)\.test\.js$/i, /^electron\/update-key\.js$/i];

// raw : « git diff --raw -z --no-renames » ; authors : une ligne « auteur committer » par commit. Rend la raison du refus, sinon ''
function refusal({ raw, authors, email }) {
  const parts = raw.split('\0').filter(Boolean), files = [];
  for (let i = 0; i + 1 < parts.length; i += 2) files.push({ mode: parts[i].split(' ')[1], file: parts[i + 1] });
  if (!files.length) return 'aucun changement par rapport à main';
  if (files.length > FILES_MAX) return `trop de fichiers changés (${FILES_MAX} au plus)`;
  const closed = files.find(f => CLOSED.some(r => r.test(f.file)));
  if (closed) return `${closed.file} : ne se change que depuis l’ordinateur`;
  const odd = files.find(f => ['120000', '160000'].includes(f.mode));
  if (odd) return `${odd.file} : lien ou sous-module refusé`;
  const list = authors.split('\n').filter(Boolean);
  if (list.length > COMMITS_MAX) return `trop de commits (${COMMITS_MAX} au plus)`;
  if (list.some(l => l !== `${email} ${email}`)) return `un commit ne vient pas de vantaflow (auteur et committer attendus : ${email})`;
  return '';
}

// accès d'une heure à un seul dépôt, pour écrire des branches (l'application n'a pas le droit de changer .github/workflows)
async function access({ api, repo, appId, key }) {
  const b64 = v => Buffer.from(JSON.stringify(v)).toString('base64url'), now = Math.floor(Date.now() / 1000);
  const text = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iat: now - 60, exp: now + 540, iss: appId })}`;
  const jwt = `${text}.${crypto.sign('RSA-SHA256', Buffer.from(text), key).toString('base64url')}`;
  const call = async (method, p, body) => {
    const r = await fetch(api + p, { method, headers: { Authorization: `Bearer ${jwt}`, Accept: 'application/vnd.github+json', 'User-Agent': 'kalyxo-serveur' }, body, redirect: 'error', signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(`GitHub ${r.status} ${p}`);
    return r.json();
  };
  const { id } = await call('GET', `/repos/${repo}/installation`);
  return (await call('POST', `/app/installations/${id}/access_tokens`, JSON.stringify({ repositories: [repo.split('/')[1]], permissions: { contents: 'write' } }))).token;
}

async function run(o) {
  const depot = path.join(o.state, 'depot.git'), file = path.join(o.state, 'resultats.json');
  const git = (...a) => call(process.env, a);
  const call = (env, a) => execFileSync('git', ['-C', depot, ...a], { env, encoding: 'utf8', maxBuffer: 64e6, timeout: 120e3, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  // accès donné par l'environnement : jamais dans la commande, l'adresse ni un fichier
  const send = async (...a) => {
    const token = o.access ? await o.access() : '';
    const extra = token ? { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: `http.${o.target}.extraHeader`, GIT_CONFIG_VALUE_0: `Authorization: Basic ${Buffer.from('x-access-token:' + token).toString('base64')}` } : {};
    return call({ ...process.env, ...extra }, a);
  };
  if (!fs.existsSync(depot)) execFileSync('git', ['init', '-q', '--bare', depot]);
  let done = {}; try { done = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* premier passage */ }
  const seen = git('ls-remote', '--heads', o.inbox, 'refs/heads/vps/*').split('\n').filter(Boolean).map(l => l.split('\t')).map(([sha, ref]) => ({ sha, name: ref.slice('refs/heads/'.length) }));
  const todo = seen.filter(b => done[b.name]?.sha !== b.sha);
  if (!todo.length) return [];
  git('fetch', '-q', '--no-tags', o.source, '+refs/heads/main:refs/heads/main');
  const one = async b => {
    if (!BRANCH.test(b.name)) return 'nom de branche refusé : vps/ puis lettres minuscules, chiffres et tirets';
    git('-c', 'fetch.fsckObjects=true', 'fetch', '-q', '--no-tags', o.inbox, `+refs/heads/${b.name}:refs/recu/${b.name}`);
    if (git('rev-parse', `refs/recu/${b.name}`) !== b.sha) return null; // changée entre-temps : au prochain passage
    try { git('merge-base', 'main', b.sha); } catch { return 'branche sans rapport avec main : repars de origin/main'; }
    const no = refusal({ raw: git('diff', '--raw', '-z', '--no-renames', '--no-abbrev', `main...${b.sha}`), authors: git('log', '--format=%ae %ce', `main..${b.sha}`), email: o.email });
    if (!no) await send('push', '-q', '--force', o.target, `${b.sha}:refs/heads/${b.name}`);
    return no;
  };
  const out = [];
  for (const b of todo) {
    let no; try { no = await one(b); } catch (e) { console.error('brouillon', b.name, String(e.stderr || e.message).slice(0, 400)); continue; } // réseau : nouvel essai au passage suivant
    if (no === null) continue;
    done[b.name] = { sha: b.sha, at: new Date().toISOString(), envoye: !no, raison: no };
    out.push({ name: b.name, ...done[b.name] });
    console.log(b.name, no ? `refusé : ${no}` : 'envoyé');
  }
  const kept = Object.fromEntries(Object.entries(done).sort((a, b) => b[1].at.localeCompare(a[1].at)).slice(0, RESULTS_MAX));
  fs.writeFileSync(file + '.tmp', JSON.stringify(kept, null, 1), { mode: 0o644 }); fs.renameSync(file + '.tmp', file);
  return out;
}

module.exports = { refusal, run, BRANCH };

if (require.main === module) {
  const e = process.env;
  for (const k of ['STATE_DIRECTORY', 'CREDENTIALS_DIRECTORY', 'INBOX', 'SOURCE', 'REPO', 'APP_ID', 'EMAIL']) if (!e[k]) { console.error(`variable manquante : ${k}`); process.exit(1); }
  const key = () => fs.readFileSync(path.join(e.CREDENTIALS_DIRECTORY, 'cle'), 'utf8');
  run({ state: e.STATE_DIRECTORY, inbox: e.INBOX, source: e.SOURCE, target: e.SOURCE, email: e.EMAIL, access: () => access({ api: 'https://api.github.com', repo: e.REPO, appId: e.APP_ID, key: key() }) })
    .catch(error_ => { console.error('brouillons', error_.message); process.exitCode = 1; });
}

'use strict';
// Facteur des brouillons : seule sortie du serveur vers GitHub. Une session du Kalyxo hébergé pousse une branche « vps/… » dans un
// dépôt local (INBOX) ; ce programme, sous un autre compte Linux, la contrôle puis l'envoie avec une clé qu'elle ne peut pas lire.
// Rien n'arrive ici sur main : la branche devient une proposition (.github/workflows/brouillon.yml), approuvée par l'utilisateur.
const fs = require('node:fs');
const path = require('node:path');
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

function run(o) {
  const depot = path.join(o.state, 'depot.git'), file = path.join(o.state, 'resultats.json');
  const git = (...a) => execFileSync('git', ['-C', depot, ...a], { encoding: 'utf8', maxBuffer: 64e6, timeout: 120e3, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  if (!fs.existsSync(depot)) execFileSync('git', ['init', '-q', '--bare', depot]);
  let done = {}; try { done = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* premier passage */ }
  const seen = git('ls-remote', '--heads', o.inbox, 'refs/heads/vps/*').split('\n').filter(Boolean).map(l => l.split('\t')).map(([sha, ref]) => ({ sha, name: ref.slice('refs/heads/'.length) }));
  const todo = seen.filter(b => done[b.name]?.sha !== b.sha);
  if (!todo.length) return [];
  git('fetch', '-q', '--no-tags', o.source, '+refs/heads/main:refs/heads/main');
  const one = b => {
    if (!BRANCH.test(b.name)) return 'nom de branche refusé : vps/ puis lettres minuscules, chiffres et tirets';
    git('-c', 'fetch.fsckObjects=true', 'fetch', '-q', '--no-tags', o.inbox, `+refs/heads/${b.name}:refs/recu/${b.name}`);
    if (git('rev-parse', `refs/recu/${b.name}`) !== b.sha) return null; // changée entre-temps : au prochain passage
    try { git('merge-base', 'main', b.sha); } catch { return 'branche sans rapport avec main : repars de origin/main'; }
    const no = refusal({ raw: git('diff', '--raw', '-z', '--no-renames', '--no-abbrev', `main...${b.sha}`), authors: git('log', '--format=%ae %ce', `main..${b.sha}`), email: o.email });
    if (!no) git('push', '-q', '--force', o.target, `${b.sha}:refs/heads/${b.name}`);
    return no;
  };
  const out = [];
  for (const b of todo) {
    let no; try { no = one(b); } catch (e) { console.error('brouillon', b.name, String(e.stderr || e.message).slice(0, 400)); continue; } // réseau : nouvel essai au passage suivant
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
  for (const k of ['STATE_DIRECTORY', 'INBOX', 'SOURCE', 'TARGET', 'EMAIL']) if (!e[k]) { console.error(`variable manquante : ${k}`); process.exit(1); }
  run({ state: e.STATE_DIRECTORY, inbox: e.INBOX, source: e.SOURCE, target: e.TARGET, email: e.EMAIL });
}

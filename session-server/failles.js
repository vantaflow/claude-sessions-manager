'use strict';
// Failles publiées des programmes du serveur que rien ne met à jour tout seul : Caddy (plus récent que celui d'Ubuntu) et les paquets
// de la synchro. Une fois par jour, liste publique OSV ; une alerte par faille nouvelle, rien n'est installé.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const API = 'https://api.osv.dev/v1', QUIET = 3; // jours d'échec avant d'alerter
const CADDY = 'github.com/caddyserver/caddy/v2';

// paquets réellement installés, d'après node_modules/.package-lock.json
function packagesOf(lock) {
  const seen = new Map();
  for (const [dir, p] of Object.entries(lock.packages || {})) {
    const name = p.name || dir.split('node_modules/').pop();
    if (dir && p.version) seen.set(`${name}@${p.version}`, { name, ecosystem: 'npm', version: p.version });
  }
  return [...seen.values()];
}

async function ask(url, body) {
  const r = await fetch(url, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), signal: AbortSignal.timeout(30e3) });
  if (!r.ok) throw new Error(`liste des failles : réponse ${r.status}`);
  return r.json();
}

// [{ id, name, version }], sans les failles faibles ni les doublons (une même faille a souvent deux fiches)
async function search(list, api = API) {
  const { results } = await ask(`${api}/querybatch`, { queries: list.map(p => ({ package: { name: p.name, ecosystem: p.ecosystem }, version: p.version })) });
  if (results?.length !== list.length) throw new Error('liste des failles : réponse incomplète');
  const found = [], taken = new Set();
  for (const [i, r] of results.entries()) {
    const ids = (r.vulns || []).map(v => v.id).sort((a, b) => b.startsWith('GHSA') - a.startsWith('GHSA') || a.localeCompare(b));
    for (const id of ids) {
      const key = `${list[i].name} ${id}`;
      if (taken.has(key)) continue;
      const v = await ask(`${api}/vulns/${encodeURIComponent(id)}`);
      for (const x of [id, ...(v.aliases || [])]) taken.add(`${list[i].name} ${x}`);
      if (v.database_specific?.severity !== 'LOW') found.push({ id, name: list[i].name, version: list[i].version });
    }
  }
  return found;
}

// say(titre, texte) lève une erreur si l'alerte n'est pas partie : la faille reste alors à annoncer
async function check({ list, file, say, api }) {
  let s = { known: [], fails: 0 }; try { s = { ...s, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { /* premier passage */ }
  const save = v => { fs.writeFileSync(file + '.tmp', JSON.stringify(v)); fs.renameSync(file + '.tmp', file); };
  let found;
  try { found = await search(list(), api); } catch (e) {
    s.fails++; save(s);
    if (s.fails === QUIET) say('VPS : contrôle des failles en panne', `Aucun contrôle depuis ${QUIET} jours. ${e.message}`.slice(0, 300));
    throw e;
  }
  const keyOf = f => `${f.name} ${f.id}`, fresh = found.filter(f => !s.known.includes(keyOf(f)));
  if (fresh.length) {
    const names = [...new Set(fresh.map(f => `${f.name === CADDY ? 'Caddy' : f.name} ${f.version}`))];
    say(`VPS : ${fresh.length > 1 ? fresh.length + ' failles publiées' : 'une faille publiée'}`, `À mettre à jour : ${names.slice(0, 8).join(', ')}${names.length > 8 ? '…' : ''}. Rien n’a été installé : demande-le à Claude.`);
  }
  save({ known: found.map(keyOf), fails: 0, at: new Date().toISOString() });
  return { found, fresh };
}
module.exports = { packagesOf, search, check, CADDY };

if (require.main === module) {
  const { SYNC_DIR, STATE_DIRECTORY } = process.env;
  if (!SYNC_DIR || !STATE_DIRECTORY) { console.error('variables manquantes : SYNC_DIR, STATE_DIRECTORY'); process.exit(1); }
  const list = () => {
    const caddy = /^v?(\d+\.\d+\.\d+)/.exec(execFileSync('/usr/bin/caddy', ['version'], { encoding: 'utf8' }))?.[1];
    if (!caddy) throw new Error('version de Caddy illisible');
    return [{ name: CADDY, ecosystem: 'Go', version: caddy }, ...packagesOf(JSON.parse(fs.readFileSync(path.join(SYNC_DIR, 'node_modules', '.package-lock.json'), 'utf8')))];
  };
  const say = (title, text) => { console.log(title, text); execFileSync('/usr/local/sbin/csm-dire', [title, '4', 'warning', text], { stdio: 'inherit' }); };
  check({ list, file: path.join(STATE_DIRECTORY, 'etat.json'), say }).then(r => console.log(`${r.found.length} faille(s), dont ${r.fresh.length} nouvelle(s)`), e => { console.error(e.message); process.exitCode = 1; });
}

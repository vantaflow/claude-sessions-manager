'use strict';
// Clé propre à cette machine (3.128.0) : tirée par le serveur de synchro (POST /device, sync-worker/src/devices.js) et
// envoyée avec chaque requête. Le serveur reconnaît ainsi vraiment cette machine : la couper ou l'effacer à distance ne se
// contourne plus en changeant d'identifiant. Gardée comme les secrets du coffre (trousseau, DPAPI ; lib/vault/backend.js),
// jamais dans un fichier lisible ni un journal. Une clé par espace : un changement de code en demande une autre.
// Serveur qui n'en donne pas (404) : tout marche sans.
const fs = require('fs');
const crypto = require('crypto');
const path = require('path');

const ID = 'csmdevicekey', KEY = /^[0-9a-f]{64}$/;
const HOUR = 3600e3;
const sha = v => crypto.createHash('sha256').update(v).digest('hex');
// code court de la clé, à comparer avec la liste d'approbation (le nom d'une machine se choisit librement) ; même calcul que
// le serveur (sync-worker/src/devices.js, shortCode), qui ne connaît que l'empreinte
const shortCode = key => sha('csm-machine|' + sha(key)).slice(0, 8).toUpperCase().replace(/(.{4})/, '$1-');

// machine : { id(), renew() } identifiant de cette machine ; headers() : en-têtes ordinaires d'une requête (sans la clé)
module.exports = function ({ DATA, isMac, isWin, fileOnly, machine, headers }) {
  const backend = require('./vault/backend').open(DATA, { fileOnly, isMac, isWin });
  // espace pour lequel une clé a été rangée (empreinte publique, pas un secret) : une lecture ratée n'est alors pas prise
  // pour une clé absente, la machine changerait sinon d'identité à chaque trousseau verrouillé
  const MARK = path.join(DATA, 'device-key.json');
  const mark = () => { try { return JSON.parse(fs.readFileSync(MARK, 'utf8')).space || ''; } catch { return ''; } };
  let cur = { space: '', key: '', next: 0, tried: false }, busy = null, gone = false, movedAt = 0;

  async function read(space) {
    const m = await backend.load([ID]), raw = m.get(ID);
    let v = null; try { v = JSON.parse(raw); } catch { /* absente ou abîmée */ }
    if (v?.space === space && KEY.test(v.key || '')) return { key: v.key };
    return { unreadable: !raw && mark() === space && !(m.absent || []).includes(ID) };
  }
  const store = async (space, key) => {
    await backend.put(ID, JSON.stringify({ space, key }));
    if (key) { fs.writeFileSync(MARK + '.tmp', JSON.stringify({ space }), { mode: 0o600 }); fs.renameSync(MARK + '.tmp', MARK); }
  };
  async function ask(url, space, again = true) {
    const r = await fetch(url + '/device', { method: 'POST', headers: { ...headers(), 'content-type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(15000), redirect: 'manual' });
    const j = await r.json().catch(() => ({}));
    if (r.status === 200 && KEY.test(j.token || '')) { if (!gone) await store(space, j.token); return { key: j.token }; }
    // identifiant déjà pris (données copiées d'une autre machine, clé perdue) : cette machine en prend un autre
    if (r.status === 409 && j.taken && again) { machine.renew(); return ask(url, space, false); }
    return { wait: r.status === 404 || r.status === 405 ? HOUR : 5 * 60e3 };
  }
  async function load(url, space) {
    let out;
    try {
      out = await read(space);
      if (out.unreadable) out = { wait: 60e3 };
      else if (!out.key) {
        await store(space, ''); // stockage sûr indisponible : aucune clé demandée, elle serait perdue au redémarrage
        out = await ask(url, space);
      }
    } catch (e) { console.error('clé de machine :', e.message); out = { wait: 60e3 }; }
    cur = { space, key: out.key || '', next: out.key ? Infinity : Date.now() + out.wait, tried: true };
    return cur.key;
  }
  return {
    // clé de cet espace, demandée au besoin ; '' si le serveur n'en donne pas (nouvel essai plus tard)
    ensure(url, space) {
      if (gone) return Promise.resolve('');
      if (cur.space === space && Date.now() < cur.next) return Promise.resolve(cur.key);
      if (busy?.space === space) return busy.run;
      const run = load(url, space).finally(() => { if (busy?.run === run) busy = null; });
      busy = { space, run };
      return run;
    },
    ready: space => gone || (cur.space === space && cur.tried),
    value: space => (cur.space === space ? cur.key : ''),
    code: space => (cur.space === space && cur.key ? shortCode(cur.key) : ''),
    // clé refusée par le serveur : relue, puis redemandée, au plus une fois par heure (wait : demande retirée
    // de la liste par d'autres, refaite plus tôt)
    refused(space, wait = 0) { if (cur.space !== space || !cur.key || Date.now() - (cur.refusedAt || 0) < (wait || HOUR)) return; const at = Date.now(); void backend.drop(ID).catch(() => { }).then(() => { try { fs.rmSync(MARK, { force: true }); } catch { /* absent */ } cur = { space, key: '', next: 0, tried: true, refusedAt: at }; }); },
    // clé reconnue mais matériel différent (données copiées d'une autre machine, carte mère changée) : cette machine prend une
    // autre identité et refait une demande ; l'autre garde la sienne. Au plus une fois par heure
    moved(space) { if (cur.space !== space || !cur.key || Date.now() - movedAt < HOUR) return; movedAt = Date.now(); machine.renew(); cur.refusedAt = 0; this.refused(space); },
    // effacement de cette machine (lib/wipe.js) : clé retirée du stockage sûr, plus jamais redemandée par ce processus
    async wipe() { gone = true; cur = { space: '', key: '', next: 0, tried: false }; await backend.drop(ID); if (await backend.left([ID])) throw new Error('clé de machine non effacée'); },
  };
};
module.exports.ID = ID;

'use strict';
// Collaboration synchronisée entre les machines de l'utilisateur (lib/salons.js : collabDoc / collabApply).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const salons = require('../lib/salons.js');

function machine(settings = {}) {
  const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'csm-collab-'));
  const ctx = { DATA, route() { }, json() { }, readBody: async () => ({}), sessions: new Map(), getSettings: () => settings,
    patchSettings: p => Object.assign(settings, p), on() { } };
  salons(ctx);
  return { ctx, settings, DATA, state: () => JSON.parse(fs.readFileSync(path.join(DATA, 'salons.json'), 'utf8')) };
}
const FP_A = 'AAAA-BBBB-CCCC-DDDD', FP_B = '1111-2222-3333-4444';

test('collaboration synchronisée : identité reprise, contacts réunis, retrait suivi, conflit sans écrasement', () => {
  // identité neuve et inutilisée : jamais publiée (elle écraserait celle des autres machines)
  const fresh = machine({ friendMessages: true });
  assert.strictEqual(fresh.ctx.collabDoc(), null);

  const crypto = require('crypto');
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pub = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64');
  const doc = { identity: { name: 'Khalil', pub, priv: privateKey.export({ format: 'pem', type: 'pkcs8' }), chosen: true },
    contacts: [{ fp: FP_A, name: 'Ayoub', at: 1000 }], removed: [], on: true };
  const mac = machine({ friendMessages: false });
  assert.strictEqual(mac.ctx.collabApply(doc), true);
  const id = JSON.parse(fs.readFileSync(path.join(mac.DATA, 'identity.json'), 'utf8'));
  assert.strictEqual(id.pub, pub, 'même identité que le PC');
  assert.strictEqual(mac.settings.friendMessages, true, 'interrupteur repris');
  assert.deepStrictEqual(mac.state().contacts.map(c => c.fp), [FP_A]);
  const back = mac.ctx.collabDoc();
  assert.ok(back && back.identity.pub === pub, 'publiée ensuite (identité adoptée)');

  // contact ajouté ailleurs : réuni ; retrait plus récent : suivi
  mac.ctx.collabApply({ ...doc, contacts: [...doc.contacts, { fp: FP_B, name: 'Sara', at: 2000 }] });
  assert.deepStrictEqual(mac.state().contacts.map(c => c.fp).sort(), [FP_A, FP_B].sort());
  mac.ctx.collabApply({ ...doc, contacts: [{ fp: FP_B, name: 'Sara', at: 2000 }], removed: [{ fp: FP_A, at: 5000 }] });
  assert.deepStrictEqual(mac.state().contacts.map(c => c.fp), [FP_B], 'retrait daté suivi');

  // clé privée qui ne correspond pas à la clé publique : refusée
  const other = machine({});
  assert.strictEqual(other.ctx.collabApply({ ...doc, identity: { ...doc.identity, pub: Buffer.alloc(32, 7).toString('base64') } }), false);
  assert.ok(!fs.existsSync(path.join(other.DATA, 'identity.json')) || JSON.parse(fs.readFileSync(path.join(other.DATA, 'identity.json'), 'utf8')).pub !== Buffer.alloc(32, 7).toString('base64'));

  // deux identités en service : celle d'ici est gardée, conflit signalé
  const k2 = crypto.generateKeyPairSync('ed25519');
  const pub2 = k2.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64');
  assert.strictEqual(mac.ctx.collabApply({ identity: { name: 'X', pub: pub2, priv: k2.privateKey.export({ format: 'pem', type: 'pkcs8' }) }, contacts: [], on: false }), false);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(mac.DATA, 'identity.json'), 'utf8')).pub, pub, 'identité en service jamais écrasée');
  assert.ok(mac.state().conflict, 'conflit signalé');
  assert.strictEqual(mac.settings.friendMessages, true, 'rien d\'autre appliqué en cas de conflit');
});

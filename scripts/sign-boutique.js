#!/usr/bin/env node
'use strict';
// Signe les extensions de la boutique (docs/boutique) : à lancer après chaque changement d'une extension, version augmentée.
// Écrit <id>.csmx-ext (contenu signé, lu par l'application) à côté de <id>.csm.json. Clé privée : coffre de l'auteur, donnée
// par la variable KALYXO_BOUTIQUE_SIGNATURE ; jamais écrite ni affichée. Clé publique : lib/extshop.js.
const fs = require('node:fs');
const path = require('node:path');
const { seal, open, parseEnvelope, signerOf } = require('../lib/extsign');
const { cleanExtension } = require('../lib/extensions');
const { compareVersions } = require('../lib/extdiff');
const { SIGNER } = require('../lib/extshop');

const DIR = path.join(__dirname, '..', 'docs', 'boutique'), secret = process.env.KALYXO_BOUTIQUE_SIGNATURE || '';
if (!secret || signerOf(secret) !== SIGNER) { console.error('clé de signature absente ou différente de celle de l’application'); process.exit(1); }
for (const name of fs.readdirSync(DIR).filter(f => f.endsWith('.csm.json'))) {
  const id = name.slice(0, -'.csm.json'.length), file = path.join(DIR, name), out = path.join(DIR, id + '.csmx-ext');
  const o = { ...JSON.parse(fs.readFileSync(file, 'utf8')), updateUrl: `https://kalyxo.cc/sessions/boutique/${id}.csmx-ext`, updateSigner: SIGNER }, text = JSON.stringify(o);
  if (cleanExtension(o).id !== id) throw new Error(`${name} : id différent du nom de fichier`);
  if (fs.existsSync(out)) {
    const old = open(parseEnvelope(fs.readFileSync(out, 'utf8')), { signer: SIGNER });
    if (old.text === text) { console.log(id, o.version, 'inchangée'); continue; }
    if (compareVersions(o.version, old.version) !== 1) throw new Error(`${id} : contenu changé, augmente « version » (${old.version} déjà signée)`);
  }
  fs.writeFileSync(file, JSON.stringify(o, null, 2) + '\n');
  fs.writeFileSync(out, seal(text, { version: o.version, secret }) + '\n');
  console.log(id, o.version, 'signée');
}

// Mise en place du backoffice d'administration (src/security.js) : mot de passe (tiré au hasard, ou --password-file
// <fichier>) et secret TOTP, posés comme secrets du Worker (ADMIN_PASSWORD_HASH : PBKDF2-SHA256 100 000 itérations ;
// ADMIN_TOTP : base32). Rien n'est affiché : le mot de passe, le secret et le QR code à scanner (Google Authenticator,
// 1Password, Microsoft Authenticator…) sont écrits dans une page locale de ton dossier personnel, à ouvrir, scanner,
// puis supprimer. Relancer le script change les deux (les sessions ouvertes du backoffice sont alors coupées).
// --totp-seul (3.93.4, déconseillé depuis la 3.128) : connexion au seul code TOTP ; seul le secret ADMIN_PASSWORD_HASH est retiré, ADMIN_TOTP est gardé
// (l'application d'authentification continue de marcher), rien n'est écrit.
// Usage (dans sync-worker/, wrangler connecté au compte du Worker) : node scripts/admin-setup.mjs [--totp-seul]
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const WRANGLER = path.join(DIR, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };

if (process.argv.includes('--totp-seul')) {
  const r = spawnSync(process.execPath, [WRANGLER, 'secret', 'delete', 'ADMIN_PASSWORD_HASH'], { cwd: DIR, input: 'y\n', encoding: 'utf8', env: { ...process.env, CI: '1' } });
  if (r.status !== 0) { console.error(`échec de « wrangler secret delete ADMIN_PASSWORD_HASH » :\n${(r.stderr || r.stdout || '').slice(-600)}`); process.exit(1); }
  console.log('Backoffice : connexion au seul code TOTP (secret TOTP inchangé). DÉCONSEILLÉ : un code à 6 chiffres est le seul secret ; les essais sont\nbornés (200 en 30 jours), mais un mot de passe en plus est bien plus sûr : relance ce script sans --totp-seul.');
  process.exit(0);
}

const password = arg('--password-file') ? fs.readFileSync(arg('--password-file'), 'utf8').trim() : crypto.randomBytes(18).toString('base64url');
if (password.length < 12) { console.error('mot de passe trop court (12 caractères au moins)'); process.exit(1); }
const salt = crypto.randomBytes(16).toString('hex'), iter = 100000;
const hash = `pbkdf2$${iter}$${salt}$${crypto.pbkdf2Sync(password, Buffer.from(salt, 'hex'), iter, 32, 'sha256').toString('hex')}`;
const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', raw = crypto.randomBytes(20);
let bits = ''; for (const b of raw) bits += b.toString(2).padStart(8, '0');
const totp = bits.match(/.{1,5}/g).map(x => A[Number.parseInt(x.padEnd(5, '0'), 2)]).join('');

// secrets du Worker : valeur passée par l'entrée standard (jamais en argument ni à l'écran)
for (const [name, value] of [['ADMIN_PASSWORD_HASH', hash], ['ADMIN_TOTP', totp]]) {
  const r = spawnSync(process.execPath, [WRANGLER, 'secret', 'put', name], { cwd: DIR, input: value + '\n', encoding: 'utf8', env: { ...process.env, CI: '1' } });
  if (r.status !== 0) { console.error(`échec de « wrangler secret put ${name} » :\n${(r.stderr || r.stdout || '').slice(-600)}`); process.exit(1); }
}

const url = arg('--url') || (() => { try { return 'https://' + fs.readFileSync(path.join(DIR, 'wrangler.toml'), 'utf8').match(/^name\s*=\s*"([^"]+)"/m)[1] + '.<ton-sous-domaine>.workers.dev/admin'; } catch { return '/admin'; } })();
const uri = `otpauth://totp/CSM%20admin?secret=${totp}&issuer=Claude%20Sessions%20Manager&digits=6&period=30`;
const out = path.join(os.homedir(), 'csm-admin-acces.html');
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
fs.writeFileSync(out, `<!doctype html><meta charset="utf-8"><title>CSM · accès administration</title>
<style>body{font:15px system-ui;max-width:640px;margin:30px auto}code{font-size:16px;background:#eee;padding:2px 6px}</style>
<h1>Accès au backoffice CSM</h1>
<p>Adresse : <code>${esc(url)}</code></p>
<p>Mot de passe : <code>${esc(password)}</code></p>
<p>Scanne ce QR code avec ton application d'authentification (ou saisis le secret <code>${esc(totp)}</code>) :</p>
<div id="qr"></div>
<p><b>Ensuite : range le mot de passe dans ton gestionnaire de mots de passe et supprime ce fichier.</b></p>
<script src="https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js"></script>
<script>new QRCode(document.getElementById('qr'), { text: ${JSON.stringify(uri)}, width: 220, height: 220 });</script>
`, { mode: 0o600 });
console.log(`Backoffice configuré. Ouvre ${out} (mot de passe et QR code à scanner), puis supprime ce fichier.`);

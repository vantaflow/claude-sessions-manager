'use strict';
// Faux installeur du mode party (surcharge CSM_PARTY_INSTALL_CMD) : lancé avec l'étape en dernier argument (uv ou
// vibe), écrit quelques lignes puis réussit ; échoue si $HOME/.fake-install-fail existe. Étape vibe réussie : crée
// un faux `vibe` dans $HOME/.local/bin. Trace de chaque appel dans $HOME/.fake-install-calls.
const fs = require('fs');
const path = require('path');

const step = process.argv[process.argv.length - 1];
const home = process.env.HOME || process.env.USERPROFILE || '';
fs.appendFileSync(path.join(home, '.fake-install-calls'), step + '\n');
process.stdout.write(`installation ${step} : téléchargement\r\n`);
process.stderr.write(`\x1b[32minstallation ${step} : progression\x1b[0m\n`);
if (fs.existsSync(path.join(home, '.fake-install-fail'))) {
  process.stderr.write('erreur : réseau injoignable\n');
  process.exit(1);
}
if (step === 'vibe') {
  const bin = path.join(home, '.local', 'bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, process.platform === 'win32' ? 'vibe.exe' : 'vibe'), '', { mode: 0o755 });
}
process.stdout.write(`installation ${step} : terminé\n`);

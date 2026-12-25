'use strict';
// Remplacement de l'application sur Mac, une fois celle-ci fermée (electron/updater.js) : script du terminal, et nouveau nom
// du fichier. Installée quand elle s'appelait « Claude Sessions », l'app gardait ce nom de fichier (celui que montrent
// Spotlight et le Finder) à chaque mise à jour.
// La copie (longue : ~400 Mo) se fait d'abord à côté (.new), l'ancienne app restant intacte ; l'échange ne prend ensuite
// que deux renommages. Avant la 3.87.2, l'app était vidée puis recopiée : un Mac éteint ou redémarré pendant la copie
// (installation en quittant) laissait une app sans Electron Framework, qui plantait au lancement (« Library not loaded »).
const fs = require('node:fs');
const path = require('node:path');

const OLD = 'Claude Sessions.app', NEW = 'Kalyxo Sessions.app';
// chemin après la mise à jour ; une autre app déjà au nouveau nom, ou un nom choisi par l'utilisateur : rien ne change
function renamed(dest, exists = fs.existsSync) {
  const to = path.join(path.dirname(dest), NEW);
  return path.basename(dest) === OLD && !exists(to) ? to : dest;
}
// CSM_DEST : app en place ; CSM_TO : son chemin après (le même, ou renommé : mode « replace » seulement)
function installScript({ mode, who, version }) {
  const steps = {
    replace: 'rm -rf "$CSM_TO.new" "$CSM_DEST.old"; ditto "$CSM_SRC" "$CSM_TO.new" && mv "$CSM_DEST" "$CSM_DEST.old" && { mv "$CSM_TO.new" "$CSM_TO" || mv "$CSM_DEST.old" "$CSM_DEST"; }; rm -rf "$CSM_TO.new" "$CSM_DEST.old"; [ -d "$CSM_TO" ] && CSM_DEST="$CSM_TO"',
    inplace: 'rm -rf "$CSM_DEST/Contents.new" "$CSM_DEST/Contents.old"; ditto "$CSM_SRC/Contents" "$CSM_DEST/Contents.new" && mv "$CSM_DEST/Contents" "$CSM_DEST/Contents.old" && { mv "$CSM_DEST/Contents.new" "$CSM_DEST/Contents" || mv "$CSM_DEST/Contents.old" "$CSM_DEST/Contents"; }; rm -rf "$CSM_DEST/Contents.new" "$CSM_DEST/Contents.old"',
    admin: String.raw`osascript -e "do shell script \"rm -rf '$CSM_DEST.new' && ditto '$CSM_SRC' '$CSM_DEST.new' && rm -rf '$CSM_DEST' && mv '$CSM_DEST.new' '$CSM_DEST' && chown -R ${who}:staff '$CSM_DEST' && xattr -cr '$CSM_DEST'\" with prompt \"Kalyxo Sessions installe la version ${version}. Mot de passe demandé une seule fois : les prochaines mises à jour s'installeront sans.\" with administrator privileges"`,
  };
  return [
    // un seul script par app à remplacer : un second (installation demandée deux fois) s'arrête ici
    'mkdir "${TMPDIR:-/tmp}/csm-update-$CSM_PID.lock" 2>/dev/null || { echo "installation déjà en cours"; exit 0; }',
    'while kill -0 "$CSM_PID" 2>/dev/null; do sleep 0.3; done',
    steps[mode],
    'xattr -cr "$CSM_DEST" 2>/dev/null',
    'rm -rf "$CSM_STAGE" "${TMPDIR:-/tmp}/csm-update-$CSM_PID.lock"',
    '[ -n "$CSM_NO_OPEN" ] || open "$CSM_DEST"',
  ].join('\n');
}
module.exports = { renamed, installScript };

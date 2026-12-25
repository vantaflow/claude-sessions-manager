#!/bin/sh
# Sur le serveur, en root : deployer.sh <archive.tgz> <version>. Nouvelle version à côté de l'ancienne ; retour : relancer le lien « courant ».
set -eu
D=/opt/kalyxo/versions/$2; OLD=$(readlink -f /opt/kalyxo/courant)
[ ! -e "$D" ] || { echo "version déjà là : $D" >&2; exit 1; }
mkdir -p "$D"; tar -xzf "$1" -C "$D" --no-same-owner
if cmp -s "$OLD/package-lock.json" "$D/package-lock.json" || [ "${MEMES_MODULES:-}" = 1 ]; then cp -R "$OLD/node_modules" "$D/"; else echo "dépendances changées : npm ci à faire dans $D" >&2; exit 1; fi
chown -R root:root "$D"; chmod -R go-w,a+rX "$D"
install -m 644 "$D/session-server/porte.js" "$D/session-server/page.js" /opt/kalyxo-porte/
ln -sfn "versions/$2" /opt/kalyxo/courant
systemctl restart kalyxo kalyxo-porte; sleep 4; systemctl is-active kalyxo kalyxo-porte

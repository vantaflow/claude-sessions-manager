#!/usr/bin/env bash
# installer.sh service <source> | schema <source> | worker <source> | activer | verifier | couper | retour | apres-restauration | retirer EFFACER
#
# Service mémoire IA à côté d'une synchro auto-hébergée (Linux, systemd). À lancer en root ; <source> : dossier du dépôt.
#   service   compte csm-memoire, code, secret (tiré au hasard), modèle, unité systemd ; rien n'est encore visible
#   schema    tables de la base de la synchro (CREATE … IF NOT EXISTS), synchro arrêtée quelques secondes
#   worker    code du Worker et modules partagés ; l'ancien est gardé, et remis si la synchro ne répond plus
#   activer   donne au Worker l'adresse et le secret du service ; couper : les retire (fiches gardées)
#   verifier  contrôles après installation ; retour : Worker précédent, service arrêté
#   apres-restauration  après avoir restauré une sauvegarde de la base, AVANT de relancer la synchro
#   retirer EFFACER     efface toute la mémoire lisible, le secret et le service
#
# Règles : aucun secret affiché ni passé en argument d'une commande ; un dossier que le compte de la synchro peut modifier
# n'est jamais lu ni écrit en root, mais sous ce compte (un lien symbolique posé là ne mène alors nulle part), et les liens
# symboliques y sont refusés ; la synchro est toujours relancée, même après un échec.
set -euo pipefail
umask 077

ETC=/etc/csm-memoire OPT=/opt/csm-memoire DATA=/var/lib/csm-memoire SYSTEMD=/etc/systemd/system
UNIT=csm-memoire.service COMPTE=csm-memoire

dire() { printf '%s\n' "$*"; }
stop() { printf '%s\n' "$*" >&2; exit 1; }

# ---------------------------------------------------------------- chemins
# chemin sans lien symbolique ni « .. », de la racine jusqu'au bout
sans_lien() {
  local p="$1"
  case "$p" in /*) ;; *) stop "chemin absolu attendu : $p" ;; esac
  case "$p/" in */../* | */./* | *//*) stop "chemin à écrire simplement : $p" ;; esac
  while [ "$p" != / ]; do
    if [ -L "$p" ]; then stop "lien symbolique refusé : $p"; fi
    p="$(dirname "$p")"
  done
}
# élément que seul root peut modifier (propriétaire root ou nous-mêmes, ni groupe ni autres ; /tmp et ses semblables admis)
a_root() {
  { [ -O "$1" ] || [ -n "$(find "$1" -prune -user 0)" ]; } && [ -z "$(find "$1" -prune \( -perm -0020 -o -perm -0002 \) ! -perm -1000)" ]
}
# tout le chemin est à root
chemin_root() {
  local p="$1"
  while :; do
    a_root "$p" || return 1
    if [ "$p" = / ]; then return 0; fi
    p="$(dirname "$p")"
  done
}

# ---------------------------------------------------------------- réglages
charger() {
  local f="$ETC/deploiement.env" x
  [ "$(id -u)" = 0 ] || stop 'à lancer avec sudo'
  [ -f "$f" ] || stop "$f manquant : copie deploiement.env.exemple et adapte-le"
  sans_lien "$f"
  if ! a_root "$f" || ! a_root "$ETC"; then stop "$f doit appartenir à root et n'être modifiable que par lui"; fi
  # shellcheck source=/dev/null
  . "$f"
  : "${SYNC_UNIT:?}" "${SYNC_USER:?}" "${SYNC_URL:?}" "${SYNC_DIR:?}" "${SYNC_CONFIG:?}" "${SYNC_DATA:?}" "${MCP_URL:?}"
  SYNC_DB="${SYNC_DB:-csm-sync}"
  [[ "$MCP_URL" =~ ^https://[A-Za-z0-9.-]+(:[0-9]+)?/memory/mcp$ ]] || stop 'MCP_URL : https://<ton-domaine>/memory/mcp attendu'
  [[ "$SYNC_URL" =~ ^http://(127\.0\.0\.1|localhost):[0-9]+$ ]] || stop 'SYNC_URL : http://127.0.0.1:<port> attendu'
  [ "$SYNC_USER" != "$COMPTE" ] || stop "SYNC_USER : un autre compte que $COMPTE"
  if [ ! -d "$SYNC_DIR/src" ] || [ ! -f "$SYNC_CONFIG" ]; then stop 'SYNC_DIR ou SYNC_CONFIG introuvable'; fi
  VARS="$(dirname "$SYNC_CONFIG")/.dev.vars"
  LIBS="$(dirname "$SYNC_DIR")/lib"
  for x in "$SYNC_CONFIG" "$SYNC_DATA" "$VARS" "$LIBS/memai" "$SYNC_DIR/src" "$SYNC_DIR/web"; do sans_lien "$x"; done
  # qui remplace le code, et .dev.vars : root s'il est seul à pouvoir modifier le dossier qui les contient (personne ne peut
  # alors y glisser un lien), sinon le compte de la synchro
  QUI_VARS=root QUI_CODE=root
  chemin_root "$(dirname "$SYNC_CONFIG")" || QUI_VARS="$SYNC_USER"
  chemin_root "$SYNC_DIR" || QUI_CODE="$SYNC_USER"
  chemin_root "$(dossier_libs)" || QUI_CODE="$SYNC_USER"
}
dossier_libs() { if [ -d "$LIBS" ]; then dire "$LIBS"; else dirname "$LIBS"; fi; }
# commande sous un autre compte, détachée du terminal de root (setsid) : elle ne peut pas y injecter de saisie
autre() { local q="$1"; shift; setsid -w runuser -u "$q" -- "$@"; }
sous() { local q="$1"; shift; if [ "$q" = root ]; then "$@"; else autre "$q" "$@"; fi; }
source_ok() {
  case "${1:-}" in /*) ;; *) stop 'source : chemin absolu du dossier du dépôt' ;; esac
  if [ ! -f "$1/memory-server/server.js" ] || [ ! -f "$1/lib/memai/tools.js" ] || [ ! -f "$1/sync-worker/src/memory-purge.js" ]; then stop 'source invalide'; fi
}
valeur() { if [ -f "$ETC/service.env" ]; then sed -n "s/^$1=//p" "$ETC/service.env" | tail -n 1; fi; }
port() { local p; p="$(valeur MEMORY_PORT)"; [[ "$p" =~ ^[0-9]+$ ]] || stop 'service.env absent, ou MEMORY_PORT invalide'; dire "$p"; }
url_service() { local p; p="$(port)"; dire "http://127.0.0.1:$p"; }

# ---------------------------------------------------------------- synchro : toujours relancée
ARRETEE=0 SECOURS='' TMP=''
fin() {
  local rc=$?
  trap - EXIT INT TERM HUP; set +e
  if [ "$rc" != 0 ] && [ -n "$SECOURS" ]; then
    dire 'échec : état précédent remis' >&2
    (set -e; "$SECOURS") >&2
    ARRETEE=1
  fi
  if [ "$ARRETEE" = 1 ]; then systemctl start "$SYNC_UNIT" || dire "RELANCER À LA MAIN : systemctl start $SYNC_UNIT" >&2; fi
  if [ -n "$TMP" ]; then rm -rf "${TMP:?}"; fi
  exit "$rc"
}
trap fin EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP
arreter_synchro() { ARRETEE=1; systemctl stop "$SYNC_UNIT"; }
lancer_synchro() { ARRETEE=1; systemctl restart "$SYNC_UNIT"; ARRETEE=0; attendre "$SYNC_URL"; }
attendre() {
  local _
  for _ in $(seq 60); do if curl -fsS -m 2 "$1/health" >/dev/null 2>&1; then return 0; fi; sleep 1; done
  dire "pas de réponse : $1" >&2; return 1
}
# base D1 locale, sous le compte de la synchro ; synchro arrêtée avant
d1() {
  local maison; maison="$(getent passwd "$SYNC_USER" | cut -d: -f6)"
  (cd "$SYNC_DIR" && autre "$SYNC_USER" env HOME="$maison" WRANGLER_SEND_METRICS=false \
    node node_modules/wrangler/bin/wrangler.js d1 execute "$SYNC_DB" --local --persist-to "$SYNC_DATA" -c "$SYNC_CONFIG" "$@" >/dev/null)
}

# variables du Worker (.dev.vars) : les trois de la mémoire remplacées (avec) ou retirées (sans), les autres gardées telles
# quelles. Fichier remplacé d'un coup ; propriétaire et droits d'origine gardés, jamais lisible par les autres comptes
ecrire_vars() {
  local ancien='' neuf adresse secret
  sans_lien "$VARS"
  if sous "$QUI_VARS" test -e "$VARS"; then
    ancien="$(sous "$QUI_VARS" cat "$VARS")" # échec de lecture : arrêt ici, rien n'est écrit
    ancien="$(printf '%s\n' "$ancien" | grep -vE '^[[:space:]]*(export[[:space:]]+)?MEMORY_(URL|SECRET|MCP_URL)[[:space:]]*=' || true)"
  fi
  neuf="$ancien"
  if [ "$1" = avec ]; then
    adresse="$(url_service)"; secret="$(valeur MEMORY_SECRET)"
    [ "${#secret}" -ge 32 ] || stop 'MEMORY_SECRET absent : lancer « service » avant'
    neuf="$ancien${ancien:+$'\n'}MEMORY_URL=$adresse"$'\n'"MEMORY_SECRET=$secret"$'\n'"MEMORY_MCP_URL=$MCP_URL"
  fi
  # contenu passé par l'entrée standard, jamais en argument
  # shellcheck disable=SC2016
  printf '%s\n' "$neuf" | sous "$QUI_VARS" sh -c '
    set -e; umask 077; t="$(mktemp "$1.XXXXXX")"; trap "rm -f \"\${t:?}\"" EXIT
    if [ -e "$1" ]; then cp -p "$1" "$t"; elif [ "$(id -u)" = 0 ]; then chown "root:$2" "$t"; chmod 0640 "$t"; fi
    chmod g-w,o-rwx "$t"; cat >"$t"; mv -f "$t" "$1"' sh "$VARS" "$SYNC_USER"
}

# ---------------------------------------------------------------- code du Worker
# empreintes des fichiers d'un Worker et de lib/memai, lus sous le compte donné
empreinte() {
  # shellcheck disable=SC2016
  sous "$3" sh -c 'cd "$1" && find src web -type f -exec cksum {} + | LC_ALL=C sort; if [ -d "$2/memai" ]; then cd "$2" && find memai -type f -exec cksum {} + | LC_ALL=C sort; fi' sh "$1" "$2"
}
# archive (src, web, memai) lue sur l'entrée standard : préparée à côté, puis mise en place par renommage. L'ancien code peut
# appartenir à un autre compte : renommé d'abord, supprimé ensuite si possible
poser_worker() {
  # shellcheck disable=SC2016
  sous "$QUI_CODE" sh -c '
    set -e; umask 077; n="${1:?}/.csm-nouveau"
    rm -rf "${n:?}"; mkdir "$n"; mkdir -p "${2:?}"; tar -xf - -C "$n"
    if [ "$(id -u)" = 0 ]; then chown -R root:root "$n"; chmod -R u=rwX,go=rX "$n"; chmod 0755 "$2"; fi
    [ -d "$n/src" ]; [ -d "$n/web" ]
    change() { if [ -d "$2" ]; then mv "$2" "$2.ancien-$$"; fi; mv "$1" "$2"; rm -rf "${2:?}.ancien-$$" 2>/dev/null || echo "à supprimer : $2.ancien-$$" >&2; }
    for x in src web; do change "$n/$x" "${1:?}/$x"; done
    if [ -d "$n/memai" ]; then change "$n/memai" "${2:?}/memai"; fi
    rm -rf "${n:?}"' sh "$SYNC_DIR" "$LIBS"
}
remettre_worker() { # dernière archive gardée
  local b; b="$(cat "$OPT/worker/precedent")"
  [ -f "$b" ] || stop 'aucun Worker précédent gardé'
  poser_worker <"$b"
}
secours_activer() { systemctl stop "$SYNC_UNIT"; ecrire_vars sans; }
secours_worker() { systemctl stop "$SYNC_UNIT"; remettre_worker; }
secours_service() {
  if [ ! -s "$OPT/precedent" ]; then return 0; fi
  ln -sfn "$(cat "$OPT/precedent")" "$OPT/courant"; systemctl restart "$UNIT"
}

# ---------------------------------------------------------------- actions
action_service() {
  local s="$1" v noeud d garde
  source_ok "$s"
  noeud="$(command -v node)" || stop 'node introuvable (22 ou plus récent)'
  [ "$(node -p 'Number(process.versions.node.split(".")[0]) >= 22')" = true ] || stop 'node 22 ou plus récent attendu'
  sans_lien "$OPT"; sans_lien "$DATA"
  getent passwd "$COMPTE" >/dev/null || useradd --system --user-group --no-create-home --shell /usr/sbin/nologin "$COMPTE"
  install -d -m 0755 "$OPT" "$OPT/versions"
  install -d -m 0700 -o "$COMPTE" -g "$COMPTE" "$DATA"
  [ -f "$ETC/service.env" ] || install -m 0600 "$s/memory-server/deploy/service.env.exemple" "$ETC/service.env"
  chmod 0600 "$ETC/service.env"
  if [ -z "$(valeur MEMORY_SECRET)" ]; then
    TMP="$(mktemp "$ETC/.service.XXXXXX")"
    { grep -v '^MEMORY_SECRET=' "$ETC/service.env" || true; printf 'MEMORY_SECRET='; openssl rand -hex 32; } >"$TMP"
    mv -f "$TMP" "$ETC/service.env"; TMP=''
  fi
  port >/dev/null
  v="$OPT/versions/$(date +%Y%m%d-%H%M%S)-$$"
  install -d -m 0755 "$v" "$v/lib"
  cp -R "$s/memory-server" "$v/"; cp -R "$s/lib/memai" "$v/lib/"
  chown -R root:root "$v"; chmod -R u=rwX,go=rX "$v"
  # modèle posé avant le démarrage, sous le compte du service (512 Mo téléchargés la première fois, 128 Mo gardés)
  autre "$COMPTE" env MEMORY_DATA="$DATA" node "$v/memory-server/scripts/model.js"
  if [ -L "$OPT/courant" ]; then readlink "$OPT/courant" >"$OPT/precedent"; fi
  SECOURS=secours_service
  ln -sfn "$v" "$OPT/courant"
  sed "s#/usr/bin/node#$noeud#" "$s/memory-server/deploy/csm-memoire.service" >"$SYSTEMD/$UNIT"; chmod 0644 "$SYSTEMD/$UNIT"
  systemctl daemon-reload; systemctl enable "$UNIT"; systemctl restart "$UNIT"
  attendre "$(url_service)"
  SECOURS=''
  # versions gardées : celle en service et la précédente
  garde="$(cat "$OPT/precedent" 2>/dev/null || true)"
  for d in "$OPT"/versions/*; do if [ "$d" != "$v" ] && [ "$d" != "$garde" ]; then rm -rf "${d:?}"; fi; done
  dire 'service installé'
}
action_schema() {
  source_ok "$1"
  TMP="$(mktemp -d)"; chmod 0755 "$TMP"; install -m 0644 "$1/sync-worker/schema.sql" "$TMP/schema.sql"
  arreter_synchro
  d1 --file "$TMP/schema.sql"
  lancer_synchro
  dire 'schéma appliqué'
}
action_worker() {
  local s="$1" b d neuf place
  source_ok "$s"
  for d in "$SYNC_DIR" "$(dossier_libs)"; do sous "$QUI_CODE" test -w "$d" || stop "$QUI_CODE ne peut pas écrire dans $d : donner ce dossier à root ou à $SYNC_USER"; done
  neuf="$(empreinte "$s/sync-worker" "$s/lib" root)"; place="$(empreinte "$SYNC_DIR" "$LIBS" "$SYNC_USER")"
  if [ "$neuf" = "$place" ]; then lancer_synchro; dire 'Worker déjà en place'; return; fi
  install -d -m 0755 "$OPT"; install -d -m 0700 "$OPT/worker"
  b="$OPT/worker/$(date +%Y%m%d-%H%M%S)-$$.tar"
  # shellcheck disable=SC2016
  sous "$SYNC_USER" sh -c 'if [ -d "$2/memai" ]; then tar -cf - -C "$1" src web -C "$2" memai; else tar -cf - -C "$1" src web; fi' sh "$SYNC_DIR" "$LIBS" >"$b"
  dire "$b" >"$OPT/worker/precedent"
  arreter_synchro
  SECOURS=secours_worker
  tar -cf - -C "$s/sync-worker" src web -C "$s/lib" memai | poser_worker
  lancer_synchro
  SECOURS=''
  dire 'Worker posé'
}
action_activer() {
  local u; u="$(url_service)"
  attendre "$u"
  SECOURS=secours_activer
  ecrire_vars avec
  lancer_synchro
  SECOURS=''
  dire 'mémoire activée sur le serveur'
}
action_couper() { ecrire_vars sans; lancer_synchro; dire 'mémoire coupée, fiches gardées'
  dire "ATTENTION : les fiches lisibles restent sur ce serveur. Une désactivation ou une suppression de compte faite d'ici là"
  dire "est notée, et les fiches ne sont effacées qu'au retour de la fonction (« activer »). Pour tout effacer : retirer EFFACER"
}
action_retour() {
  [ -s "$OPT/worker/precedent" ] || stop 'aucun Worker précédent gardé'
  arreter_synchro
  ecrire_vars sans
  remettre_worker
  systemctl disable --now "$UNIT" || true
  lancer_synchro
  dire 'Worker précédent remis, service mémoire arrêté'
  dire "ATTENTION : les fiches lisibles restent sur ce serveur. Avec un Worker d'avant la 3.128, un compte ne peut plus désactiver"
  dire "la mémoire, et supprimer un compte n'efface pas ses fiches avant le retour de la fonction. Si cela dure : retirer EFFACER"
}
# fiches et index de tous les comptes (le modèle reste)
vider() {
  sans_lien "$DATA"
  if [ -d "$DATA" ]; then find "${DATA:?}" -mindepth 1 -maxdepth 1 ! -name model -exec rm -rf {} +; fi
}
OPTIONS_OFF='UPDATE csm_memory_opt SET enabled = 0; DELETE FROM csm_memory_tokens; DELETE FROM csm_oauth_grants; DELETE FROM csm_oauth_codes; DELETE FROM csm_memory_purge;'
action_apres_restauration() {
  # en cas d'échec, la synchro repart sans la mémoire : une option restaurée ne peut rien rallumer
  arreter_synchro
  SECOURS=secours_activer
  systemctl stop "$UNIT"
  vider
  d1 --command "$OPTIONS_OFF"
  systemctl start "$UNIT"
  attendre "$(url_service)"
  SECOURS=''
  lancer_synchro
  dire 'options coupées, accès effacés, fiches vidées : chaque compte peut réactiver la mémoire'
}
action_retirer() {
  [ "${1:-}" = EFFACER ] || stop 'efface toute la mémoire lisible : installer.sh retirer EFFACER'
  local ko=0
  arreter_synchro
  systemctl disable --now "$UNIT" || true
  ecrire_vars sans
  vider; rm -rf "${DATA:?}"
  d1 --command "$OPTIONS_OFF" || ko=1
  rm -rf "${OPT:?}/versions" "${OPT:?}/courant" "${OPT:?}/precedent"
  rm -f "${SYSTEMD:?}/${UNIT:?}" "${ETC:?}/service.env"
  systemctl daemon-reload
  lancer_synchro
  [ "$ko" = 0 ] || stop 'fiches effacées, mais options et accès encore dans la base : relance « retirer EFFACER »'
  dire 'mémoire retirée'
}
# shellcheck disable=SC2329 # fonctions appelées par teste
action_verifier() {
  local ko=0 o u x
  teste() { local t="$1"; shift; if "$@" >/dev/null 2>&1; then dire "ok  $t"; else dire "KO  $t"; ko=1; fi; }
  statut() { curl -s -m 10 -o /dev/null -w '%{http_code}' "$1"; }
  code() { [ "$(statut "$2")" = "$1" ]; }
  pas_code() { local c; c="$(statut "$2")" || return 1; [ "$c" != "$1" ]; }
  seul_local() {
    local l n=0; l="$(ss -Hltn "sport = :$(port)" | awk '{print $4}')"
    while read -r x; do case "$x" in 127.0.0.1:*) n=1 ;; *) return 1 ;; esac; done <<<"$l"
    [ "$n" = 1 ]
  }
  illisible() { [ -e "$1" ] && ! autre "$SYNC_USER" "$2" "$1"; }
  prive() { [ -f "$1" ] && [ -z "$(find "$1" -prune \( -perm -0004 -o -perm -0002 \))" ]; }
  o="${MCP_URL%/memory/mcp}"; u="$(url_service)"
  teste 'service actif' systemctl is-active "$UNIT"
  teste 'modèle présent' test -s "$DATA/model/model.i8"
  teste 'service : santé' code 200 "$u/health"
  teste 'service : appel non signé refusé' code 401 "$u/stats"
  teste 'service : écoute locale seulement' seul_local
  teste "fiches illisibles pour $SYNC_USER" illisible "$DATA" ls
  teste "réglages du service illisibles pour $SYNC_USER" illisible "$ETC/service.env" cat
  teste 'variables du Worker illisibles pour les autres comptes' prive "$VARS"
  teste 'Worker : santé' code 200 "$SYNC_URL/health"
  teste 'Worker : MCP présent (401)' code 401 "$SYNC_URL/memory/mcp"
  teste 'Worker : explorateur SQL local coupé (X_LOCAL_EXPLORER=false)' pas_code 200 "$SYNC_URL/cdn-cgi/local/explorer"
  teste 'public : explorateur et outils locaux fermés' pas_code 200 "$o/cdn-cgi/local/explorer"
  teste 'public : MCP (401)' code 401 "$MCP_URL"
  teste 'public : ressource' code 200 "$o/.well-known/oauth-protected-resource/memory/mcp"
  teste 'public : émetteur' code 200 "$o/.well-known/oauth-authorization-server"
  teste 'public : tâches planifiées fermées' pas_code 200 "$o/__scheduled"
  return "$ko"
}

usage() { sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
case "${1:-}" in
  service | schema | worker) [ -n "${2:-}" ] || usage ;;
  activer | verifier | couper | retour | apres-restauration | retirer) ;;
  *) usage ;;
esac
charger
cd / # le dossier courant peut être illisible pour les autres comptes
"action_${1//-/_}" "${2:-}"

-- 2026-12-23 (3.130.0) : effacement complet d'une machine : ordre signé, compte rendu.
-- Table nouvelle seulement (CREATE … IF NOT EXISTS) : rejouable, à appliquer AVANT le Worker ; l'ancien Worker l'ignore.
-- Base Turso : appliqué par la CI (scripts/turso-schema.mjs, depuis schema.sql). Serveur auto-hébergé : installer.sh schema.
-- D1 distante seulement : wrangler d1 execute csm-sync --remote --file=migrations/2026-12-23-effacement.sql

-- À côté de csm_wipes, une ligne par ordre signé ou en cours d'exécution. sig : signature du titulaire, faite avec une clé
-- tirée du code de synchro (le serveur la transmet, ne peut ni la fabriquer ni la vérifier) ; vide : données de CSM seulement.
-- proof : empreinte de la preuve à usage unique de la machine ; retirée dès le compte rendu reçu. failed : codes, sans
-- chemin ni contenu.
CREATE TABLE IF NOT EXISTS csm_wipe_orders (
  space    TEXT NOT NULL,
  dev      TEXT NOT NULL,
  at       INTEGER NOT NULL DEFAULT 0,  -- date signée
  sig      TEXT NOT NULL DEFAULT '',
  proof    TEXT,
  state    TEXT NOT NULL DEFAULT '',    -- started | done | partial | uninstalling
  scope    TEXT NOT NULL DEFAULT '',    -- portée que la machine dit exécuter : all | csm ; vide : version qui ne la dit pas
  failed   TEXT NOT NULL DEFAULT '',
  reported INTEGER,
  secours  TEXT NOT NULL DEFAULT '',    -- empreinte du code de secours qui l'a donné : lui seul, ou un code plus ancien, l'annule ou le change
  codeAt   INTEGER NOT NULL DEFAULT 0,  -- création de ce code
  PRIMARY KEY (space, dev)
);
CREATE UNIQUE INDEX IF NOT EXISTS csm_wipe_orders_proof ON csm_wipe_orders(proof);
-- Code de secours (src/security.js) : effacer une machine depuis la page Mon compte quand on n'en a plus aucune. h : empreinte de la
-- clé tirée du code ; le serveur ne connaît pas le code.
CREATE TABLE IF NOT EXISTS csm_rescue (
  space TEXT PRIMARY KEY,
  h     TEXT NOT NULL DEFAULT '',        -- vide : retiré
  at    INTEGER NOT NULL
);
-- codes remplacés ou retirés, chacun encore accepté jusqu'à son échéance
CREATE TABLE IF NOT EXISTS csm_rescue_old (
  space TEXT NOT NULL,
  h     TEXT NOT NULL,
  at    INTEGER NOT NULL,               -- création du code
  until INTEGER NOT NULL,
  PRIMARY KEY (space, h)
);

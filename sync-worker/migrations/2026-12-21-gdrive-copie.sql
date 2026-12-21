-- 2026-12-21 : copie Google Drive (tables nouvelles seulement ; aucune table existante touchée).
-- Base Turso (production) : appliqué par la CI au déploiement (scripts/turso-schema.mjs, depuis schema.sql).
-- Serveur auto-hébergé (workerd, wrangler dev --local) :
--   wrangler d1 execute csm-sync --local --persist-to <data> --file schema.sql -c <config>
-- D1 distante seulement : wrangler d1 execute csm-sync --remote --file=migrations/2026-12-21-gdrive-copie.sql
-- Copie Google Drive (facultative, GDRIVE_* configurés) : un compte Drive par espace.
CREATE TABLE IF NOT EXISTS csm_gdrive (
  space   TEXT PRIMARY KEY,
  tok     BLOB,                       -- jeton de rafraîchissement scellé (AES-GCM, clé dérivée de GDRIVE_KEY)
  acct    TEXT,                       -- HMAC du permissionId du compte Google (jamais l'identifiant lui-même)
  folder  TEXT,                       -- id du dossier Drive de la copie
  state   TEXT NOT NULL DEFAULT 'ok', -- ok | auth | full | error…
  since   INTEGER NOT NULL,
  at      INTEGER NOT NULL,
  last_ok INTEGER,                    -- dernière copie réussie (rattrapage)
  tried   INTEGER                     -- dernière tentative de rattrapage, réussie ou non (rotation)
);
-- Fichiers copiés : clé de l'objet → id du fichier Drive ; del = suppression à reporter sur Drive.
CREATE TABLE IF NOT EXISTS csm_gdrive_files (
  space TEXT NOT NULL,
  k     TEXT NOT NULL,
  fid   TEXT,
  del   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (space, k)
);
-- États OAuth en cours (empreinte de l'état, vérificateur PKCE chiffré, expiration).
CREATE TABLE IF NOT EXISTS csm_gdrive_states (
  h     TEXT PRIMARY KEY,
  space TEXT NOT NULL,
  ck    TEXT NOT NULL,
  exp   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS csm_gdrive_states_exp ON csm_gdrive_states(exp);

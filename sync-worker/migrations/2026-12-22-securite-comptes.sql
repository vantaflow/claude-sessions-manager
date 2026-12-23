-- 2026-12-22 (3.128.0) : contrôle d'accès des machines, codes retirés, sessions de navigateur, place des lignes, débits.
-- Tables nouvelles seulement (CREATE … IF NOT EXISTS) : rejouable, à appliquer AVANT le Worker ; l'ancien Worker les ignore.
-- Base Turso : appliqué par la CI (scripts/turso-schema.mjs, depuis schema.sql). Serveur auto-hébergé : installer.sh schema.
-- D1 distante seulement : wrangler d1 execute csm-sync --remote --file=migrations/2026-12-22-securite-comptes.sql

-- Clé propre à chaque machine, tirée par le serveur (POST /device) : empreinte seule. state : ok | pending (à approuver) |
-- gone (retirée de la liste, ou effacée : h vide). used : premier usage de la clé (avant, elle peut être redonnée).
CREATE TABLE IF NOT EXISTS csm_device_keys (
  space TEXT NOT NULL,
  dev   TEXT NOT NULL,
  h     TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT 'ok',
  name  TEXT NOT NULL DEFAULT '',
  at    INTEGER NOT NULL,
  used  INTEGER,
  PRIMARY KEY (space, dev)
);
-- Codes changés ou supprimés : empreintes des clés d'accès de l'espace, jamais réinscrites. « web:<lien> » : lien d'accès
-- web révoqué, jamais repris par un autre espace.
CREATE TABLE IF NOT EXISTS csm_revoked (
  h     TEXT PRIMARY KEY,
  space TEXT NOT NULL,
  at    INTEGER NOT NULL
);
-- Compteurs à fenêtre fixe (créations, essais, alertes) : k = sorte et sujet, win = numéro de la fenêtre.
CREATE TABLE IF NOT EXISTS csm_rate (
  k   TEXT PRIMARY KEY,
  win INTEGER NOT NULL,
  n   INTEGER NOT NULL,
  at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS csm_rate_at ON csm_rate(at);
-- Place des lignes de session d'un espace (suppressions comprises), recalculée à chaque écriture et la nuit.
CREATE TABLE IF NOT EXISTS csm_usage_rows (
  space TEXT PRIMARY KEY,
  bytes INTEGER NOT NULL
);
-- « Rester connecté » de la page Mon compte : k ouvre le code gardé chiffré dans ce navigateur (le serveur n'a pas le
-- chiffré, le navigateur n'a pas k) ; ligne retirée = navigateur déconnecté. h : empreinte du cookie.
CREATE TABLE IF NOT EXISTS csm_browser_sessions (
  h       TEXT PRIMARY KEY,
  space   TEXT NOT NULL,
  k       TEXT NOT NULL,
  created INTEGER NOT NULL,
  exp     INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS csm_browser_sessions_space ON csm_browser_sessions(space);
-- Sessions du backoffice (empreinte de leur identifiant) : la déconnexion les ferme vraiment.
CREATE TABLE IF NOT EXISTS csm_admin_sessions (
  h       TEXT PRIMARY KEY,
  created INTEGER NOT NULL,
  exp     INTEGER NOT NULL
);

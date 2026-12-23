-- S-07 (MCP distant, connexion OAuth). À appliquer AVANT de relancer le Worker : npx wrangler d1 execute csm-sync --remote
-- --file migrations/2026-12-22-memoire-oauth.sql, ou la même chose sur la base du serveur auto-hébergé. Rejouable.
-- Connexions OAuth au MCP distant de la mémoire IA, pour ChatGPT et Claude.ai :
-- aucune valeur de code ni de jeton, empreintes SHA-256 seulement.
CREATE TABLE IF NOT EXISTS csm_oauth_clients (
  id      TEXT PRIMARY KEY,   -- cli_<32 hex>
  name    TEXT NOT NULL,      -- nom déclaré par l'application, non vérifié
  uris    TEXT NOT NULL,      -- JSON des adresses de retour, comparées à l'identique
  created INTEGER NOT NULL,
  used    INTEGER             -- dernière connexion créée ou renouvelée ; NULL : jamais
);
CREATE TABLE IF NOT EXISTS csm_oauth_codes (
  h         TEXT PRIMARY KEY, -- sha256 du code
  grant_id  TEXT NOT NULL,    -- identifiant de la future connexion
  client    TEXT NOT NULL,
  space     TEXT NOT NULL,
  label     TEXT NOT NULL,
  uri       TEXT NOT NULL,    -- adresse de retour reçue
  challenge TEXT NOT NULL,    -- PKCE S256
  resource  TEXT NOT NULL,
  scope     TEXT NOT NULL,
  exp       INTEGER NOT NULL,
  used      INTEGER,          -- instant de l'échange ; la ligne est gardée jusqu'à exp : détection du rejeu
  taken     TEXT              -- empreinte de l'accès émis par l'échange qui a pris le code (un seul en parallèle)
);
CREATE TABLE IF NOT EXISTS csm_oauth_grants (
  id              TEXT PRIMARY KEY, -- 16 hex tirés au hasard : montré et révocable dans Mon compte
  space           TEXT NOT NULL,
  client          TEXT NOT NULL,
  label           TEXT NOT NULL,
  host            TEXT NOT NULL,    -- hôte de l'adresse de retour
  resource        TEXT NOT NULL,
  scope           TEXT NOT NULL,
  created         INTEGER NOT NULL,
  last_used       INTEGER,
  access_h        TEXT NOT NULL,    -- accès en vigueur
  access_exp      INTEGER NOT NULL,
  access_seen     INTEGER NOT NULL DEFAULT 0, -- 1 dès le premier usage de l'accès en vigueur
  prev_access_h   TEXT,             -- accès précédent, toléré quelques minutes après la rotation
  prev_access_exp INTEGER,
  family_h        TEXT NOT NULL,    -- partie fixe du renouvellement
  refresh_h       TEXT NOT NULL,    -- renouvellement en vigueur
  prev_h          TEXT,             -- renouvellement précédent
  prev_at         INTEGER,          -- instant où il a cessé d'être en vigueur
  rotated         INTEGER,          -- dernière rotation (entre dans le calcul des jetons)
  exp             INTEGER NOT NULL  -- fin du renouvellement
);
CREATE UNIQUE INDEX IF NOT EXISTS csm_oauth_grants_access ON csm_oauth_grants(access_h);
CREATE INDEX IF NOT EXISTS csm_oauth_grants_prev ON csm_oauth_grants(prev_access_h);
CREATE UNIQUE INDEX IF NOT EXISTS csm_oauth_grants_family ON csm_oauth_grants(family_h);
CREATE INDEX IF NOT EXISTS csm_oauth_grants_space ON csm_oauth_grants(space);
CREATE INDEX IF NOT EXISTS csm_oauth_grants_client ON csm_oauth_grants(client);

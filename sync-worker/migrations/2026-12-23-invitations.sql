-- 2026-12-23 (3.129.0) : inscription sur invitation, comptes à durée, approbation par machine.
-- Tables nouvelles seulement (CREATE … IF NOT EXISTS) : rejouable, à appliquer AVANT le Worker ; l'ancien Worker les ignore.
-- Base Turso : appliqué par la CI (scripts/turso-schema.mjs, depuis schema.sql). Serveur auto-hébergé : installer.sh schema.
-- D1 distante seulement : wrangler d1 execute csm-sync --remote --file=migrations/2026-12-23-invitations.sql

-- Valeurs propres à ce serveur : salt (sel des empreintes de machine ; perdu, toutes les machines sont à approuver de
-- nouveau) et since (première mise en service de SIGNUP=invite ou closed : début du délai des anciennes versions).
-- « suite:<espace> » : espace qui a remplacé celui-ci, effacé pour changer de code.
CREATE TABLE IF NOT EXISTS csm_server (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);
-- Codes d'invitation : empreinte seule, usage unique (used). exp : dernier jour pour s'inscrire.
CREATE TABLE IF NOT EXISTS csm_invitations (
  id       TEXT PRIMARY KEY,
  h        TEXT NOT NULL UNIQUE,
  person   TEXT NOT NULL,
  kind     TEXT NOT NULL,               -- ami | payant (existant : compte rendu)
  months   INTEGER NOT NULL DEFAULT 0,  -- durée d'accès en mois ; 0 : illimitée
  note     TEXT NOT NULL DEFAULT '',
  machine  TEXT NOT NULL DEFAULT '',    -- la seule machine admise (forme de csm_machines_ok) ; vide : la première qui s'en sert
  machines INTEGER NOT NULL DEFAULT 1,  -- machines du compte
  until    INTEGER,                     -- date de fin reprise d'un compte rendu (à la place de months)
  owner    TEXT NOT NULL DEFAULT '',    -- compte rendu : statut de propriétaire
  line     TEXT NOT NULL DEFAULT '',    -- compte rendu : sa lignée
  created  INTEGER NOT NULL,
  exp      INTEGER NOT NULL,
  used     INTEGER,
  space    TEXT,                        -- compte créé
  revoked  INTEGER
);
CREATE INDEX IF NOT EXISTS csm_invitations_space ON csm_invitations(space);
-- Comptes suivis. Un compte sans ligne est un compte d'avant les invitations : gardé, sans date de fin.
CREATE TABLE IF NOT EXISTS csm_accounts (
  space    TEXT PRIMARY KEY,
  person   TEXT NOT NULL DEFAULT '',
  kind     TEXT NOT NULL DEFAULT 'existant', -- existant | ami | payant
  until    INTEGER,                     -- fin d'accès (ms) ; NULL : illimité
  machines INTEGER NOT NULL DEFAULT 0,  -- machines admises sans approbation
  base     INTEGER NOT NULL DEFAULT 0,  -- machines en service au changement de code : jamais moins de places
  held     INTEGER NOT NULL DEFAULT 0,  -- 1 : aucune place libre (changement de code demandé sans machine reconnue)
  trusted  INTEGER NOT NULL DEFAULT 1,  -- changement de code demandé par : 1 une machine reconnue, 0 le code seul, 2 approuvé
  owner    TEXT NOT NULL DEFAULT '',    -- valeur d'OWNER_SPACE dont ce compte est la suite (changement de code)
  prev     TEXT NOT NULL DEFAULT '',    -- pas encore en service : compte qu'il remplacera à son premier usage
  next     TEXT NOT NULL DEFAULT '',    -- compte qui l'a remplacé
  act      TEXT NOT NULL DEFAULT '',    -- marque de la mise en service
  hold     INTEGER NOT NULL DEFAULT 0,  -- pas encore en service : gardé jusque-là
  line     TEXT NOT NULL DEFAULT '',    -- premier compte de la lignée (changements de code, compte rendu) : un seul actif par lignée
  replaced INTEGER,                     -- remplacé par un nouveau code : lecture seule
  gone     INTEGER,                     -- espace supprimé : le droit au compte reste, l'administrateur peut le rendre
  told     INTEGER NOT NULL DEFAULT 0,  -- fin signalée à l'administrateur : 1 lecture seule, 2 accès fermé
  at       INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS csm_accounts_prev ON csm_accounts(prev);
-- Machines d'un compte, à côté de leur clé (csm_device_keys). fp : empreinte de l'empreinte matérielle reçue (jamais un
-- numéro de série), « s<marque>:… » si MACHINE_SECRET y est mêlé ; '' : aucune valeur utilisable ; NULL : pas encore reçue. need = 'place' : hors du nombre prévu,
-- à approuver par l'administrateur ; 'neuve' : ajoutée sans approbation chez le propriétaire, à confirmer. was : machine remplacée (réinstallation), dont la clé tombe à l'approbation.
CREATE TABLE IF NOT EXISTS csm_machines (
  space TEXT NOT NULL,
  dev   TEXT NOT NULL,
  fp    TEXT,
  os    TEXT NOT NULL DEFAULT '',
  need  TEXT NOT NULL DEFAULT '',
  was   TEXT NOT NULL DEFAULT '',
  src   TEXT NOT NULL DEFAULT '',     -- empreinte de l'adresse de la demande
  at    INTEGER NOT NULL,
  PRIMARY KEY (space, dev)
);
CREATE INDEX IF NOT EXISTS csm_machines_fp ON csm_machines(space, fp);
-- Machines admises d'avance (empreinte, ou identifiant affiché par l'app : 16 caractères). src : invitation | suite (changement de code),
-- comptées dans le nombre prévu ; admin : en plus.
CREATE TABLE IF NOT EXISTS csm_machines_ok (
  space TEXT NOT NULL,
  fp    TEXT NOT NULL,
  src   TEXT NOT NULL,
  at    INTEGER NOT NULL,
  PRIMARY KEY (space, fp)
);

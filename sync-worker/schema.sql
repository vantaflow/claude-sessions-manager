-- Une ligne par session synchronisée. Les conversations (csm_transcripts, morceaux dans R2) arrivent
-- chiffrées par l'app : le serveur ne peut pas les lire.
-- space = empreinte SHA-256 du code de synchro : chaque code est un espace isolé.
CREATE TABLE IF NOT EXISTS csm_sessions (
  space     TEXT NOT NULL,
  uid       TEXT NOT NULL,      -- syncId, identique sur toutes les machines
  data      TEXT NOT NULL,      -- JSON : nom, dossier portable, modèle, groupe, couleur…
  updatedAt INTEGER NOT NULL,   -- horloge de la machine qui a modifié (last-write-wins)
  deleted   INTEGER NOT NULL DEFAULT 0,
  origin    TEXT NOT NULL DEFAULT '',
  rev       INTEGER NOT NULL,   -- compteur du serveur : curseur de pull indépendant des horloges
  PRIMARY KEY (space, uid)
);
CREATE INDEX IF NOT EXISTS csm_sessions_rev ON csm_sessions(space, rev);

-- Espaces créés par POST /spaces : empreinte de la clé d'accès (ou du code, avant la 3.8) ; ipHash limite les créations.
CREATE TABLE IF NOT EXISTS csm_spaces (
  space     TEXT PRIMARY KEY,
  createdAt INTEGER NOT NULL,
  ipHash    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS csm_spaces_created ON csm_spaces(createdAt);

-- Conversation en vigueur de chaque session : version (HMAC du contenu, calculé par l'app) et nombre de morceaux.
CREATE TABLE IF NOT EXISTS csm_transcripts (
  space     TEXT NOT NULL,
  uid       TEXT NOT NULL,      -- syncId de la session
  cid       TEXT NOT NULL,      -- identifiant de la conversation Claude Code
  ver       TEXT NOT NULL,
  chunks    INTEGER NOT NULL,
  size      INTEGER NOT NULL,   -- octets chiffrés
  updatedAt INTEGER NOT NULL,   -- date de modification du transcript sur la machine qui l'a envoyé
  origin    TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (space, uid)
);

-- Morceaux chiffrés (1 Mo au plus) : le contenu est dans R2 (clé <space>/<uid>/<ver>/<n>) ; ici, seulement
-- leur liste (pour vérifier qu'une version est complète et effacer les anciennes) et leur taille.
CREATE TABLE IF NOT EXISTS csm_parts (
  space TEXT NOT NULL,
  uid   TEXT NOT NULL,
  ver   TEXT NOT NULL,
  n     INTEGER NOT NULL,
  size  INTEGER NOT NULL,
  at    INTEGER NOT NULL,       -- date d'envoi : les morceaux jamais validés sont effacés après une heure
  ok    INTEGER NOT NULL DEFAULT 0, -- 1 = version validée (PUT /transcripts/<uid>), 0 = en attente
  PRIMARY KEY (space, uid, ver, n)
);
CREATE INDEX IF NOT EXISTS csm_parts_at ON csm_parts(at);
CREATE INDEX IF NOT EXISTS csm_parts_pending ON csm_parts(space, ok);

-- Place occupée par espace (octets de tous les morceaux présents), tenue à jour à chaque morceau reçu :
-- évite de relire toutes les lignes pour vérifier les limites.
CREATE TABLE IF NOT EXISTS csm_usage (
  space TEXT PRIMARY KEY,
  bytes INTEGER NOT NULL DEFAULT 0
);

-- Clés d'accès rattachées à un espace créé avant la 3.8 (POST /spaces/link) : empreinte -> espace.
CREATE TABLE IF NOT EXISTS csm_auth (
  auth  TEXT PRIMARY KEY,
  space TEXT NOT NULL
);

-- 3.64 : accès web au pilotage à distance (lien personnel + mot de passe). Le serveur ne garde que l'empreinte de
-- la preuve tirée du mot de passe et l'enveloppe chiffrée de la clé web (illisible sans le mot de passe).
CREATE TABLE IF NOT EXISTS csm_web (
  w         TEXT PRIMARY KEY,   -- identifiant du lien (aléatoire, pas l'espace)
  space     TEXT NOT NULL,
  dev       TEXT NOT NULL,      -- machine pilotée
  salt      TEXT NOT NULL,
  iter      INTEGER NOT NULL,
  verifier  TEXT NOT NULL,      -- SHA-256 de la preuve
  envelope  TEXT NOT NULL,
  fails     INTEGER NOT NULL DEFAULT 0,
  failAt    INTEGER NOT NULL DEFAULT 0,
  gen       INTEGER NOT NULL DEFAULT 1,
  updatedAt INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS csm_web_space ON csm_web(space);

-- 3.92 : sécurité. Espaces bloqués par l'administrateur (tout accès refusé), ordres d'effacement à distance d'une
-- machine (exécutés à sa prochaine requête : 410 « wipe »), machines vues (identifiant et nom envoyés par l'app,
-- pour le backoffice et l'effacement ciblé), libellés de l'administrateur, tentatives de connexion au backoffice.
CREATE TABLE IF NOT EXISTS csm_blocked (
  space  TEXT PRIMARY KEY,
  at     INTEGER NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  origin TEXT NOT NULL DEFAULT 'admin' -- 3.94 : « admin » ou « compte » (l'utilisateur, page Mon compte)
);
CREATE TABLE IF NOT EXISTS csm_wipes (
  space  TEXT NOT NULL,
  dev    TEXT NOT NULL,
  at     INTEGER NOT NULL,
  origin TEXT NOT NULL,              -- « machine » (une autre machine de l'espace) ou « admin »
  done   INTEGER,                    -- effacement confirmé par la machine
  PRIMARY KEY (space, dev)
);
CREATE TABLE IF NOT EXISTS csm_devices (
  space TEXT NOT NULL,
  dev   TEXT NOT NULL,
  name  TEXT NOT NULL DEFAULT '',
  seen  INTEGER NOT NULL,
  ver   TEXT NOT NULL DEFAULT '',     -- 3.94 : version de CSM (en-tête x-csm-version)
  PRIMARY KEY (space, dev)
);
-- nom choisi par l'utilisateur dans CSM (3.93, en-tête x-csm-user) : affiché dans le backoffice tant qu'aucun libellé n'est posé
CREATE TABLE IF NOT EXISTS csm_space_names (
  space TEXT PRIMARY KEY,
  name  TEXT NOT NULL,
  seen  INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS csm_admin_labels (
  space TEXT PRIMARY KEY,
  label TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS csm_admin_tries (
  ip TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS csm_admin_tries_at ON csm_admin_tries(at);

-- 3.94 : page Mon compte (chaque utilisateur gère son espace) et backoffice étendu.
-- Machines coupées une à une (par l'utilisateur ou l'administrateur) : 403 { blocked, device } à chaque requête.
CREATE TABLE IF NOT EXISTS csm_device_blocks (
  space  TEXT NOT NULL,
  dev    TEXT NOT NULL,
  at     INTEGER NOT NULL,
  origin TEXT NOT NULL,              -- « admin » ou « compte »
  reason TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (space, dev)
);
-- Journal des actions (connexions au backoffice, blocages, effacements, place, salons fermés) : 90 jours.
CREATE TABLE IF NOT EXISTS csm_audit (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  at     INTEGER NOT NULL,
  actor  TEXT NOT NULL,              -- « admin », « compte », « machine », « serveur »
  ip     TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  space  TEXT NOT NULL DEFAULT '',
  dev    TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS csm_audit_at ON csm_audit(at);
-- Place maximale propre à un espace (octets), à la place de la limite par défaut du stockage.
CREATE TABLE IF NOT EXISTS csm_quota (
  space TEXT PRIMARY KEY,
  bytes INTEGER NOT NULL
);
-- Salons créés (depuis la 3.94) : espace créateur et date, pour la liste du backoffice.
CREATE TABLE IF NOT EXISTS csm_salons (
  id    TEXT PRIMARY KEY,
  space TEXT NOT NULL,
  at    INTEGER NOT NULL
);
-- 3.95 : nom donné à une machine depuis la page Mon compte (prioritaire sur le nom envoyé par l'app).
CREATE TABLE IF NOT EXISTS csm_device_labels (
  space TEXT NOT NULL,
  dev   TEXT NOT NULL,
  label TEXT NOT NULL,
  PRIMARY KEY (space, dev)
);
CREATE INDEX IF NOT EXISTS csm_salons_space ON csm_salons(space);
-- 3.96 : codes de contact courts (Collaboration). Le serveur ne garde que l'empreinte du code et l'invitation chiffrée
-- avec une clé tirée du code (il ne peut pas la lire) ; usage unique, 24 h au plus ; essais limités par adresse.
CREATE TABLE IF NOT EXISTS csm_invites (
  h     TEXT PRIMARY KEY,
  space TEXT NOT NULL,
  blob  TEXT NOT NULL,
  exp   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS csm_invites_space ON csm_invites(space);
CREATE TABLE IF NOT EXISTS csm_invite_tries (
  ip TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS csm_invite_tries_at ON csm_invite_tries(at);

-- 17/12 : contenu des salons hors des Durable Objects (qui ne gardent que les connexions en direct).
-- Accès (empreinte de la clé), date de création et de fermeture de chaque salon.
CREATE TABLE IF NOT EXISTS csm_salon_meta (
  id TEXT NOT NULL,
  k  TEXT NOT NULL,
  v  TEXT NOT NULL,
  PRIMARY KEY (id, k)
);
-- Messages chiffrés par les apps (500 gardés, 30 jours) ; seq croissant par salon.
CREATE TABLE IF NOT EXISTS csm_salon_msgs (
  id  TEXT NOT NULL,
  seq INTEGER NOT NULL,
  at  INTEGER NOT NULL,
  m   TEXT NOT NULL,
  d   TEXT NOT NULL,
  PRIMARY KEY (id, seq)
);
CREATE INDEX IF NOT EXISTS csm_salon_msgs_at ON csm_salon_msgs(at);
-- Fichiers en transit (24 h au plus) : liste ici, morceaux chiffrés dans le stockage (clé salon-<id>/<f>/<n>).
CREATE TABLE IF NOT EXISTS csm_salon_files (
  id   TEXT NOT NULL,
  f    TEXT NOT NULL,
  n    INTEGER NOT NULL,
  m    TEXT NOT NULL,
  at   INTEGER NOT NULL,
  size INTEGER NOT NULL,
  PRIMARY KEY (id, f, n)
);
CREATE INDEX IF NOT EXISTS csm_salon_files_at ON csm_salon_files(at);
-- Petites données de l'objet de chaque espace (accès web chiffrés, demandes, tickets) : owner = identifiant de l'objet.
CREATE TABLE IF NOT EXISTS csm_kv (
  owner TEXT NOT NULL,
  k     TEXT NOT NULL,
  v     TEXT NOT NULL,
  at    INTEGER NOT NULL,
  PRIMARY KEY (owner, k)
);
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

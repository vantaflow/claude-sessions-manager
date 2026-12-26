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

-- Option « mémoire IA lisible par le serveur » par compte (migrations/2026-12-21-memoire-option.sql).
CREATE TABLE IF NOT EXISTS csm_memory_opt (
  space   TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 0, -- 1 : le serveur garde une copie lisible de la mémoire IA (exposé « on »)
  since   INTEGER,                    -- passage à l'état actuel
  at      INTEGER NOT NULL            -- dernière écriture
);
-- Effacements demandés au service mémoire et pas encore confirmés (migrations/2026-12-22-memoire-purge.sql) : repris
-- toutes les 5 minutes et la nuit ; ligne retirée quand le service a effacé les fiches.
CREATE TABLE IF NOT EXISTS csm_memory_purge (
  space TEXT PRIMARY KEY,
  at    INTEGER NOT NULL            -- désactivation ou suppression du compte : identifie la demande
);
-- Débit des routes /memory par espace (migrations/2026-12-21-memoire-debit.sql) : un compteur par espace et par sorte
-- (read : recherches et lectures, write : PUT de fiches) sur une fenêtre d'une minute ; au-delà, 429.
CREATE TABLE IF NOT EXISTS csm_memory_rate (
  space TEXT NOT NULL,
  kind  TEXT NOT NULL,                -- read | write | jeton:<id> | tokens | usage | creations, oauth (fenêtre d'une heure) ;
                                      -- space « oauth|… » : bornes de /oauth par adresse et en tout (fenêtre d'une heure)
  win   INTEGER NOT NULL,             -- numéro de la fenêtre (minutes depuis l'époque Unix)
  n     INTEGER NOT NULL,             -- appels dans la fenêtre
  PRIMARY KEY (space, kind)
);
-- Jetons « lecture mémoire » d'un compte, pour d'autres IA (migrations/2026-12-22-memoire-jetons.sql) : empreinte seule.
CREATE TABLE IF NOT EXISTS csm_memory_tokens (
  h         TEXT PRIMARY KEY,              -- sha256 du jeton
  space     TEXT NOT NULL,
  label     TEXT NOT NULL DEFAULT '',      -- nom donné par le titulaire (« Vibe »…)
  created   INTEGER NOT NULL,
  last_used INTEGER,                       -- dernier usage, écrit au plus une fois par minute
  kind      TEXT NOT NULL DEFAULT 'jeton', -- jeton : créé depuis Mon compte ; autres sortes réservées (OAuth : csm_oauth_grants)
  exp       INTEGER                        -- expiration (ms) ; NULL : jamais
);
CREATE INDEX IF NOT EXISTS csm_memory_tokens_space ON csm_memory_tokens(space);
-- Connexions OAuth au MCP distant de la mémoire IA, pour ChatGPT et Claude.ai (migrations/2026-12-22-memoire-oauth.sql) :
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

-- 3.128.0 : contrôle d'accès des machines, codes retirés, sessions de navigateur, place des lignes, débits
-- (migrations/2026-12-22-securite-comptes.sql, mêmes tables).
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

-- 3.129.0 : invitations, comptes à durée, approbation par machine (migrations/2026-12-23-invitations.sql, mêmes tables).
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

-- remboursements reçus, par transaction (src/billing.js)
CREATE TABLE IF NOT EXISTS csm_refunds (
  id     TEXT PRIMARY KEY,
  tx     TEXT NOT NULL,
  amount INTEGER NOT NULL,
  at     INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS csm_refunds_tx ON csm_refunds (tx);
-- Offres réduites par le client, avec plus d'ordinateurs que permis : trois jours pour choisir (src/billing.js, trimPlaces). line :
-- lignée du compte (le délai suit un changement de code) ; extra : nombre d'ordinateurs admis en plus avant la réduction, gardé.
CREATE TABLE IF NOT EXISTS csm_over (
  line  TEXT PRIMARY KEY,
  sub   TEXT NOT NULL,
  since INTEGER NOT NULL,
  extra INTEGER NOT NULL DEFAULT 0
);
-- Montées d'offre annoncées, paiement pas encore reçu : signalées au bout d'une heure.
CREATE TABLE IF NOT EXISTS csm_rise (
  sub      TEXT PRIMARY KEY,
  machines INTEGER NOT NULL,
  at       INTEGER NOT NULL
);

-- 3.130 : effacement complet d'une machine (ordre signé, compte rendu).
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
-- 24/12 : abonnements payés chez Creem (src/billing.js), facultatif
CREATE TABLE IF NOT EXISTS csm_billing (
  sub      TEXT PRIMARY KEY,            -- abonnement Creem
  customer TEXT NOT NULL DEFAULT '',
  product  TEXT NOT NULL,
  machines INTEGER NOT NULL,
  person   TEXT NOT NULL DEFAULT '',
  email    TEXT NOT NULL DEFAULT '',
  status   TEXT NOT NULL,               -- actif | résilié | paiement refusé | terminé | en pause | remboursement | litige
  until    INTEGER NOT NULL,            -- fin de la période payée, plus 3 jours
  stop     INTEGER NOT NULL DEFAULT 0,  -- période remboursée : un paiement jusque-là ne rouvre pas l'accès
  invite   TEXT NOT NULL,               -- invitation créée (csm_invitations.id)
  at       INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS csm_billing_invite ON csm_billing(invite);
-- Gestes de l'administrateur sur un compte payant, ou temps gratuit restant au moment de s'abonner (src/billing.js) : un paiement
-- ne les efface plus. line : lignée du compte. until : accès au moins jusque-là (0 : aucun geste ; NULL : illimité) ; machines : au moins
-- tant d'ordinateurs, jusqu'à mend (0 : sans fin).
CREATE TABLE IF NOT EXISTS csm_gifts (
  line     TEXT PRIMARY KEY,
  until    INTEGER DEFAULT 0,
  machines INTEGER NOT NULL DEFAULT 0,
  mend     INTEGER NOT NULL DEFAULT 0
);
-- Code d'accès envoyé par e-mail après un paiement (src/billing.js) : avancement de l'envoi, par abonnement.
CREATE TABLE IF NOT EXISTS csm_billing_mail (
  sub   TEXT PRIMARY KEY,
  due   INTEGER NOT NULL,            -- pas de nouvel essai avant
  tries INTEGER NOT NULL,
  sent  INTEGER NOT NULL DEFAULT 0   -- envoyé à ; -1 : abandonné, alerte donnée
);

-- Entrée du propriétaire dans l’administration depuis Mon compte (src/owner-entry.js) :
-- code de synchro, puis code reçu par mail une fois par navigateur. Un seul propriétaire : une seule adresse.
CREATE TABLE IF NOT EXISTS csm_owner_mail (
  one  INTEGER PRIMARY KEY CHECK (one = 1),
  mail TEXT NOT NULL,
  at   INTEGER NOT NULL
);
-- Codes à usage unique (empreintes seulement). kind : 'mail' (adresse actuelle), 'neuf' (nouvelle adresse à confirmer, dans mail), 'secours'.
CREATE TABLE IF NOT EXISTS csm_owner_codes (
  h    TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  mail TEXT NOT NULL DEFAULT '',
  exp  INTEGER NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0
);
-- Navigateurs confirmés ('navigateur', un an), billets vers l'administration ('billet', une minute, une fois) et sessions ouvertes ainsi
-- ('session'). space : compte du propriétaire à ce moment ; code de synchro changé depuis, plus rien n'est valable.
CREATE TABLE IF NOT EXISTS csm_owner_passes (
  h    TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  space TEXT NOT NULL,
  exp  INTEGER NOT NULL
);
-- Fiches chiffrées par le plugin « Mémoire pour Claude Code » (src/notes.js) : le serveur n'a pas la clé.
CREATE TABLE IF NOT EXISTS csm_notes (
  space   TEXT NOT NULL,
  id      TEXT NOT NULL,             -- identifiant de la session Claude Code
  updated INTEGER NOT NULL,
  gone    INTEGER NOT NULL DEFAULT 0, -- supprimée : ne revient jamais
  blob    TEXT NOT NULL,             -- AES-256-GCM, base64 ; '' si supprimée
  size    INTEGER NOT NULL,
  seq     INTEGER NOT NULL,          -- ordre d'écriture dans le compte
  PRIMARY KEY (space, id)
);
CREATE INDEX IF NOT EXISTS csm_notes_seq ON csm_notes(space, seq);

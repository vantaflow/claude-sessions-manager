-- À appliquer AVANT le Worker ; rejouable. Entrée du propriétaire dans l'administration depuis Mon compte (src/owner-entry.js) :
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

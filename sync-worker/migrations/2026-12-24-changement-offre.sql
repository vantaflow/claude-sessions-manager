-- À appliquer AVANT le Worker (sans ces tables, un remboursement reçu échoue et Creem le renvoie) ; rejouable.
-- Remboursements reçus, par transaction : un mois remboursé en plusieurs fois est reconnu comme remboursé en entier (src/billing.js).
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

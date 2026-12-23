-- Abonnements payés chez Creem (src/billing.js). À appliquer avant le Worker ; rejouable. Sans réglage CREEM_*, rien ne change.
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

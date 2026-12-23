-- À appliquer AVANT le Worker (sans cette table, tous les paiements reçus échouent) ; rejouable.
-- Gestes de l'administrateur sur un compte payant, ou temps gratuit restant au moment de s'abonner (src/billing.js) : un paiement
-- ne les efface plus. line : lignée du compte. until : accès au moins jusque-là (0 : aucun geste ; NULL : illimité) ; machines : au moins
-- tant d'ordinateurs, jusqu'à mend (0 : sans fin).
CREATE TABLE IF NOT EXISTS csm_gifts (
  line     TEXT PRIMARY KEY,
  until    INTEGER DEFAULT 0,
  machines INTEGER NOT NULL DEFAULT 0,
  mend     INTEGER NOT NULL DEFAULT 0
);

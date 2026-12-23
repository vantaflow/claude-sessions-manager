-- Code d'accès envoyé par e-mail après un paiement (src/billing.js) : avancement de l'envoi, par abonnement.
-- À appliquer avant le Worker ; rejouable. Sans RESEND_API_KEY ni MAIL_FROM, rien n'est envoyé.
CREATE TABLE IF NOT EXISTS csm_billing_mail (
  sub   TEXT PRIMARY KEY,
  due   INTEGER NOT NULL,            -- pas de nouvel essai avant
  tries INTEGER NOT NULL,
  sent  INTEGER NOT NULL DEFAULT 0   -- envoyé à ; -1 : abandonné, alerte donnée
);

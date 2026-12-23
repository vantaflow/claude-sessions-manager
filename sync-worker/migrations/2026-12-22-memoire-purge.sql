-- S-06 (désactivation complète). À appliquer AVANT de relancer le Worker : npx wrangler d1 execute csm-sync --remote
-- --file migrations/2026-12-22-memoire-purge.sql, ou la même chose sur la base du serveur auto-hébergé. Rejouable.
-- Effacements demandés au service mémoire et pas encore confirmés (service arrêté, disque en erreur) : repris toutes les
-- 5 minutes et la nuit. La ligne est retirée quand le service a effacé les fiches.
CREATE TABLE IF NOT EXISTS csm_memory_purge (
  space TEXT PRIMARY KEY,
  at    INTEGER NOT NULL            -- désactivation ou suppression du compte : identifie la demande
);

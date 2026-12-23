-- 2026-12-21 : option « mémoire IA lisible par le serveur » par compte (table nouvelle seulement ; aucune table
-- existante touchée). Base Turso (production) : appliqué par la CI au déploiement (scripts/turso-schema.mjs, depuis
-- schema.sql). Serveur auto-hébergé : wrangler d1 execute csm-sync --local --persist-to <data> --file schema.sql -c <config>
-- D1 distante seulement : wrangler d1 execute csm-sync --remote --file=migrations/2026-12-21-memoire-option.sql
-- Changée seulement par le titulaire (page Mon compte, /account/memory), jamais par l'administrateur ; défaut : off.
CREATE TABLE IF NOT EXISTS csm_memory_opt (
  space   TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 0, -- 1 : le serveur garde une copie lisible de la mémoire IA (exposé « on »)
  since   INTEGER,                    -- passage à l'état actuel
  at      INTEGER NOT NULL            -- dernière écriture
);

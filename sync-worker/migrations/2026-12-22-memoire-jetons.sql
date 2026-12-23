-- 2026-12-22 : jetons « lecture mémoire » par compte, pour d'autres IA (Vibe, scripts) ; table nouvelle seulement, aucune
-- table existante touchée. Base Turso (production) : appliqué par la CI au déploiement (scripts/turso-schema.mjs, depuis
-- schema.sql). Serveur auto-hébergé : wrangler d1 execute csm-sync --local --persist-to <data> --file schema.sql -c <config>
-- D1 distante seulement : wrangler d1 execute csm-sync --remote --file=migrations/2026-12-22-memoire-jetons.sql
-- Seule l'empreinte du jeton est gardée : sa valeur n'est montrée qu'une fois, à la création (src/memory-routes.js).
CREATE TABLE IF NOT EXISTS csm_memory_tokens (
  h         TEXT PRIMARY KEY,              -- sha256 du jeton
  space     TEXT NOT NULL,
  label     TEXT NOT NULL DEFAULT '',      -- nom donné par le titulaire (« Vibe »…)
  created   INTEGER NOT NULL,
  last_used INTEGER,                       -- dernier usage, écrit au plus une fois par minute
  kind      TEXT NOT NULL DEFAULT 'jeton', -- jeton : créé depuis Mon compte ; autres sortes réservées (OAuth)
  exp       INTEGER                        -- expiration (ms) ; NULL : jamais
);
CREATE INDEX IF NOT EXISTS csm_memory_tokens_space ON csm_memory_tokens(space);

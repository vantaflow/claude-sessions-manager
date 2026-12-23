-- 2026-12-21 : débit des routes /memory par espace (revue sécurité de S-02 : service mémoire à un fil, partagé) ;
-- table nouvelle seulement, aucune table existante touchée. Base Turso (production) : appliqué par la CI au déploiement
-- (scripts/turso-schema.mjs, depuis schema.sql). Serveur auto-hébergé : wrangler d1 execute csm-sync --local --persist-to <data> --file schema.sql -c <config>
-- D1 distante seulement : wrangler d1 execute csm-sync --remote --file=migrations/2026-12-21-memoire-debit.sql
-- Une ligne par espace et par sorte (read : recherches et lectures, write : PUT de fiches), fenêtre d'une minute.
CREATE TABLE IF NOT EXISTS csm_memory_rate (
  space TEXT NOT NULL,
  kind  TEXT NOT NULL,                -- read | write
  win   INTEGER NOT NULL,             -- numéro de la fenêtre (minutes depuis l'époque Unix)
  n     INTEGER NOT NULL,             -- appels dans la fenêtre
  PRIMARY KEY (space, kind)
);

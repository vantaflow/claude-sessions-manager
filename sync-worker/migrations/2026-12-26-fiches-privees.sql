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

-- 3.94 : qui a bloqué l'espace (« admin » : seul l'administrateur débloque ; « compte » : l'utilisateur, page Mon compte).
ALTER TABLE csm_blocked ADD COLUMN origin TEXT NOT NULL DEFAULT 'admin';

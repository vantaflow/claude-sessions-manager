# Vérification finale indépendante — chantier p1a-socle (agent verificateur), sorties enregistrées par la session principale

## Passage 1 (HEAD cad20a7) — NON CONFORME
Barrière et suite relancées : npm run lint 0 erreur (3 avertissements de départ) ; oxlint 0 erreur (13 avertissements sur lignes antérieures, git blame) ; envintel 62 / 61 / 0 / 1 ignoré ; motifs Environnement / tests du projet / Chantier 11 / 11 ; npm test 410 / 408 / 0 / 2 ignorés. Critères d'acceptation S-01..S-05 prouvés par test (tableau du rapport), sauf S-05 c2. Registre : 31 lignes closes, corrections vérifiées dans le code. Mutation : brut 71,02 %, retenu 72,4 %. Sécurité : aucun haute ouvert. Diff : aucun hors périmètre, secret, chemin personnel, attribution.
- VER-1 · moyenne — CI macOS / Windows jamais lancée (S-05 c2).
- VER-2 · basse — survivants MUT2 / MUT3 absents du registre, justifications de MUT3-1 / MUT3-2 inexactes (équivalents).
- VER-3 · basse — liste des équivalents restée hors dépôt.
- VER-4 · basse — pas de preuve finale après f931a6a, extraits filtrés, pas de sortie Sonar.
- VER-5 · basse — C-31 « rejeté » décrit une modification.
- VER-6 · basse — D-3 annonce une section e2e absente du code.
- VER-7 · basse — carte du site sans route ni contrat.

## Passage 2, relance ciblée (HEAD 891c45e) — CONFORME
VER-1 levé : run 50545091280 sur cb388ec, tous les jobs verts (server macOS 410 / 408 / 0 / 2 ; server Windows 410 / 401 / 0 / 9 ; app macOS 85 / 85 ; app Windows 85 / 84 / 0 / 1), release ignoré. Corrections VER-2..7 faites. Commits depuis le passage 1 : un seul changement de code (budget non unref, défaut réel sous Node 22), tests adaptés à Windows, rien hors périmètre ; envintel 62 / 61 / 0 / 1 ; lint 0 erreur.
Écarts basses restants (corrigés ensuite par la session principale) : VER-8 D-3 contradictoire ; VER-9 MUT3-1 / MUT3-2 décrits différemment entre registre et rapport ; VER-10 équivalent :448 caduc depuis le retrait de unref ; VER-11 preuve npm test antérieure au dernier code (le run CI couvre le code final) ; VER-12 lien vers ce fichier absent ; VER-13 tableau du registre coupé.

VÉRIFICATION : CONFORME

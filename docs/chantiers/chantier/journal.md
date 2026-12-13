# Chantier — journal

format: 1
lancé par : utilisateur

| date | étape | état | fait / décidé | preuve | durée |
|---|---|---|---|---|---|
| 2026-12-12 | cadrer | fait | Brief ; hypothèses H-1 à H-6 ; lot 1 = méthode + commandes + agents. Nom « Chantier » et fusion de forge/livrer validés par l'utilisateur. | `brief.md` | 15 min |
| 2026-12-12 | concevoir | fait | Plugin par `--plugin-dir` ; décisions D-1 à D-11 après débat avec Mistral (Vibe, 13 objections, toutes prises en compte). Décisions validées par l'utilisateur ; D-3 réécrite : validation automatique (portes), publication seule sur accord. | `conception.md` (section Débat) | 30 min |
| 2026-12-12 | découper | suspendu | 8 stories (25 → 27 points), 3 epics. Porte du vérificateur : 1er passage échoué (8 P0, corrigés), 2e passage échoué sur 1 P0 de forme (S-02 à 6 critères, corrigé). Règle D-3 : deux échecs → arrêt et compte rendu à l'utilisateur. | `conception.md` (Débat), commits 14ec26a et suivant | 35 min |
| 2026-12-12 | découper | fait | Reprise après compte rendu ; D-3 étendue (publication sans demander, écarts de forme hors échec). Rythme : enchaîner les stories. | `conception.md`, `stories/` | 5 min |
| 2026-12-12 | réaliser S-01 | fait | Plugin `plugin/chantier` chargé par `--plugin-dir` (réglage `chantier`), ligne de contexte, livré avec l’app. | `claude plugin validate plugin/chantier` → « ✔ Validation passed » ; `node --test --test-name-pattern="Chantier : plugin|contexte CSM"` → pass 2, fail 0 | 15 min |
| 2026-12-12 | réaliser S-07 | fait | 4 rôles : concepteur, developpeur, verificateur, mistral (lecture seule sauf developpeur). | `node --test --test-name-pattern="Chantier : skills" test/party.test.js` → pass 1, fail 0 ; `claude plugin details chantier` → Agents (4) | 10 min |
| 2026-12-12 | réaliser S-02 à S-06 | fait | Skills methode, chantier, cadrer, concevoir, decouper, realiser, verifier, livrer (règles des critères d'acceptation contrôlées par le test de structure). | `claude plugin validate plugin/chantier` → « ✔ Validation passed » ; `claude plugin details chantier` → Skills (8), ~1 550 jetons permanents | 35 min |
| 2026-12-13 | vérifier | en cours | Relecture du vérificateur : 1 bloquant, 7 importants, 7 mineurs. Cycle 1 de correction : copies bornées (volume, délai, verrou, dépôts imbriqués, git 2.40), fins de ligne via checkout pour les fichiers inchangés, texte des demandes hors de git, noms de fichiers piégés refusés sous Windows, connexion au plus 1 fois par 24 h, plugin seulement si Claude Code connaît --plugin-dir, /chantier:<étape>, publication auto seulement pour un chantier lancé par l’utilisateur. | `node --test --test-name-pattern="revenir avant|Chantier|connexion Claude|hooks : route directe|coffre : chargé"` → pass 8 | 40 min |
| 2026-12-13 | vérifier | fait | Suites complètes sur le code corrigé ; 1 échec instable de la synchro (passe seul, hors chantier) → amélioration à faire : stabiliser « synchro : ancien espace ». | `node --test test/party.test.js test/memai.test.js` → pass 94 fail 0 ; `node --test test/server.test.js` → pass 175 fail 1 (instable, passe seul) ; `node --test test/app.test.js` → pass 72 fail 0 | 30 min |

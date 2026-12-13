# Skills et agents fournis avec CSM — journal

format: 1
lancé par : utilisateur

| date | étape | état | fait / décidé | preuve | durée |
|---|---|---|---|---|---|
| 2026-12-13 | cadrer | fait | brief : plugin csm, 8 skills, 4 agents, création dans la fenêtre Skills | brief.md | 10 min |
| 2026-12-13 | concevoir | fait | approche plugin --plugin-dir ; 4 P0 de Mistral traités (Bash retiré des agents de lecture, règle de push unique, noms /csm:, --plugin-dir répétable vérifié) | conception.md § Débat | 15 min |
| 2026-12-13 | decouper | fait | 5 stories (11 points) ; porte du vérificateur passée, écarts de forme corrigés | stories/S-01…S-05 ; « PORTE : PASSÉE » | 10 min |
| 2026-12-13 | realiser S-01 | fait | plugin csm chargé (2e --plugin-dir), réglage csmTools, ligne de contexte, case dans Réglages | node --test « Skills et agents de CSM|Chantier : plugin|réglages » : pass 11 fail 0 | 15 min |
| 2026-12-13 | realiser S-02 | fait | 8 skills + 4 agents (Bash seulement pour testeur), en-têtes YAML entre guillemets ; /api/skills liste aussi les plugins livrés (chantier, csm) | node --test : pass 5 fail 0 ; claude plugin validate plugin/csm : « Validation passed » | 25 min |
| 2026-12-13 | realiser S-03 | fait | POST /api/skills (skill/agent, perso/dossier, 400/409, refus à distance), agents listés (@nom, @plugin:nom) | node --test « création d’un skill|Skills et agents de CSM|skills » : pass 6 fail 0 | 15 min |
| 2026-12-13 | realiser S-04 | fait | fenêtre Skills : « ＋ Créer » (formulaire, erreur gardée), agents listés et « Utilise l’agent … pour : » ; course corrigée dans le test palette @ | node --test test/app.test.js : pass 79 fail 0 | 30 min |
| 2026-12-13 | realiser S-05 | fait | CHANGELOG 3.115.0, README (puce + section), site, guide, traductions | npm run guide : 22 sections | 10 min |
| 2026-12-13 | verifier | en cours | relecture du vérificateur : 1 bloquant (en-tête « autre machine » forgeable) + 5 importants corrigés (clé du relais en mémoire, pr réservé à l’utilisateur, Azure sans push, publier vérifie le propriétaire, noms de machine avec espaces) + mineurs | node --test (tests touchés) : pass 11 fail 0 | 40 min |
| 2026-12-13 | verifier | fait | suites complètes après corrections | node --test serveur : pass 281 fail 0 ; app : pass 80 fail 0 | 30 min |
| 2026-12-13 | livrer | fait | version 3.115.0, tag v3.115.0, poussée sur main et feat/native | git tag v3.115.0 | 5 min |
| 2026-12-13 | livrer | repris | CI macOS : fiche du projet effacée par une actualisation pendant la saisie (vrai défaut) corrigée ; 3.115.0 non publiée → 3.115.1 | test « fiche du projet » : échoue sans la correction, passe avec | 20 min |

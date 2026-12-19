# Lot P1a — socle : Environment Intelligence — rapport final

**Verdict** : VÉRIFICATION : CONFORME (rapports/verificateur-final.md, passage 2).

## Livré
- `lib/envintel.js` : détection de la machine (runtimes, gestionnaires de paquets, build, qualité, mutation, navigateurs, bases, conteneurs) et d'un projet (fichiers de configuration, empreintes, outils, commande de test), sondes sûres (sans shell, arguments constants, dossier neutre, environnement minimal, budget 15 s), cache machine 1 h / projet par empreinte, recommandations (test, mutation, E2E, base de test, agents en parallèle) sans rien installer, `report()` conforme au contrat.
- `lib/engineering.js` : route `GET /api/engineering/environment` (dossier autorisé sur chemin réel, session d'origine vérifiée), outil MCP `environnement`.
- Contrat `docs/schemas/environment.schema.json` (api.engineering 1) + `environment.d.ts`.
- `lib/proc.js` (killTree, pickEnv) partagé avec le mode party ; `lib/tests.js` : lecture sûre (descripteur, ≤ 1 Mo, liens vers fichier suivis).
- Chantier : cadrer / methode lisent l'outil `environnement` d'abord.
- Documentation : README, site, docs/extensions.md, CHANGELOG 3.125.0.

## Preuves
- Suite complète : 410 tests, 408 réussis, 0 échec, 2 ignorés (départ : 345 / 344 / 0 / 1).
- CI release.yml run 50545091280 : macOS et Windows, suites server et app vertes (preuves/S-05/ci.md).
- Mutation : 72,4 % (brut 71,0 %), seuil 70 % (rapports/mutation.md).
- Audits : 34 constats, tous clos (constats.md) ; sécurité : aucun haute ni moyenne ouvert.

## Risques acceptés et améliorations
- C-6 : machine toujours détectée en entier (cache 1 h) ; C-22 : detect synchrone (borné) ; C-24 : X-CSM-From et jeton des hooks commun → jeton signé par session à faire pour toutes les routes ; C-34 : survivants de mutation sur bornes et textes.
- Méthode : la relance ciblée de la porte du découpage a fonctionné (porte passée au 1er passage) ; la CI doit être lancée avant la vérification finale (à intégrer à `verifier`).

## Retour arrière
Version 3.124.1 ; `DATA/envintel/` est un cache supprimable ; sans le module engineering, la route renvoie 404, l'outil MCP passe en erreur et Chantier revient aux commandes de détection.

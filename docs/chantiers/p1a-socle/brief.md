# Lot P1a — socle : Environment Intelligence — brief

## 1. Problème
La détection de l'environnement est éparpillée (`lib/tests.js` commande de test, `lib/devtools.js` outils, `lib/sonar.js` dotnet/MSBuild, `lib/config.js` claude/node) et Chantier la refait à la main à chaque `cadrer` (commandes `command -v`, `--version`). Résultat : des écarts entre modules, des sondes répétées, aucun moyen pour les sessions, Chantier et les futures extensions Engineering (lot P1b, prérequis) de lire une seule source fiable.

## 2. Pour qui
Les sessions Claude (dont Chantier), le panneau des tests, les extensions Engineering à venir ; indirectement l'utilisateur (choix d'outils adaptés à sa machine, aucune installation surprise).

## 3. Objectif
Un module unique `lib/envintel.js` qui décrit la machine et un projet (présence et versions seulement), mis en cache, exposé par une route et un outil MCP `environnement`, avec des **recommandations** (commande de test, outil de mutation, lanceur E2E, base de test locale, nombre d'agents parallèles) ; contrat publié en JSON Schema versionné.

## 4. Périmètre
- Détection : OS, architecture, cœurs, RAM totale/libre, runtimes (node, python, dotnet, java, go, rust, ruby, php), gestionnaires de paquets (npm, pnpm, yarn, bun, pip, uv, poetry, maven, gradle, cargo, nuget), outils build/test/lint (git, make, just, eslint, oxlint, ruff, shellcheck, actionlint…), mutation (Stryker installé dans le projet, mutmut, PIT via pom/gradle), E2E (Playwright du projet, navigateurs installés : Chrome, Edge, Firefox, Safari + safaridriver), bases locales (sqlite3, psql/postgres, sqlcmd/LocalDB, mysql, mongod, redis-server), Docker signalé seulement s'il est présent.
- Détection **paresseuse par section**, **cache** par machine (PATH, 1 h) et par projet (empreinte des fichiers de configuration), sondes en parallèle bornées avec délai court, hors du fil principal (processus enfants asynchrones).
- **Recommandations** (choix automatique) : ordre outil installé → commande proposée à l'utilisateur, qui accepte le téléchargement (taille indiquée) → limitation expliquée ; Docker jamais choisi par défaut ; rien installé.
- Exposition : `GET /api/engineering/environment?cwd=&sections=&refresh=`, outil MCP `environnement` (csm-memoire), schéma `docs/schemas/environment.schema.json` (`api.engineering: 1`) + `docs/schemas/environment.d.ts`.
- Migration progressive sans changement de comportement : `lib/tests.js` (détection de la commande de test) passe par envintel ; les skills Chantier (`cadrer`, `methode`) lisent l'outil `environnement` quand il existe, sinon leurs commandes actuelles.
Hors périmètre (lots suivants, D-0) : bus d'événements, orchestrateur, Permission Manager, index `node:sqlite` (aucun consommateur réel avant P1b/P1c — arbitrage I) ; migration de `sonar.js` et `devtools.js` (notée, P1b) ; installation d'outils.

## 5. À valider en priorité
- H-1 : State/Event/Permission/Orchestrator et l'index `node:sqlite`, cités par la spécification pour P1a, sont **reportés** à P1b/P1c où ils auront un consommateur (principe I de la confrontation §10 : « événements obligatoires limités à ceux qu'un consommateur réel lit »). P1a = Environment Intelligence + contrat.

## 6. Hypothèses
- H-1 : voir § 5.
- H-2 : présence et version seulement ; aucune variable d'environnement lue en valeur, aucun contenu de fichier de configuration renvoyé (seulement « présent »), aucun chemin de secret.
- H-3 : PATH des sondes = PATH du serveur enrichi des dossiers usuels (Homebrew, /usr/local/bin, ~/.local/bin, ~/.dotnet/tools, ~/.cargo/bin, dossier des outils de CSM), comme les sessions le voient.
- H-4 : délai par outil (3 s par défaut, 10 s pour java, dotnet, gradle, maven), au plus 8 sondes en cours en même temps ; budget global de 15 s par requête : au-delà, les sections non finies sont rendues « incomplètes ».
- H-5 : cache disque `DATA/envintel/` (machine.json, projets/<sha1 du dossier>.json) ; invalidation : PATH changé, 1 h écoulée (machine), empreinte de config changée (projet), `refresh=1`.
- H-6 : les navigateurs sont détectés par leurs emplacements standard (macOS /Applications, Windows Program Files, Linux binaires), jamais lancés.

## 7. Critères de réussite
1. Une requête renvoie un rapport conforme au schéma (validé par un test) pour la machine et pour un dossier de projet.
2. Deux requêtes successives : la seconde vient du cache (aucune sonde relancée) ; un lockfile modifié invalide la section projet.
3. Aucune valeur d'environnement ni contenu sensible dans le rapport (test avec des variables piégées).
4. Les recommandations suivent l'ordre installé → proposé avec accord → limitation, sans Docker par défaut et sans rien installer.
5. Un outil absent ou une sonde qui dépasse son délai donne « absent » / « délai dépassé », jamais une erreur de la route.
6. Le panneau des tests détecte la même commande qu'avant (tests existants verts).
7. Une session obtient le rapport par l'outil MCP `environnement` ; `cadrer` s'en sert.
8. macOS, Windows et Linux : sondes adaptées (where/which, emplacements des navigateurs) ; CI macOS et Windows verte.

## 8. Existant réutilisé
`lib/config.js` (`which`, `resolveClaude`, `addBinDirToPath`), `lib/tests.js` (`detect`), `lib/devtools.js` (dossier des outils), `lib/memai/mcp.js` (outils MCP), `route()`/protections de server.js, `test/server.test.js` (startServer).

## 9. Propositions d'amélioration
- Fort / rapide : afficher l'environnement dans les Réglages (lecture seule) — P2.
- Moyen : bench du coût des sondes (P1d).

## 10. Niveau
2 — nouveau module, nouveau contrat (route, outil MCP, schéma), plusieurs epics ; aucun écran nouveau (niveau 3 non justifié).

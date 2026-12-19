# Lot P1a — conception

## Approches
| | A. Module `lib/envintel.js` asynchrone (sondes execFile en parallèle bornée), cache disque JSON | B. Worker thread dédié qui fait les sondes en synchrone | C. Étendre `lib/config.js` |
|---|---|---|---|
| Simplicité | haute | moyenne | haute mais mélange démarrage et diagnostic |
| Risque | faible | moyen (worker, messages) | moyen (config chargé partout, synchrone) |
| Mac / Windows / Linux | oui | oui | oui |
| Hors fil principal | oui (processus enfants asynchrones) | oui | non |
**Choix : A.**

## Décisions
- D-0 : P1a limité à Environment Intelligence + contrat ; bus, orchestrateur, Permission Manager et index `node:sqlite` reportés à P1b/P1c (H-1, principe I).
- D-1 : `lib/envintel.js` exporte `createEnvIntel({ DATA, toolsDir, run? })` → `{ machine({refresh}), project(dir, {sections, refresh}), recommend(dir), report(dir, opts) }` ; `run` injectable (tests).
- D-2 : sonde = `execFile(bin, args fixes, { timeout, windowsHide, shell: false })`, au plus 8 sondes en cours ; Windows : D-15 ; délais : D-16. Les sondes tournent dans un dossier neutre vide, **jamais** avec cwd = projet ; PATH relatif ignoré ; `GOTOOLCHAIN=local`, corepack sans réseau (SEC-1). Les outils du projet (D-4) se détectent par présence de fichiers, sans exécution.
- D-3 (amendée à la réalisation : pas de section `e2e` — l'E2E se lit dans `browsers`, les outils du projet et `recommendations.e2e`) : catalogue déclaratif des outils `{ id, section, bins[], versionArgs, parse }` ; sections : `system`, `runtimes`, `packages`, `build`, `quality`, `mutation`, `e2e`, `browsers`, `databases`, `containers`.
- D-4 : section `project(dir)` : fichiers de configuration présents (liste fixe : package.json, lockfiles, *.csproj/sln, pyproject, pom.xml, build.gradle, Cargo.toml, go.mod, playwright.config.*, stryker.conf.*, docker-compose.*), empreinte sha256 de leur contenu (jamais le contenu rendu), outils du projet (node_modules/.bin/stryker, @playwright/test, mutmut dans un venv), commande de test (via `tests.detect`).
- D-5 : rapport `{ api: { engineering: 1 }, generatedAt, machine: {...}, project?: {...}, recommendations: {...}, limitations: [] }` ; chaque outil `{ present, version?, status: 'ok'|'absent'|'timeout'|'error' }` ; **jamais de chemin** (ni de l'outil, ni du projet) : seulement présence et version.
- D-6 : cache `DATA/envintel/machine.json` (clé : PATH + plateforme ; 1 h) et `DATA/envintel/projects/<sha1(dir)>.json` (clé : empreinte des fichiers de config) ; écriture atomique ; `refresh` force.
- D-7 : recommandations : `test` (commande du projet), `mutation` (Stryker si installé dans le projet / mutmut / PIT, sinon « proposer : npx stryker (≈ 60 Mo) avec accord », sinon limitation), `e2e` (Playwright du projet + navigateur système Chrome > Edge > Firefox > WebKit déjà téléchargé ; Safari via safaridriver seulement s'il est activé), `testDb` (même moteur que la prod installé en local > SQLite pour les tests indépendants du moteur, avec mention), `parallelAgents` (formule remplacée par D-22), `docker: 'présent, jamais par défaut' | 'absent'`.
- D-8 : route `GET /api/engineering/environment?cwd=&sections=&refresh=1` (pipeline de protection existant) ; `cwd` doit être un dossier existant **sous le dossier personnel** ou celui d'une session ouverte, sinon 400 générique ; aucune lecture hors de la liste de fichiers de config.
- D-9 : outil MCP `environnement` (csm-memoire) : paramètres `dossier` (défaut : dossier de la session), `sections`, `rafraichir` ; renvoie un résumé lisible + le JSON.
- D-10 : contrat `docs/schemas/environment.schema.json` (JSON Schema 2020-12) + `docs/schemas/environment.d.ts` ; un test valide un rapport réel contre le schéma (validateur minimal maison pour le sous-ensemble utilisé, aucune dépendance ajoutée).
- D-11 : une seule source pour la commande de test : `detect` reste dans `lib/tests.js`, exportée ; envintel l'importe (sens unique, `lib/tests.js` ne charge pas envintel) ; comportement identique.
- D-12 : Chantier : `cadrer` et `methode` lisent d'abord l'outil `environnement` (section Environnement remplie depuis son résumé, en citant l'outil), repli sur les commandes actuelles si l'outil est absent.
- D-13 : PATH des sondes = PATH du serveur + dossiers usuels existants (H-3) + dossier des outils de CSM, dédoublonnés.

## Composants touchés
Nouveaux : lib/envintel.js, docs/schemas/environment.schema.json, docs/schemas/environment.d.ts, test/envintel.test.js. Modifiés : server.js (module chargé + route), lib/tests.js, lib/memai/mcp.js, plugin/chantier/skills/{cadrer,methode}/SKILL.md, package.json (test), README, docs/index.html, CHANGELOG, docs/extensions.md (mention du contrat).

## Barrière build et qualité (après chaque story)
1. `npm run lint` → 0 erreur (3 avertissements de départ tolérés, aucun nouveau).
2. `oxlint <fichiers modifiés>` → 0 erreur.
3. `node --test --test-force-exit test/envintel.test.js` et `node --test --test-force-exit --test-name-pattern="[Ee]nvironnement|tests du projet|Chantier" test/server.test.js test/party.test.js` → vert.
4. Story finale : `npm test` complet → aucun nouvel échec par rapport au départ.
5. Analyse Sonar intégrée à CSM en fin de tour → rien de nouveau.

## Migration et retour arrière
Aucune migration de données : `DATA/envintel/` est un cache régénérable (supprimable). `lib/tests.js` garde la même fonction de détection. Retour arrière : version précédente ; l'outil MCP absent → Chantier revient à ses commandes.

## Risques
Sécurité (exécution de programmes, fuite de valeurs) → D-2, D-5, D-8, tests avec variables piégées ; chantier **sensible : sécurité**. Perf → D-2, D-6. Portabilité → D-2, D-13, CI.

## Décisions ajoutées après le second avis
- D-14 : `testDb` ne lit **aucun** contenu de fichier : moteurs de base installés en local (présence, version) + SQLite ; la note dit « choisir le même moteur que la production, à confirmer d'après le projet » (Mistral 1).
- D-15 : Windows : `.exe` exécuté directement ; `.cmd`/`.bat` seulement si le chemin rendu par `where` ne contient que lettres, chiffres, espace et `_ \ : . ( ) -` (aucun `%`, `&`, `^`, `!`, `"`), via `cmd.exe /d /s /c "<chemin>" --version` avec arguments constants ; sinon présent sans version. Aucun argument ne vient jamais du projet ni du client (Mistral 2).
- D-16 : catalogue P1a réduit (environ 30 outils, liste dans `lib/envintel.js`), délai par outil (3 s, 10 s pour java/dotnet/gradle/mvn), budget global 15 s, section « incomplete » au-delà (Mistral 3).
- D-17 : une seule règle `allowedDir(dir)` (existant, sous le dossier personnel, ou dossier d'une session ouverte) ; l'outil MCP passe par la même route HTTP, donc par la même règle (Mistral 4).
- D-18 : validité du cache projet par mtime + taille des fichiers de config ; sha256 calculé seulement quand mtime/taille changent (Mistral 6).
- D-19 : `which` asynchrone propre à envintel (parcours du PATH avec PATHEXT sous Windows) ; `lib/config.js` inchangé (Mistral 7).
- D-20 : validateur JSON Schema minimal pour les mots-clés utilisés (type, required, properties, additionalProperties, enum, items, const) **et** tests négatifs prouvant qu'il refuse des rapports invalides ; aucune dépendance ajoutée (Mistral 8).
- D-21 : Sonar exclu du catalogue P1a ; il reste détecté par `lib/sonar.js` jusqu'à sa migration (Mistral 10).
- D-22 : `parallelAgents = max(1, min(floor(cœurs/2), 4, floor(RAM totale Go / 4)))` ; RAM libre donnée à part, hors recommandation (Mistral basse).
- D-23 : cache illisible → ignoré et recalculé ; `refresh=1` au plus une fois par minute et par dossier (sinon cache) ; Safari/safaridriver sondés seulement sous macOS (Mistral basses).
- D-24 : `cadrer` vérifie `api.engineering` (1 attendu ; plus récent → utiliser ce qui est compris et le noter) (Mistral basse).

## Décisions ajoutées à la correction des audits
- D-25 (amende brief § 4 « paresseuse par section ») : la machine est toujours détectée en entier, une fois par heure (cache), parce que les recommandations dépendent de toutes les sections ; `sections` filtre la sortie et **saute l'analyse du projet** si `project` n'est pas demandé (constat C-6).
- D-26 (amende D-11) : `tests.detect` suit les liens vers un fichier ordinaire (comportement d'avant) et lit sur le descripteur ouvert, sans attendre sur un tube, 1 Mo au plus ; un lien vers un périphérique, un tube ou un fichier trop gros ne fait rien lire (C-1, C-2).
- D-27 : environnement des sondes = liste propre à envintel (`PROBE_ENV`, avec JAVA_HOME et ProgramFiles), `killTree` dans `lib/proc.js` partagé avec le mode party (C-8) ; dossier courant des sondes dans `DATA/envintel/cwd` (0700, vérifié avant réutilisation), `YARN_IGNORE_PATH=1` (C-14) ; outils de CSM pris dans `ctx.devToolsDir()` à chaque calcul (C-9).
- D-28 : commande de test, PIT et E2E recommandés « installés » seulement si leur outil l'est ; Firefox système → build Playwright proposée avec accord (C-3, C-18).

## Débat
- Mistral · 1 testDb lit la config. Claude · acceptée → D-14.
- Mistral · 2 cmd.exe pour .cmd. Claude · acceptée en partie → D-15.
- Mistral · 3 catalogue × délais. Claude · acceptée → D-16, H-4.
- Mistral · 4 deux politiques cwd. Claude · acceptée → D-17.
- Mistral · 5 barrière non figée. Claude · acceptée : barrière collée dans l'état des lieux avant S-01.
- Mistral · 6 hash à chaque requête. Claude · acceptée → D-18.
- Mistral · 7 which synchrone. Claude · acceptée → D-19.
- Mistral · 8 validateur maison. Claude · acceptée → D-20.
- Mistral · 9 CI non mentionnée. Claude · rejetée : `.github/workflows/release.yml` lance les suites server (`npm test`) et app sous macOS et Windows (lignes 18-62) ; ajouté à l'état des lieux.
- Mistral · 10 Sonar en double. Claude · acceptée → D-21.
- Mistral · basses : D-22, D-23, D-24 ; H-1 dédoublonné ; npx = téléchargement → brief § 4 précisé ; paramètres MCP en français : rejetée, les outils de csm-memoire ont déjà des paramètres français (`dossier`, `nombre`, `depuis`).
Porte : aucune objection haute ouverte.

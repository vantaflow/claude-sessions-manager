# Lot P1a — état des lieux

Commit analysé : 949a9d4 (main). Empreintes sha256 (16) : package.json 9d5be7230ef447a7, package-lock.json c771d31f5141349c.

## Environnement
Commandes : `uname -sm`, `sysctl -n hw.ncpu`, `vm_stat`, `node --version`, `npm --version`, `command -v <outil>` (présence et version seulement).
Darwin arm64, 8 cœurs, ~2,5 Go de RAM libre ; Node v24.3.0, npm 11.12.0 ; claude, vibe, oxlint, shellcheck, actionlint, sqlite3 présents ; sonar-scanner absent (analyse Sonar intégrée à CSM) ; Docker absent ; Stryker absent du projet (npx dans une copie jetable possible) ; Playwright + Electron pour test:app.

## Barrière de départ
Commandes (949a9d4, Mac) : `npm run lint` puis `npm test`.
```
0 errors and 3 warnings potentially fixable with the `--fix` option.

✖ 3 problems (0 errors, 3 warnings)
ℹ tests 345
ℹ pass 344
ℹ fail 0
ℹ skipped 1
```
Dette de départ : 3 avertissements eslint existants ; aucun échec.

## Cartographie
- `lib/config.js` : `which` (57, execFileSync where/which), `whichAll` (77), `resolveClaude` (97), `claudeVersion` (139), `addBinDirToPath`. Synchrone, au démarrage.
- `lib/tests.js` : `detect(root)` (45) — indices par fichier (package.json, justfile, Makefile, Cargo, go.mod, .NET, Python, Gradle, Maven, Dart) ; appelée par `state(s)` (68) ; routes /api/sessions/:id/tests (79-90).
- `lib/devtools.js` : outils fournis par CSM (7 outils), dossier `DATA/tools`, PLAT par OS/arch.
- `lib/sonar.js` : `commandDirs` (52), recherche dotnet / MSBuild (Visual Studio) — détection spécifique, non migrée dans ce lot.
- `lib/noderunner.js` : Node de secours.
- `lib/memai/mcp.js` : serveur MCP stdio, outils déclarés (13-55), appels au serveur par `get(path, body)` http 127.0.0.1 (62), `call(name)` (74).
- server.js : `route()` (1384), protections (hostOk, jeton, maître, distant), liste des modules chargés (1851).
- Chantier : `plugin/chantier/skills/cadrer/SKILL.md` (section Environnement par commandes), `methode` (Détecter avant d'utiliser).
- Tests : test/server.test.js (startServer, api), modèle de test unitaire par fichier dans package.json scripts.test.

## CI
`.github/workflows/release.yml` : matrice macOS et Windows, suites `server` (`npm test`, 2e passe en cas d'échec) et `app` (`npm run test:app`), lignes 18-62.

## Zones à risque
- **Sécurité** (chantier sensible : sécurité) : sondes = exécution de programmes du PATH (arguments fixes, jamais de shell, jamais d'entrée utilisateur dans la commande) ; risque de fuite de valeurs d'environnement ou de contenu de fichiers dans le rapport ; `cwd` fourni par le client (traversée : seulement lecture d'existence de fichiers de config connus).
- Performance : sondes lentes (java, dotnet au premier lancement) → délai et cache.
- Portabilité : where/which, extensions .exe/.cmd, emplacements des navigateurs.

## Tests de caractérisation
`lib/tests.js detect` : couverte par les tests serveur existants du panneau des tests (server.test.js, « tests du projet ») ; ajouter des cas unitaires figés avant migration (S-04).

## Outil de mutation
Stryker (JS) via npx dans un worktree jetable ; sinon limitation.

## Capacités supplémentaires
Aucune (liste vide).

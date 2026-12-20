# Claude · Audit adversarial du lot P1b

Diff `main...HEAD` (feat/p1b-extensions). Rapport de l'agent adversarial (lecture seule ; mesures `node -e` et reproduction de synchro dans un dossier temporaire), recopié par la session principale.

Total : 1 haute, 2 moyennes, 5 basses.

## ADV-1 · haute · lib/extensions.js:317, 327-337 (appelé par lib/sync.js:581)

La synchro publie `plain(e)` sans `engineering` ; `putExtension` compare octet par octet, réécrit le fichier local sans le bloc et désactive l'extension. Effet de ping-pong entre machines si l'utilisateur réactive. Reproduction : `putExtension(listSyncExtensions()[0].ext, true, 'B')` sur une importée avec bloc → bloc absent, extension désactivée. Même constat que ARC-1.

Correctif : garder le bloc local quand le reçu n'en a pas, avant écriture et comparaison ; test de synchro A↔B.

## ADV-2 · moyenne · lib/extensions.js:68, lib/engineering.js:220-233, methode/SKILL.md:101

L'id d'une capacité n'est unique que dans son extension et peut reprendre un nom de rapport de Chantier (`securite`, `adversarial`…) : sortie écrite dans `rapports/securite-S-nn.md` (écrasement ou mélange avec une sortie non fiable) ; deux extensions avec le même id, l'une confidentielle → règle de confidentialité rattachée au mauvais rapport.

Correctif : refuser les ids réservés ; signaler et dédoublonner les ids en double entre extensions ; ou préfixer les sorties par l'extension.

## ADV-3 · moyenne · lib/engineering.js:63, 107-116

Budget en paires motif × fichier, pas en coût. Mesuré : 1 extension de 30 capacités adverses → 876 ms par appel ; 4 extensions → 3 260 ms (réaliste : 70 ms). Budget partagé dans l'ordre : une extension en tête neutralise les déclencheurs des suivantes. Même constat que SEC-3.

Correctif : budget en opérations de caractères, segments bornés à 255, budget par extension.

## ADV-4 · basse · lib/envintel.js:114-117, lib/extensions.js:45

Windows : `psql.exe` déclaré est cherché en `psql.exe.exe`. Et `CMD_NAME` accepte `.`/`..` refusés par `hasCommand` (ARC-4).

## ADV-5 · basse · lib/engineering.js:79, 282

Un paramètre `files` unique est découpé sur les virgules : `docs/a,b.md` → `docs/a` et `b.md`.

## ADV-6 · basse · lib/glob.js:52-54, lib/engineering.js:84

Chemin absolu ou cité par git (`core.quotePath`) ignoré sans limitation. Correctif : ramener à `cwd` ou signaler ; skills avec `git -c core.quotePath=false diff --name-only`.

## ADV-7 · basse · docs/extensions.md:181

La doc ne dit pas que le motif est ancré sur le chemin entier et sensible à la casse (`*.sql` ≠ tous niveaux). Ajouter l'exemple `**/*.sql`.

## ADV-8 · basse · lib/engineering.js:130-153

Approbation des serveurs `.mcp.json` non lue dans `~/.claude/settings.json` ; `disabledMcpjsonServers` ignoré.

## À vérifier

- `capacites` attend jusqu'à 3 s tant que `ctx.vault.ready` n'est pas résolu (coffre verrouillé ?).
- Agent non préfixé jugé disponible via `@chantier:nom` / `@csm:nom` : Claude Code le résout-il sous le nom court ?
- `confidentialOf` compare la clé de `installed_plugins.json`, `listAgents` le `name` de `plugin.json`.

## Vérifiés sans constat

Glob (jokers, `**`, cachés, séparateurs, refus `..` et absolus, motif seul sur 4 096 caractères) ; lecteur borné ; statut et manquants en liste blanche ; phase absente ; route 403/400 ; outil MCP absent en collaboration ; jeton par session et hooks liés ; plus d'usage de `HOOK_TOKEN` ; import `.csmx` n'écrase pas une extension existante.

# Claude · Revue architecture du lot P1b

Diff : `git diff main...HEAD` (branche feat/p1b-extensions). Rapport rendu par l'agent architecture (lecture seule), recopié par la session principale.

## Architecture constatée

- server.js : HTTP, jetons, table `sessionRoute` ; `ctx` partagé auquel les modules `lib/*` accrochent leurs services (`ctx.vault`, `ctx.envintel`, `ctx.enabledExtensions`, `ctx.capabilities`), lus à l'appel.
- Fonctions pures exportées à côté des fabriques, testées sans serveur.
- lib/memai/mcp.js passe par les routes ; ses `enum` sont en dur mais reliés au code par test (test/envintel.test.js:779).
- Dépendances : engineering → extensions, skills, trust, glob, safefile, envintel ; extensions → glob ; skills et tests → safefile. Aucune circularité.
- Factorisations correctes : `readSmall` déplacé vers lib/safefile.js ; `appOverride`, `listAgents` sortis de lib/skills.js. lib/glob.js ne double aucun matcher existant.
- Contrat schéma .json / .d.ts / sortie réelle relié par tests (test/engineering.test.js:879-960). Aucun écart.

## ARC-1 · haute · lib/extensions.js:317-331

La synchro (lib/sync.js:520-522) et l'import .csmx (lib/transfer.js:309) envoient `plain(e)` (clés `keys`, sans `engineering`). `ctx.putExtension` compare puis réécrit le fichier local (`same` faux → `writeFileSync`, `state.disabled[id] = true`). Avant P1b l'aller-retour ne perdait rien ; depuis que `cleanExtension` produit `engineering`, si.

Scénario : extension importée X avec bloc `engineering` sur A ; sur B, activer/désactiver X ou réimporter, ou importer sur A un .csmx contenant X → le fichier de A est écrasé sans le bloc et X est désactivée. Capacités perdues sans message. Non couvert (test/engineering.test.js:328 ne teste qu'une extension nouvelle).

Correctif : dans `putExtension`, garder le bloc local quand le document reçu n'en a pas ; comparer `same` sur les seules clés `plain` ; test de non-régression.

## ARC-2 · moyenne · lib/vault/index.js:527-537

`hasEnv` refait la règle de `sessionSecrets` (lib/vault/index.js:203-218), liste PAT en double (`PAT_VARS` l. 529 vs littéral l. 213). D-15 exige l'égalité capacités / sessions. Écart actuel : sans dossier, `hasEnv` répond vrai pour les variables appliquées, `sessionSecrets` ne rend rien.

Correctif : fonction pure `secretsFor(cwd)` extraite de `sessionSecrets` (sans `resolve` réseau) ; `hasEnv` = `secretsFor(cwd).some(x => x.vars.includes(name))`.

## ARC-3 · basse · lib/memai/mcp.js:61-63

`enum` de `phase` et `sensible` de l'outil `capacites` en dur, non reliés à `PHASES` / `SENSITIVE` (lib/extensions.js:41-44). Correctif : test comme celui de `sections`.

## ARC-4 · basse · lib/extensions.js:45 / lib/envintel.js:29

Deux règles pour un nom de commande : extensions accepte `.foo`, `..`, `hasCommand` refuse un `.` initial → capacité toujours indisponible sans message. Correctif : une seule expression partagée.

## ARC-5 · basse · lib/extensions.js:99 / lib/engineering.js:78,106

`cleanEngineering` accepte un mot-clé sans lettre ni chiffre (`"--"`), que `triggerOf` ne peut jamais faire correspondre. Correctif : partager `fold` / `normWords` et refuser à l'import un mot-clé dont `normWords` est vide.

Total : 1 haute, 1 moyenne, 3 basses.

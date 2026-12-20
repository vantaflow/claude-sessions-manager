# Claude · Simplificateur, lot P1b

Diff `main...HEAD -- lib server.js`. Rapport de l'agent simplificateur (lecture seule), recopié par la session principale. ARC-2, ARC-4, ARC-5 écartés d'office.

| id | gravité | lieu | proposition | équivalence |
|---|---|---|---|---|
| SIM-1 | haute | lib/engineering.js:295-302 | la route `environment` réutilise `dirOf()` (règle de dossier D-17 en double) ; retirer `sessions` de la destructuration l. 285 | 3 cas comparés (sans dossier, refus 400, chemin réel), mêmes appels dans le même ordre |
| SIM-2 | moyenne | lib/engineering.js:64, 154 ; lib/skills.js:13-15 | `readUntrusted` (256 Kio, `follow: false`) défini une fois dans lib/safefile.js | même taille, même refus des liens, même objet rendu |
| SIM-3 | basse | lib/engineering.js:209-214 | tester `hasCommand` une fois avant la boucle ; supprimer `ok = false` du catch | seul lecteur `!cmdSeen.get(n)` : `undefined` ≡ `false` |
| SIM-4 | basse | lib/engineering.js:199 | `catch { ok = false; }` inutile | `ok` reste `false` |
| SIM-5 | basse | lib/engineering.js:90 | `words: normWords(text)` | `normWords('')` = `[]` |
| SIM-6 | basse | lib/engineering.js:141, 145 | normalisation Windows de clé de projet définie une fois | même expression |
| SIM-7 | basse | lib/extensions.js:61, 71, 84, 119 | `isObj` exporté d'extensions.js, réutilisé par engineering.js | De Morgan |
| SIM-8 | basse | lib/extensions.js:49-53 | `confidentialOf` avec un seul `indexOf`, sans `typeof` inutile | `AGENT` interdit `:` en tête ; égalité stricte avec chaîne non vide |
| SIM-9 | basse | lib/engineering.js:237 | `api: { engineering: ENG_API }` | `ENG_API === 1` |

Non proposés (le comportement changerait) : double contrôle `csmSession` du hook (server.js), encodage `by` de `maskedPluginExtensions`, `oneLine` vs `plainText`, `listParam` à valeur unique, `cleanGlob` vs `normPath`.

Total : 9 propositions.

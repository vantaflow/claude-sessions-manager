# Mistral · relecture adversariale du lot P1b

Vibe (lecture seule, read_file), diff `git diff main...HEAD -- lib server.js plugin docs/schemas test`, 2026-12-20. Avis rendu tel quel.

Mistral · Revue terminée. J'ai lu le diff complet (3185 lignes), les 6 stories, la conception, et les fichiers finaux `lib/extensions.js`, `lib/engineering.js`, `lib/glob.js`, `lib/envintel.js`, `lib/vault/index.js`, `lib/skills.js`, `lib/memai/mcp.js`, `server.js` (zone auth), les skills Chantier et le schéma. Voici les défauts, avec preuves dans le code.

### Mistral · MIS-1 · haute · test/engineering.test.js:1122 (et absence dans diff.patch)
**Problème :** la story S-05 (documentation) n'est pas livrée : le diff complet ne modifie ni `docs/extensions.md`, ni `README`, ni `CHANGELOG`, ni `docs/index.html`, alors que la conception (D-9, « Composants touchés ») et S-05 critère 1 les exigent — et qu'un test du lot lit précisément ce fichier pour exiger son nouveau contenu.
**Scénario :** `npm test` → le test `documentation : bloc engineering de docs/extensions.md` cherche dans `docs/extensions.md` un bloc JSON contenant `"id": "exemple-metier"` puis fait `cleanExtension(...)` et `e.engineering.capabilities.length === 2`. Sans modification de la doc, `e.engineering` est `undefined` → TypeError (ou `assert.ok(src)` échoue). Test rouge garanti.
**Obtenu / attendu :** obtenu : suite rouge, critère S-05.1 non satisfait ; attendu : doc mise à jour dans le lot.
**Impact :** la barrière qualité de la conception (`npm test` complet vert) est impossible à franchir en l'état.
**Correctif minimal :** ajouter la section `engineering` + exemple `exemple-metier` à `docs/extensions.md` (et README/CHANGELOG), ou retirer la story S-05 du lot et son test.
**Preuve :** dans `diff.patch`, aucun bloc `diff --git a/docs/extensions.md` parmi les 24 fichiers ; et `test/engineering.test.js` : `const doc = fs.readFileSync(path.join(__dirname, '..', 'docs', 'extensions.md'), 'utf8'); … assert.equal(e.engineering.capabilities.length, 2);`.

### Mistral · MIS-2 · haute · lib/extensions.js:401 (aussi :329)
**Problème :** à l'import d'une extension, un bloc `engineering` **invalide est effacé du fichier `.csm.json` sur disque**, et le message d'erreur devient éphémère.
**Scénario :** l'utilisateur importe `mon-plugin.csm.json` contenant `engineering: { capabilities: [{ kind: 'review', … }] }`. `cleanExtension` lève dans `cleanEngineering` → `ext.engineeringError` positional, `ext.engineering` absent. `install()` fait `delete ext.engineeringError` puis réécrit `ext` : le fichier écrit **ne contient plus le bloc engineering du tout**. Au rechargement ou redémarrage, `o.engineering` est `undefined` → plus aucun `engineeringError`.
**Obtenu / attendu :** obtenu : bloc perdu du disque + message disparu au rechargement ; attendu (S-01 critère 3) : « seul le bloc est **ignoré** avec un message dans `engineeringError` » — ignoré à la lecture, pas effacé de la source.
**Impact :** perte silencieuse de donnée déclarée par l'utilisateur ; impossibilité de corriger le fichier (le bloc a disparu) et de diagnostiquer après redémarrage.
**Correctif minimal :** à l'import, écrire le `content` original (ou réinjecter `o.engineering` brut dans le fichier) et ne garder `engineeringError` qu'en mémoire.
**Preuve :**
```js
try { ext = cleanExtension(JSON.parse(content)); } catch (e) { … }
delete ext.engineeringError; // bloc invalide : écrit sans lui ni son message
fs.writeFileSync(path.join(DIR, `${ext.id}.csm.json`), JSON.stringify(ext, null, 2));
```

### Mistral · MIS-3 · moyenne · docs/schemas/engineering-capabilities.schema.json:143 · lib/extensions.js:41-42,124
**Problème :** contradiction de borne entre le code et le contrat : le code borne `description` à **600 points de code**, le schéma à **600 unités UTF-16** (regex sans flag `u`).
**Scénario :** une extension déclare une description de 400 emojis. `plainText` : `Array.from(…).slice(0, 600)` → 400 points de code, accepté. Le schéma : `^[^\u0000-\u001f\u007f-\u009f]{0,600}$` compte 800 unités UTF-16 → refused.
**Obtenu / attendu :** obtenu : le serveur produit une réponse que **son propre schéma refuse** ; attendu (S-03 critère 1, brief critère 2) : réponse réelle conforme au schéma.
**Impact :** tout client qui valide strictement la réponse rejette des capacités légitimes ; le test de contrat ne couvre pas ce cas (fixtures en ASCII only).
**Correctif minimal :** après `plainText`, borner aussi en unités UTF-16 sans couper de paire (ou aligner le validateur sur les points de code).
**Preuve :**
```js
const plainText = (v, n) => Array.from(…).slice(0, n).join('');   // points de code
description: typeof c.description === 'string' ? plainText(c.description, 600) : '',
// schéma : "pattern": "^[^\\u0000-\\u001f\\u007f-\\u009f]{0,600}$"
```

### Mistral · MIS-4 · moyenne · lib/extensions.js:43 vs lib/envintel.js:28
**Problème :** deux regex `CMD_NAME` contradictoires : la validation accepte un point en premier caractère, `hasCommand` le refuse toujours.
**Scénario :** capacité avec `requires.commands: ['.cache']` (ou `'..'`). `extensions.js` : `/^[\w.+-]{1,40}$/` → valide, bloc chargé. `envintel.js` : `/^[\w+-][\w.+-]{0,39}$/` → `hasCommand` retourne `false` d'emblée.
**Obtenu / attendu :** obtenu : capacité déclarable mais **toujours** `indisponible` ; attendu : la validation n'accepterait que ce que la vérification peut satisfaire.
**Impact :** capacités inutilisables sans erreur à la déclaration ; contrat de validation trompeur.
**Correctif minimal :** une seule regex partagée (celle d'`envintel`).
**Preuve :**
```js
// extensions.js
const CMD_NAME = /^[\w.+-]{1,40}$/;
// envintel.js
const CMD_NAME = /^[\w+-][\w.+-]{0,39}$/;   // pas de point en tête
```

### Mistral · MIS-5 · moyenne · server.js:84,129-131
**Problème :** après redémarrage du serveur (mise à jour), `HOOK_SECRET` est recréé en mémoire → tous les jetons de session deviennent invalides, et les **hooks curl échouent silencieusement** au lieu d'un refus explicite.
**Scénario :** CSM redémarré pendant qu'une session Claude Code tourne avec l'ancien jeton dans ses hooks : `sessionOfToken` ne trouve plus la session → 401 ; la commande hook se termine par `|| exit 0` → échec avalé. Plus aucun état ne remonte (working/idle/guard), sans aucune trace, jusqu'à relance de la session.
**Obtenu / attendu :** obtenu : dégradation silencieuse des hooks ; attendu (S-06 critère 4) : « relancée avec son jeton propre **ou reçoit un refus explicite** » — le refus explicite n'existe que pour le MCP (`lib/memai/mcp.js`), pas pour les hooks.
**Impact :** garde-fous des sessions partagées (`guard`) et suivi d'état cassés silencieusement après chaque mise à jour.
**Correctif minimal :** persister `HOOK_SECRET` (fichier 0600 comme `TOKEN_FILE`) pour que les jetons survivent aux redémarrages.
**Preuve :**
```js
const HOOK_SECRET = crypto.randomBytes(32);   // en mémoire seulement
command: `… -H "X-CSM-Token: ${tokenFor(s.id)}" … "http://127.0.0.1:${PORT}/api/hook/raw?id=${s.id}&e=${ev}" || exit 0`
```

### Mistral · MIS-6 · moyenne · lib/engineering.js:127-173,192
**Problème :** `mcpNames` et `skills.listAgents` font des **I/O synchrones non cachées à chaque appel** de la route `capabilities`, ce qui bloque la boucle d'événements du serveur (UI comprise).
**Scénario :** `~/.claude` avec 100 plugins : chaque `GET /api/engineering/capabilities` (appelé par Chantier via MCP à chaque phase) lit synchrone­ment 100 `.mcp.json` + 100 `plugin.json` + scanne les `agents/*.md` de chaque plugin + `~/.claude/agents`. Le timeout MCP est de 30 s (`mcp.js timeoutOf`).
**Obtenu / attendu :** obtenu : latence et blocage proportionnels au nombre de plugins, à chaque appel ; attendu : cache avec invalidation courte (comme `all()` dans `extensions.js`, 30 s + mtime).
**Impact :** serveur et interface ralentis dès que l'utilisateur installe plusieurs plugins d'experts — exactement le cas d'usage du lot.
**Correctif minimal :** memoizer `mcpNames`/`listAgents` avec invalidation sur mtime de `installed_plugins.json`.
**Preuve :**
```js
const read = f => { try { return { v: JSON.parse(fs.readFileSync(f, 'utf8')) }; } … };   // sync, à chaque appel
for (const p of list) { const m = read(path.join(p.root, '.mcp.json')); … }
try { agents = new Set(skills.listAgents(cwd, settings, { project: false })); } catch …   // readdirSync + lectures sync
```

### Mistral · MIS-7 · moyenne · server.js:1337-1342
**Problème :** `sessionOfToken` est en **O(n_sessions) avec allocations à chaque requête**, sur le chemin de **tous les hooks** de toutes les sessions.
**Scénario :** N sessions ouvertes ; chaque hook Claude Code (PreToolUse, UserPromptSubmit…) déclenche une requête API → N × `safeEqual`, chacun refaisant `Buffer.from(a)` et `Buffer.from(b)`. Avant ce diff : une seule comparaison `tk === HOOK_TOKEN`.
**Obtenu / attendu :** obtenu : centaines d'allocations par tour avec 50 sessions, sur le thread qui sert aussi l'UI ; attendu : lookup O(1) (tous les jetons font 64 hex chars → `Map` jeton→session).
**Impact :** dégradation concrete des performances du serveur avec le nombre de sessions.
**Correctif minimal :** indexer les jetons dans une `Map<token, session>` au lieu d'itérer et re-allouer.
**Preuve :**
```js
for (const s of sessions.values()) if (safeEqual(tk, tokenFor(s.id))) found = s;
const safeEqual = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); … };
```

### Mistral · MIS-8 · basse · lib/extensions.js:77 · lib/engineering.js:196-213
**Problème :** `MAX_CAPS = 30` est **par extension** ; aucune borne globale sur le nombre de capacités rendues.
**Scénario :** 40 extensions activées × 30 capacités × description de 600 caractères → réponse JSON de l'ordre de 1-2 Mo par appel, renvoyée en entier aussi par l'outil MCP (résumé + JSON complet).
**Obtenu / attendu :** obtenu : réponse non bornée globalement ; attendu : plafonner le total (avec limitation).
**Impact :** charge mémoire/CPU et réponse MCP volumineuse avec beaucoup d'extensions.
**Preuve :**
```js
block.capabilities.slice(0, MAX_CAPS).forEach(…);   // borne par extension
for (const e of exts) { for (const c of e.engineering?.capabilities || []) { … } }  // pas de borne globale
```

### Mistral · MIS-9 · basse · server.js:85-90
**Problème :** la `Map` `sessionTokens` n'est jamais purgée à la suppression d'une session.
**Scénario :** sessions créées/supprimées en boucle (tests, usage intense) : chaque entrée (~100 octets) reste en mémoire à vie du serveur.
**Obtenu / attendu :** fuite mémoire lente et non bornée ; attendu : `sessionTokens.delete(id)` dans `killSession`/suppression.
**Preuve :** `sessionTokens.set(id, t)` dans `tokenFor`, aucune suppression ailleurs dans le diff.

### Mistral · MIS-10 · basse · lib/glob.js:39,65
**Problème :** `cleanGlob`/`normPath` comptent la longueur en **unités UTF-16** (`p.length`) alors que la doc promet des « caractères » et que le reste du code compte en points de code.
**Scénario :** un motif de 150 emojis (150 points de code, 300 unités UTF-16) est refusé « plus de 200 caractères » alors que la doc en autorise 200.
**Impact :** refus plus strict que documenté ; incohérence interne.
**Correctif minimal :** `Array.from(p).length > MAX_PATTERN`.
**Preuve :** `if (p.length > MAX_PATTERN) fail(…)` ; commentaire ligne 9 : « motif vide ou de plus de 200 caractères ».

### Mistral · MIS-11 · basse · lib/engineering.js:145-149
**Problème :** un `.mcp.json` du dossier qui est un **JSON valide mais non-objet** (tableau, string) est ignoré **sans limitation**, alors que les autres cas d'ignorance en produisent une.
**Scénario :** `.mcp.json` contenant `[1,2]` : `v = [1,2]` ≠ `undefined`, `m.refused` false → pas de limitation ; `isObj(v)` false → serveurs ignorés silencieusement.
**Obtenu / attendu :** obtenu : ignorance silencieuse ; attendu : limitation comme pour le cas « illisible ».
**Preuve :**
```js
if (m.refused || v === undefined) limitations.push(…);
else if (isObj(v)) for (const n of namesOf(v.mcpServers)) …
```

### Mistral · MIS-12 · basse · lib/engineering.js:221,83
**Problème :** une valeur unique de `files=` est **découpée sur les virgules**, ce qui décompose un nom de fichier contenant une virgule.
**Scénario :** `?files=src/a,b.js` → `['src/a', 'b.js']` au lieu de `['src/a,b.js']` ; le déclencheur par fichiers ne matche plus le vrai fichier.
**Obtenu / attendu :** obtenu : fichiers mal parsés sur ce cas ; attendu : valeurs répétées (`files=a&files=b`, utilisé par le MCP) ou échappement.
**Preuve :**
```js
const listParam = (url, k) => { const all = url.searchParams.getAll(k); return all.length > 1 ? all : (all[0] ?? ''); };
const listOf = v => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : []);
```

Mistral · **Non vérifiables dans cet environnement :** la CI macOS/Windows (S-05.2) et l'absence de régression sur toute la suite (S-05.3) — je n'ai pas exécuté les tests. Les skills Chantier respectent en revanche la limite de 140 lignes imposée par `test/party.test.js` (133/65/49/55/37 lignes).

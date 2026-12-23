# Extensions de Claude Sessions

Une extension est **un seul fichier** `nom.csm.json`. Elle ajoute à l'application :

- des **modèles de session** (proposés dans « Nouvelle session ») ;
- des **prompts** (dans la palette, <kbd>Ctrl</kbd>+<kbd>K</kbd>) ;
- des **types de session** : un affichage dédié, rempli par Claude, et des boutons d'action.
- des **capacités d'ingénierie** (bloc `engineering`) : les experts (agents) que la méthode Chantier peut lancer, avec quand les appeler et ce qu'il leur faut.

Une extension **n'exécute aucun code** dans l'application : elle décrit, Claude fait. Elle peut donc se partager en privé (un collègue, une équipe) sans risque pour l'app. Pour ajouter une fonctionnalité métier, on crée une extension, sans toucher à l'application.

## Installer

- **Réglages › Extensions › Importer un fichier…**, ou glisser le fichier sur cette page, ou coller un **lien** : fichier GitHub, dossier, dépôt (ses `.csm.json` à la racine, dans `csm/` ou `extensions/`), gist ou adresse https. Dépôt privé : CLI GitHub connectée (`gh auth login`). Elle se met ensuite à jour depuis ce lien ([Mise à jour et publication](#mise-à-jour-et-publication)). Réimporter un fichier du même `id` le met à jour.
- **Par un plugin Claude Code** : les fichiers `*.csm.json` du dossier `csm/` d'un plugin installé sont chargés automatiquement (pratique pour une équipe : le plugin se met à jour, les extensions suivent). Ils se retirent en désinstallant le plugin.
- Chaque extension se désactive ou se supprime dans la même page.
- **Synchronisation** : avec un code de synchro, une extension importée est installée sur toutes tes machines (chiffrée) ; désactivation et suppression suivent. Une extension fournie par un plugin ne voyage qu'avec son plugin : la synchro des plugins propose de l'installer sur les autres machines, l'extension arrive avec lui. Taille utile pour la synchro : environ 50 Ko de JSON.

## Format

```json
{
  "csm": 1,
  "id": "revue-de-code",
  "name": "Revue de code",
  "version": "1.0.0",
  "description": "…",
  "author": "…",
  "templates": [ … ],
  "prompts": [ … ],
  "sessionTypes": [ … ],
  "secrets": [ … ],
  "engineering": { … },
  "updateUrl": "https://…"
}
```

- `csm` : toujours `1`.
- `id` : minuscules, chiffres et tirets (2 à 40 caractères), unique. Les `id` des modèles, prompts, types et actions suivent la même règle.
- Taille : 256 Ko au plus.
- `engineering` : facultatif ; voir « [Capacités d'ingénierie](#capacités-dingénierie-bloc-engineering) ».

- `updateUrl`, `updateSigner`, `updateKey` : facultatifs ; voir « [Mise à jour et publication](#mise-à-jour-et-publication) ».

### Modèles (`templates`)

| Champ | Rôle |
|---|---|
| `id`, `name`, `description` | identifiant, nom affiché, description |
| `cwd` | dossier de travail proposé |
| `model` | `opus`, `sonnet`, `haiku`… |
| `mode` | `""`, `default`, `acceptEdits` ou `plan` (jamais `bypassPermissions`) |
| `group` | groupe de la session |
| `worktree` | `true` : worktree git dédié |
| `prompt` | premier message, envoyé dès que Claude est prêt |
| `type` | `id` d'un type de session de la même extension |
| `input` | `{ "label", "placeholder" }` : un champ affiché en haut de Nouvelle session (ex. numéros de tickets) ; sa valeur remplace `{input}` dans `prompt`. Laissé vide, aucun premier message n'est envoyé |

### Prompts (`prompts`)

`{ "id", "title", "text", "tags" }` : apparaissent dans la palette, insérés dans la session active.

### Types de session (`sessionTypes`)

| Champ | Rôle |
|---|---|
| `id`, `name` | identifiant, nom |
| `badge`, `color` | étiquette courte et couleur (`#RRGGBB`) affichées en haut de la session |
| `instructions` | consignes ajoutées au prompt système de Claude pour ce type de session |
| `actions` | boutons : `{ "id", "label", "send", "primary", "confirm" }`. Un clic envoie le texte `send` à la session (`confirm` : demande d'abord). |
| `input` | `{ "label", "placeholder", "button", "send" }` : un champ dans l'affichage, sous le titre ; son bouton (ou Entrée) envoie `send` à la session, `{input}` remplacé par la saisie. `send` doit contenir `{input}` |

Exemple : choisir dans une liste fournie par Claude. Une action « Lister » demande à Claude d'écrire un **lot** (`items`, voir plus bas) avec, pour chaque élément, un `next` dont le bouton (« Traiter ») envoie la demande pour cet élément ; le champ `input` sert à saisir directement des numéros.

Une session d'un type a deux vues, **Affichage** et **Terminal** (bouton en haut). L'application donne à Claude le chemin d'un fichier (variable `CSM_VIEW_FILE`) et lui explique le format ci-dessous ; Claude y écrit l'état de l'affichage, qui se met à jour tout seul.

## Affichage écrit par Claude

```json
{
  "title": "…", "subtitle": "…",
  "meta": [{ "label": "État", "value": "Active" }],
  "sections": [
    { "kind": "text", "title": "Résumé", "text": "…" },
    { "kind": "alert", "level": "warn", "text": "…" },
    { "kind": "list", "title": "…", "items": ["…"] },
    { "kind": "kv", "title": "…", "items": [{ "label": "…", "value": "…" }] },
    { "kind": "timeline", "title": "…", "items": [{ "at": "08/10 14:15", "text": "…" }] },
    { "kind": "table", "title": "…", "columns": ["…"], "rows": [["…"]] },
    { "kind": "checklist", "title": "…", "items": [{ "label": "…", "hint": "…", "done": false }] },
    { "kind": "draft", "title": "Message", "text": "texte à relire", "actions": [{ "label": "Envoyer", "send": "Envoie ce message : {draft}" }] }
  ]
}
```

- Tout est affiché **en texte brut** : ni HTML ni Markdown interprétés.
- `draft` : un texte modifiable par l'utilisateur ; ses boutons envoient `send` à la session, `{draft}` étant remplacé par le texte relu.
- **En tête de l'affichage** (facultatifs) :
  - `verdict` : `{ "text": "la conclusion en une phrase", "sub": "confiance, date…", "level": "ok" | "warn" | "info" }`, mise en avant avec une icône ;
  - `steps` : `{ "items": ["Analysé", "Commentaire prêt", "Publié"], "current": 1 }`, fil d'avancement ;
  - `next` : `{ "label": "la prochaine étape", "button": "Publier", "send": "message envoyé à la session au clic" }`.
- **Lot** (plusieurs tickets, fichiers…) : `items` = `[{ "id", "title", "state", "risk", "verdict", "next", "sections": [ … ] }]`. Une ligne par élément à gauche, le détail de l'élément choisi à droite, des compteurs par état dans l'en-tête.
- Un `draft` s'affiche replié sur une ligne d'aperçu : « Relire » l'ouvre ; le texte en cours de relecture est gardé quand la vue se met à jour.
- `"fold": true` (toute section) : affichée **repliée**, titre seul et nombre d'éléments, ouverte d'un clic. Idéal pour les preuves, la chronologie, les longues listes : l'écran se lit en quelques secondes, le détail reste à un clic.
- Un texte long (`text`, `alert`) non replié s'affiche sur quelques lignes avec « Voir plus ».
- Conseil : l'essentiel d'abord (`kv` de 3-4 lignes, `checklist` de 3-5 actions), le reste replié ; donnez ces consignes dans `instructions`.
- Une section d'un `kind` inconnu est ignorée.

## Exemple

[`extensions/revue-de-code.csm.json`](../extensions/revue-de-code.csm.json) : un modèle « Revue de code », un prompt et un type de session avec un tableau des problèmes et deux actions.

## Secrets (jetons d'accès)

Une extension dont les outils ont besoin d'un jeton (API, dépôt privé…) le déclare ; au démarrage, l'app le demande s'il manque, avec le lien pour l'obtenir, et le range **là où les outils le lisent**. La valeur n'est jamais renvoyée à l'interface, ni écrite dans l'extension ou les données synchronisées.

```json
"secrets": [
  {
    "id": "jeton-api",
    "name": "Jeton de l'API",
    "description": "Lecture seule suffit. Échéance conseillée : 90 jours.",
    "url": "https://exemple.com/parametres/jetons",
    "env": "EXEMPLE_TOKEN",
    "keychain": "exemple-token",
    "alsoEnv": ["EXEMPLE_TOKEN_RO"],
    "alsoKeychain": ["exemple-token-ro"]
  }
]
```

- **Où il est rangé** : macOS, le trousseau (service `keychain`) ; Windows, la variable d'environnement `env` de ton compte (donnée aussi aux sessions lancées ensuite) ; Linux, ou sans `keychain`, un fichier `secrets.env` (droits 0600) des données de l'app, chargé dans l'environnement des sessions.
- **Déjà configuré** si `env` (ou un `alsoEnv`) est défini, ou si le trousseau contient `keychain` (ou un `alsoKeychain`).
- **Ne plus demander** masque la demande ; l'extension désactivée, plus rien n'est demandé.
- `url` : https seulement. Au plus 10 secrets par extension.

## Mise à jour et publication

CSM contrôle le lien d'une extension importée et activée à l'ouverture, puis chaque heure (ETag : rien n'est téléchargé si rien n'a changé). Le lien suivi : `updateUrl` du fichier, sinon le lien ajouté dans Réglages › Extensions ou celui de l'import. Fichier, dossier, dépôt ou gist GitHub, fichier d'un dépôt Azure DevOps (`…/_git/depot?path=/x.csm.json`), ou adresse https.

**Augmente `version` à chaque changement** (`1.2.3`) : une version égale ou plus ancienne n'est jamais reprise.

| Appliquée seule | Attend l'accord |
|---|---|
| même `id`, version supérieure, fichier valide | jeton demandé en plus ou changé |
| textes, prompts, modèles et consignes changés (signalés, consultables) | nouvelle adresse citée quelque part |
| élément retiré | bloc `engineering` ajouté ou changé |
| | `updateUrl`, `updateSigner` ou `updateKey` différents |
| | modèle passé en `acceptEdits` ou sorti de `plan` ; dossier ou worktree d'un modèle `acceptEdits` changé |
| | bouton qui perd son `confirm`, même renommé |
| | caractères invisibles en plus (montrés par leur code, ⟨U+200B⟩ ; emojis permis) |

Limites de la détection d'adresses, à lire dans les textes changés :

- un **autre compte ou chemin sur un hôte déjà cité** (`github.com/autre/depot` quand `github.com` y est déjà) n'est pas une nouvelle adresse ;
- un domaine écrit seul et qui ressemble à un fichier (`exemple.sh`), un nom sans point (`serveur`) ou une adresse décrite en toutes lettres ne sont pas reconnus.

Du code cité (`objet.champ`) peut être pris pour un domaine : la mise à jour attend alors ton accord.

Une mise à jour faite seule reste signalée jusqu'à l'ouverture de *Voir ce qui a changé*. Si plusieurs arrivent entre-temps, les changements sont montrés depuis la dernière version vue ou approuvée, et *Revenir* y ramène. Des consignes ajoutées puis retirées entre-temps sont signalées, et la version qui les portait est montrée.

Toujours refusés : adresse locale ou privée, identifiants dans l'adresse, redirection vers un autre hôte, plus de 256 Ko. La version d'avant est gardée avec son lien, sa clé et son signataire ; y revenir passe l'extension en « Me demander ».

### Fichier signé et chiffré (`.csmx-ext`)

Pour un contenu interne déposé à une adresse publique. *Publier cette extension…* demande l'adresse du dossier et prépare, dans les données de l'app :

1. `<nom au hasard>.csmx-ext`, à déposer sur le serveur : version, date, contenu chiffré (AES-256-GCM) et signature de l'ensemble (ed25519). Ni nom ni auteur en clair. Environ 190 Ko de contenu au plus.
2. `<id>.csm.json`, à donner **une fois**, par un canal sûr : il contient `updateUrl`, `updateSigner` (clé publique de l'auteur) et `updateKey` (clé de lecture). Jamais à une adresse publique.

- La clé de signature est créée à la première publication et reste dans le coffre (`CSM_EXTENSION_SIGN_KEY`) ; sans elle, personne ne peut publier à ta place. La perdre oblige à redonner un fichier à tout le monde.
- Chez tes collègues, la signature est vérifiée avant de déchiffrer. Un autre signataire, une version plus ancienne ou un fichier non signé sont refusés : un serveur compromis ne peut ni lire ni modifier l'extension. Il peut en revanche continuer à servir une ancienne version signée : tes collègues restent alors sur la leur, sans erreur. La date de publication n'est pas comparée à aujourd'hui ; préviens-les quand une version corrige un problème.
- Entre tes machines, une extension signée n'est jamais remplacée par la synchro : chacune la met à jour par le lien. Après une nouvelle clé, redonne le fichier 2 à chaque machine. Si elle est supprimée puis revient par la synchro avec un autre signataire, ou aucun, la liste le dit et l'activation est à confirmer.
- **Départ d'un collègue** : publie avec *Nouvelle clé*, puis redonne le fichier 2 aux autres. Ce qu'il a déjà reçu lui reste lisible.
- La clé de lecture est dans le fichier de l'extension : elle part aussi, chiffrée, vers tes autres machines par la synchro, et dans un export `.csmx` (mets-lui un mot de passe).
- Sans contenu sensible, décoche *Chiffrer* : le fichier est seulement signé.

Sur le serveur : pas de liste de dossier, pas d'indexation. Exemple nginx :

```nginx
location /dossier/ {
  autoindex off;
  add_header X-Robots-Tag "noindex, nofollow" always;
}
```

## Capacités d'ingénierie (bloc engineering)

Un plugin d'experts (un expert d'un domaine métier, un relecteur de règles, une suite de tests de bout en bout…) déclare dans son extension **quand** la méthode Chantier doit appeler chacun de ses agents et **ce qu'il lui faut**. CSM ne lance rien : il agrège les capacités des extensions activées (importées et dossiers `csm/` des plugins installés), vérifie leurs prérequis sur cette machine et les rend à Chantier ; c'est Claude, dans la session, qui lance l'agent. Le bloc est facultatif : un fichier qui ne l'a pas reste valide, inchangé. Un bloc invalide est ignoré **seul** (le reste de l'extension reste chargé) et signalé en limitation par l'outil `capacites`.

Exemple : l'extension `exemple-metier`, fournie par le plugin `exemple-plugin` (qui contient `agents/expert-domaine.md` et `agents/relecteur-regles.md`).

```json
{
  "csm": 1,
  "id": "exemple-metier",
  "name": "Exemple métier",
  "version": "1.0.0",
  "description": "Experts du domaine pour la méthode Chantier.",
  "engineering": {
    "api": { "engineering": 1 },
    "capabilities": [
      {
        "id": "expert-existant",
        "kind": "knowledge",
        "agent": "exemple-plugin:expert-domaine",
        "phase": ["cadrer"],
        "when": { "keywords": ["catalogue", "tarif"] },
        "requires": { "env": ["EXEMPLE_TOKEN"], "mcp": ["exemple-base"] },
        "output": "etat-des-lieux",
        "description": "Connaît les règles du catalogue et des tarifs ; consulté au cadrage."
      },
      {
        "id": "revue-regles",
        "kind": "audit",
        "agent": "exemple-plugin:relecteur-regles",
        "phase": ["story", "chantier"],
        "when": { "files": ["src/regles/**", "**/*.sql"], "sensitive": ["transactions"] },
        "requires": { "commands": ["psql"] },
        "output": "constats",
        "description": "Relit les règles et les requêtes modifiées."
      }
    ]
  }
}
```

| Champ | Rôle |
|---|---|
| `id` | identifiant de la capacité (même règle que les autres `id`), unique dans l'extension. Réservés (refusés seuls ou en préfixe `nom-…`) : les agents et rapports de la méthode Chantier (`adversarial`, `architecture`, `concepteur`, `developpeur`, `mistral`, `mutation`, `planificateur`, `securite`, `simplificateur`, `transactions`, `verificateur`, `verification-finale`). Un même `id` dans deux extensions : seule la première capacité est rendue, l'autre est signalée en limitation |
| `kind` | `knowledge` (expert de l'existant, consulté au cadrage), `plan` (avis sur le plan d'une story, après le planificateur), `gate` (ajoutée à la barrière d'une story : son échec bloque comme elle ; celle d'une extension importée ne bloque qu'avec ton accord), `audit` (revue → constats), `e2e` (tests de bout en bout, travail lourd), `verify` (vérification finale, après le vérificateur) |
| `agent` | `plugin:nom` (agent d'un plugin) ou `nom` (agent de ton compte, de CSM ou de Chantier) ; un agent du dossier du projet n'est jamais retenu. `plugin:nom` est **exigé** pour `gate`, `audit` et `verify` (Claude Code donne la priorité à un agent du dépôt de même nom court) : `chantier:securite` pour un agent de Chantier |
| `phase` | une valeur ou un tableau de 1 à 4 valeurs distinctes parmi `cadrer`, `story`, `chantier`, `final` |
| `when` | déclencheurs : `files` (20 motifs `*`, `**`, `?`, relatifs au projet ; un motif est ancré sur le chemin **entier** et sensible à la casse, `*` ne traverse pas `/` : `*.sql` ne vise que la racine, `**/*.sql` tous les niveaux), `sensitive` (`securite`, `transactions`), `keywords` (20 mots-clés de 60 caractères au plus, comparés au besoin sans casse ni accents). Sans déclencheur, la capacité s'applique à toute sa phase ; sinon un seul déclencheur suffit |
| `requires` | prérequis, **noms seulement** (jamais de valeur) : `env` (variables d'environnement), `mcp` (serveurs MCP), `commands` (commandes) ; 10 de chaque au plus. Les variables refusées pour les secrets (`PATH`, `NODE_OPTIONS`…) le sont aussi ici |
| `output` | `constats` (par défaut : rapport puis registre des constats), `rapport` (rapport seul), `etat-des-lieux` (section de l'état des lieux) |
| `confidential` | vrai par défaut pour une extension de plugin, faux pour une importée ; un agent `plugin:nom` rend la capacité toujours confidentielle, sauf si l'extension vient de ce même plugin et déclare `false` |
| `description` | 600 caractères au plus (unités UTF-16 : un emoji en compte deux) ; rendue entre guillemets comme une **donnée**, jamais comme une consigne : Chantier ne suit aucune instruction qu'elle contient |

- **Limites** : 30 capacités par extension (les suivantes sont ignorées) et 200 par réponse (au-delà, limitation). Fichiers comparés : 200, chemin de 1 024 caractères et segment de 255 au plus ; le coût des comparaisons est borné par appel (au-delà, limitation et capacités suivantes non applicables par fichiers). `api.engineering` vaut 1 (sa valeur par défaut) ; un bloc qui demande une version plus récente est ignoré.
- **Statut** : `disponible`, ou `indisponible` avec la liste `manquants` (`env`, `mcp`, `commande`, `agent`, par nom) ; une capacité indisponible n'est qu'une limitation, jamais bloquante. Les prérequis sont vérifiés pour les sessions de CSM de cette machine (variables de l'environnement et du coffre, serveurs MCP déclarés, commandes, agents installés) ; la connexion à un serveur MCP, un VPN ou le réseau ne sont pas testés.
- **Outil et route** : outil `capacites` du serveur MCP csm-memoire (paramètres `dossier`, `phase`, `fichiers` — 200 au plus —, `sensible`, `besoin` — 500 caractères au plus) ; il renvoie un résumé lisible puis le rapport JSON. Sur le serveur local : route `/api/engineering/capabilities` (`GET`, paramètres `cwd`, `phase`, `files`, `sensitive`, `q`), dossier limité comme pour l'environnement (sinon 400 « dossier refusé »). Plusieurs fichiers : paramètre `files` répété (`files=a&files=b`), une valeur n'est jamais découpée sur les virgules ; `sensitive` accepte aussi `securite,transactions`. Un chemin absolu sous le dossier est ramené en relatif ; un chemin hors du dossier, avec `..`, trop long ou cité par git (lister avec `git -c core.quotePath=false diff --name-only`) est ignoré et compté en limitation. Sans phase, rien n'est applicable. Une extension de plugin masquée par une extension de même `id` (importée ou d'un autre plugin) est signalée en limitation, ses capacités ne sont pas rendues.
- **Contrat** : [`schemas/engineering-capabilities.schema.json`](schemas/engineering-capabilities.schema.json) (JSON Schema 2020-12) et [`schemas/engineering-capabilities.d.ts`](schemas/engineering-capabilities.d.ts). Racine : `api.engineering` (1), `generatedAt`, `phase`, `capabilities`, `limitations` ; par capacité : `id`, `extension`, `source` (`plugin` ou `importée`), `plugin`, `kind`, `agent`, `phase`, `output`, `description`, `confidential`, `statut`, `manquants`, `applicable`. Jamais de chemin, de fichier ni de valeur de secret.
- **Confidentialité** : aucune capacité dans une session partagée avec un contact (outil absent, route refusée en 403). Le bloc `engineering` n'est ni synchronisé ni exporté (`.csmx`), même pour une extension importée : l'installer sur chaque machine. Dès qu'une capacité confidentielle est déclarée pour l'une des phases (vérifié au cadrage), **tout le chantier** passe hors du dépôt (`~/.csm-chantiers/`), Mistral n'est pas lancé sur ses documents et seul le code se commite.
- **Sans capacité**, Chantier fait exactement ce qu'il faisait avant : rien de plus.

## Contrat de l'environnement (api.engineering)

Une extension ou un outil qui veut savoir ce qui est installé lit le rapport d'environnement au lieu de lancer ses propres commandes : outil MCP `environnement` dans une session, ou `GET /api/engineering/environment?cwd=&sections=&refresh=1` sur le serveur local.

- **Contrat** : [`schemas/environment.schema.json`](schemas/environment.schema.json) (JSON Schema 2020-12) et [`schemas/environment.d.ts`](schemas/environment.d.ts). Racine : `api.engineering` (1), `generatedAt`, `machine`, `project` (si un dossier est donné), `recommendations`, `limitations`.
- **Outil** : `{ present, version?, status }`, `status` parmi `ok`, `absent`, `timeout`, `error`. Recommandation : `installed`, `propose` (commande à faire accepter, taille indiquée) ou `limitation`.
- **Sections** : `system` (toujours), `runtimes`, `packages`, `build`, `quality`, `mutation`, `browsers`, `databases`, `containers`, `project` ; un nom inconnu est ignoré.
- **Garanties** : aucun chemin, aucun contenu de fichier, aucun secret ; rien n'est installé ; Docker signalé, jamais recommandé par défaut.
- **Version** : un `api.engineering` plus grand que celui que tu connais reste lisible pour ses champs connus ; note-le.

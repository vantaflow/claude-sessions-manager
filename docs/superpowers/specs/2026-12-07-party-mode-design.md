# Party mode multi-IA : conception

Date : 07/12/2026. Statut : conception **terminée** (07/12), **aucun développement** tant que l'utilisateur ne le demande pas.
Produit : CSM Electron et page web (le natif et Tauri suivront, chacun dans sa liste d'améliorations).
Branche de développement : `feat/native` (c'est elle qui est publiée sur `main` et dans les versions d'Electron).
Relu par : un relecteur Claude indépendant et Mistral (Vibe), qui a participé au débat ; leurs apports sont intégrés
ci-dessous et marqués « (relecture) ».

> **Règle de travail (utilisateur, 07/12)** : tout ce chantier, conception comme développement, se fait **avec
> Mistral (Vibe) en même temps** : Claude et Mistral s'aident (relecture, propositions, critique, revue de code) à
> chaque étape. Si la CLI `vibe` manque sur la machine **du développeur** : l'installer sans demander
> (`uv tool install mistral-vibe`). Dans l'app, au contraire, rien ne s'installe sans le clic de l'utilisateur (5.7).

## 1. Intention

Le party mode classique fait débattre plusieurs agents d'un même modèle, chacun avec un rôle. Ici, ce sont des IA
**différentes** qui débattent (Claude, Mistral, plus tard ChatGPT, Gemini, modèles locaux), chacune pouvant porter
un ou plusieurs agents (rôles), identiques ou différents d'une IA à l'autre. But : de vrais points de vue
différents sur un sujet (conception, choix technique, revue d'un plan) pour trouver la meilleure solution, au lieu
d'un seul modèle qui joue plusieurs rôles.

Origine : demande de l'utilisateur le 07/12 ; Vibe (Mistral) d'abord parce que sa ligne de commande est gratuite.

## 2. Ce qui a été essayé (07/12)

Essai fait à la main dans une session : 4 agents (Claude : Architecte, Avocat du diable ; Mistral : Produit/UX,
Sécurité et coûts), sujet « concevoir le party mode », tour 1 (propositions en parallèle), tour 2 (critique
croisée, chacun lisant tout), puis synthèse rédigée par Mistral. Environ 3 minutes en tout. Fil complet et sorties :
`/private/tmp/claude-501/s/502424280234/scratchpad/party/` sur le Mac (temporaire) ; contenu repris ici.

Constats :
- Débat réel : chaque agent a révisé sa position au tour 2 ; la synthèse a trouvé 5 désaccords réels.
- `vibe -p` répond en 3 à 6 s ; gratuit avec `--max-price 0`.
- Un agent Claude lancé comme sous-agent coûte environ 50 000 jetons par intervention (contexte de départ) : le
  coût côté Claude est le vrai sujet de budget.
- L'utilisateur ne voyait rien dans sa propre session Vibe : chaque appel est une conversation à part. Il faut
  un fil unique visible dans CSM.

### 2.1 Deuxième essai, sous Windows (07/12)
3 agents (Architecte Claude ; Avocat du diable et Produit Mistral), sujet réel (protections entre moteurs CSM),
2 tours + synthèse par un Claude neutre. Constats propres à Windows et nouveaux :
- **Encodage** : la sortie de `vibe` lue par PowerShell arrivait en code page OEM (accents cassés). L'adaptateur
  doit forcer l'UTF-8 (`PYTHONIOENCODING=utf-8`, `PYTHONUTF8=1`, lecture des octets en UTF-8) sur toutes les
  plateformes.
- **Prompt par fichier** : `vibe --prompt-file` évite la limite et l'échappement de la ligne de commande Windows ;
  l'adaptateur passe toujours le prompt par fichier.
- Connexion de Vibe lue dans le trousseau du système (Windows comme macOS) : rien à transmettre.
- **L'alerte « consensus mou » s'est déclenchée** : convergence en un tour par retraits successifs. Le mécanisme
  marche ; il faut l'afficher clairement et proposer « Un tour de plus » avec un rôle contradicteur.
- **Attribution erronée** : les deux agents Mistral ont attribué à l'Architecte une idée qui venait d'eux.
  La synthèse l'a repéré : elle doit vérifier les attributions (qui a dit quoi) contre le journal, et le fil doit
  numéroter les interventions (« #3 Produit ») pour que les agents citent un numéro plutôt qu'un nom.

## 3. Objectifs, non-objectifs, anti-objectifs

Objectifs (v1) :
- Lancer un débat sur un sujet, avec 2 à 6 agents répartis sur Claude et Vibe, chacun avec un rôle.
- Suivre le fil en direct dans CSM, intervenir à tout moment, mettre en pause, arrêter.
- Obtenir une synthèse : accords, désaccords ouverts (qui contre qui, arguments), risques.
- Envoyer la conclusion, si l'utilisateur le veut, à une session CSM normale qui l'appliquera.

Non-objectifs (v1) : Codex, Gemini, Ollama (prévus : section 7) ; synchro d'un débat entre machines ; agents qui
modifient des fichiers ; rôles ajoutés pendant un débat.

Anti-objectifs (échec même si « ça marche ») :
- **Consensus mou** : des IA polies qui se paraphrasent ; on paie N fois pour une seule réponse.
- Un vote ou une IA « juge » qui désigne la gagnante (un juge préfère sa propre famille ; un 2 contre 1 ne prouve rien).
- Un fichier modifié pendant le débat, ou une conclusion appliquée sans clic de l'utilisateur.
- Une consommation de quota Claude invisible ou sans plafond.

## 4. Approches envisagées

| Approche | Pour | Contre |
|---|---|---|
| **A. Orchestrateur dans le serveur CSM** (retenue) | un seul état, réutilise routes, WebSocket, réglages, journal ; un processus enfant par appel de CLI donne l'isolation | le serveur porte un module de plus |
| B. Programme séparé du serveur | isolation maximale | état dédoublé, communication à inventer, cycle de vie à gérer (proposé par l'agent Sécurité, écarté par l'Architecte) |
| C. Sessions CSM interactives qui s'écrivent (comme les salons) | réutilise tout | chaque agent garde son propre historique (fil divergent), état « travaille / attend » absent pour Vibe, débat impossible à cadrer en tours |

Choix : **A**, décidé par le débat (Architecte, Avocat, Produit d'accord ; Sécurité contre).

## 5. Ce qui est décidé

### 5.1 Déroulé
- Un débat = un sujet (texte libre, fichiers joints possibles en lecture), un dossier de travail (lecture seule),
  une liste d'agents : {IA, rôle, consignes du rôle}. Rôles proposés : Architecte, Avocat du diable, Produit/UX,
  Sécurité et coûts, Pragmatique, Spécialiste du domaine ; rôles personnalisés possibles.
- **Tour 1, propositions** : tous les agents en parallèle, sans voir les autres (supprime le biais du premier qui
  parle).
- **Tour 2, critique croisée** : chacun lit tout le fil et doit formuler **au moins une objection nommée et
  argumentée** (« je conteste X parce que… »), puis sa position révisée. Ordre tiré au sort au départ, puis
  **décalé d'un cran à chaque tour** (le dernier d'un tour parle le premier au suivant) pour que ce ne soit pas
  toujours le même qui encaisse les objections (relecture Mistral). Ordres gardés dans `state.json` : le débat se
  rejoue à l'identique.
- **Tour 3, position finale** : chacun en quelques lignes.
- **Synthèse** : rédigée par un **agent qui n'a pas débattu** (nouvel appel, sans rôle), de la famille la moins
  représentée parmi les agents (égalité : Mistral, gratuit) ; un débat à une seule famille est permis, la synthèse
  porte alors l'avertissement « même famille que les débatteurs » (relecture) ; elle compte dans le budget ; neutre ; liste obligatoire des accords, des désaccords ouverts avec leurs
  arguments, des risques. **Aucun désaccord trouvé = alerte « consensus mou »** affichée comme un avertissement,
  pas comme une réussite.
- Tours supplémentaires possibles à la demande de l'utilisateur (bouton « Un tour de plus »).
- Arrêt automatique : nombre de tours atteint, budget atteint, ou deux tours de critique de suite « sans apport »
  (aucune objection nouvelle).

### 5.2 Place de l'utilisateur (décision de l'utilisateur, 07/12 : à tout moment)
- Il peut écrire **à tout moment** dans le fil. Son message est ajouté au fil tout de suite et lu par chaque agent
  à partir de son prochain appel ; un agent en train de répondre n'est pas interrompu.
- Il est marqué comme venant de l'utilisateur : les agents le prennent comme une consigne du débat (contrairement
  aux messages entre agents). **Seul l'orchestrateur pose les marques d'auteur** dans le prompt (balises qu'il
  génère à chaque appel, avec un jeton aléatoire) ; un texte d'agent qui imite « Toi : » ou une balise est neutralisé
  et ne peut jamais s'afficher ni être injecté comme venant de l'utilisateur (relecture Mistral).
- Pause (aucun nouvel appel), Reprendre, Arrêter, Un tour de plus, Retirer un agent.
- Après un plantage ou un redémarrage du serveur, un débat en cours revient **en pause** : rien ne repart sans clic
  (relecture).
- Il tranche toujours ; aucune conclusion n'est appliquée seule.

### 5.3 Fil commun et appels sans état
- Chaque appel d'un agent est **sans état** : `claude -p` ou `vibe -p`, jamais `-c` ni `--resume` (un historique
  par agent ferait diverger les fils ; `vibe -c` dépend du dossier et mélangerait deux agents Vibe).
- Le prompt de chaque appel contient : consignes communes du party mode, rôle et consignes de l'agent, sujet, fil
  du débat (messages intégraux des derniers tours, résumé des plus anciens au-delà d'une taille fixée), consigne
  du tour (proposer / critiquer avec objection / position finale / synthèse).
- **Seul l'orchestrateur écrit le fil** : journal en ajout seul `DATA/party/<id>/log.jsonl`
  ({n, tour, agent, ia, rôle, texte, jetons, coût, durée, horodatage, type : agent | utilisateur | système}) et
  état `DATA/party/<id>/state.json` (phase, tour, ordre, file d'appels, budget consommé), écrit après chaque
  message : un plantage ou un redémarrage du serveur reprend où on en était sans tout repayer.

### 5.4 Adaptateurs (un par IA)
Interface : `run({ prompt, cwd, readOnly, limits }) → { text, tokensIn, tokensOut, cost, ms, ok, error }`.
- **Claude** : `claude -p --output-format json` (jetons et coût lus dans la sortie), lecture seule par
  `--allowedTools Read Grep Glob` (pas d'écriture, pas de terminal), modèle choisi par agent, délai maximal par appel.
  **Lancé à part de la configuration de l'utilisateur** : sans serveurs MCP (`--strict-mcp-config` avec une liste
  vide), sans les hooks de CSM (aucun `--settings` de session, le débat ne doit pas apparaître comme une session),
  sans plugins si possible ; c'est ce qui coûtait ~50 000 jetons par intervention dans l'essai. Le CLAUDE.md et la
  mémoire du projet restent lus s'ils sont dans le dossier du débat (contexte utile). (Choix de Claude, relecture.)
- **Vibe** : `vibe -p --workdir <dossier> --enabled-tools <lecture seule> --max-turns --time-limit --max-price`,
  `--output-dir` pour lire jetons et coût (`export.json`) ; modèle et niveau de réflexion par agent (`--model`,
  `--thinking`) ; profils d'agent Vibe (`--agent`) utilisables comme rôles.
- **Environnement minimal** pour chaque CLI : pas d'héritage des variables du serveur (coffre, jetons, `HOOK_TOKEN`),
  seulement PATH, HOME, langue et ce dont la CLI a besoin pour sa connexion (relecture Mistral).
- Sorties normalisées en texte ; une CLI absente, non connectée ou dont le quota est épuisé = agent marqué
  indisponible dans le fil, le débat continue sans lui.
- Ajouter une IA = ajouter un adaptateur, sans toucher au reste.

### 5.5 Garde-fous
- **Lecture seule par construction** : outils d'écriture et terminal coupés dans chaque CLI ; dossier de travail
  du débat, jamais écrit.
- **Lecture limitée au dossier du débat** : `Read`/`Grep`/`Glob` de Claude peuvent lire tout le disque ; un hook
  de pré-outil propre au débat refuse tout chemin hors du dossier. Liste de refus même dans le dossier : `.env*`,
  clés (`*.pem`, `*.key`, `id_*`), `secrets*`, `node_modules`, `.git/` ; test dédié (relecture Mistral et Claude).
- **Confidentialité (décision de l'utilisateur, 07/12 : option C)** : Vibe lit le dossier du débat comme Claude,
  avec les mêmes limites (dossier du débat seulement, liste de refus ci-dessus). Options écartées : Vibe sans aucun
  fichier, ou seulement dans des dossiers autorisés. L'écran de création rappelle, une ligne, que les fichiers lus
  par une IA partent chez son fournisseur (Mistral pour Vibe, Anthropic pour Claude).
- Le serveur CSM exécute des CLI : arguments passés en tableau (jamais une ligne de shell), dossier vérifié,
  délai et arrêt forcé du processus et de ses enfants (réponse à l'objection de Mistral sur l'approche A).
- **Budget tenu par l'orchestrateur** (Claude n'a pas de plafond de coût) : plafond de jetons Claude par débat et
  par agent, compté hors jetons relus depuis le cache, affiché aussi en part estimée du quota 5 h de l'abonnement ;
  estimation avant le lancement (cas courant et pire cas) ; plafond atteint = **aucun nouvel appel** (blocage, pas
  seulement une alerte). Le débat respecte le plafond de quota de CSM (`lib/quotastop.js`) : quota atteint = débat
  en pause. Vibe : `--max-price 0` par défaut (gratuit), plus un plafond global par débat en temps et en nombre
  d'appels, pas seulement par appel (relecture Mistral). (Choix de Claude, relecture.)
- Délai maximal par appel ; un nouvel essai ; détection de boucle (message trop proche du précédent du même agent).
- Taille du fil injecté plafonnée (résumé des tours anciens) : la taille des prompts est le premier risque de coût.
- Le contenu venant d'une IA ne donne jamais d'ordre aux autres ni à l'app.

### 5.6 Écran
Nouvelle fenêtre « Party mode » (même allure que la vue d'un salon) :

```
┌ Party · « Choisir la base de données du projet X » ─── Tour 2/3 · 18 k jetons Claude / 60 k ─┐
│ Agents : ● Architecte (Claude)  ● Avocat (Claude)  ● Produit (Mistral)  ◌ Sécurité (Mistral, écrit…) │
├───────────────────────────────────────────────────────────────────────────────────────────────┤
│ Tour 1 · Architecte (Claude)  …                                                                │
│ Tour 1 · Produit (Mistral)    …                                                                │
│ Toi : « pense aussi au coût d'hébergement »                                                    │
│ Tour 2 · Avocat (Claude) — conteste Produit : …                                               │
├───────────────────────────────────────────────────────────────────────────────────────────────┤
│ [ Écrire au débat… ]                       Pause · Un tour de plus · Arrêter · Synthèse        │
└───────────────────────────────────────────────────────────────────────────────────────────────┘
```
- Chaque message : rôle, IA (couleur par famille), tour, objection mise en avant, coût.
- Fin : panneau Synthèse (accords / désaccords / risques, alerte consensus mou), boutons « Copier »,
  « Enregistrer en .md », « Envoyer à une session… » (choix de la session, message prérempli, rien n'est envoyé
  sans clic).
- Lancement : depuis la palette, le menu d'une session (sujet prérempli avec le dossier de la session) ou un
  bouton de la barre latérale ; écran de création : sujet, dossier, agents (IA + rôle), nombre de tours, budget.
- Débats passés : liste, relecture du fil et de la synthèse.

### 5.7 Activation et installation de Vibe (décision de l'utilisateur, 07/12)
- Le party mode est **désactivé par défaut** : réglage « Party mode » (Réglages › Outils) et bouton d'activation
  sur l'écran du party mode tant qu'il est coupé.
- Activer vérifie les IA disponibles. **Vibe absent : CSM propose de l'installer**, dans une fenêtre qui dit
  avant toute installation :
  - ce qui sera installé : la ligne de commande Mistral Vibe (`mistral-vibe`, avec `uv` s'il manque) dans le dossier
    de l'utilisateur, sans droits administrateur ;
  - **les limites** : l'usage de Vibe dépend du plan du compte Mistral de l'utilisateur (CSM ne promet pas la
    gratuité, il l'impose seulement de son côté avec `--max-price 0`) ; les fichiers que
    Vibe lit partent chez Mistral (rappel de 5.5) ; plafonds posés par CSM sur chaque débat (coût 0 $ avec
    `--max-price 0`, temps par appel et par débat, nombre d'appels et de tours) ; lecture seule ;
  - boutons « Installer » / « Plus tard ». Rien n'est installé sans ce clic.
- Installation : `uv tool install mistral-vibe` (et, si `uv` manque, son installeur officiel pour l'utilisateur),
  progression et journal affichés ; **échec** (réseau, installeur bloqué) : message clair, « Réessayer », et la
  commande à copier pour l'installer soi-même. Mise à jour proposée plus tard : `uv tool upgrade mistral-vibe`.
- **Chemin de `vibe`** : le serveur déjà lancé ne voit pas forcément le nouveau dossier dans son PATH. CSM retient le
  chemin complet (dossier `bin` de `uv tool dir --bin`, sinon `~/.local/bin`) et gère « installé mais introuvable »
  (relecture Mistral).
- **Connexion** : `vibe --setup` (« Setup API key and exit », présent dans Vibe 3.2.1 : vérifié avec `vibe --help`,
  Mistral pensait à tort qu'il n'existait pas) lancé dans un terminal de CSM ; repli : `vibe` interactif, dont
  l'accueil propose la connexion. La connexion est **vérifiée par un vrai appel** (`vibe -p "ping"` avec
  `--max-price 0` et un délai court), pas par la fin de la commande (relecture Mistral). Identifiants lus par Vibe
  dans le trousseau du système ou `~/.vibe/.env` : l'environnement minimal de 5.4 garde `VIBE_HOME` s'il est défini.
- **Confiance du dossier** : `--trust` retiré (revue finale, essai réel) : avec lui, Vibe applique la configuration du
  projet (`.vibe/config.toml`), qui peut lui faire lire hors du dossier ; c'est précisément ce qu'il faut ignorer.
- Vibe déjà installé : simple vérification (version, connexion par un appel test) puis activation.
- Claude toujours disponible ; un party mode Claude seul reste possible (5.1), avec l'avertissement de synthèse.
- Désactiver le party mode n'enlève pas Vibe (l'utilisateur peut s'en servir ailleurs).

## 6. Ce qui reste au développeur
- Texte exact des consignes communes, des rôles et des consignes de tour (s'inspirer du skill `forge`, fichier
  `conseil.md`).
- Taille exacte du fil injecté et méthode de résumé.
- Mesure de la similarité pour la détection de boucle.
- Liste exacte des outils en lecture seule de Vibe (`--enabled-tools`) et vérification que l'écriture est
  vraiment impossible (test).
- Routes et messages WebSocket, sur le modèle de `lib/salons.js`.
- Textes de l'interface en français et en anglais (`public/i18n.js`).
- Tests : adaptateurs avec de fausses CLI (sortie, erreur, délai dépassé), budget bloquant, reprise depuis
  `state.json`, message de l'utilisateur pendant un appel, lecture seule.

## 7. Plus tard
- Adaptateurs Codex (`codex exec`), Gemini (`gemini -p`), Ollama (modèles locaux, gratuits), Antigravity.
- Party mode dans le natif Windows et dans Tauri (chacun dans sa liste).
- Synthèse double (deux familles) comparée, si la synthèse unique se révèle partiale.
- Lien avec la réservation de fichiers entre sessions (`AMELIORATIONS.md`) pour l'étape « appliquer ».

## 8. Évolution après la 3.100.0 (décisions de l'utilisateur, 07/12 au soir)

Retours sur la première version (fenêtre par-dessus l'app) :

### 8.1 Un débat est une entrée de la liste des sessions
- Chaque débat apparaît dans la liste des sessions de la barre latérale, comme une session : nom (sujet abrégé, renommable), pastille d'état (`travaille` pendant un appel, `attend` en pause, `terminé`, `arrêté`), icône propre au party mode, groupe (glisser-déposer dans un groupe comme une session), menu clic droit (Pause, Reprendre, Un tour de plus, Arrêter, Renommer, Supprimer).
- Cliquer dessus l'ouvre **dans la zone principale**, à la place du terminal (même place qu'une session), plus dans une fenêtre modale. La fenêtre actuelle disparaît ; « Nouveau débat » ouvre l'écran de création dans la zone principale.
- Les filtres de la liste s'appliquent (En cours = débat en cours ou en pause, Terminées = débats finis). La liste n'ayant pas de filtre « Terminées », les débats finis sont rangés sous « En veille » (Travaillent = appel en cours, Attendent = en pause). Barre réduite : pastille avec l'initiale, comme une session.
- Persistance : la liste vient de `GET /api/party` ; le groupe et le nom d'affichage du débat sont gardés côté serveur (champs `name`, `group` du débat, route `PATCH /api/party/:id`).

### 8.2 Lancer un débat depuis une session en cours (option A)
- Depuis une session ouverte (menu de la session, palette « Débattre de… » quand une session est active, bouton dans la barre de la session) : sujet prérempli (sélection du terminal s'il y en a une, sinon vide), dossier = celui de la session.
- Le débat est **rattaché** à la session (`debate.sessionId`) : il apparaît dans la liste sous la session (retrait) et dans un nouvel onglet **« Débat »** du panneau latéral de la session, à côté du terminal (fil en lecture, état, boutons Pause / Arrêter, champ « Écrire au débat »).
- **À la fin du débat, la synthèse est envoyée automatiquement à la session** comme un message de l'utilisateur, précédée d'une ligne « Synthèse du débat « … » (party mode) : » ; si la session travaille, elle passe par la file d'attente de la session (comme « Envoyer » de la palette) ; si la session est arrêtée ou en veille, la synthèse reste dans le débat avec un bouton « Envoyer à la session ».
- Les agents du débat restent des agents à part (pas le Claude de la session). Option B (la session participe) : plus tard.

### 8.3 Mise en forme
- Les messages des agents et la synthèse sont affichés en **Markdown rendu** (titres, gras, italique, listes, citations, code, liens cliquables vers http/https seulement), construit élément par élément (jamais `innerHTML` avec du texte d'agent) ; les références `#n` deviennent des liens qui font défiler jusqu'à l'intervention citée.
- Chaque intervention : en-tête lisible (numéro, rôle, IA en couleur, tour, durée, jetons), corps aéré, largeur de lecture limitée ; la synthèse est mise en évidence (encadré, sections Accords / Désaccords / Risques repérées par leurs titres).
- Les messages de l'utilisateur à droite, ceux des agents à gauche ; défilement automatique vers le bas seulement si l'utilisateur est déjà en bas.

### 8.4 Précisions après relecture de Mistral (07/12)
- Envoi de la synthèse à la session : case « Envoyer la synthèse à la session à la fin » sur l'écran de création, **cochée par défaut** (choix de l'utilisateur), modifiable pendant le débat. Message envoyé : `[Party mode] Synthèse du débat « <sujet> » (pour information) :` puis la synthèse ; une seule synthèse par débat et par fin (un « tour de plus » en produit une nouvelle). File de la session : dans l'ordre d'arrivée, comme les autres messages en file ; l'élément de file affiche « party mode ». (Mistral voulait « manuel » par défaut : écarté, l'utilisateur a choisi l'envoi automatique.)
- Session supprimée ou retirée : le débat rattaché devient un débat libre (`sessionId` effacé), rien n'est envoyé. Session arrêtée ou en veille à la fin : rien n'est envoyé, bouton « Envoyer à la session » dans le débat. App ou serveur fermés pendant le débat : le débat revient en pause (5.2) ; la synthèse est envoyée quand il se termine après reprise.
- Supprimer un débat supprime son fil ; la synthèse déjà envoyée reste dans la conversation de la session.
- `PATCH /api/party/:id` : `name` (texte, 1 à 120 caractères, sans caractère de contrôle), `group` (même règles que les groupes de sessions), `sendToSession` (booléen) ; local seulement (pas à distance), comme les autres routes.
- Rendu Markdown : liste blanche d'éléments (h1-h4 rendus en titres de taille réduite, p, strong, em, code, pre, ul/ol/li, blockquote, a, hr) ; texte toujours posé par `textContent` ; liens seulement `http:`/`https:` (sinon texte brut), `target="_blank"` + `rel="noopener noreferrer"` (ouverts dans le navigateur par l'app) ; `#n` n'est un lien que si l'intervention n existe dans le fil.
- Le dossier du débat est figé à la création (un changement de dossier de la session n'a pas d'effet).

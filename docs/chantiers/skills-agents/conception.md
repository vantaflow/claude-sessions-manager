# Skills et agents fournis avec CSM — conception

## Approches comparées
1. **Plugin `csm` livré avec l'app, chargé par `--plugin-dir`** (comme Chantier). Rien d'écrit chez l'utilisateur, mis à jour avec CSM, coupable par réglage. Commandes `/csm:<nom>`.
2. Copier les skills dans `~/.claude/skills` au démarrage : noms courts (`/relire`), mais écrit dans les fichiers personnels, conflits avec ses skills, et la synchro `~/.claude` les répandrait.
3. Prompts MCP du serveur csm-memoire (comme charger-coffre) : noms longs (`/mcp__csm-memoire__relire`), pas d'agents.

Retenu : **1**.

## Décisions
- D-1 : dossier `plugin/csm/` (`.claude-plugin/plugin.json` nom `csm`), à côté de `plugin/chantier/` ; `server.js` ajoute un second `--plugin-dir` si le réglage `csmTools` (défaut vrai, libellé « Skills et agents de CSM », indépendant de `chantier`) est actif et que ce Claude Code connaît `--plugin-dir` (option répétable, vérifiée dans `claude --help`). Ancien Claude Code sans l'option : aucun plugin chargé, comme pour Chantier aujourd'hui (détection existante `nameFlag.plugin`) ; la ligne de contexte n'est ajoutée que si le plugin est réellement chargé.
- D-2 : skills (`skills/<nom>/SKILL.md`), consignes courtes et autonomes ; règles communes rappelées dans chacun : aucune attribution, secrets par le coffre, Azure DevOps en lecture seule.
  - `relire` : diff (indexé + non indexé + nouveaux fichiers), remarques classées bloquant/important/mineur avec fichier:ligne ; ne modifie rien sans demande ; peut lancer l'agent `relecteur`.
  - `commit` : relit le diff, message dans la langue et le style des commits du dépôt, commit (sans push sauf demande), sans attribution.
  - `pr` : GitHub → `gh pr create` (brouillon si demandé) après push de la branche ; Azure DevOps → ne crée rien, rend titre + description et indique le bouton « Créer une pull request » du panneau Modifications ; ajoute `AB#n` si la branche porte un numéro.
  - `tests` : trouve la commande (package.json, dotnet, pytest, go, cargo, make, justfile…), lance, en cas d'échec cause puis correction minimale, relance ; peut lancer l'agent `testeur`.
  - `publier` (`disable-model-invocation: true`) : conventions du dépôt (CHANGELOG, version, tag), tests verts d'abord, demande avant tout push si le dépôt n'est pas à l'utilisateur.
  - `reprise` : mémoire de CSM (`chercher` sur le dossier), `git status`/`log`, chantier en cours (`docs/chantiers/*/journal.md`) → où on en était et prochaine étape, sans rien modifier.
  - `debat` : avis de Claude puis de Mistral via `vibe` (lecture seule, mêmes options que l'agent `chantier:mistral`), remarques préfixées « Claude · » / « Mistral · », synthèse ; Vibe absent → le dire.
  - `memoire` : outils `mcp__csm-memoire__chercher` / `details` / `chronologie`, réponse sourcée (session, date).
- D-3 : agents (`agents/<nom>.md`) : `relecteur` (Read, Grep, Glob ; le diff lui est donné dans la demande par la session), `explorateur` (Read, Grep, Glob : carte du code d'un sujet), `securite` (Read, Grep, Glob : secrets en clair, injections, dépendances déclarées), `testeur` (Read, Grep, Glob, Edit, Write, Bash : écrit et lance des tests ; seul agent qui exécute). Aucun Bash pour les agents de lecture : Claude Code ne sait pas limiter Bash à la lecture. Aucun `mistral` (celui de Chantier sert).
- D-2b : **règle de push unique** : aucun push ni publication sans que l'utilisateur l'ait demandé dans le message qui lance la commande. `commit` ne pousse jamais. `pr` pousse seulement la branche courante (jamais `--force`, jamais la branche par défaut), parce que taper `/csm:pr` est la demande. `publier` n'est invocable que par l'utilisateur. `tests` propose la correction et ne l'applique que si la demande le dit (« /csm:tests corrige ») ou si la session était déjà en train de coder cette modification.
- D-2c : dégradations : `memoire` sans MCP csm-memoire → le dire (mémoire IA coupée dans les réglages) ; `debat` sans Vibe → le dire ; `pr` sans `gh` ou non connecté → rendre titre et description à coller et la commande `gh auth login`.
- D-4 : ligne de contexte dans `lib/csmcontext.js` quand `csmTools` est actif, listant les commandes.
- D-5 : création : `POST /api/skills` `{ kind: 'skill'|'agent', scope: 'user'|'project', session, name, description, body }` ; nom `^[a-z0-9][a-z0-9-]{0,62}$`, description sur une ligne (YAML entre guillemets échappés), corps ≤ 64 Ko ; refus 409 si le fichier existe au même endroit (personnel ou dossier) ; description réduite à une ligne de 300 caractères au plus, écrite en YAML entre guillemets doubles avec `\\` et `"` échappés ; corps en Markdown sous l'en-tête ; l'API exige déjà le jeton de l'app (`x-csm-token`) : une page web ne peut pas l'appeler ; refusée en pilotage à distance (route locale seulement, comme les extensions : `remoteForbidden`) ; `project` exige une session dont le dossier existe. Fenêtre Skills : bouton « Créer » → petit formulaire dans la fenêtre (pas de prompt()).
- D-5b : `GET /api/skills` renvoie aussi les agents (`kind: 'agent'`, commande `@nom`) ; la fenêtre Skills les affiche avec « Utiliser » qui écrit « Utilise l'agent nom pour : » dans la saisie.
- D-6 : réglage `csmTools` dans Réglages à côté de « Méthode Chantier ».

## Risques
- Nom de commande plus long (`/csm:relire`) : atténué par la fenêtre Skills, la palette `@` et les raccourcis Ctrl+Maj+n.
- Un skill qui pousse ou publie sans le vouloir : `publier` non invocable par le modèle ; `commit` ne pousse pas.

## Débat
Second avis : Mistral (Vibe, lecture seule), 13/12.
- Mistral · P0 multi `--plugin-dir` non vérifié → Claude · vérifié : `claude --help` dit « repeatable » ; repli décrit en D-1. Traité.
- Mistral · P0 « Bash en lecture » n'existe pas → Claude · d'accord, Bash retiré des agents de lecture (D-3). Traité.
- Mistral · P0 noms courts contradictoires → Claude · brief corrigé : `/csm:<nom>` seulement. Traité.
- Mistral · P0 règle de push incohérente → Claude · règle unique D-2b. Traité.
- Mistral · P1 réglage / critère 1 ambigus → Claude · `csmTools` indépendant de Chantier, critère 1 réécrit. Traité.
- Mistral · P1 collisions → Claude · `/relire` personnel et `/csm:relire` coexistent (espaces différents) ; 409 au même endroit seulement. Traité.
- Mistral · P1 critères flous → Claude · critères 2 à 5 rendus vérifiables par tests ; le contenu des consignes se vérifie à la relecture (porte verifier). Traité.
- Mistral · P1 agents invisibles → Claude · listés dans la fenêtre Skills (D-5b). Traité.
- Mistral · P1 `POST /api/skills` sans modèle de menace → Claude · jeton obligatoire déjà en place, route réservée à la machine locale (D-5). Traité.
- Mistral · P1 validation du contenu → Claude · schéma précisé (D-5). Traité.
- Mistral · P1 `tests` corrige sans demande → Claude · encadré par D-2b. Traité.
- Mistral · P1 `memoire` sans MCP → Claude · D-2c. Traité.
- Mistral · P2 (gh absent, version du plugin, style des commits, longueur de description) → Claude · gh et longueur traités (D-2c, D-5) ; version `1.0.0` dans plugin.json ; style des commits = lire `git log -20`. Raccourcis Ctrl+Maj+n : existants, inchangés.
Aucune objection P0 restante.

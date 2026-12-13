# Skills et agents fournis avec CSM — brief

## Le problème
Les gestes de développement les plus fréquents (relire avant commit, écrire un commit, ouvrir une PR, lancer les tests, publier, reprendre une session, demander l'avis de Mistral, retrouver une décision) se redemandent à chaque fois en phrases libres. Le résultat varie d'une session à l'autre, et les règles de l'utilisateur (aucune attribution, Azure DevOps en lecture seule, coffre pour les secrets) doivent être rappelées. CSM fournit déjà la méthode Chantier (gros développements), mais rien pour ces gestes courts. Créer un skill ou un agent soi-même demande d'écrire les fichiers à la main.

## Pour qui
L'utilisateur de CSM qui développe dans ses sessions ; les sessions Claude elles-mêmes (agents appelables).

## Objectif
Huit commandes courtes et quatre agents disponibles dans toute session CSM, sans installation, coupables par un réglage ; création d'un skill ou d'un agent depuis la fenêtre Skills (un formulaire, sans éditer de fichier à la main).

## Périmètre
- Plugin `csm` livré avec l'application (comme `chantier`), chargé par `--plugin-dir` : skills `relire`, `commit`, `pr`, `tests`, `publier`, `reprise`, `debat`, `memoire` ; agents `relecteur`, `explorateur`, `testeur`, `securite`.
- Réglage « Skills et agents de CSM » (`csmTools`, actif par défaut, indépendant du réglage Chantier), ligne de contexte dans les sessions.
- Fenêtre Skills : bouton « Créer » (skill ou agent, personnel ou du dossier de la session).

## Hors périmètre
- Refaire les étapes de Chantier (cadrer → livrer) ; l'agent `mistral` de Chantier est réutilisé, pas dupliqué.
- Toute écriture vers Azure DevOps (PR, work items, commentaires) : `/csm:pr` y prépare seulement titre et description.
- Modifier ou supprimer un skill existant depuis l'interface.

## À valider en priorité
- Les commandes sont namespacées par Claude Code : `/csm:relire` (ou `/relire` quand aucun autre skill ne porte ce nom). Lecture retenue : commandes `/csm:<nom>` (plugin nommé `csm`) ; pas de copie dans `~/.claude/skills` pour avoir des noms nus.

## Hypothèses
- H-1 : un plugin à part (`plugin/csm`) plutôt que dans `chantier`, pour pouvoir couper l'un sans l'autre.
- H-2 : les skills sont des consignes autonomes (pas d'appel à l'API de CSM) ; ils citent les panneaux de CSM quand l'utilisateur peut y cliquer.
- H-3 : `/csm:publier` ne s'utilise que tapé par l'utilisateur (`disable-model-invocation`).
- H-4 : la création écrit `~/.claude/skills/<nom>/SKILL.md` ou `~/.claude/agents/<nom>.md` (personnel), ou sous `.claude/` du dossier de la session ; jamais d'écrasement.

## Critères de réussite
1. Une session lancée par CSM reçoit `--plugin-dir` vers `plugin/csm` en plus de `plugin/chantier` ; `csmTools` coupé retire seulement `plugin/csm` (et sa ligne de contexte), Chantier reste.
2. Chaque skill et agent a un en-tête YAML avec `name` égal au nom du dossier/fichier et une `description` non vide de 300 caractères au plus (test automatique) ; `GET /api/skills` liste les 8 skills sous `/csm:<nom>`.
3. Les consignes de `pr` interdisent toute création vers Azure DevOps ; `relecteur`, `explorateur`, `securite` n'ont pas l'outil Bash (test sur les en-têtes).
4. « Créer » écrit le fichier, refuse un nom invalide (400) ou déjà pris au même endroit (409) ; le skill ou l'agent apparaît aussitôt dans la fenêtre Skills (les agents y sont listés aussi).
5. Tests serveur (plugin chargé, réglage, en-têtes, création) et test d'interface (création depuis la fenêtre) verts sur Windows et macOS.

## Ce qui existe déjà et sera réutilisé
`plugin/chantier` et son chargement (server.js, réglage `chantier`, test), `lib/skills.js` (liste, en-tête YAML), fenêtre Skills (`public/skills.js`), `lib/csmcontext.js`, empaquetage `plugin/**`.

## Propositions d'amélioration
| proposition | effort | impact |
|---|---|---|
| Modèles de départ dans « Créer » (relecture, déploiement…) | S | faible |
| Partager un skill créé entre machines (déjà fait par la synchro ~/.claude/skills) | — | — |

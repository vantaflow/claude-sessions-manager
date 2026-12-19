# Lot P1b — extensions Engineering — brief

## 1. Problème
Chantier n'utilise que ses propres agents. Un domaine qu'il ne connaît pas (règles métier d'un client, bases, dépôts privés) demande des experts que l'utilisateur a déjà dans un plugin privé, mais Chantier ne sait ni qu'ils existent, ni quand les appeler, ni s'ils peuvent marcher (jeton, MCP, réseau). La liste « Capacités supplémentaires » de la méthode est vide depuis P0.

## 2. Pour qui
Chantier (cadrer, réaliser, auditer, vérifier) ; l'utilisateur qui écrit un plugin d'experts ; les autres utilisateurs de CSM, qui n'ont pas ces plugins.

## 3. Objectif
Un plugin ou une extension déclare ses **capacités** (agent, rôle, quand l'appeler, ce qu'il lui faut) dans un bloc `engineering` de son `.csm.json` ; CSM les agrège, vérifie leurs prérequis et les expose (route + outil MCP `capacites`) ; Chantier lance celles qui s'appliquent et verse leurs constats au registre.

## 4. Périmètre
- Bloc facultatif `engineering` dans `.csm.json` (`"csm": 1` inchangé, ancien fichier valide) : `api: { engineering: 1 }`, `capabilities[]` = `{ id, kind (plan | gate | audit | e2e | verify | knowledge), agent (plugin:agent), phase[] (cadrer | story | chantier | final), when { sensitive[], files[] (globs), keywords[] }, requires { env[], mcp[], commands[] }, output (constats | rapport | etat-des-lieux), description }`.
- Validation stricte (noms, globs bornés, tailles), contrat JSON Schema `docs/schemas/engineering-capabilities.schema.json` (api.engineering 1).
- Découverte : capacités des extensions **activées** (importées et dossiers `csm/` des plugins installés) ; prérequis vérifiés : variable présente (coffre ou environnement, **nom seulement**), serveur MCP configuré (nom dans la config de Claude Code), commande présente (environnement détecté, P1a).
- Exposition : `GET /api/engineering/capabilities?cwd=&phase=&files=` (même protections et même règle de dossier que P1a) et outil MCP `capacites` ; statut par capacité : `disponible` / `prérequis manquants` (liste) ; déclencheurs évalués pour un dossier et des fichiers donnés.
- Chantier : `cadrer` relève les capacités applicables dans `etat-des-lieux.md` ; `realiser`, `auditer`, `verifier` lancent celles de leur phase dont le déclencheur s'applique ; un `knowledge` (expert de domaine) est consulté au cadrage pour l'existant ; constats préfixés par l'`id` ; prérequis manquant = limitation, jamais bloquant ; Chantier peut aussi appeler un skill autonome utile, sans faire tourner deux outils sur la même tâche.
- Confidentialité : capacités et rapports des experts **jamais** transmis à un contact (salons, sessions partagées) ni dans un export `.csmx` d'extensions de plugin ; aucun contenu métier dans le dépôt public (exemple neutre `exemple-metier`).
Hors périmètre : exécution des agents par CSM (Claude Code les lance, arbitrage « orchestrateur qui observe ») ; bus d'événements et orchestrateur (P1c si un consommateur apparaît) ; interface Réglages des capacités (P2).

## 5. À valider en priorité
- H-1 : un nouveau `kind: knowledge` (expert consulté pour l'existant d'un domaine) s'ajoute aux kinds du plan (plan, gate, audit, e2e, verify) : c'est le cas d'usage cité par l'utilisateur (« une demande métier qu'il ne connaît pas → il fait appel à quelqu'un qui a les informations »).

## 6. Hypothèses
- H-1 : voir § 5.
- H-2 : « MCP présent » = nom déclaré dans la configuration de Claude Code (`~/.claude.json`, globale ou du projet, et MCP des plugins installés) ; la connexion effective n'est pas testée (limitation affichée).
- H-3 : « variable présente » = secret du coffre appliqué sous ce nom **ou** variable présente dans l'environnement du serveur ; jamais la valeur.
- H-4 : `when.files` : globs simples (`**`, `*`, `?`), 20 au plus, 200 caractères chacun ; `when.keywords` : comparés sans casse ni accents au texte du besoin, que Chantier passe à la route (paramètre `q`) : évaluation déterministe côté serveur.
- H-5 : `agent` = `plugin:nom` (agent d'un plugin installé) ou `nom` (agent de l'utilisateur, de CSM ou de Chantier) ; introuvable → « indisponible : agent introuvable ».
- H-6 : statuts : `disponible` ou `indisponible` (avec la liste `manquants`).

## 7. Critères de réussite
1. Une extension avec un bloc `engineering` valide est chargée ; un bloc invalide est refusé seul (le reste de l'extension reste utilisable) avec un message clair.
2. La route et l'outil MCP rendent les capacités, leur statut et leurs prérequis manquants, conformes au schéma, sans valeur de secret ni chemin.
3. Pour un dossier et des fichiers donnés, seules les capacités dont le déclencheur s'applique sont « applicables ».
4. Sans aucune capacité (autre utilisateur), les étapes de Chantier ne lancent rien de plus (« liste vide → rien ») ; les règles P0 des skills restent vraies (tests de caractérisation).
5. Les skills Chantier relèvent, lancent et enregistrent les capacités applicables ; un prérequis manquant devient une limitation notée.
6. Aucune capacité ni rapport d'expert ne part vers un contact ni dans un export ; les sorties d'une capacité confidentielle sont rangées hors du dépôt ; aucun contenu métier dans le dépôt public.
7. macOS et Windows : CI verte.

## 8. Existant réutilisé
`lib/extensions.js` (cleanExtension, all/enabled, pluginDirs, listSyncExtensions), `lib/engineering.js` (route, allowedDir, zonesOf), `lib/envintel.js` (commandes présentes), `lib/vault` (noms des variables), `lib/netwait.js` (lecture de la config MCP), `lib/memai/mcp.js`, `test/jsonschema.js`, `docs/extensions.md`, méthode (« Capacités supplémentaires »).

## 9. Propositions d'amélioration
- Fort : prérequis « réseau » (VPN, hôte joignable) — plus tard, à la demande.
- Moyen : afficher les capacités dans Réglages › Extensions (P2).

## 10. Niveau
2 — nouveau contrat (schéma, route, outil MCP), plusieurs modules, aucun écran nouveau.

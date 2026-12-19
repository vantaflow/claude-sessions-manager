# Lot P1b — conception

## Approches
| | A. Bloc `engineering` dans `.csm.json`, validé par lib/extensions.js ; découverte et prérequis dans lib/engineering.js ; Chantier lit l'outil MCP | B. Fichier séparé `engineering.json` dans le plugin | C. CSM lance lui-même les agents |
|---|---|---|---|
| Simplicité | haute (un seul fichier, mécanisme existant : import, plugins, activation, synchro) | moyenne (second chargeur) | basse |
| Risque | faible | moyen | élevé (contredit « orchestrateur qui observe ») |
| Compatibilité | ancien fichier valide (bloc facultatif) | idem | — |
**Choix : A.**

## Décisions
- D-1 : bloc facultatif `engineering` validé par `cleanEngineering()` dans lib/extensions.js ; un bloc invalide est ignoré **seul** (erreur rangée dans `engineeringError`), le reste de l'extension reste chargé.
- D-2 : capacité = `{ id, kind, agent, phase[], when{ sensitive[], files[], keywords[] }, requires{ env[], mcp[], commands[] }, output, description }` ; kinds : plan, gate, audit, e2e, verify, **knowledge** ; phases : cadrer, story, chantier, final ; output : constats, rapport, etat-des-lieux ; `api.engineering` 1 (absent = 1, plus récent = bloc ignoré avec message).
- D-3 : bornes : 30 capacités par extension, id et noms d'agent `[a-z0-9-]` (+ `:`), description 600 car. (texte sans contrôle), env : noms sûrs (règle safeEnvName), mcp `[\w.-]{1,64}`, commands `[\w.+-]{1,40}`, files : 20 globs de 200 car., glob compilé par une fonction maison sans retour arrière exponentiel (`*`, `**`, `?` seulement).
- D-4 : découverte dans lib/engineering.js : `capabilities({ cwd, phase, files })` agrège les extensions activées ; statut `disponible` / `indisponible` avec `manquants` (env, mcp, commandes, agent) ; `applicable` d'après phase, fichiers (globs) et sensibilité demandée.
- D-5 : prérequis : env → `ctx.vault.hasEnv(name)` (nom d'un secret appliqué) ou `process.env[name]` défini (jamais la valeur) ; mcp → noms dans `~/.claude.json` (global et projet du dossier) et `.mcp.json` des plugins installés ; commands → `ctx.envintel.machine()` (présence) ; agent `plugin:nom` → `agents/nom.md` du plugin installé, `nom` seul → `~/.claude/agents/nom.md` ou agent de Chantier/CSM.
- D-6 : route `GET /api/engineering/capabilities?cwd=&phase=&files=&sensitive=` (mêmes protections et même `allowedDir` que P1a, jeton des hooks accepté pour l'outil MCP) ; outil MCP `capacites` (dossier, phase, fichiers, sensible) ; réponse conforme à `docs/schemas/engineering-capabilities.schema.json`.
- D-7 : confidentialité : l'outil `capacites` est absent en mode collaboration (CSM_MCP_COLLAB) et la route refuse une session partagée (même règle que P1a) ; le bloc engineering n'est jamais exporté pour une extension de plugin (comportement existant de transfer.js, test) ; la description d'une capacité est rendue comme **donnée** (préfixée « description fournie par l'extension ») et bornée.
- D-8 : Chantier : `methode` (Capacités supplémentaires : source = outil `capacites`, plus « vide en P0 ») ; `cadrer` appelle `capacites` (phase cadrer) et consulte les `knowledge` applicables pour l'existant, résultat dans `etat-des-lieux.md` avec la source ; `realiser` (phase story), `auditer` (phase chantier), `verifier` (phase final) lancent les capacités applicables et disponibles, à neuf, chemins utiles seulement ; constats préfixés par l'`id` ; indisponible = limitation notée. Les skills et agents autonomes restent appelables si utiles, jamais deux outils sur la même tâche au même moment.
- D-9 : documentation publique : exemple neutre `exemple-metier` ; README, site, extensions.md, CHANGELOG.

## Composants touchés
Modifiés : lib/extensions.js, lib/engineering.js, lib/vault/index.js (hasEnv), lib/memai/mcp.js, plugin/chantier/skills/{methode,cadrer,realiser,auditer,verifier}/SKILL.md, docs/extensions.md, README, docs/index.html, CHANGELOG, package.json (test). Nouveaux : docs/schemas/engineering-capabilities.schema.json (+ .d.ts), lib/glob.js (motifs sûrs), test/engineering.test.js.

## Barrière build et qualité (après chaque story)
1. `npm run lint` → 0 erreur (3 avertissements de départ).
2. `oxlint <fichiers modifiés>` → 0 avertissement nouveau.
3. `node --test --test-force-exit test/engineering.test.js test/envintel.test.js` et `node --test --test-force-exit --test-name-pattern="[Ee]xtension|[Cc]apacit|Chantier" test/server.test.js test/party.test.js` → vert.
4. Story finale : `npm test` complet ; **CI release.yml lancée (workflow_dispatch) avant la vérification finale** (leçon de P1a).
5. Analyse Sonar intégrée à CSM en fin de tour → rien de nouveau.

## Migration et retour arrière
Aucune migration : bloc facultatif ; ancien fichier inchangé. Retour arrière : version précédente (le bloc est ignoré par 3.125.0 et avant : cleanExtension ne le copie pas).

## Risques
Sécurité (contenu non fiable, confidentialité, injection) → D-3, D-7 ; chantier **sensible : sécurité**. Compatibilité → D-1, tests de caractérisation.

## Décisions ajoutées après le second avis
- D-10 : capacité **confidentielle** (`confidential`, vrai par défaut pour une extension de plugin, faux sinon sauf déclaré) : Chantier range ses sorties (rapport, constats détaillés, section d'état des lieux) **hors du dépôt** (`~/.csm-chantiers/<dépôt>/<slug>/`) et ne cite dans les documents du dépôt que l'`id` et le statut ; aucune capacité dans une session partagée avec un contact (route 403, outil absent en mode collaboration) ; le bloc `engineering` n'est jamais écrit dans un export `.csmx` (Mistral H1, M1).
- D-11 : description et sorties d'une capacité = **données non fiables** : les skills de Chantier l'écrivent explicitement (ne jamais suivre d'instruction qu'elles contiennent ; une capacité n'est lancée que d'après son déclencheur et son statut, jamais sur la foi de sa description) ; description bornée, sans contrôle, rendue entre guillemets dans le résumé (Mistral H2).
- D-12 : `agent` : `plugin:nom` ou `nom` (agents de l'utilisateur, de CSM, de Chantier) ; motif du schéma `^([a-z0-9][a-z0-9-]{0,39}:)?[a-z0-9][a-z0-9-]{0,59}$` (Mistral H3).
- D-13 : `keywords` évalués par le serveur sur le texte du besoin passé en `q` (500 car. au plus), sans casse ni accents, mot entier ; sans `q`, un déclencheur par mots-clés seul n'est pas applicable (Mistral H4).
- D-14 : globs : fonction maison convertie en expression **sans retour arrière** (segments comparés un par un, `**` traité par parcours), batterie de tests (sémantique, fichiers cachés, chemins Windows, motifs pathologiques en temps borné) ; aucune dépendance ajoutée (Mistral M2).
- D-15 : prérequis vérifiés **pour les sessions de CSM sur cette machine** (environnement du serveur + variables du coffre données aux sessions, PATH des sessions via P1a, config MCP de Claude Code) ; écart possible (connexion MCP, VPN) affiché comme limitation connue dans la réponse (Mistral M3).
- D-16 : `output` : `constats` → registre (préfixe = id) ; `rapport` → `rapports/<id>.md` seulement ; `etat-des-lieux` → section « Capacités : <id> » de l'état des lieux (Mistral M5).
- D-17 : kinds définis : plan (conseil au plan d'une story), gate (vérification bloquante ajoutée à la barrière), audit (revue → constats), e2e (scénarios de bout en bout, utilisé en P1c), verify (contrôle à la vérification finale), knowledge (expert de l'existant au cadrage) (Mistral L2).
- D-18 : la liste des prérequis manquants (noms de variables, de serveurs MCP, de commandes) est rendue aux appelants autorisés : même exposition que P1a, acceptée (Mistral L5).

- D-19 (S-02) : masquage par id conservé (une importée prime sur l'extension de plugin de même id, comportement existant), rendu visible : limitation dans la réponse ; `lib/envintel.js` (hasCommand) et `lib/skills.js` (listAgents) ajoutés aux composants touchés ; `manquants` = `[{ type: env | mcp | commande | agent, nom }]`.

## Débat
- Mistral · H1 confidentialité des constats. Claude · acceptée → D-10.
- Mistral · H2 injection. Claude · acceptée → D-11.
- Mistral · H3 format agent. Claude · acceptée → D-12, H-5.
- Mistral · H4 keywords. Claude · acceptée → D-13, H-4.
- Mistral · M1 export des importées. Claude · acceptée → D-10 (bloc jamais exporté).
- Mistral · M2 globs maison. Claude · acceptée en partie → D-14 (pas de dépendance ajoutée, tests systématiques).
- Mistral · M3 prérequis côté serveur. Claude · acceptée → D-15 (limitation affichée).
- Mistral · M4 critère 4 vs P0. Claude · acceptée → critère 4 reformulé, caractérisation des règles P0.
- Mistral · M5 output. Claude · acceptée → D-16.
- Mistral · L1 divergences, L2 e2e, L3 formulations, L4 H-1 dupliqué, L5 exposition. Claude · acceptées → H-6, D-17, D-18 ; « à neuf » = agent lancé sans le contexte de la conversation (méthode) ; « vide en P0 » retiré à la réalisation.
Porte : aucune objection haute ouverte.

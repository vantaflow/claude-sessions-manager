# Lot P1b — état des lieux

Commit analysé : 992da44 (main, 3.125.0). Empreintes sha256 (16) : package.json ef579505f2e0674f, package-lock.json aa13afff66fbba17.

## Environnement
Source : rapport d'environnement de CSM (P1a), confirmé par commandes de détection. Darwin arm64, 8 cœurs ; Node v24.3.0, npm 11.12.0 ; claude, vibe, oxlint, shellcheck, actionlint présents ; Docker absent ; Stryker hors du dépôt (copie jetable) ; CI release.yml (macOS, Windows ; server, app ; workflow_dispatch sans publication hors tag).

## Barrière de départ
Commandes (main, 3.125.0) : `npm run lint`, `npm test` → lint 0 erreur 3 avertissements ; tests 410, réussis 408, échecs 0, ignorés 2 (barriere-depart.txt). CI de référence verte : run 50546361954.

## Cartographie
- lib/extensions.js : cleanExtension (31-88, validation déclarative, aucun code exécuté), pluginDirs (178-189, plugins installés via installed_plugins.json, dossier csm/), all / enabled (cache 30 s, priorité importée > plugin), ctx.enabledExtensions, ctx.listSyncExtensions (kind imported / plugin), routes /api/extensions (295-352).
- lib/transfer.js:202 : l'export .csmx n'emporte que les extensions importées (kind imported), jamais celles des plugins.
- lib/salons.js : n'utilise pas les extensions (aucune mention).
- lib/engineering.js : route /api/engineering/environment, allowedDir, zonesOf, ctx.envintel (P1a).
- lib/envintel.js : machine() (commandes présentes), report().
- lib/vault/index.js : items avec targets.env (205-216 : variables données aux sessions), ctx.vault (527).
- lib/netwait.js:12-24 : lecture de ~/.claude.json (mcpServers globaux et par projet).
- lib/memai/mcp.js : outils MCP (TOOLS, call, get, COLLAB_ONLY).
- plugin/chantier/skills : methode (Capacités supplémentaires, liste vide en P0), cadrer, realiser, auditer, verifier ; test/party.test.js (règles P0 sur ces textes).
- docs/extensions.md : format des extensions ; docs/schemas/ (contrat P1a).

## Zones à risque
- Sécurité (sensible) : contenu d'extension non fiable (validation stricte, tailles, globs sans ReDoS) ; aucune valeur de secret ni chemin rendu ; confidentialité vis-à-vis des contacts (salons) et de l'export ; injection de prompt via description de capacité (texte lu par le modèle).
- Compatibilité : extensions existantes sans bloc engineering, synchro des extensions, mode collaboration du MCP.

## Tests de caractérisation
Tests existants des extensions (server.test.js, motifs « extension ») et règles P0 de party.test.js : relancés avant toute modification ; une extension sans bloc engineering doit rester identique (test ajouté en S-01).

## Outil de mutation
Stryker (copie jetable, comme P1a).

## Capacités supplémentaires
Aucune (c'est ce lot qui les crée).

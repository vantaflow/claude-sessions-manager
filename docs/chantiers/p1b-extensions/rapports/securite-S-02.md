# Revue de sécurité — S-02 (agent securite, commit 265a619), sortie enregistrée par la session principale

Bilan : 0 haute, 1 moyenne, 1 basse. Sortie de capabilities() en liste blanche : ni chemin, ni fichier, ni valeur, ni message brut. Vérifiés sans constat : hasEnv booléen, noms filtrés (safeEnvName / DANGEROUS_ENV), hasCommand sans exécution hors catalogue, champs rendus validés, q / files bornés, globs sans RegExp, masquage signalé.

### SEC-1 · moyenne · lib/engineering.js:104, 113
mcpNames lit <cwd>/.mcp.json par readFileSync sans borne ni contrôle de type, liens suivis : dépôt cloné avec `.mcp.json -> /dev/zero` → serveur CSM bloqué (reproduit : 5,5 Go en 20 s). Même voie nouvelle pour skills.plugins (<cwd>/.claude/settings*.json) et listAgents (<cwd>/.claude/agents/*.md). Correction : lecteur borné (lstat, open, fstat isFile, ≤ 256 Kio), liens refusés.

### SEC-2 · basse · lib/engineering.js:83-88
30 capacités × 20 globs adverses × 200 fichiers : ~150 ms de blocage par extension et par appel ; globs recompilés à chaque appel. Correction : budget de comparaisons par appel (au-delà : non applicable + limitation), globs compilés une fois.

### À vérifier
S-03 : route / outil MCP par allowedDir + refus des sessions partagées ; .mcp.json du dépôt compté sans approbation (enabledMcpjsonServers / enableAllProjectMcpServers) → statut faussé ; description = donnée non fiable pour les agents.

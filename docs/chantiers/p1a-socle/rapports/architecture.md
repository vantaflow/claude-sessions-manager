# Revue architecture — chantier p1a-socle (agent architecture, plage 949a9d4..02ee240), sortie enregistrée par la session principale

Architecture constatée : modules lib/<x>.js en function(ctx) chargés par server.js (liste ligne 1852), routes via ctx.route, services exposés sur ctx, fonctions pures exportées à côté ; mcp.js processus séparé en HTTP avec jeton des hooks + X-CSM-From. Le diff respecte ce schéma (engineering = module ctx, envintel = service pur injectable, import envintel → tests.detect à sens unique, outil MCP par la route). Ni violation de couche ni dépendance circulaire.

### ARC-1 · moyenne · lib/envintel.js:20
envintel (socle) importe ./party/adapters (minimalEnv, killTree) : ENV_KEEP est faite pour les CLI d'IA (CLAUDE_CONFIG_DIR, VIBE_HOME, proxys, USER/LOGNAME) ; une variable ajoutée pour party passerait aux programmes sondés ; une refonte de party casse le socle. Correction : utilitaire neutre (lib/proc.js) avec killTree et minimalEnv(base, keep) ; liste figée propre à envintel.

### ARC-2 · moyenne · lib/engineering.js:48
toolsDir recodé (DATA/tools) au lieu de ctx.devToolsDir() (null si devTools coupé ou absent) : le rapport annonce des outils absents du PATH des sessions ; la clé du cache ne bouge pas avec le réglage. Correction : toolsDir en fonction évaluée à chaque probePath et calcul de clé, () => ctx.devToolsDir?.() || null.

### ARC-3 · basse · lib/tests.js:47-50
D-11 promet un comportement identique, mais detect ne suit plus les liens et ignore les fichiers > 1 Mo (panneau Tests compris) : projet dont package.json est un lien → plus de commande reconnue ; décision non écrite. Correction : l'écrire (D-11 amendée, CHANGELOG) ou suivre les liens restant dans root et ne refuser que les fichiers spéciaux.

### ARC-4 · basse · lib/memai/mcp.js:54
enum des sections recopié à la main au lieu de SECTION_NAMES ; aucun test d'égalité : une section ajoutée serait refusée par le client MCP. Correction : construire l'enum depuis SECTION_NAMES, ou test d'égalité.

Total : 0 haute, 2 moyennes, 2 basses

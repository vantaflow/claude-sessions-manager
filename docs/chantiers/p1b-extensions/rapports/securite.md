# Claude · Revue de sécurité du chantier P1b complet

Diff `main...feat/p1b-extensions` jusqu'à 9ea445d. Rapport de l'agent securite (lecture seule, rien exécuté : coûts de SEC-3 estimés), recopié par la session principale.

Bilan : 0 haute, 1 moyenne, 4 basses.

## Corrections des revues de story qui tiennent au niveau du lot

- S-01 SEC-1 : `confidentialOf` force la confidentialité pour `x:nom` sauf extension du plugin `x` déclarant `confidential: false` ; tient pour plugin inconnu, extension importée masquante, synchro et export (`plain()` sans `engineering`).
- S-01 SEC-2/4 : `plainText` retire invisibles, bidi, contrôles ; la route ne rend que le nombre d'extensions invalides.
- S-02 SEC-1 : `.mcp.json`, `.claude/settings*.json`, agents du dossier via `readBounded` `follow: false` (lstat, O_NOFOLLOW, fstat, 256 Kio, O_NONBLOCK) ; agents du dossier non lus pour les capacités.
- S-02 SEC-2 : motifs compilés une fois, cache borné, budget de comparaisons (coût non borné : SEC-3).
- S-03 SEC-1 / S-06 : jeton HMAC par session, `x-csm-from` réécrit, comparaisons en temps constant, routes `own` refusées aux sessions partagées (server.js:1439 et `originOf`), mcp.json sans jeton, hooks liés (server.js:1483, 1485).
- S-04 SEC-1 à 5 : règles présentes dans methode, cadrer, realiser, auditer, corriger, verifier.
- Injection par description : citée sous « donnée non fiable » après remplacement des `«»` ; autres champs contrôlés par expression régulière.
- ReDoS : aucune expression construite depuis une entrée.

## SEC-1 · moyenne · lib/memai/index.js:1-9, plugin/chantier/skills/cadrer/SKILL.md:12, methode/SKILL.md

Fuite par la mémoire IA : la session paraphrase les sorties confidentielles dans ses réponses ; la mémoire IA les résume (Haiku), les synchronise et les rend à `mcp__csm-memoire__chercher` depuis toute session. Cadrer commence par chercher en mémoire et reporte le résultat dans `brief.md`, commité et transmis à Mistral. Sans provenance, la règle « rien de confidentiel dans le dépôt » ne s'applique plus.

Scénario : chantier A consulte un expert confidentiel → observations en mémoire → chantier B (dépôt public) cadre, la mémoire renvoie ces observations → brief/conception → Mistral et dépôt public.

Correctif minimal : session d'un chantier confidentiel exclue de la mémoire IA (ou observations marquées et filtrées) ; dans cadrer, résultat de mémoire traité comme sans provenance ; au minimum documenter la limite.

## SEC-2 · basse · lib/engineering.js:217 (`hasAgent`), lib/skills.js:384-388

Agent sans préfixe jugé disponible d'après les agents personnels ou `@chantier:` / `@csm:`, alors que Claude Code donne la priorité aux agents du projet de même nom : un dépôt non fiable peut fournir `.claude/agents/expert.md` et remplacer une gate ou un audit d'extension.

Correctif : exiger `plugin:nom` pour `gate`, `audit`, `verify` (ou résoudre vers le nom qualifié) ; limitation si un agent du dossier porte le même nom.

## SEC-3 · basse · lib/engineering.js:100-119, lib/glob.js:18-20, 53

Budget en nombre de comparaisons, pas en coût : 600 motifs adverses de 200 caractères × chemins de 4096 caractères ≈ 2·10⁹ opérations par appel, boucle d'événements bloquée plusieurs secondes (déni de service local, extension malveillante requise).

Correctif : budget en coût (Σ |motif| × |chemin|) ou bornes de segment (255) et de chemin (1024) dans `normPath` ; test avec chemin long.

## SEC-4 · basse · methode/SKILL.md (« Chantier confidentiel »), realiser/SKILL.md:18

Une capacité confidentielle de phase `story` (kind `plan`) déclenchée par `when.files` n'est applicable qu'à realiser ; son avis peut modifier `stories/S-nn.plan.md`, commité.

Correctif : bascule hors du dépôt dès qu'une capacité confidentielle devient applicable, ou interroger `capacites` au cadrage pour toutes les phases sans fichiers.

## SEC-5 · basse · docs/chantiers/p1b-extensions/preuves/S-0*/barriere.md

Chemins absolus avec le nom du compte local dans les preuves commitées d'un dépôt public.

Correctif : remplacer le dossier du dépôt par `<dépôt>` et le dossier personnel par `~` dans les preuves (skill realiser) ; nettoyer les preuves du lot avant fusion.

## À vérifier

1. Deux plugins de même nom de marketplaces différentes : `pluginDirs` ne garde que le nom.
2. `enableAllProjectMcpServers` en réglage de projet : honoré par Claude Code ? Impact limité au statut.
3. `hasEnv` consulte `process.env` du serveur : oracle booléen sur des noms filtrés, valeur jamais rendue.
4. `listSkills` (route `/api/skills`, hors diff) lit encore agents et commandes sans borne.
5. L'id d'une capacité confidentielle écrit dans le dépôt peut révéler le plugin privé (alias possible).
6. Routes `own` ouvertes au jeton de session quand le verrou du mot de passe maître est actif (déjà le cas avant).
7. Points ouverts de S-06 (antérieurs) : `claudeSessionId` arbitraire par le hook `start` d'une session partagée, secrets injectés avant partage.

Limite acceptée, non re-signalée : lecture de l'environnement des processus du même compte (lot bac à sable).

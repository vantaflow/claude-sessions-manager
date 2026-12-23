---
name: commit
description: "Écrit le message de commit à partir du diff, dans la langue et le style des commits du dépôt, puis commite (sans jamais pousser)."
argument-hint: "[précision sur le message ou fichiers à inclure]"
---

# /kalyxo:commit — message et commit

1. `git status --short` et `git diff --cached` ; rien d'indexé → indexer les fichiers modifiés de la tâche en cours (jamais `git add -A` à l'aveugle : exclure fichiers temporaires, journaux, `.env`, secrets).
2. Style : lire `git log -20 --format=%s` et suivre la langue, la longueur et les préfixes du dépôt (ex. `fix(x):`, numéro de ticket). Branche avec un numéro de work item Azure DevOps (`feature/12345-…`) → ajouter `AB#12345` en fin de message.
3. Message : une ligne de titre qui dit ce qui change et pourquoi, corps court si utile. Pas de liste de fichiers.
4. `git commit` (hooks respectés : jamais `--no-verify` ; un hook qui échoue → corriger la cause et recommiter).
5. Cette commande ne pousse jamais. Dire le hash du commit et proposer `/kalyxo:pr` si une PR est attendue.

## Règles communes
- Aucune ligne d'attribution dans les commits et les PR (ni `Co-Authored-By`, ni « Generated with »), sauf si le réglage de Kalyxo les demande.
- Secrets : seulement par le coffre de Kalyxo (variables d'environnement) ; jamais écrits dans un fichier, un commit ou une sortie.
- Azure DevOps : lecture seule. Ne rien y créer ni modifier (PR, work item, commentaire, branche distante, pipeline).
- Aucun push ni publication sans demande explicite de l'utilisateur dans le message qui a lancé la commande.

---
name: reprise
description: "Dit où en était le travail dans ce dossier (mémoire de Kalyxo, git, chantier en cours) et la prochaine étape, sans rien modifier."
---

# /kalyxo:reprise — où on en était

Lecture seule : ne rien modifier, ne rien lancer d'autre que des lectures.

1. Mémoire de Kalyxo : `mcp__csm-memoire__chercher` sur le dossier courant (résumés, choses à faire, décisions récentes), puis `details` sur les 2 ou 3 plus utiles. Vérifier dans le code avant de s'y fier.
2. Git : branche, `git status --short`, `git log --oneline -10`, avance/retard sur l'origine, stash éventuel (`git stash list`).
3. Chantier en cours : `docs/chantiers/*/journal.md` le plus récent, dernière ligne (étape, état).
4. Rendre en moins de 10 lignes : ce qui était fait, ce qui est en cours (fichiers modifiés), ce qui bloque, la prochaine étape proposée.
5. Mémoire indisponible (outils `csm-memoire` absents) : le dire et s'appuyer sur git et le chantier.

## Règles communes
- Aucune ligne d'attribution dans les commits et les PR (ni `Co-Authored-By`, ni « Generated with »), sauf si le réglage de Kalyxo les demande.
- Secrets : seulement par le coffre de Kalyxo (variables d'environnement) ; jamais écrits dans un fichier, un commit ou une sortie.
- Azure DevOps : lecture seule. Ne rien y créer ni modifier (PR, work item, commentaire, branche distante, pipeline).
- Aucun push ni publication sans demande explicite de l'utilisateur dans le message qui a lancé la commande.

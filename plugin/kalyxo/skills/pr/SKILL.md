---
name: pr
description: "Ouvre la pull request de la branche courante sur GitHub (titre et description à partir des commits) ; sur Azure DevOps, prépare seulement le titre et la description sans rien créer."
disable-model-invocation: true
argument-hint: "[branche cible] [brouillon]"
---

# /kalyxo:pr — pull request

Lancée seulement par l'utilisateur : la taper vaut demande de pousser la branche courante (GitHub).

1. Hébergeur : `git remote get-url origin`. Branche courante et branche par défaut (`git symbolic-ref refs/remotes/origin/HEAD`). Sur la branche par défaut → s'arrêter et le dire.
2. Titre et description : à partir de `git log <cible>..HEAD` et du diff : ce qui change, pourquoi, comment tester. Work item dans le nom de branche → `AB#n` (Azure) ou `#n` (GitHub) dans la description.
3. **GitHub** : pousser la branche courante seulement (`git push -u origin <branche>`, jamais `--force`, jamais la branche par défaut), puis `gh pr create --base <cible> --title … --body …` (`--draft` si demandé). `gh` absent ou non connecté (`gh auth status`) → rendre titre et description à coller, et dire de lancer `gh auth login`.
4. **Azure DevOps** (`dev.azure.com`, `visualstudio.com`) : ne rien créer ni pousser — aucun push, ni PR, ni lien de work item. Rendre titre et description prêts à coller et indiquer le bouton « Créer une pull request » du panneau Modifications de Kalyxo, que l'utilisateur clique lui-même.
5. Autre hébergeur : titre et description seulement.

## Règles communes
- Aucune ligne d'attribution dans les commits et les PR (ni `Co-Authored-By`, ni « Generated with »), sauf si le réglage de Kalyxo les demande.
- Secrets : seulement par le coffre de Kalyxo (variables d'environnement) ; jamais écrits dans un fichier, un commit ou une sortie.
- Azure DevOps : lecture seule. Ne rien y créer ni modifier (PR, work item, commentaire, branche distante, pipeline).
- Aucun push ni publication sans demande explicite de l'utilisateur dans le message qui a lancé la commande.

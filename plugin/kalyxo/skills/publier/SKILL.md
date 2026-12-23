---
name: publier
description: "Publie une version du projet selon ses conventions (tests verts, CHANGELOG, numéro de version, tag, push) ; seulement lancé par l'utilisateur."
disable-model-invocation: true
argument-hint: "[version ou patch|minor|major]"
---

# /kalyxo:publier — publier une version

Lancée seulement par l'utilisateur : la taper vaut demande de push et de tag pour ce dépôt.

1. Conventions du dépôt : `CHANGELOG.md`, champ version (`package.json`, `*.csproj`, `pyproject.toml`, `Cargo.toml`…), format des tags (`git tag --sort=-v:refname | head`), workflow de release (`.github/workflows`), notes dans `CLAUDE.md`. Suivre ce qui existe ; ne rien inventer.
2. Propriétaire : dépôt GitHub qui n'est pas à l'utilisateur (`gh repo view --json owner` comparé à `gh api user --jq .login` et à ses organisations) → demander confirmation avant tout push et tag.
3. Arbre propre (`git status`), branche attendue (souvent la branche par défaut), à jour avec l'origine.
4. Tests du projet verts (comme `/kalyxo:tests`) ; un échec → s'arrêter.
5. Version : celle donnée, sinon déduite des changements (correctif / ajout / rupture). CHANGELOG : entrée datée, courte, orientée utilisateur.
6. Commit « Version X », tag, push de la branche et du tag (jamais `--force`). Dépôt Azure DevOps → ne pas pousser : préparer le commit et le tag en local et le dire.
7. CI de release : suivre jusqu'au bout (`gh run watch`) quand elle existe ; un échec se diagnostique, se corrige et se republie dans une nouvelle version.

## Règles communes
- Aucune ligne d'attribution dans les commits et les PR (ni `Co-Authored-By`, ni « Generated with »), sauf si le réglage de Kalyxo les demande.
- Secrets : seulement par le coffre de Kalyxo (variables d'environnement) ; jamais écrits dans un fichier, un commit ou une sortie.
- Azure DevOps : lecture seule. Ne rien y créer ni modifier (PR, work item, commentaire, branche distante, pipeline).
- Aucun push ni publication sans demande explicite de l'utilisateur dans le message qui a lancé la commande.

---
name: tests
description: "Trouve et lance les tests du projet (npm, dotnet, pytest, go, cargo, make, just…), explique les échecs et propose la correction ; ne corrige que si la demande le dit."
argument-hint: "[corrige] [filtre de tests]"
---

# /kalyxo:tests — lancer les tests

1. Trouver la commande : script `test` de `package.json` (npm/pnpm/yarn selon le fichier de verrouillage), `*.sln`/`*.csproj` de test → `dotnet test`, `pytest`/`pyproject.toml`, `go test ./...`, `cargo test`, cible `test` d'un `Makefile` ou d'un `justfile`. Commande choisie dans l'onglet Tests de Kalyxo ou dans `CLAUDE.md` → elle passe avant.
2. Lancer (avec le filtre donné s'il y en a un) et lire la sortie jusqu'au résumé.
3. Échecs : pour chacun, la cause probable lue dans le code (`fichier:ligne`), et la correction proposée. Distinguer un test fragile (délai, ordre, réseau) d'un vrai bug.
4. **Corriger seulement si** la demande contient « corrige » (ou si la session était déjà en train de coder ce changement) : correction minimale, puis relancer les tests touchés, puis la suite. Ne jamais supprimer ni affaiblir un test pour le faire passer. Pour écrire ou réparer plusieurs tests : agent `kalyxo:testeur`.
5. Finir par la ligne de résumé réelle (réussis / en échec), copiée de la sortie.

## Règles communes
- Aucune ligne d'attribution dans les commits et les PR (ni `Co-Authored-By`, ni « Generated with »), sauf si le réglage de Kalyxo les demande.
- Secrets : seulement par le coffre de Kalyxo (variables d'environnement) ; jamais écrits dans un fichier, un commit ou une sortie.
- Azure DevOps : lecture seule. Ne rien y créer ni modifier (PR, work item, commentaire, branche distante, pipeline).
- Aucun push ni publication sans demande explicite de l'utilisateur dans le message qui a lancé la commande.

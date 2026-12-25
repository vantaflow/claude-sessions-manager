---
titre: Le Savoir
resume: Chercher dans tes documents et ta mémoire, ou poser une question à Claude qui cite ses sources.
groupe: Travailler
ordre: 9
---
Le **Savoir** réunit tes dossiers de documents, la [mémoire de tes sessions](memoire.md) et tes conversations avec Claude. Tu cherches à un seul endroit. Tu peux aussi poser une question : Claude répond en citant tes documents. Il faut la version 3.138 ou plus.

## Créer ton Savoir

1. Ouvre la palette : Ctrl+K sur Windows, ⌘+K sur Mac.
2. Tape « savoir », puis appuie sur Entrée.
3. Clique sur **Créer mon Savoir, étape par étape**.
4. Dis à quoi il servira, choisis tes dossiers, puis où le garder.
5. Essaie une des questions proposées.

L'assistant demande la version 3.140 ou plus. Tu peux le relancer dans **Mes dossiers**, avec le bouton **Assistant**.

## Ajouter un dossier

1. Ouvre la palette : Ctrl+K sur Windows, ⌘+K sur Mac.
2. Tape « savoir », puis appuie sur Entrée.
3. Clique sur **Choisir un dossier…**.
4. Regarde ce qui sera lu, puis clique sur **Ajouter ce dossier**.

Le dossier doit être dans ton dossier personnel. Les fichiers modifiés sont relus toutes les dix minutes.

## Chercher ou demander

- **Chercher** : tape quelques mots. Clique sur un résultat pour le lire en entier.
- **Demander** : écris une question, puis clique sur **Demander à Claude**. Les sources s'affichent sous la réponse. Chaque question compte dans ton quota Claude.

Le menu à côté de la recherche limite aux documents, à la mémoire ou aux **Conversations** (version 3.141 ou plus). Tes conversations ne partent jamais sur ton serveur.

Dans une session, écris par exemple : « cherche dans mon Savoir le préavis du contrat ».

## Lire une page par sujet

Claude peut écrire une page pour chaque sujet de tes sessions : où tu en es, ce qui est décidé, ce qui reste à faire. Il faut la version 3.141 ou plus, et la [mémoire](memoire.md) activée.

1. Dans le Savoir, clique sur **Pages**.
2. Choisis un sujet, puis clique sur **Créer la page**. Compte une minute environ.
3. Une erreur ? Écris-la dans **Ta note**, puis clique sur **Refaire la page**. Claude n'efface jamais ta note.

Coche **Tenir mes pages à jour chaque nuit** pour ne plus y penser. Seules les pages déjà créées et qui ont changé sont refaites, dix au plus. Chaque page compte dans ton quota Claude.

Un sujet apparaît quand trois sessions au moins en parlent. Une session oubliée ou verrouillée disparaît de la page.

## Ce qui est lu, ce qui ne l'est pas

| Lu | Pas lu |
|---|---|
| PDF, Word, Excel, PowerPoint, LibreOffice (jusqu'à 15 Mo) | Images, PDF numérisés sans texte, anciens fichiers .doc et .xls |
| Notes, texte, Markdown, pages web, tableaux CSV, code (jusqu'à 512 Ko) | Les fichiers plus gros, ou protégés par un mot de passe |
| Les dossiers que tu as choisis | Les fichiers cachés, et ceux qui portent un mot de passe ou une clé dans leur nom |

Les clés et jetons reconnus dans un texte sont masqués. Un dossier où une session est verrouillée ne donne aucun résultat.

## Où vont mes documents ?

Par défaut, tes documents restent sur ton ordinateur. Choisis tes dossiers sur chaque ordinateur. Des extraits partent chez Claude dans deux cas : tu lui poses une question, ou une session cherche dans ton Savoir.

Pour arrêter, ouvre **Mes dossiers**, puis clique sur **Retirer**. Tes fichiers ne sont pas touchés.

## Le retrouver partout

Cette option apparaît si ton serveur la propose à ton compte, et si ta [mémoire en ligne](memoire.md) est activée.

Dans **Mes dossiers**, coche **Aussi sur mon serveur** pour un dossier. Tu le retrouves alors depuis tes autres ordinateurs, et depuis Claude, ChatGPT ou Mistral.

- **Ton serveur peut lire ces documents.** Ne coche pas un dossier confidentiel.
- Les projets Azure DevOps ne partent jamais.
- Tu peux écrire des mots interdits : un document qui en contient un reste sur ton ordinateur.
- Tu décoches le dossier : ses documents sont retirés du serveur.

## Si ça ne marche pas

- **« Ce dossier ne peut pas être ajouté »** : choisis un dossier précis, pas ton dossier personnel entier.
- **Un document manque** : regarde son type et sa taille dans le tableau, puis clique sur **Relire maintenant**.
- **La réponse est fausse** : ouvre la source pour vérifier. Claude peut se tromper.

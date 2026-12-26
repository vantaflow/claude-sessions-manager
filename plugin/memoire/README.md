# Mémoire pour Claude Code

Claude se souvient de tes anciennes sessions : ce qui a été fait, décidé, et ce qui reste. Sur tous tes ordinateurs, et sans que le serveur puisse lire. Gratuit, sur invitation.

**Il faut** : Claude Code et [Node.js](https://nodejs.org) 20 ou plus.

## Installer

1. Crée ton compte avec ton lien d'invitation, puis compte.kalyxo.cc › Mémoire › **Connecter Claude Code**.
2. Dans Claude Code : `/plugin install memoire --marketplace vantaflow/kalyxo-sessions`
3. Colle l'accès quand il est demandé, ou tape `/plugin configure memoire@kalyxo`. Ferme et rouvre Claude Code.

## Ce qui est envoyé

- À la fin d'une session, et au plus toutes les 15 minutes pendant une longue session, **ton Claude** (modèle Haiku, sur ton abonnement) écrit un résumé : sujet, état, prochaine étape, décisions, corrections.
- **Seul ce résumé part**, jamais la conversation ni tes fichiers. Les mots de passe et clés reconnus sont remplacés par « [secret masqué] ».
- **Il est chiffré sur ton ordinateur** (AES-256-GCM), avec une clé tirée de ton code personnel. Le serveur n'a jamais cette clé : la personne qui le gère ne peut pas lire tes résumés. Elle voit leur nombre, leur taille, leurs dates et l'identifiant technique des sessions.
- **Code personnel perdu = mémoire illisible pour toujours.** Garde-le dans un gestionnaire de mots de passe.
- L'accès collé dans Claude Code contient cette clé : ne le donne à personne.
- Une copie lisible des fiches reste sur ton ordinateur (`~/.claude/plugins/data`), pour la recherche. Le résumé lui-même est écrit par Claude, donc chez Anthropic, comme le reste de ta session.
- La page Mon compte déchiffre tes fiches dans ton navigateur : elle suppose, comme tout site, que le serveur te donne la vraie page. Le code est public.
- Pour ne rien enregistrer d'un projet : `/memoire:memoire exclure`, dans son dossier.

## Ce que voit la personne qui t'a invité

Elle n'a accès ni à ton compte Claude, ni à tes conversations, ni à tes fichiers, ni à ton ordinateur, ni à tes résumés (chiffrés). Elle voit le nom de l'invitation, celui donné à tes ordinateurs, le nombre, la taille et les dates des résumés, les dates et adresses Internet de connexion. Elle peut bloquer ou supprimer le compte.

## Tableau de bord

compte.kalyxo.cc › Mémoire IA : chercher, corriger un titre, supprimer une fiche, tout récupérer, couper un accès, tout effacer.

`memoire.js` est produit à partir de `src/` et de `lib/memai/` par `npm run memoire-plugin`.

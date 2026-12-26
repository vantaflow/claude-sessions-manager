# Mémoire pour Claude Code

Claude se souvient de tes anciennes sessions : ce qui a été fait, décidé, et ce qui reste. Sur tous tes ordinateurs, et depuis les autres IA qui acceptent un MCP. Gratuit, sur invitation.

**Il faut** : Claude Code et [Node.js](https://nodejs.org) 20 ou plus.

## Installer

1. Crée ton compte avec ton lien d'invitation, puis compte.kalyxo.cc › Mémoire › **Connecter Claude Code**.
2. Dans Claude Code : `/plugin install memoire --marketplace vantaflow/kalyxo-sessions`
3. Colle l'accès quand il est demandé, ou tape `/plugin configure memoire@kalyxo`. Ferme et rouvre Claude Code.

## Ce qui est envoyé

- À la fin d'une session, et au plus toutes les 15 minutes pendant une longue session, **ton Claude** (modèle Haiku, sur ton abonnement) écrit un résumé : sujet, état, prochaine étape, décisions, corrections.
- **Seul ce résumé part** vers le serveur, jamais la conversation ni tes fichiers. Les mots de passe et clés reconnus sont remplacés par « [secret masqué] » avant l'envoi ; un secret d'une forme inconnue peut passer.
- La personne qui gère le serveur **peut techniquement lire** ces résumés. Exclus les projets confidentiels : `/memoire:memoire exclure`, dans le dossier du projet.
- Ce qu'une autre IA lit dans ta mémoire part chez son fournisseur.

## Tableau de bord

compte.kalyxo.cc › Mémoire IA : chercher, corriger un titre, supprimer une fiche, tout récupérer, couper un accès, tout effacer.

`memoire.js` est produit à partir de `src/` et de `lib/memai/` par `npm run memoire-plugin`.

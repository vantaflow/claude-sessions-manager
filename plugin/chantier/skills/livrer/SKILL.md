---
name: livrer
description: Étape 6 de la méthode Chantier — termine proprement : CHANGELOG, version, documentation, commit, PR ou publication quand les tests sont verts, sans attendre l'utilisateur (sauf action destructive ou hors du projet), puis compte rendu court et leçons gardées.
---

# /chantier:livrer — terminer et publier

Discipline : finishing-a-development-branch de Superpowers. Outils CSM : panneau Modifications (PR GitHub / Azure DevOps, état de la CI), coffre.

## 1. Préparer

- Suivre la procédure de publication du dépôt si elle existe (README, CONTRIBUTING, CHANGELOG, scripts de version, mémoire de CSM : chercher « publication » pour ce dépôt).
- **CHANGELOG** : une entrée claire (Ajouté / Modifié / Corrigé) ; documentation et site si le dépôt en a.
- Version selon les règles du dépôt (SemVer par défaut).

## 2. Publier — sans attendre l'utilisateur

- Chantier **lancé par l'utilisateur** (`lancé par : utilisateur` en tête du journal) et tests locaux verts (preuve de `/chantier:verifier`) → commit, PR ou push vers la branche principale, étiquette de version : **sans demander**.
- Chantier lancé par Claude de lui-même → s'arrêter au **commit local** et faire le compte rendu (l'utilisateur publie s'il le souhaite).
- Suivre la CI : un échec se lit, se corrige (test d'abord) et se republie.
- **Exceptions** qui attendent l'accord de l'utilisateur : action **destructive** (réécrire l'historique partagé, supprimer des données ou des branches d'autrui) ou hors du projet (autre dépôt, service tiers payant, comptes, données de production).
- Commits et PR : **aucune ligne d'attribution**.

## 3. Clore

- **Compte rendu** court à l'utilisateur : ce qui est livré, la preuve (CI, version), ce qui reste.
- Leçons : ce qui a gêné (dans CSM ou la méthode) → proposé comme amélioration, noté au journal.
- Dernière ligne du journal : `livrer | fait | version, PR | lien CI | durée`.

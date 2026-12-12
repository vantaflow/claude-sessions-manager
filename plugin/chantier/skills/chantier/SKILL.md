---
name: chantier
description: Démarre ou reprend un chantier avec la méthode Chantier de CSM (cadrer, concevoir, découper, réaliser, vérifier, livrer). À utiliser quand l'utilisateur décrit un besoin à développer, tape « /chantier », dit « chantier » ou demande de reprendre un chantier en cours.
---

# /chantier — démarrer ou reprendre

Lire d'abord le skill `methode` (règles communes), puis :

## Démarrer (`/chantier <besoin>`)

1. Choisir un **slug** à partir du besoin (minuscules, chiffres, tirets ; ajouter `-2`, `-3`… s'il existe déjà).
2. Dossier : `docs/chantiers/<slug>/` dans le dépôt, sauf réglage « documents hors du dépôt » du dossier (dépôt public ou sensible) → `~/.csm-chantiers/<nom du dépôt>/<slug>/`. Sans dépôt git : dossier `docs/chantiers/<slug>/` du dossier courant.
3. Créer `journal.md` :
   ```
   # <titre> — journal

   format: 1

   | date | étape | état | fait / décidé | preuve | durée |
   |---|---|---|---|---|---|
   ```
4. Lancer l'étape **cadrer** (skill `cadrer`) avec le besoin, puis enchaîner les étapes sans attendre l'utilisateur (portes automatiques).

## Reprendre (`/chantier` sans argument, ou `/chantier <slug>`)

1. Trouver le chantier : celui donné, sinon le `journal.md` le plus récemment modifié sous `docs/chantiers/` (ou le dossier hors du dépôt).
2. Lire `format:` : un format **plus récent** que 1 → lire sans rien modifier et dire de mettre CSM à jour.
3. Lire la dernière ligne du journal : étape et état.
   - « en cours » ou « repris » → reprendre cette étape ;
   - « fait » → passer à l'étape suivante (après réaliser : story suivante non faite, puis vérifier, puis livrer) ;
   - « suspendu » → relire la raison, la traiter si c'est possible, sinon faire un compte rendu ;
   - « annulé » → ne rien faire, le dire.
4. Écrire une ligne « repris » au journal, puis continuer.

## À la fin de chaque étape

Ajouter une ligne au journal (session principale seulement), avec la **preuve**, et commiter les documents de l'étape avec son code.

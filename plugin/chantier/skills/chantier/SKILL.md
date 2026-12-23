---
name: chantier
description: "Démarre ou reprend un chantier avec la méthode Chantier de Kalyxo (cadrer, concevoir, découper, réaliser story par story avec barrière, auditer, corriger, vérifier, livrer). À utiliser quand l'utilisateur décrit un besoin à développer, tape « /chantier », dit « chantier » ou demande de reprendre un chantier en cours."
---

# /chantier — démarrer ou reprendre

Lire d'abord le skill `methode` (règles communes), puis :

## Démarrer (`/chantier <besoin>` ou `/chantier niveau <0-3> <besoin>`)

1. Choisir un **slug** à partir du besoin (minuscules, chiffres, tirets ; ajouter `-2`, `-3`… s'il existe déjà).
2. Dossier : `docs/chantiers/<slug>/` dans le dépôt ; **hors du dépôt** (`~/.csm-chantiers/<nom du dépôt>/<slug>/`) si l'utilisateur l'a demandé ou si sa mémoire le dit (dépôt public ou sensible). Sans dépôt git, ou dépôt vide : `docs/chantiers/<slug>/` du dossier courant, et cadrer passe en mode création.
3. Créer `journal.md` :
   ```
   # <titre> — journal

   format: 2
   lancé par : utilisateur   (ou « Claude » si le chantier n'a pas été demandé par l'utilisateur)
   niveau : <0-3>   (rempli par cadrer ; « imposé » si donné par l'utilisateur)

   | date | étape | état | fait / décidé | preuve |
   |---|---|---|---|---|
   ```
4. Lancer **cadrer** (skill `cadrer`) avec le besoin, puis enchaîner les étapes sans attendre l'utilisateur (portes automatiques).

## Reprendre (`/chantier` sans argument, ou `/chantier <slug>`)

1. Trouver le chantier : celui donné, sinon le `journal.md` le plus récemment modifié sous `docs/chantiers/` (ou le dossier hors du dépôt).
2. Lire `format:` : `1` → continuer avec ses colonnes (durée « — ») ; un format **plus récent** que 2 → lire sans rien modifier et dire de mettre Kalyxo à jour.
3. Lire la dernière ligne du journal : étape et état.
   - « en cours » ou « repris » → reprendre cette étape ;
   - « fait » → étape suivante : après réaliser, story suivante non faite, puis auditer, corriger, vérifier, livrer ;
   - « suspendu » → relire la raison, la traiter si c'est possible, sinon faire un compte rendu ;
   - « annulé » → ne rien faire, le dire.
4. Écrire une ligne « repris » au journal, puis continuer.

## Changer une décision (`DC-n : <nouveau choix>`)

`decisions.md` du chantier en cours (skill `cadrer`) : appliquer le nouveau choix, puis reprendre seulement ce qui cite `DC-n`.

## À la fin de chaque étape

Ajouter une ligne au journal (session principale seulement), avec la **preuve**, et commiter les documents de l'étape avec son code (documents hors du dépôt : seul le code se commite).

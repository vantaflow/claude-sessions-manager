---
name: corriger
description: "Étape 6 de la méthode Chantier — traite chaque constat du registre constats.md après l'avoir vérifié dans le code, dans l'ordre sécurité et intégrité des données, défauts bloquants, régressions et architecture, simplifications ; donne à chacun un statut justifié, relance la barrière et seulement les revues touchées."
---

# /chantier:corriger — clore chaque constat

Rôle : développeur. Ne jamais appliquer une suggestion d'agent sans l'avoir **vérifiée dans le code**.

## 1. Ordre de traitement

1. Sécurité et intégrité des données (`SEC`, `TRX`, et tout constat qui touche des données).
2. Défauts bloquants et erreurs fonctionnelles (gravité haute, `ADV`, `MIS`).
3. Régressions et problèmes d'architecture importants (`ARC`, appelants cassés), et tests insuffisants révélés par la mutation (`MUT`).
4. Simplifications pertinentes (`SIM`), seulement si l'équivalence de comportement est démontrée.

## 2. Pour chaque constat

1. Le **reproduire** ou le confirmer dans le code (test qui échoue si possible).
2. Décider et écrire dans `constats.md` le statut et sa justification :
   - **accepté** puis **corrigé** : test d'abord, correctif minimal, commit cité ;
   - **rejeté** : pourquoi le code est correct (preuve) ;
   - **accepté comme risque** : pourquoi on ne corrige pas maintenant et ce que cela implique ;
   - **non reproductible** : ce qui a été essayé ;
   - **déjà corrigé** : le commit.
3. Constat d'une capacité confidentielle (skill `methode`) : justification, relances et rapports hors du dépôt, ici seulement l'`id` et le statut.
4. Aucun constat ne disparaît du registre ; aucun ne reste « à traiter » ou « accepté » à la fin.

Une correction qui change le périmètre ou une décision `D-n` → retour à cadrer ou concevoir.

## 3. Après les corrections

- Relancer la **barrière build et qualité entière** (`preuves/final/barriere-corrections.md`).
- Relancer **seulement les revues touchées** par les changements (ex. un correctif dans un fichier sensible → `securite` sur ce diff ; un nouveau test → `mutation` sur ce fichier), à neuf, dans un nouveau rapport `rapports/<agent>-relance-<n>.md`. Leurs nouveaux constats entrent au registre (agrégation comme dans auditer).
- Vérifier qu'aucune régression n'apparaît (tests des appelants).
- **Au plus 2 cycles** de correction automatique ; il reste un constat haute ouvert après le 2e → « suspendu » au journal et compte rendu court.

## Fin

Commit, ligne au journal (`corriger | fait | n corrigés, n rejetés, n risques acceptés… | constats.md, barrière`), puis `/chantier:verifier`.

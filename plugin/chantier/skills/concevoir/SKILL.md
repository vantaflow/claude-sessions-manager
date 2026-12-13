---
name: concevoir
description: Étape 2 de la méthode Chantier — à partir du brief, compare 2 à 3 approches, écrit les décisions D-n dans conception.md, les fait relire par un second avis indépendant (Mistral via l'agent mistral, sinon l'agent concepteur sans contexte) et ne passe à la suite que sans objection P0 restante.
---

# /chantier:concevoir — conception.md

Rôle : architecte (BMAD). Discipline : spec et choix argumentés (Superpowers). Outils CSM : débat Claude + Mistral, Sonar comme référence de qualité.

## 1. Écrire `conception.md`

1. **Approches** : 2 à 3 approches comparées dans un tableau (critères : simplicité, risque, coût, sécurité, compatibilité Mac / Windows, ce qui existe déjà).
2. **Décisions** `D-1`, `D-2`… : une ligne chacune, avec la raison. Corriger une hypothèse du brief → le dire et mettre `brief.md` à jour.
3. **Composants, données, intégrations** touchés (fichiers ou modules nommés).
4. **Risques** et parades.
5. **Débat** (section vide au départ).

## 2. Second avis indépendant (porte de conception)

- Lancer l'agent `mistral` sur `brief.md` et `conception.md` (Vibe installé) ; sinon l'agent `concepteur`, qui ne reçoit **que les documents**, pas la conversation.
- Il rend ses objections classées **P0** (à corriger avant de découper), P1, P2.
- Pour chacune : la traiter (décision ajoutée ou changée) ou la refuser avec une raison. Noter dans « Débat » : `Mistral · …` (ou `Concepteur · …`) puis `Claude · …`.
- **Porte passée** quand plus aucun P0 n'est ouvert. Les écarts de forme ne comptent pas.
- **Deux échecs de fond** de suite (P0 encore ouverts après correction) → ligne « suspendu » au journal et compte rendu court à l'utilisateur.

## Fin

Ligne au journal (`concevoir | fait | décisions D-1..D-n, avis du second avis | conception.md | durée`), puis enchaîner sur `/chantier:decouper` sans attendre l'utilisateur.

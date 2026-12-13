---
name: cadrer
description: Étape 1 de la méthode Chantier — transforme un besoin brut (texte, fichier, capture, idée en vrac) en brief.md : problème, pour qui, objectif, périmètre, hypothèses H-n, critères de réussite, propositions d'amélioration. Sans poser de question. À utiliser au début d'un chantier ou quand le périmètre change.
---

# /chantier:cadrer — brief.md

Rôle : analyste + chef de produit (BMAD). Discipline : brainstorming de Superpowers, **sans question** (forge).

## 1. Chercher l'existant d'abord

- Mémoire de CSM : `mcp__csm-memoire__chercher` sur les mots du besoin (déjà fait ? déjà décidé ?).
- Le code : structure, stack, conventions, ce qui existe déjà (agent `Explore` pour un gros dépôt).
- Les documents d'autres chantiers sous `docs/chantiers/`.

## 2. Écrire `brief.md`

Sections, dans cet ordre :
1. **Le problème** (ce qui ne va pas aujourd'hui, concrètement).
2. **Pour qui** (acteurs).
3. **Objectif** (mesurable si possible).
4. **Périmètre** et **hors périmètre** (ce que le besoin exclut ou qui est sans lien).
5. **À valider en priorité** (si une ambiguïté bloquante a été tranchée).
6. **Hypothèses** `H-1`, `H-2`… : chaque manque devient une hypothèse raisonnable, écrite pour être corrigée d'une ligne.
7. **Critères de réussite** numérotés, vérifiables.
8. **Ce qui existe déjà et sera réutilisé.**
9. **Propositions d'amélioration** : manques, simplifications, valeur ajoutée, qualité, risques ; chacune avec effort (S/M/L) et impact (faible/moyen/fort), triées impact/effort, gains rapides en premier.

## Règles

- **Aucune question** à l'utilisateur. Deux lectures possibles qui donnent deux produits différents → en choisir une, la signaler dans « À valider en priorité », continuer.
- Partir de ce qui existe, pas d'une page blanche ; suivre les préférences connues de l'utilisateur (mémoire).
- Un changement de périmètre en cours de chantier revient ici : mettre `brief.md` à jour (nouvelle `H-n`), noter « repris » au journal.

## Fin

Ligne au journal (`cadrer | fait | … | brief.md | durée`), puis enchaîner sur `/chantier:concevoir`.

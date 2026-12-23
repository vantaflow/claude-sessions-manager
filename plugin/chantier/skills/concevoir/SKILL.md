---
name: concevoir
description: "Étape 2 de la méthode Chantier — à partir du brief et de l'état des lieux, compare 2 à 3 approches, écrit les décisions D-n, la barrière build et qualité, la migration et le retour arrière dans conception.md, les fait relire par un second avis indépendant (Mistral, sinon l'agent concepteur) et ne passe à la suite que sans objection haute restante."
---

# /chantier:concevoir — conception.md

Rôle : architecte (BMAD). Discipline : spec et choix argumentés (Superpowers). Outils Kalyxo : débat Claude + Mistral.

## 1. Écrire `conception.md`

Profondeur selon le niveau (skill `methode`) : niveau 0 → une seule approche, barrière, retour arrière, risques ; niveau 1 → 2 approches ; niveaux 2 et 3 → 2 à 3 approches. Au niveau 3, lire aussi `prd.md` et `ux.md` : chaque décision cite les `FR-n` / `NFR-n` qu'elle sert.


1. **Approches** : 2 à 3 approches comparées dans un tableau (simplicité, risque, sécurité, compatibilité Mac / Windows, réutilisation de l'existant). En mode création : le choix de stack est la décision `D-1`, avec ses critères.
2. **Décisions** `D-1`, `D-2`… : une ligne chacune (puce ou ligne de tableau commençant par l'identifiant), avec la raison. Corriger une hypothèse du brief → le dire et mettre `brief.md` à jour.
3. **Composants, données, intégrations** touchés (fichiers ou modules nommés, d'après `etat-des-lieux.md`).
4. **Barrière build et qualité** : les commandes exactes qui seront lancées après chaque story (compilation de tous les projets concernés, lint, tests unitaires et d'intégration, analyse statique, Sonar si disponible) et le résultat attendu de chacune.
5. **Migration et retour arrière** : changements de schéma ou de données, ordre de déploiement, compatibilité avec l'ancienne version, et comment revenir en arrière (commande, script inverse, sauvegarde). « Aucune migration » s'écrit explicitement.
6. **Risques** et parades ; le chantier est-il **sensible** (sécurité, montants) ?
7. **Architecture** (niveau 3) : composants et responsabilités, flux de données, contrats entre modules, stockage, déploiement, observabilité (journaux, erreurs visibles) ; schéma Mermaid.
8. **Débat** (section vide au départ).

## 2. Second avis indépendant (porte de conception)

- Niveau 0 non sensible : pas de second avis (« non lancé — niveau 0 » au journal), porte passée.
- Lancer l'agent `mistral` (mode conception) sur `brief.md`, `etat-des-lieux.md` et `conception.md` (et `prd.md`, `ux.md` au niveau 3) ; sans Vibe, l'agent `concepteur`, qui ne reçoit **que les documents**.
- Il rend ses objections classées **haute** (à corriger avant de découper), moyenne, basse.
- Pour chacune : la traiter (décision ajoutée ou changée) ou la refuser avec une raison. Noter dans « Débat » : `Mistral · …` (ou `Concepteur · …`) puis `Claude · …`.
- **Porte passée** quand plus aucune objection haute n'est ouverte.
- **Deux échecs de fond** de suite → « suspendu » au journal et compte rendu court.

## Fin

Ligne au journal (`concevoir | fait | décisions D-1..D-n, avis du second avis | conception.md`), puis `/chantier:decouper` sans attendre l'utilisateur.

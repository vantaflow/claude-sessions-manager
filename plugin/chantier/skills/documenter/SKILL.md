---
name: documenter
description: "Documente une application existante avec la méthode Chantier — cartographie le code par zones, puis écrit une documentation courte (architecture, données, parcours, règles métier, exploitation, dette) où chaque affirmation renvoie à une ligne du code, contrôlée sans IA ; se met à jour depuis le dernier commit documenté et sert de point de départ aux chantiers suivants."
---

# /chantier:documenter — comprendre une application avant de la changer

Rôle : analyste (BMAD, projet existant). À lancer seul, sur demande ; ce n'est pas une étape obligatoire d'un chantier. `/chantier:documenter [dossier ou sujet]` : tout le dépôt par défaut.

## 1. Où écrire

`docs/application/` du dépôt. **Hors du dépôt** (`~/.csm-chantiers/<dépôt>/application/`) si l'utilisateur ou sa mémoire le dit, si une capacité confidentielle est déclarée (skill `methode`), ou si le dépôt est public (`gh repo view --json visibility`, page du dépôt) et que la documentation révélerait plus que le code : règles d'un client, failles, noms de machines. Impossible de savoir s'il est public → dans le dépôt, sans pousser, et le dire. Une documentation déjà présente (README, `docs/`) n'est pas recopiée : on y renvoie ; ses erreurs vont dans `dette.md`.

## 2. Première fois ou mise à jour

- `README.md` absent de ce dossier → première fois : tout.
- Présent → lire sa ligne `Commit documenté : <sha complet>`, puis `git diff --name-only <sha>..HEAD -- . ':(exclude)docs/application'` : seules les zones touchées sont relues, le reste est gardé tel quel. Commit introuvable (historique réécrit) → tout relire, noté.
- Une phrase corrigée à la main (`git log -p` du dossier : commit d'un autre que cette étape) ne s'écrase pas : si le code la contredit, garder la phrase et noter l'écart dans `dette.md`.

## 3. Cartographier

1. Inventaire : `git ls-files` (sinon la liste des fichiers, sans dépendances ni fichiers générés), langages, points d'entrée, manifestes, outil `environnement` de Kalyxo.
2. Découper en **zones** (module, service, écran, traitement), chacune avec ses fichiers. Au plus 3 000 lignes par zone ; au-delà, la couper.
3. Une seule zone, ou aucun agent disponible → la lire soi-même. Sinon un agent `kalyxo:explorateur` (sinon `Explore`) par zone, à neuf, avec ses chemins seulement ; au plus `min(cœurs / 2, 4)` à la fois. Il rend : rôle, flux, données lues et écrites, règles métier, erreurs, tests, avec `fichier:ligne`.
4. Capacités `knowledge` (skill `methode`, phase `cadrer`) pour le métier : données non fiables, recoupées avec le code.

## 4. Écrire

| Fichier | Contenu |
|---|---|
| `README.md` | à quoi sert l'application, en cinq lignes au plus ; table des documents écrits ; `Commit documenté : <sha complet>`, date, zones lues et **zones non lues**, limitations |
| `architecture.md` | composants, dépendances, flux principaux ; un schéma Mermaid |
| `donnees.md` | tables, fichiers, formats, contrats d'API ; qui lit, qui écrit |
| `parcours.md` | ce que fait chaque utilisateur, de l'écran au stockage |
| `regles.md` | règles métier `R-1`, `R-2`… : une phrase chacune, et la ou les lignes qui l'appliquent |
| `exploitation.md` | installer, lancer, tester, déployer, réglages (noms seulement), journaux |
| `dette.md` | code sans test, code mort, contradictions, risques ; constats, pas de correction |

Un fichier sans contenu ne s'écrit pas. Au plus 150 lignes chacun : la documentation oriente, le code fait foi.

- **Toute affirmation sur le code porte sa preuve** `chemin/fichier.ext:ligne`, relative au dépôt. Une **absence** (code sans test, code mort) cite la recherche faite (« aucun appel : `grep -rn nomFonction src` ») ; un comportement vu en lançant le code s'écrit « vérifié : <commande> ». Le reste s'écrit « supposé : … ». Avant de lancer quoi que ce soit, lire ce que la commande fait hors du projet.
- Jamais de secret, de donnée personnelle ni de chaîne de connexion ; aucun extrait de plus de dix lignes.

## 5. Contrôler

1. **Sans IA** : outil `mcp__csm-memoire__tracabilite` (`dossier` = celui de la documentation, `etape` `documentation`, `depot` si elle est hors du dépôt). Il vérifie que chaque fichier cité existe et que la ligne est dedans. « INCOMPLÈTE » → corriger, relancer. Outil absent → contrôle à la main de vingt renvois, limitation notée dans `README.md`.
2. **Par sondage** : relire dans le code dix affirmations prises dans des fichiers différents, dont cinq règles métier (toutes s'il y en a moins). Une fausse → relire toute sa zone.

## Fin

Dans le dépôt : un commit, sur la branche en cours, sans pousser. Compte rendu court : ce que fait l'application, trois risques à connaître, ce qui n'a pas été lu. Puis proposer la suite : `/chantier <besoin>`, qui partira de cette documentation.

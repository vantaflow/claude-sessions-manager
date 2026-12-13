---
name: methode
description: Règles communes de la méthode Chantier de CSM (documents, journal, portes automatiques, publication, sécurité). Lue par toutes les étapes du chantier ; à consulter dès qu'un doute se pose sur la façon de travailler pendant un chantier.
---

# Méthode Chantier — règles communes

Chantier réunit les **rôles et documents de BMAD**, la **discipline de Superpowers** et les **outils de Claude Sessions Manager (CSM)**. Six étapes, dans l'ordre : `/chantier:cadrer` → `/chantier:concevoir` → `/chantier:decouper` → `/chantier:realiser` (une story à la fois) → `/chantier:verifier` → `/chantier:livrer`. `/chantier` démarre ou reprend.

## Documents

Dans `docs/chantiers/<slug>/` du dépôt (slug : minuscules, chiffres, tirets, unique) — ou **hors du dépôt**, dans `~/.csm-chantiers/<dépôt>/<slug>/`, quand l'utilisateur l'a demandé ou que sa mémoire le dit (dépôt public ou contenu sensible, ex. métier d'un client dans un dépôt public) :

| Fichier | Écrit par |
|---|---|
| `brief.md` | cadrer |
| `conception.md` (avec la section « Débat ») | concevoir |
| `stories/S-nn.md` | découper |
| `stories/S-nn.plan.md` | réaliser, au début de chaque story |
| `journal.md` | chaque étape (une ligne à la fin) |

Les documents d'une étape sont commités avec le code de cette étape (pas de commit séparé pour le journal).

## Journal

Commence par `format: 1`, puis un tableau à colonnes fixes :

`| date | étape | état | fait / décidé | preuve | durée |`

- état ∈ en cours, fait, suspendu, repris, annulé ;
- **preuve** : une commande et sa sortie collée, un commit, un lien — jamais « ça marche » ;
- **un seul auteur** : la session principale, en ajout seulement (jamais un sous-agent, jamais de réécriture).

## Portes automatiques — l'utilisateur n'est pas sollicité

Aucune attente de l'utilisateur entre les étapes, publication comprise. Chaque étape passe sa porte avant la suivante :
1. conception : second avis indépendant (agent `mistral`, sinon `concepteur` sans le contexte) sans objection P0 non traitée ;
2. découpage : liste de contrôle de l'agent `verificateur` ;
3. story : tests verts et vérification (au plus 2 cycles de correction) ;
4. publication : tests locaux verts ; la CI tranche ensuite, un échec se corrige et se republie.

Les écarts de **forme** (numérotation, nombre de critères, mot manquant) se corrigent tout de suite et ne comptent pas comme un échec. Deux échecs **de fond** de suite d'une même porte → suspendre (ligne « suspendu » au journal) et faire un compte rendu court à l'utilisateur.

**Publication** : sans attendre l'utilisateur seulement pour un chantier qu'il a lancé lui-même (`lancé par : utilisateur` en tête du journal) ; un chantier démarré par Claude de lui-même s'arrête au commit local et au compte rendu.

**Seule une action destructive ou hors du projet** (suppression de données ou de branches d'autrui, autre dépôt, services tiers, comptes, dépenses) attend l'accord de l'utilisateur.

## Changement en cours de route

Une découverte qui change le périmètre → retour à `/chantier:cadrer` : `brief.md` mis à jour avec une nouvelle hypothèse `H-n`, seules les stories touchées redécoupées, ligne « repris » au journal.

## Outils de CSM à utiliser (ne pas les contourner)

- mémoire de CSM (`mcp__csm-memoire__chercher`) avant de décider ou de refaire ;
- débat Claude + Mistral (agent `mistral`) pour la conception ;
- un worktree par story si des stories sont menées en parallèle (option, pas le défaut) ;
- « Revenir avant cette demande » (onglet Prompts de CSM) si une tentative part mal ;
- Sonar en fin de tour : corriger ce qu'il signale ; outils de dev (oxlint, shellcheck, actionlint…) ;
- secrets : uniquement par le **coffre** de CSM (variables d'environnement), jamais écrits dans un fichier ;
- panneau Modifications (historique, branches, PR GitHub / Azure DevOps).

## Règles permanentes

- Commits et PR : **aucune ligne d'attribution** (ni Co-Authored-By, ni « Generated with »).
- Aucun contenu métier d'un client dans un **dépôt public**.
- Une gêne rencontrée avec CSM pendant le chantier devient une **amélioration** proposée (notée au journal).
- Un chantier écrit dans un format plus récent que `format: 1` est lu sans être modifié : demander de mettre CSM à jour.

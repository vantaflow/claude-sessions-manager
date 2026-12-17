---
name: auditer
description: "Étape 5 de la méthode Chantier — audits approfondis de tout le chantier, chacun par un agent indépendant en lecture seule (relecture adversariale Claude et Mistral, tests de mutation, sécurité, transactions si sensible, simplification, architecture), rapports séparés, puis agrégation et dédoublonnage dans le registre unique constats.md."
---

# /chantier:auditer — audits du chantier et registre

Obligatoire avant la livraison, même si des audits de story ont déjà eu lieu.

## 1. Préparer

- Plage du diff : du commit de départ du chantier (première ligne de réaliser au journal) à `HEAD`.
- Liste des fichiers modifiés : `git diff --name-only <départ>..HEAD`.
- Ligne « en cours » au journal.

## 2. Lancer les audits — indépendants, en parallèle

L'ordre de la méthode (relecture adversariale, mutation, sécurité, simplification, architecture) est celui de la lecture du registre ; comme aucun audit ne modifie le code ni ne lit le rapport d'un autre, ils tournent en même temps.

Chaque agent est lancé **à neuf**, avec **seulement** : le dossier du dépôt, la plage du diff, les chemins de `brief.md`, `conception.md` et `stories/`. Jamais la conversation, jamais le rapport d'un autre, jamais une conclusion attendue.

| Agent | Rapport (sortie brute, enregistrée par la session principale) |
|---|---|
| `adversarial` (Claude) | `rapports/adversarial.md` |
| `mistral` en mode relecture adversariale | `rapports/adversarial-mistral.md` |
| `mutation` | `rapports/mutation.md` + `preuves/mutation/` |
| `securite` | `rapports/securite.md` |
| `transactions` (chantier sensible ou diff qui touche des montants) | `rapports/transactions.md` |
| `simplificateur` | `rapports/simplificateur.md` |
| `architecture` | `rapports/architecture.md` |

S'ajoutent au tableau les capacités supplémentaires (skill `methode`) de phase `chantier` dont le déclencheur s'applique : rapport `rapports/<id>.md`, préfixe des constats = `id` ; liste vide → rien.

Un agent indisponible (Vibe absent, aucun outil de mutation) : le noter dans son rapport et au journal, **sans bloquer** ; jamais remplacer son rapport par un résumé.

## 3. Agrégation — registre unique `constats.md`

Seule cette étape crée le registre (format dans le skill `methode`) :
1. Reprendre **tous** les constats de `rapports/*.md`, y compris ceux des audits de story (`*-S-nn.md`).
2. **Dédoublonner** : même fichier (± 3 lignes) et même cause → un seul constat, la gravité la plus haute, « trouvé par » listant chaque agent (ex. `Claude, Mistral, SEC`), et le lien vers chaque rapport source.
3. Statut de départ : **à traiter**. Un constat de story déjà corrigé pendant réaliser → **déjà corrigé** avec le commit.
4. Mutation : le score sous le seuil devient un constat `MUT` ; chaque mutant survivant qui révèle une vraie faiblesse de test devient un constat (les autres restent seulement dans le rapport).
5. En bas du registre, une section **Claude / Mistral** : constats trouvés par les deux, par Claude seul, par Mistral seul (angles morts de chacun).

Rien n'est corrigé pendant l'audit : aucun agent ne modifie de fichier.

## Fin

Commit (`rapports/`, `preuves/mutation/`, `constats.md`), ligne au journal (`auditer | fait | n constats (haute/moyenne/basse), score de mutation | constats.md`), puis `/chantier:corriger`.

---
name: realiser
description: Étape 4 de la méthode Chantier — réalise une story à la fois, test d'abord : plan de la story (S-nn.plan.md), test qui échoue, code minimal, test vert, commit ; débogage méthodique en cas d'échec. Puis enchaîne sur la story suivante ou la vérification.
---

# /chantier:realiser — une story à la fois

Rôle : développeur (BMAD). Discipline : test-driven-development et systematic-debugging de Superpowers. Outils CSM : « Revenir avant », Sonar, outils de dev, liens `fichier:ligne`.

## 1. Choisir la story

La première story dont les dépendances sont « fait » au journal. Ligne « en cours » au journal.

## 2. Écrire `stories/S-nn.plan.md` (avant tout code)

Tableau des tâches de 2 à 5 minutes : `| # | tâche | fichiers exacts | test à écrire d'abord | commande de vérification et résultat attendu |`. Lire le code concerné maintenant (pas au découpage) pour que le plan soit juste.

## 3. Pour chaque tâche — test d'abord

1. Écrire le test, le lancer : il doit **échouer**, pour la bonne raison (garder la sortie).
2. Écrire le code **minimal** qui le fait passer ; relancer : vert.
3. Nettoyer si besoin, tests toujours verts.
4. Un échec inattendu → **débogage méthodique** : reproduire, lire l'erreur entière, trouver la cause racine avant toute correction ; trois corrections ratées → remettre l'approche en question.
5. Une tentative qui part mal → « Revenir avant cette demande » (onglet Prompts de CSM) plutôt que d'empiler des corrections.

## Règles

- Ne jamais écrire de code de production sans un test qui a échoué d'abord (sauf fichier de consignes ou de documentation, alors contrôlé par un test de structure).
- Corriger ce que **Sonar** signale en fin de tour ; passer les outils de dev adaptés (oxlint, shellcheck, actionlint…).
- Secrets : seulement par le coffre de CSM.
- Parallélisme (sous-agent par story indépendante, un worktree chacun) : seulement si c'est demandé ou nettement plus rapide.

## Fin de la story

Commit de la story (code + plan + documents), ligne au journal avec la preuve (commande de test et sa sortie, commit). Puis : story suivante, ou `/chantier:verifier` quand toutes sont faites.

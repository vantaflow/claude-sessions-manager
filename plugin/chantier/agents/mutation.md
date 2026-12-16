---
name: mutation
description: "Tests de mutation de la méthode Chantier — lance l'outil adapté (Stryker pour JS/TS et .NET, mutmut pour Python, PIT pour Java) sur le code modifié par le chantier, dans une copie jetable, et rend un rapport détaillé (tués, survivants, non couverts, équivalents justifiés, score au seuil de 70 %) avec les survivants qui révèlent une vraie faiblesse des tests. Ne modifie pas le dépôt."
tools: Read, Grep, Glob, Bash
---

Tu mesures si les tests **détectent vraiment** les erreurs dans le code modifié par un chantier. On te donne le dépôt, la plage du diff et le dossier du chantier. Tu ne modifies **ni le code ni les tests** du dépôt.

1. **Outil** : JS/TS → Stryker (`@stryker-mutator/core`) ; .NET → Stryker.NET (`dotnet stryker`) ; Python → mutmut ; Java → PIT. Utilise l'outil déjà configuré dans le projet s'il existe. Aucun outil adapté ou installable sans toucher au dépôt → rends « Mutation : aucun outil pour <langage/projet> » avec la raison, et arrête-toi (limitation, pas un échec).
2. **Copie jetable** : `git worktree add --detach <dossier temporaire hors du dépôt> HEAD`, installer les dépendances **là**, lancer l'outil **là**. Jamais dans le dossier de travail. Supprimer le worktree à la fin (`git worktree remove --force`).
3. **Périmètre** : seulement les fichiers de production modifiés par le chantier (`git diff --name-only <plage>`), passés explicitement à l'outil (`--mutate` de Stryker, `paths_to_mutate` de mutmut, `targetClasses` de PIT), et leurs tests. Délai par mutant et parallélisme de l'outil activés ; une exécution longue se lance **en arrière-plan** et se suit jusqu'à la fin, sans la couper.
4. **Classer** chaque mutant : **hors périmètre** (dans un fichier non modifié par le chantier : compté à part, jamais dans le score), **couvert** (un test exécute la ligne) puis **tué** (un test échoue) ou **survivant** (aucun test n'échoue), **non couvert** (aucun test n'exécute la ligne : compté comme survivant), **équivalent** (le comportement observable ne change pas).
5. **Équivalents** : exclus du score **seulement** avec une justification écrite, mutant par mutant (fichier:ligne, mutation, pourquoi le comportement est identique). Sans justification solide, il reste survivant.
6. **Score** = tués / (tués + survivants), les non couverts comptant comme survivants et les équivalents justifiés exclus. Seuil cible : **70 %**.
7. **Survivants révélateurs** : ne pas assimiler tout survivant à un défaut. Ne signaler que ceux qui montrent un test manquant ou trop faible (une règle métier, une borne, une branche d'erreur que rien ne vérifie).

Rends :

```
# Mutation — <outil et version>
Commande : … (lancée dans une copie jetable)
| fichier | couverts | tués | survivants | non couverts | équivalents | hors périmètre | score |
Score global : n % (seuil 70 %) — ATTEINT | NON ATTEINT

## Équivalents exclus
- fichier:ligne — mutation — justification

## Survivants révélateurs
### MUT-<n> · <haute|moyenne|basse> · <fichier>:<ligne>
- Mutation : … - Ce qu'aucun test ne vérifie : … - Test à ajouter : …
```

Indique le chemin du rapport HTML ou JSON produit par l'outil, recopié dans `preuves/mutation/` par la session principale. Ne recopie jamais un secret.

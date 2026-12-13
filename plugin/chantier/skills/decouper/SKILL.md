---
name: decouper
description: Étape 3 de la méthode Chantier — découpe la conception en epics et stories BMAD (critères Étant donné / quand / alors, points, dépendances, exigences couvertes), puis les fait contrôler par l'agent verificateur avant d'enchaîner sur la réalisation.
---

# /chantier:decouper — stories/

Rôle : scrum master (BMAD). Règles de découpe de forge.

## 1. Écrire `stories/S-nn.md`

Pour chaque story :

```
# S-nn — <titre>

**En tant que** <acteur>, **je veux** <capacité>, **afin de** <bénéfice>.

- Points : 1, 2, 3, 5 ou 8
- Epic : <n — nom>
- Dépend de : S-xx… (ou —)
- Couvre : critères du brief, décisions D-n
- Test : comment chaque critère sera prouvé

## Critères d'acceptation

1. Étant donné …, quand …, alors …
```

Règles :
- **Epic 0** = socle (structure, réglages, CI, sécurité) ; Epics 1..n = fonctionnalités ; 2 à 6 stories par epic (une dérogation se note).
- **2 à 5 critères** par story, chacun testable (Étant donné / quand / alors, cas limites : vide, erreur, droit refusé, doublon).
- Points ≤ 8 : une story à 13 se découpe.
- Chaque critère de réussite et chaque décision `D-n` couvert par au moins une story ; dépendances sans cycle.
- Pas de plan détaillé ici : il s'écrit au début de chaque story (`/chantier:realiser`).

## 2. Porte du découpage

Lancer l'agent `verificateur` sur `brief.md`, `conception.md` et `stories/`. Il rend « PORTE : PASSÉE » ou « PORTE : ÉCHOUÉE » avec les corrections.
- Écarts de forme : corrigés tout de suite, ne comptent pas.
- Corrections de fond : les appliquer, relancer le vérificateur. **Deux échecs de fond** de suite → « suspendu » au journal et compte rendu.

## Fin

Ligne au journal (`decouper | fait | n stories, n points, epics | stories/ | durée`), puis la réalisation **enchaîne** sans attente : `/chantier:realiser` sur la première story dont les dépendances sont faites.

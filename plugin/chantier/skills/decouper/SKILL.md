---
name: decouper
description: "Étape 3 de la méthode Chantier — découpe la conception en epics et stories BMAD (En tant que / je veux / afin de, critères Étant donné / quand / alors, dépendances, exigences couvertes, sensibilité), sans estimation, puis les fait contrôler par l'agent verificateur avant d'enchaîner sur la réalisation."
---

# /chantier:decouper — stories/

Rôle : scrum master (BMAD). Aucune estimation (ni points, ni durée).

## 1. Écrire `stories/S-nn.md`

```
# S-nn — <titre>

**En tant que** <acteur>, **je veux** <capacité>, **afin de** <bénéfice>.

- Epic : <n — nom>
- Dépend de : S-xx… (ou —)
- Couvre : CR-n, D-n (niveau 3 : FR-n, NFR-n)
- Sensible : non | sécurité | transactions | sécurité, transactions
- Test : comment chaque critère sera prouvé

## Critères d'acceptation

1. Étant donné …, quand …, alors … [CR-n]
```

Règles :
- **Epic 0** = socle : tests de caractérisation de l'état des lieux, structure, réglages, CI, sécurité. En **mode création**, `S-01` crée le squelette, le lint, l'outil de test avec un premier test, la CI, le README et le `.gitignore`, avant toute fonctionnalité.
- Epics 1..n = fonctionnalités ; 2 à 6 stories par epic (une dérogation se note). Niveau 0 : **une** story, sans epic 0 sauf tests de caractérisation ; niveau 1 : un epic (plus un epic 0 d'une story si le socle manque), au plus 5 stories ; dépasser → le niveau monte (retour à cadrer).
- Niveau 3 : chaque `FR-n` « doit » et chaque `NFR-n` couverts par au moins une story ; une story avec interface cite les écrans et états de `ux.md` dans ses critères.
- **2 à 5 critères** par story, chacun testable (cas limites : vide, erreur, droit refusé, doublon).
- Une story trop grosse pour un seul plan clair se découpe.
- **Sensible** : sécurité (authentification, droits, entrées externes, secrets, données personnelles) ; transactions (montants, paiements, facturation, soldes, remboursements, mouvements financiers).
- Chaque critère de réussite et chaque décision `D-n` couverts par au moins une story ; dépendances sans cycle.
- **Lien exigence → critère** : un critère finit par les exigences qu'il teste, entre crochets (`[CR-1]`, `[CR-2, FR-4]`). Chaque `CR-n`, `FR-n` « doit » et `NFR-n` annoncé dans « Couvre » est cité par au moins un critère ; une décision `D-n` sans effet testable (découpage interne) se contente de « Couvre ». Un critère sans exigence (régression, erreur) n'a pas de crochets.
- **Numéros stables** : `S-03.2` désigne le critère 2 de `S-03` (dans la story, écrire seulement `2.`). Un critère ajouté va à la fin ; retiré, il garde sa ligne : `2. (retiré) <raison>`. Une story abandonnée reste, avec `- État : annulée` : elle ne couvre plus rien.
- Pas de plan détaillé ici : le `planificateur` l'écrit au début de chaque story.

## 2. Porte du découpage

**D'abord le contrôle sans IA** : outil `mcp__csm-memoire__tracabilite` (`dossier`, `etape` `decoupage` ; `depot` si documents hors du dépôt). « INCOMPLÈTE » (exigence ou décision sans story, exigence qu'aucun critère ne cite, référence inconnue, dépendance absente ou en boucle, story sans critère) → corriger et relancer avant l'agent ; ces écarts-là ne comptent pas comme échec de la porte. Sortie gardée dans `rapports/tracabilite-decoupage.md`. Outil absent → limitation notée, l'agent contrôle seul.

Puis lancer l'agent `verificateur` (porte du découpage) sur `brief.md`, `conception.md` et `stories/`. Il rend « PORTE : PASSÉE » ou « PORTE : ÉCHOUÉE ».
- Écarts de forme : corrigés tout de suite, ne comptent pas.
- Rapport de chaque passage enregistré tel quel : `rapports/verificateur-decoupage-<n>.md`.
- Corrections de fond : les appliquer, puis **relance ciblée** : le `verificateur` reçoit, en plus des documents, son propre rapport précédent et la liste des sections modifiées ; il contrôle que chaque correction demandée est faite et que les sections modifiées sont correctes, sans rouvrir le reste (seule exception : une exigence « doit » ou un critère de réussite sans aucune story, écart de fond toujours signalé).
- **Deux échecs de fond** de suite sur **le même écart** (non corrigé, ou correction qui en crée un) → « suspendu » et compte rendu ; un écart nouveau trouvé en relance ciblée ne compte pas comme un échec répété.

## Fin

Ligne au journal (`decouper | fait | n stories, epics, stories sensibles | stories/`), puis la réalisation **enchaîne** sans attente : `/chantier:realiser` sur la première story dont les dépendances sont faites.

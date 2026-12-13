---
name: verifier
description: Étape 5 de la méthode Chantier — prouve que le chantier est fini avant de le dire : suite de tests complète, critères d'acceptation de chaque story, relecture du code par l'agent verificateur, au plus 2 cycles de correction, preuves collées dans le journal.
---

# /chantier:verifier — rien n'est « fini » sans preuve

Rôle : QA + relecteur (BMAD). Discipline : verification-before-completion et requesting-code-review de Superpowers. Outils CSM : tests du projet, Sonar, CI de l'hébergeur (panneau Modifications).

## 1. Prouver

1. Lancer la **suite de tests complète** du projet (pas seulement les tests touchés) ; coller la commande et sa sortie (nombre de réussites et d'échecs) dans le journal.
2. Pour chaque story : relire ses critères d'acceptation et citer le test ou la commande qui prouve chacun.
3. Lint et Sonar sur les fichiers modifiés.

## 2. Relire

Lancer l'agent `verificateur` sur le diff du chantier : bugs, sécurité (secrets, injections, droits), cas oubliés, écarts avec les décisions `D-n`. Il classe ses remarques (bloquant / important / mineur).

## 3. Corriger — au plus 2 cycles

- Corriger les remarques bloquantes et importantes, test d'abord ; relancer la preuve.
- **Au plus 2 cycles** de correction automatique. Il reste du bloquant après le 2e → ligne « suspendu » au journal et compte rendu court à l'utilisateur.

## Fin

Ligne au journal (`verifier | fait | … | commande de test et sa sortie, CI | durée`) — la **preuve** est obligatoire : sans elle, l'étape n'est pas « fait ». Puis `/chantier:livrer`.

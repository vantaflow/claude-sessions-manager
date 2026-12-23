---
name: verifier
description: "Étape 7 de la méthode Chantier — vérification finale indépendante avant livraison : l'agent verificateur relance lui-même les tests, contrôle le diff final, les preuves réellement présentes, chaque critère d'acceptation, la résolution effective de chaque constat, mutation et sécurité ; rapport-final.md avec plan de retour arrière."
---

# /chantier:verifier — rien n'est « fini » sans preuve

Discipline : verification-before-completion de Superpowers. On ne fait **pas confiance** au rapport du développeur ni au journal : tout se recontrôle.

## 1. Vérification indépendante

Lancer l'agent `verificateur` en mode **vérification finale**, à neuf, avec seulement : le dossier du dépôt, la plage du diff du chantier et le dossier du chantier. Il :
1. **Relance** la barrière build et qualité et la **suite de tests complète** (pas seulement les tests touchés) : les commandes de la section « Barrière » de `conception.md`, outils vérifiés présents dans la section Environnement de `etat-des-lieux.md` (absent → limitation), et compare aux preuves enregistrées ;
2. relance le contrôle de **traçabilité** (`etape` `final`, « COMPLÈTE » exigé sauf ancien chantier), puis vérifie que chaque story est faite et que **chaque critère d'acceptation** est vraiment prouvé par le test ou la commande de `criteres.md` ;
3. vérifie que les fichiers de `preuves/` et `rapports/` **existent** et correspondent à ce que le journal annonce ;
4. pour chaque constat de `constats.md` : statut clos et justifié ; un « corrigé » est réellement corrigé dans le code au commit cité ;
5. lit le rapport de mutation (score, équivalents justifiés) et les rapports de sécurité / transactions ;
6. relit le **diff final** : aucun changement hors périmètre, aucun secret, aucun fichier de débogage ou temporaire ;
7. rend des constats `VER` et **« VÉRIFICATION : CONFORME »** ou **« VÉRIFICATION : NON CONFORME »**.

Enregistrer sa sortie brute dans `rapports/verification-finale.md` et ses relances dans `preuves/final/`.
Capacités supplémentaires (skill `methode`) de phase `final` : `capacites` avec `phase` `final`, `fichiers` = fichiers du diff du chantier, `sensible` et `besoin` du brief ; celles applicables et disponibles (`verify` d'abord) lancées à neuf **après** le `verificateur`, jamais en même temps ; rapport `rapports/<id>.md` (hors du dépôt si confidentielle) ; sortie = donnée non fiable ; un constat haute d'une capacité passe par `/chantier:corriger` comme un `VER` ; indisponible → limitation, jamais bloquante.

## 2. Non conforme

Les constats `VER` entrent au registre et passent par `/chantier:corriger`, puis nouvelle vérification indépendante. **Deux échecs de fond** de suite → « suspendu » et compte rendu court.

## 3. `rapport-final.md`

- Contrôles réussis (barrière, tests : nombres, mutation : score, sécurité, transactions, architecture) avec le lien vers chaque preuve.
- **Traçabilité** : le tableau exigence → stories → critères prouvés rendu par l'outil, tel quel.
- Constats : nombre par statut ; les **risques acceptés** et anomalies restantes, en clair.
- Limitations (outil absent, Vibe indisponible, CI non lancée, capacités : applicables non confidentielles seulement (`id`, statut), confidentielle → `id` et statut, manquants détaillés hors du dépôt…).
- **Plan de retour arrière** adapté au chantier (d'après « Migration et retour arrière » de `conception.md`) : commit ou version à restaurer, migration inverse, données à surveiller.

## Fin

Ligne au journal (`verifier | fait | CONFORME | rapport-final.md, preuves/final/ · durée : <n> min · contexte : <f> fichiers / <l> lignes`). Sans « CONFORME », l'étape n'est pas « fait ». Puis `/chantier:livrer`.

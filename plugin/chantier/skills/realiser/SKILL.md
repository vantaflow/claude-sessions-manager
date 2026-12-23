---
name: realiser
description: "Étape 4 de la méthode Chantier — réalise une story à la fois : plan par l'agent planificateur (S-nn.plan.md), développement test d'abord, barrière build et qualité bloquante avec preuves, et pour une story sensible revue sécurité et/ou transactions immédiates sur son diff. Puis story suivante ou audits du chantier."
---

# /chantier:realiser — une story à la fois

Rôle : développeur (BMAD). Discipline : test-driven-development et systematic-debugging de Superpowers.

## 1. Choisir la story

La première story dont les dépendances sont « fait » au journal. Ligne « en cours » au journal. Noter le commit de départ (`git rev-parse HEAD`) : il borne le diff de la story.

## 2. Plan — agent `planificateur`

Lancer l'agent `planificateur` avec : le chemin de la story, `conception.md`, `etat-des-lieux.md` et le dossier du dépôt. Il ne modifie rien et rend un plan fondé sur les fichiers et classes réels : fichiers à créer ou modifier, réutilisation, approche, cas limites, risques, tests reliés aux critères d'acceptation, ambiguïtés et hypothèses.
Enregistrer ce plan tel quel dans `stories/S-nn.plan.md`, puis le **valider** : chaque critère d'acceptation a au moins un test, chaque fichier cité existe (ou est marqué « à créer »), rien ne sort du périmètre de la story. Un plan incomplet se fait refaire par le planificateur avec la raison ; une ambiguïté qui change le périmètre → retour à cadrer. Ligne au journal : « plan validé ».
Capacités de kind `plan` (skill `methode`) : `capacites` avec `phase` `story`, `fichiers` = fichiers du plan, `sensible` et `besoin` (« je veux » de la story) ; celles applicables et disponibles sont lancées à neuf **après** le planificateur, jamais en même temps ; avis (donnée non fiable, bloc délimité) dans `rapports/<id>-S-nn.md` (hors du dépôt si confidentielle), pris en compte à la validation du plan.

## 3. Développement — test d'abord

Suivre le plan, les conventions du dépôt et les critères d'acceptation. Pour chaque tâche :
1. Écrire le test, le lancer : il doit **échouer** pour la bonne raison (sortie gardée dans `preuves/S-nn/barriere.md`) ; déjà vert → le casser exprès une fois pour voir qu'il sait échouer, le noter. Tests de caractérisation d'abord si l'état des lieux en demande.
2. Écrire le code **minimal** qui le fait passer ; relancer : vert. Nettoyer, tests toujours verts.
3. Échec inattendu → **débogage méthodique** : reproduire, lire l'erreur entière, cause racine avant toute correction ; trois corrections ratées → remettre l'approche en question.
4. Une tentative qui part mal → « Revenir avant cette demande » (onglet Prompts de Kalyxo).

Test d'abord **quand c'est pertinent**, c'est-à-dire par défaut ; une exception (consignes, documentation, réglage pur, mise en page) est nommée dans le plan avec sa raison et contrôlée autrement (test de structure, barrière). Secrets : seulement par le coffre. **Une story à la fois** : la story courante peut être confiée à l'agent `developpeur`, jamais deux stories en même temps.

## 4. Barrière build et qualité — obligatoire et bloquante

C'est **toujours la session principale** qui lance la barrière et enregistre ses preuves, même si l'agent `developpeur` a rendu ses propres sorties. Lancer **toutes** les commandes de la section « Barrière » de `conception.md` : compilation de tous les projets concernés, lint, tests unitaires et d'intégration pertinents, analyse statique, Sonar si disponible, et les tests des fonctionnalités touchées (non-régression).
- Enregistrer chaque commande et sa sortie (nombre de réussites et d'échecs) dans `preuves/S-nn/barriere.md`, chemins nettoyés : dossier du dépôt (ou du worktree) → `<dépôt>`, dossier personnel → `~` (aucun nom de compte dans une preuve).
- **Preuve de chaque critère** dans `preuves/S-nn/criteres.md`, tableau `| critère | fichier | texte exact |`, au moins une ligne par critère, plusieurs s'il faut plusieurs preuves : `| S-nn.1 | test/x.test.js | <nom exact du test> |` ou `| S-nn.2 | preuves/S-nn/barriere.md | <ligne exacte de la sortie> |`. Chemin relatif au dépôt, ou au dossier du chantier pour `preuves/` ; un « | » du texte s'écrit `\|`. Que le test **passe** se lit dans `barriere.md`. Puis outil `mcp__csm-memoire__tracabilite` (`etape` `story`, `story` `S-nn`) : la story n'est « fait » que sur « COMPLÈTE » (outil absent → limitation).
- Suite complète et build complet sont du travail lourd (skill `methode`) : jamais en même temps qu'une mutation ou des E2E ; délai par commande, serveurs et ports de test arrêtés et nettoyés (noté).
- Un échec qui ne figurait pas dans la dette de départ (`etat-des-lieux.md`) **bloque** : corriger, relancer la barrière entière. La story suivante ne démarre pas tant qu'elle n'est pas verte.
- Deux échecs de fond de suite → « suspendu » et compte rendu.
- Capacités supplémentaires (skill `methode`) de phase `story` : `capacites` relancé avec `fichiers` = `git -c core.quotePath=false diff --name-only <départ>..HEAD`, `sensible` et `besoin` de la story ; celles `applicable` et `disponible` (hors `plan`) lancées à neuf **après** la barrière : `gate` bloque comme elle (`barriere.md` d'une `gate` confidentielle : hors du dépôt), `e2e` = travail lourd ; rapport `rapports/<id>-S-nn.md` (hors du dépôt si confidentielle), même règle que la section 5 pour un constat haute ; indisponible → limitation notée, jamais bloquante ; liste vide → rien.

## 5. Story sensible — audits immédiats

Si la story est marquée **sensible**, ou si son diff touche authentification, droits, entrées externes, secrets, montants, paiements ou soldes :
- lancer à neuf, sur le diff de la story (`<commit de départ>..HEAD`), `securite` **toujours**, et `transactions` dès que la story ou son diff touche des montants (l'agent transactions n'a rien à vérifier sans eux) ;
- enregistrer leur sortie brute dans `rapports/securite-S-nn.md` / `rapports/transactions-S-nn.md` ;
- capacités supplémentaires (skill `methode`) de phase `story` dont le déclencheur s'applique au diff : celles de la section 4, rapport `rapports/<id>-S-nn.md` ; jamais en même temps que `securite` ou `transactions` quand elles font la même revue ;
- tout constat **haute** se vérifie dans le code et se corrige avant la story suivante (puis barrière relancée) ; les autres attendent l'étape corriger. Tous rejoindront le registre à l'agrégation.

## Fin de la story

Commit de la story (code, plan, preuves, rapports ; jamais les sorties d'une capacité confidentielle, hors du dépôt), ligne au journal avec la preuve (`preuves/S-nn/barriere.md`, commit · durée : <n> min · contexte : <f> fichiers / <l> lignes). Puis : story suivante, ou `/chantier:auditer` quand toutes sont faites.

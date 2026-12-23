---
name: livrer
description: "Étape 8 de la méthode Chantier — termine proprement après une vérification finale CONFORME : CHANGELOG, version, documentation, commit, PR ou publication sans attendre l'utilisateur (sauf action destructive ou hors du projet), plan de retour arrière prêt, rapport final archivé, compte rendu court et leçons gardées."
---

# /chantier:livrer — terminer et publier

Discipline : finishing-a-development-branch de Superpowers. Outils Kalyxo : panneau Modifications (PR GitHub / Azure DevOps, état de la CI), coffre.

## 1. Préparer

- Prérequis : `rapports/verification-finale.md` dit « VÉRIFICATION : CONFORME ».
- Suivre la procédure de publication du dépôt si elle existe (README, CONTRIBUTING, CHANGELOG, scripts de version, mémoire de Kalyxo : chercher « publication » pour ce dépôt).
- **CHANGELOG** : une entrée claire (Ajouté / Modifié / Corrigé) ; documentation et site si le dépôt en a. Version selon les règles du dépôt (SemVer par défaut).
- **Retour arrière** : le plan de `rapport-final.md` est exécutable tel quel (version précédente identifiée, migration inverse prête et testée si une migration existe).

## 2. Publier — sans attendre l'utilisateur

- Chantier **lancé par l'utilisateur** et vérification CONFORME → commit, PR ou push vers la branche principale, étiquette de version : **sans demander**.
- Chantier lancé par Claude de lui-même → s'arrêter au **commit local** et faire le compte rendu.
- Suivre la CI : un échec se lit, se corrige (test d'abord, constat ajouté au registre) et se republie.
- **Exceptions** qui attendent l'accord de l'utilisateur : action **destructive** (historique partagé, données ou branches d'autrui) ou hors du projet (autre dépôt, service tiers payant, comptes, données de production — y compris une migration de production).
- Commits et PR : **aucune ligne d'attribution**.

## 3. Clore

- Compléter `rapport-final.md` (version, PR, lien CI) et le commiter avec `preuves/` et `rapports/` : ils restent archivés dans le dossier du chantier.
- **Documentation de l'application** (`docs/application/`), si elle existe : `/chantier:documenter` en mise à jour sur les zones touchées.
- **Compte rendu** court à l'utilisateur : décisions `par défaut` encore à confirmer (`decisions.md`), ce qui est livré, les contrôles réussis, les risques acceptés et anomalies restantes, les limitations, où est le plan de retour arrière.
- **Rétrospective** (section de `rapport-final.md`, 10 lignes au plus, à tout niveau, avant le commit d'archive), à partir du journal et du registre, jamais de mémoire :
  - faits : portes échouées et pourquoi ; stories reprises ; constats confirmés et rejetés **par agent** ; défauts trouvés après la barrière, avec l'étape qui aurait dû les voir ; durée des étapes les plus longues ;
  - leçons : trois au plus, chacune une règle applicable au prochain chantier du dépôt (« quand …, faire … ») et le fait qui la justifie. Rien à apprendre → le dire en une ligne ;
  - ce qui a gêné dans Kalyxo ou la méthode → proposé comme amélioration, noté au journal. Cadrer relit cette section au chantier suivant ; `CLAUDE.md` n'est jamais modifié sans l'accord de l'utilisateur.
- Dernière ligne du journal : `livrer | fait | version, PR | lien CI, rapport-final.md`.

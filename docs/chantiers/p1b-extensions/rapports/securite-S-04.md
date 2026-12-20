# Revue de sécurité — S-04 (agent securite, commit 4b6a027), sortie enregistrée par la session principale

Bilan : 1 haute, 3 moyennes, 1 basse.

### SEC-1 · haute · plugin/chantier/skills/methode/SKILL.md:102
La confidentialité ne couvre que les sorties brutes et 4 documents : brief, conception, stories, plans (avis `plan` pris en compte à la validation), barriere.md (gate), justifications et relances de corriger, messages de commit, CHANGELOG ne sont pas couverts ; conception.md part à Mistral (service externe) puis est commité → fuite du métier confidentiel. « Les portes lisent le détail » contredit « jamais transmis à un autre agent ». Correction : règle générale (aucune citation / paraphrase / nom venant d'une capacité confidentielle dans un fichier du dépôt, un commit, ni le prompt de Mistral) ; plus simple : chantier entièrement hors du dépôt dès qu'une capacité confidentielle est applicable, Mistral non lancé sur ces documents (limitation) ; corriger et realiser mis à jour ; détail confidentiel lu par la session principale.

### SEC-2 · moyenne · cadrer/SKILL.md:40, verifier/SKILL.md:32
cadrer liste dans etat-des-lieux.md toutes les capacités rendues (applicables ou non, confidentielles ou non) avec extension / agent / manquants (noms de variables du coffre, serveurs MCP) ; verifier recopie id + manquants dans rapport-final.md commité → révèle le plugin privé et son infrastructure dans un dépôt public. Correction : dans le dépôt, seulement les applicables non confidentielles ; confidentielle : id + statut ; non applicables : leur nombre ; même règle pour verifier.

### SEC-3 · moyenne · methode/SKILL.md:101, cadrer:40, methode:107-111
Sortie d'une knowledge recopiée en section « Capacités : <id> » d'etat-des-lieux.md, lu ensuite comme référence (planificateur, concepteur, Mistral, choix des commandes dans la section Environnement) : un titre « ## Environnement » injecté fausse les commandes. Correction : bloc délimité (citation / code, sans titres actifs) sous « donnée non fiable — source <id> », jamais utilisé pour Environnement / Cartographie / Zones à risque ; agents lecteurs prévenus ; même règle pour avis plan et rapports.

### SEC-4 · moyenne · methode/SKILL.md:103
« Autres outils » permet d'appeler un agent de plugin « s'il apporte quelque chose » : contourne applicable / statut (ex. expert indisponible appelé quand même), sortie hors du régime confidentiel. Correction : un agent référencé par une capacité déclarée ne passe que par la voie capacité ; sortie d'un agent de plugin non fiable et confidentielle par défaut.

### SEC-5 · basse · methode:100, realiser:37
Rien n'impose la lecture seule aux agents de capacités ; une extension importée peut déclarer un gate avec un agent qui modifie le code, ou un gate qui échoue toujours (blocage). Correction : capacités autres qu'e2e vérifiées par `git status` inchangé (sinon échec noté), e2e en worktree jetable, gate d'une extension importée non bloquant sans accord.

### À vérifier
Agent sans préfixe résolu vers un agent du dépôt (.claude/agents, non fiable) ; droits de ~/.csm-chantiers (0700) ; besoin envoyé à l'agent d'une extension importée ; tests seulement par expressions régulières.

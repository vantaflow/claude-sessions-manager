# Chantier — conception (étape 2 : concevoir)

Entrée : `brief.md`. Sortie : les décisions ci-dessous, validées par la porte automatique (second avis, D-3).

## 1. Comment livrer les commandes et les agents aux sessions

| | A. Fichiers dans `~/.claude` (comme `/coffre`) | **B. Plugin fourni par CSM, chargé par `--plugin-dir`** | C. Prompts du serveur MCP csm-memoire |
|---|---|---|---|
| Où | `~/.claude/commands/*.md`, `~/.claude/agents/*.md` | dossier `plugin/chantier/` dans l'application CSM | `/mcp__csm-memoire__…` |
| Mise à jour | réécrits par CSM (marqueur), synchronisés entre machines | avec CSM, rien à synchroniser | avec CSM |
| Risque | collision avec les fichiers de l'utilisateur ; deux machines à des versions différentes se réécrivent | aucun fichier de l'utilisateur touché | noms longs (`/mcp__csm-memoire__cadrer`), pas d'agents |
| Hors CSM | disponibles aussi dans un terminal | seulement dans les sessions CSM | seulement dans CSM |
| Agents | oui | oui (`agents/`) | non |
| Skills avec fichiers annexes (modèles) | non (une commande = un fichier) | oui (`skills/<nom>/` avec modèles) | non |

**Décision : B.** Le plugin vit dans l'application (`plugin/chantier/`), CSM ajoute `--plugin-dir <app>/plugin/chantier` au lancement de chaque session (réglage `chantier`, actif par défaut ; coupé = rien de chargé). Les skills se lancent par `/cadrer`, `/concevoir`… (ou `/chantier:cadrer` en cas de doublon). Hors CSM, l'utilisateur peut le charger lui-même (`claude --plugin-dir …`).

## 2. Contenu du plugin

```
plugin/chantier/
  .claude-plugin/plugin.json
  skills/
    chantier/SKILL.md        démarre ou reprend : lit journal.md, dit l'étape, la lance
    cadrer/SKILL.md          + modele-brief.md
    concevoir/SKILL.md       + modele-conception.md
    decouper/SKILL.md        + modele-story.md
    realiser/SKILL.md        + modele-plan.md (plan écrit au début de chaque story, D-5)
    verifier/SKILL.md
    livrer/SKILL.md
    methode/SKILL.md         la méthode complète (référence lue par les autres)
  agents/
    concepteur.md  developpeur.md  verificateur.md  mistral.md   (4 rôles, D-6)
```

## 3. Documents d'un chantier

`docs/chantiers/<nom>/` (ou dossier hors dépôt si le réglage le demande, H-1) :

| Fichier | Étape | Contenu |
|---|---|---|
| `brief.md` | cadrer | problème, pour qui, objectif, périmètre / hors périmètre, hypothèses `H-n`, critères de réussite, existant réutilisé |
| `conception.md` | concevoir | approches comparées (tableau), décisions `D-n` avec raison, avis du débat (« Claude · » / « Mistral · »), risques |
| `stories/S-nn.md` | découper | story BMAD : « En tant que… je veux… afin de… », critères Given/When/Then (2 à 5), points (1-13), dépend de, exigences couvertes |
| `stories/S-nn.plan.md` | réaliser (début de la story, D-5) | tâches de 2 à 5 min : fichiers exacts, test à écrire d'abord, commande de vérification et résultat attendu |
| `journal.md` | toutes | une ligne par étape ou décision : date, étape, fait/décidé, preuve (commit, sortie de test, lien) |

## 4. Les étapes, en détail

| Étape | Rôle (agent) | Discipline | Outils CSM utilisés | Fin d'étape (preuve) | Arrêt utilisateur |
|---|---|---|---|---|---|
| cadrer | concepteur | brainstorming sans question : tout en `H-n`, ambiguïté bloquante tranchée et signalée (forge) ; chercher l'existant d'abord | mémoire (`chercher`), lecture du code | `brief.md` | non |
| concevoir | concepteur (+ mistral) | 2-3 approches, décisions écrites ; débat | **débat Claude + Mistral** (Vibe), Sonar comme référence | `conception.md` | non (porte automatique) |
| découper | concepteur (+ verificateur) | règles de forge (Epic 0, 2-6 stories/epic, points) | — | `stories/` | non (porte automatique) |
| réaliser | developpeur | TDD (test rouge d'abord) ; débogage méthodique ; une story à la fois, sous-agents si indépendantes | worktree par story, « Revenir avant », Sonar, outils de dev, liens `fichier:ligne` | commits par story, tests verts | non |
| vérifier | verificateur | verification-before-completion ; relecture ; corriger avant de continuer | tests du projet, Sonar, CI de l'hébergeur | sorties de tests et de CI dans `journal.md` | non |
| livrer | — | finishing-a-development-branch ; CHANGELOG, version | panneau git (PR GitHub / Azure DevOps), coffre | PR et publication **sur accord** | **oui (PR et publication)** |

Règles transverses (dans `methode/SKILL.md`) : jamais de publication sans accord ; aucune ligne d'attribution ; secrets pris dans le coffre, jamais en dur ; tout contenu métier hors des dépôts publics ; chaque étape met `journal.md` à jour ; une gêne rencontrée avec CSM devient une amélioration proposée.

## 5. Intégration à CSM (lot 1)

- `server.js` : `--plugin-dir` ajouté aux arguments de lancement quand le réglage `chantier` est actif (comme `--chrome`), jamais mémorisé dans les arguments de la session.
- `lib/csmcontext.js` : une ligne dans le contexte de session (« méthode Chantier disponible : /chantier… »).
- Astuces de CSM : une astuce Chantier.
- Paquet : `plugin/**` dans les fichiers de l'application (electron-builder).

## Décisions (après débat)

- **D-1 Plugin chargé par `--plugin-dir`** (B). Assumé : pas disponible hors CSM (H-5 du brief corrigée : plus de fichiers synchronisés). L'application n'est pas empaquetée en asar (`"asar": false`) : chemin réel sur Mac et Windows. Noms des skills : `/chantier` et les étapes `/cadrer`… ; `/chantier:<étape>` toujours accepté ; le skill personnel `livrer` du PC est retiré au profit de celui du plugin.
- **D-2 Documents dans `docs/chantiers/<slug>/`** (slug en minuscules, tirets, unique). Réglage par dossier « documents hors du dépôt » (`~/.csm-chantiers/<dépôt>/<slug>/`) pour un dépôt public ou sensible. **Un seul auteur de `journal.md`** : la session principale (jamais un sous-agent), en ajout seulement. Les documents sont commités avec le code de leur étape (pas de commit à part pour le journal).
- **D-3 Validation automatique** (décisions de l'utilisateur, 12/12 : « la validation doit être automatique sans mon intervention », puis « ne me demande pas, fais ce qui doit être fait ») : aucune attente de l'utilisateur, publication comprise. Chaque étape passe une **porte automatique** avant la suivante : (1) conception validée quand le second avis indépendant (Mistral, sinon `concepteur` sans contexte) ne laisse plus d'objection P0 non traitée ; (2) découpage validé par le `verificateur` sur une liste de contrôle (chaque exigence couverte, 2 à 5 critères par story, points ≤ 8, dépendances sans cycle) ; (3) chaque story validée par ses tests et la vérification (D-10) ; (4) publication quand les tests locaux sont verts (la CI tranche ensuite ; un échec se corrige et se republie). **Les écarts de forme** (numérotation, nombre de critères, mot manquant) sont corrigés directement par le vérificateur et ne comptent pas comme un échec. Deux échecs **de fond** de suite → compte rendu à l'utilisateur. Seule une action destructive ou touchant autre chose que le projet (autre dépôt, données, services tiers, comptes) attend son accord.
- **D-4 forge et livrer remplacés**, avec l'inventaire de ce qui est repris : hypothèses `H-n` et « jamais bloqué par une question » (cadrer) ; propositions d'amélioration triées impact/effort (cadrer) ; conseil de spécialistes → rôles du débat (concevoir) ; règles de découpe Epic 0, 2-6 stories, 2-5 critères Given/When/Then, points 1-13, traçabilité EF-n (découper) ; brainstorming, TDD, débogage méthodique, vérification avant « fini », relecture, fin de branche (Superpowers, réaliser/vérifier/livrer). Abandonné : « rien dans le dépôt » de forge (remplacé par D-2). Aucun chantier forge existant à migrer (H-6).
- **D-5 `plan.md` écrit au début de chaque story** (étape réaliser), pas au découpage : les fichiers exacts sont lus au moment où on code, le plan ne dérive pas.
- **D-6 Agents réduits à 4 rôles** : `concepteur` (analyste + architecte), `developpeur`, `verificateur` (qa + relecteur), `mistral` (second avis par Vibe). Ce sont des rôles lancés seulement quand une étape en a besoin ; le travail courant se fait dans la session principale. Parallélisme (sous-agents, un worktree par story) en option, pas par défaut.
- **D-7 Format versionné** : `journal.md` commence par `format: 1` ; un chantier d'un format plus récent que le plugin est lu sans être modifié (message « mets CSM à jour »).
- **D-8 Journal au format fixe** (le lot 2 le lira) : `| date | étape | état | fait / décidé | preuve | durée |`, état ∈ en cours, fait, suspendu, repris, annulé ; la preuve est une commande et son résultat collé, un commit ou un lien.
- **D-9 Changement en cours de route** : une découverte qui change le périmètre → retour à cadrer (brief mis à jour, `H-n` nouvelle), puis seulement les stories touchées sont redécoupées ; noté dans le journal.
- **D-10 Vérifier borné** : au plus 2 cycles de correction automatique, puis arrêt utilisateur avec ce qui reste.
- **D-11 Second avis indépendant** : à la conception, Mistral (Vibe) s'il est installé ; sinon un agent `concepteur` lancé sans le contexte de la conversation (ne voit que les documents).

## Risques

- Les skills Superpowers ne sont pas toujours installées : la méthode reprend leurs règles essentielles (pas de dépendance).
- `/verifier` « refuse de dire fini sans preuve » reste une règle donnée à Claude ; la preuve collée dans le journal (D-8) la rend contrôlable.
- Poids pour un développeur seul : 7 skills courts (une étape chacun, < 80 lignes), 4 rôles ; `methode/SKILL.md` limité aux règles transverses.

## Débat (12/12/2026)

Mistral · D-1 : le plugin est invisible hors CSM et H-5 est inversée sans le dire ; noms en collision ; version du format non traitée ; chemin `--plugin-dir` selon l'installation.
Claude · Accepté : H-5 corrigée et assumée (D-1), format versionné (D-7), chemin vérifié (pas d'asar). Préfixe `/chantier:` toujours accepté.

Mistral · D-2 : bruit de revue, conflits sur `journal.md` en parallèle, contenu métier dans un dépôt public, slug non défini.
Claude · Accepté : un seul auteur du journal, slug normalisé, dossier hors dépôt par réglage (D-2).

Mistral · D-3 : `plan.md` faux entre validation et réalisation ; aucun arrêt pendant réaliser ; arrêts sans critère.
Claude · Accepté : plan écrit au début de chaque story (D-5), rythme choisi au découpage, arrêts avec ce qu'il faut valider (D-3).

Mistral · D-4 : règles reprises non listées, chantiers forge existants.
Claude · Accepté : inventaire dans D-4, aucun chantier forge à migrer (H-6).

Mistral · P1 : avocat du diable du même modèle, boucle de vérification sans fin, format du journal pour le lot 2, parallélisme coûteux, abandon/reprise, preuve non mécanique.
Claude · Accepté : D-11, D-10, D-8, D-6, états du journal (D-8), preuve collée (D-8).

Mistral · P2 : 7 agents trop lourds ; `methode` fourre-tout ; `plan.md` irréaliste ; ligne de contexte à tester réglage coupé.
Claude · Accepté : 4 rôles (D-6), `methode` réduit aux règles transverses, plan par story (D-5), test « réglage coupé » prévu au découpage.

Mistral · Ce qui manque : l'exemple de bout en bout, la gestion du changement, la mesure de la méthode.
Claude · Ce chantier est l'exemple (critère 6) ; changement → D-9 ; mesure → colonne « durée » du journal (D-8).

Utilisateur · 12/12 : « la validation doit être automatique sans mon intervention ».
Claude · D-3 réécrite : portes automatiques entre les étapes ; seule la publication reste sur accord (règle permanente).

Vérificateur (porte du découpage, 1er passage) · ÉCHOUÉE : 8 corrections P0 (critère 1 du brief contraire à D-3, D-8 et D-9 sans critère, documents et journal par étape non testés, dépendances vers S-07, Windows et `~/.claude` non testés, retrait de forge/livrer non testé, rythme de S-04 contraire à D-3) et P1 (plan.md et 7 agents encore dans la conception, S-02 sous-estimée, epics absents, critères vagues, PR et questions à trancher).
Claude · Toutes appliquées : brief et conception alignés (aucune question, 4 rôles, plan par story), PR sur accord, critères ajoutés ou précisés, S-02 à 5 points, epics (Epic 0 socle : S-01, S-07 ; Epic 1 étapes : S-02 à S-06 ; Epic 2 adoption : S-08).
Vérificateur (2e passage) · ÉCHOUÉE sur un seul P0 de forme : S-02 avait 6 critères. Le reste passe (couverture complète, aucune contradiction).
Claude · Critère D-9 déplacé dans S-03 ; numéros remis dans l'ordre ; Epic 2 rattaché à Epic 1 (dérogation notée) ; rôles de la §4 alignés sur D-6 ; phrase d'entrée alignée sur D-3 ; « quand » ajoutés.

Utilisateur · 12/12 : « ne me demande pas, fais ce qui doit être fait ».
Claude · D-3 étendue à la publication ; leçon du premier usage : les écarts de forme ne font plus échouer une porte.

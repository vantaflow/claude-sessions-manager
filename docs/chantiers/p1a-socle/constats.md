# Registre des constats — chantier p1a-socle

Agrégation des rapports rapports/*.md (audits du chantier) et des audits de story (securite-S-01, -S-02, -S-04). Statut de départ : à traiter.

| id | origine | trouvé par | fichier:ligne | gravité | statut | décision / justification | rapport |
|---|---|---|---|---|---|---|---|
| C-1 | detect ne suit plus les liens (panneau Tests) | Claude, Mistral, ARC | lib/tests.js:49 | moyenne | corrigé | f0f79d4 : has() suit les liens (statSync), read() lit sur le descripteur ; test « liens suivis » (D-26) — vérifié dans le code | ADV-5, MIS-2, ARC-3 |
| C-2 | detect : lecture par chemin après lstat (bascule vers /dev/zero) | SEC, Mistral | lib/tests.js:50 | moyenne | corrigé | f0f79d4 : readSmall (openSync O_NONBLOCK, fstatSync isFile et ≤ 1 Mo, readSync) ; tests fichier 1 Mo exact / trop gros / FIFO | SEC-2, MIS-3 |
| C-3 | commande de test / PIT « installed » sans l'outil, gradlew ignoré | Claude | lib/envintel.js:219, 222 | moyenne | corrigé | f0f79d4 : testRecommendation (TEST_TOOL), pitCommand (gradlew, mvn, gradle) ; test « seulement si leur outil est installé » (D-28) | ADV-1 |
| C-4 | noms avec espace / accent écartés de la liste et de l'empreinte | Claude | lib/envintel.js:163, 436 | moyenne | corrigé | f0f79d4 : SAFE_NAME accepte espace et lettres accentuées (pas de saut de ligne) ; empreinte sur tous les noms ; test « My App.sln » | ADV-2 |
| C-5 | empreinte du cache projet incomplète (entrées de la racine, au-delà du 50e) | Mistral | lib/envintel.js:438 | moyenne | corrigé | f0f79d4 : stats['.'] (mtime du dossier, nombre d'entrées), empreinte sans plafond ; test tests/ + script.py et 60 .csproj | MIS-4 |
| C-6 | sections : détection non paresseuse | Claude | lib/envintel.js:483 | moyenne | accepté comme risque | f0f79d4 : l'analyse du projet est sautée hors section project ; la machine reste détectée en entier (cache 1 h) car les recommandations en dépendent — D-25 amende le brief § 4 | ADV-3 |
| C-7 | souche /usr/bin/java sous macOS lancée | Claude | lib/envintel.js:75 | moyenne | corrigé | f0f79d4 : JAVA_STUBS + /Library/Java/JavaVirtualMachines ; test souche java | ADV-4 |
| C-8 | envintel dépend de party/adapters (ENV_KEEP des CLI d'IA) | ARC | lib/envintel.js:20 | moyenne | corrigé | f0f79d4 : lib/proc.js (killTree, pickEnv) partagé, PROBE_ENV propre à envintel (D-27) ; test PROBE_ENV | ARC-1 |
| C-9 | toolsDir recodé au lieu de ctx.devToolsDir() | ARC | lib/engineering.js:48 | moyenne | corrigé | f0f79d4 : toolsDir = () => ctx.devToolsDir?.() ; clé de cache recalculée ; test « outils de CSM pris dans le réglage courant » | ARC-2 |
| C-10 | score de mutation 59,5 % < 70 % (MUT-1..13) | MUT | lib/envintel.js, lib/engineering.js, lib/tests.js | moyenne | corrigé | f0f79d4 + f931a6a : tests ajoutés ; 3e passage 72,4 % ≥ 70 % (envintel 70,8 %, engineering 86,0 %, tests 83,3 %) ; survivants restants moyens / bas notés en amélioration (rapports/mutation.md) | MUT-1..13 |
| C-11 | refus du parent direct d'une zone non testé | MUT | lib/engineering.js:31 | haute | corrigé | f0f79d4 : test « allowedDir — parent direct » (dirname de la zone et de la session refusés) | MUT-1 |
| C-12 | refus 403 d'une session partagée non testé | MUT | lib/engineering.js:56 | haute | corrigé | f0f79d4 : test de route avec faux ctx : session partagée (salonsOf non vide) → 403 « refusé » | MUT-2 |
| C-13 | enum des sections MCP recopiée | ARC | lib/memai/mcp.js:54 | basse | corrigé | f0f79d4 : test d'égalité enum MCP = SECTION_NAMES (enum gardé en dur : le MCP ne charge pas envintel au démarrage, SIM écarté) | ARC-4 |
| C-14 | dossier neutre sous /tmp partagé (Linux), réutilisé sans contrôle | SEC | lib/envintel.js:123 | basse | corrigé | f0f79d4 : neutralDir(DATA/envintel) 0700, ownedDir (lien, uid, mode, vide), YARN_IGNORE_PATH=1 ; tests C-14 et MUT2-10 | SEC-1 |
| C-15 | cache projet sans version de la détection | Claude | lib/envintel.js:202 | basse | corrigé | f0f79d4 : DETECT_VERSION dans le cache (dv) ; test version périmée → recalcul | ADV-6 |
| C-16 | validateur : `in` suit le prototype | Claude | test/jsonschema.js:53 | basse | corrigé | f0f79d4 : Object.hasOwn ; test « constructor » / « toString » | ADV-7 |
| C-17 | regex de l'alias Microsoft Store « inopérante » | Mistral | lib/envintel.js:339 | moyenne | rejeté | non reproduit : la regex du code source /\\Microsoft\\WindowsApps\\python/i (littéral JS : un backslash échappé) reconnaît C:\Users\me\AppData\Local\Microsoft\WindowsApps\python.exe — vérifié par node et par le test « alias du Microsoft Store reconnu » | MIS-1 |
| C-18 | E2E Firefox système « installed » | Mistral | lib/envintel.js:228 | basse | corrigé | f0f79d4 : Firefox → propose « npx playwright install firefox » avec accord ; test E2E | MIS-5 |
| C-19 | ramFreeGb: undefined quand la machine est en erreur | Mistral | lib/envintel.js:237 | basse | corrigé | f0f79d4 : ramFreeGb ajouté seulement s'il est un nombre ; test « clé absente » | MIS-6 |
| C-20 | budget : findBin avant le test d'abandon | Mistral | lib/envintel.js:332 | basse | corrigé | f0f79d4 : arrêt en tête de probe() ; test budget 0 (stat < 500 contre ≈ 940) | MIS-7 |
| C-21 | machine() rend la référence du cache | Mistral | lib/envintel.js:405 | basse | corrigé | f0f79d4 : structuredClone dans machine() et project() ; test « machine() rend une copie » | MIS-8 |
| C-22 | detect synchrone sur la boucle du serveur | Mistral | lib/envintel.js:465 | basse | accepté comme risque | detect lit au plus quelques fichiers de config ≤ 1 Mo, analyses sérialisées et file bornée (C-23) ; une réécriture asynchrone de detect toucherait le panneau Tests, hors périmètre — amélioration notée | MIS-9 |
| C-23 | file d'analyses sans plafond | Mistral | lib/envintel.js:425 | basse | corrigé | f0f79d4 : MAX_PENDING = 8 → refus court « occupé » ; tests file bornée et compteur qui redescend | MIS-10 |
| C-24 | X-CSM-From choisi par l'appelant, jeton des hooks commun | SEC | lib/engineering.js:55 | basse | accepté comme risque | modèle existant partagé avec /api/vault et /api/salons ; gain faible (la session a déjà un shell) ; amélioration proposée au journal : jeton signé par session pour toutes les routes du jeton des hooks | SEC-2 (S-04) |
| C-25 | probePath calculé deux fois | SIM | lib/envintel.js:402 | basse | corrigé | f0f79d4 : probePath calculé une fois (pathNow → probeMachine(pathStr)) | SIM-1 |
| C-26 | paramètre id inutilisé de browser() | SIM | lib/envintel.js:356 | basse | corrigé | f0f79d4 : paramètre id retiré | SIM-2 |
| C-27 | filtre des sections en double | SIM | lib/engineering.js:65 | basse | corrigé | f0f79d4 / f931a6a : filtre unique dans report() ; route : découpe et entrées vides retirées | SIM-3 |
| C-28 | E2E « propose » recalcule chrome / edge | SIM | lib/envintel.js:231 | basse | corrigé | f0f79d4 : browser[0] réutilisé | SIM-4 |
| C-29 | boucle PIT sans arrêt | SIM | lib/envintel.js:459 | basse | corrigé | f0f79d4 : break après pit = true | SIM-5 |
| C-30 | objet budget inutile | SIM | lib/envintel.js:437 | basse | corrigé | f0f79d4 : let hashLeft | SIM-6 |
| C-31 | ctx.envintel jamais lu | SIM | lib/engineering.js:49 | basse | corrigé | f931a6a : ctx.envintel est lu par la route (engineering.js:67, testable avec un faux service) ; servira aux lots suivants | SIM-7 |
| C-32 | mutant MUT3-1 (engineering.js:31, rel === '' → false) | MUT | lib/engineering.js:31 | haute | rejeté | mutant équivalent : rel === '' est aussi accepté par la seconde clause (pas '..', pas de préfixe '../', pas absolu) ; la mutation « '..' → autre » est, elle, tuée (vérifié à la main : le test « parent direct » échoue) | MUT3-1 |
| C-33 | mutant MUT3-2 (engineering.js:60, catch { dir = from.cwd } vidé) | MUT | lib/engineering.js:60 | haute | rejeté | mutant équivalent : projectRoot ne lève jamais (lib/projectcard.js:10-19), le catch n'est jamais atteint | MUT3-2 |
| C-34 | survivants de mutation restants MUT2-x / MUT3-3..10 (bornes exactes, branchements, textes, catalogue) | MUT | lib/envintel.js, lib/engineering.js, lib/tests.js | moyenne | accepté comme risque | seuil atteint (72,4 %, brut 71,0 %) ; ces survivants désignent des bornes et des textes peu risqués ; amélioration notée : tests d'instantané du catalogue et du résumé, bornes exactes refresh / TTL | rapports/mutation.md |

## Claude / Mistral
- Trouvés par les deux : C-1 (liens de detect), C-2 (lecture par chemin, aussi SEC).
- Claude seul : C-3, C-4, C-6, C-7, C-15, C-16.
- Mistral seul : C-5, C-17 (rejeté si non reproduit), C-18 à C-23.
- Angles morts : Claude n'a pas vu l'empreinte incomplète du cache (C-5) ni les bornes de coût (C-20, C-23) ; Mistral n'a pas vu les recommandations sans outil (C-3) ni les noms avec espaces (C-4).

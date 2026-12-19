# Registre des constats — chantier p1a-socle

Agrégation des rapports rapports/*.md (audits du chantier) et des audits de story (securite-S-01, -S-02, -S-04). Statut de départ : à traiter.

| id | origine | trouvé par | fichier:ligne | gravité | statut | décision / justification | rapport |
|---|---|---|---|---|---|---|---|
| C-1 | detect ne suit plus les liens (panneau Tests) | Claude, Mistral, ARC | lib/tests.js:49 | moyenne | à traiter | | ADV-5, MIS-2, ARC-3 |
| C-2 | detect : lecture par chemin après lstat (bascule vers /dev/zero) | SEC, Mistral | lib/tests.js:50 | moyenne | à traiter | | SEC-2, MIS-3 |
| C-3 | commande de test / PIT « installed » sans l'outil, gradlew ignoré | Claude | lib/envintel.js:219, 222 | moyenne | à traiter | | ADV-1 |
| C-4 | noms avec espace / accent écartés de la liste et de l'empreinte | Claude | lib/envintel.js:163, 436 | moyenne | à traiter | | ADV-2 |
| C-5 | empreinte du cache projet incomplète (entrées de la racine, au-delà du 50e) | Mistral | lib/envintel.js:438 | moyenne | à traiter | | MIS-4 |
| C-6 | sections : détection non paresseuse | Claude | lib/envintel.js:483 | moyenne | à traiter | | ADV-3 |
| C-7 | souche /usr/bin/java sous macOS lancée | Claude | lib/envintel.js:75 | moyenne | à traiter | | ADV-4 |
| C-8 | envintel dépend de party/adapters (ENV_KEEP des CLI d'IA) | ARC | lib/envintel.js:20 | moyenne | à traiter | | ARC-1 |
| C-9 | toolsDir recodé au lieu de ctx.devToolsDir() | ARC | lib/engineering.js:48 | moyenne | à traiter | | ARC-2 |
| C-10 | score de mutation 59,5 % < 70 % (MUT-1..13) | MUT | lib/envintel.js, lib/engineering.js, lib/tests.js | moyenne | à traiter | | MUT-1..13 |
| C-11 | refus du parent direct d'une zone non testé | MUT | lib/engineering.js:31 | haute | à traiter | | MUT-1 |
| C-12 | refus 403 d'une session partagée non testé | MUT | lib/engineering.js:56 | haute | à traiter | | MUT-2 |
| C-13 | enum des sections MCP recopiée | ARC | lib/memai/mcp.js:54 | basse | à traiter | | ARC-4 |
| C-14 | dossier neutre sous /tmp partagé (Linux), réutilisé sans contrôle | SEC | lib/envintel.js:123 | basse | à traiter | | SEC-1 |
| C-15 | cache projet sans version de la détection | Claude | lib/envintel.js:202 | basse | à traiter | | ADV-6 |
| C-16 | validateur : `in` suit le prototype | Claude | test/jsonschema.js:53 | basse | à traiter | | ADV-7 |
| C-17 | regex de l'alias Microsoft Store « inopérante » | Mistral | lib/envintel.js:339 | moyenne | à traiter | | MIS-1 |
| C-18 | E2E Firefox système « installed » | Mistral | lib/envintel.js:228 | basse | à traiter | | MIS-5 |
| C-19 | ramFreeGb: undefined quand la machine est en erreur | Mistral | lib/envintel.js:237 | basse | à traiter | | MIS-6 |
| C-20 | budget : findBin avant le test d'abandon | Mistral | lib/envintel.js:332 | basse | à traiter | | MIS-7 |
| C-21 | machine() rend la référence du cache | Mistral | lib/envintel.js:405 | basse | à traiter | | MIS-8 |
| C-22 | detect synchrone sur la boucle du serveur | Mistral | lib/envintel.js:465 | basse | à traiter | | MIS-9 |
| C-23 | file d'analyses sans plafond | Mistral | lib/envintel.js:425 | basse | à traiter | | MIS-10 |
| C-24 | X-CSM-From choisi par l'appelant, jeton des hooks commun | SEC | lib/engineering.js:55 | basse | à traiter | | SEC-2 (S-04) |
| C-25 | probePath calculé deux fois | SIM | lib/envintel.js:402 | basse | à traiter | | SIM-1 |
| C-26 | paramètre id inutilisé de browser() | SIM | lib/envintel.js:356 | basse | à traiter | | SIM-2 |
| C-27 | filtre des sections en double | SIM | lib/engineering.js:65 | basse | à traiter | | SIM-3 |
| C-28 | E2E « propose » recalcule chrome / edge | SIM | lib/envintel.js:231 | basse | à traiter | | SIM-4 |
| C-29 | boucle PIT sans arrêt | SIM | lib/envintel.js:459 | basse | à traiter | | SIM-5 |
| C-30 | objet budget inutile | SIM | lib/envintel.js:437 | basse | à traiter | | SIM-6 |
| C-31 | ctx.envintel jamais lu | SIM | lib/engineering.js:49 | basse | à traiter | | SIM-7 |

## Claude / Mistral
- Trouvés par les deux : C-1 (liens de detect), C-2 (lecture par chemin, aussi SEC).
- Claude seul : C-3, C-4, C-6, C-7, C-15, C-16.
- Mistral seul : C-5, C-17 (rejeté si non reproduit), C-18 à C-23.
- Angles morts : Claude n'a pas vu l'empreinte incomplète du cache (C-5) ni les bornes de coût (C-20, C-23) ; Mistral n'a pas vu les recommandations sans outil (C-3) ni les noms avec espaces (C-4).

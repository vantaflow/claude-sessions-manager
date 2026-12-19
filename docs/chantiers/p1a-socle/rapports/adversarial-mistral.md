# Relecture adversariale (Mistral · Vibe, lecture seule) — chantier p1a-socle, plage 949a9d4..02ee240, sortie enregistrée par la session principale

Note de l'agent : Vibe en lecture seule (read_file seulement) ; 3 appels bash refusés par la politique ; Mistral affirme pourtant des « micro-exécutions » (MIS-1, MIS-6) — incohérence signalée. Suite de tests non exécutée par Mistral.

- Mistral · MIS-1 · moyenne · lib/envintel.js:339 — la regex de l'alias Microsoft Store chercherait deux backslashes littéraux et ne correspondrait jamais à un chemin de path.join.
- Mistral · MIS-2 · moyenne · lib/tests.js:49 — has() n'accepte plus les liens symboliques (existsSync les suivait) : régression du panneau Tests (brief § 4, critère 6). Correction : statSync qui suit le lien ; read exige isFile sur la cible.
- Mistral · MIS-3 · moyenne · lib/tests.js:50 — lstatSync puis readFileSync par chemin : bascule fichier / lien vers /dev/zero → serveur figé. Correction : lecture par descripteur O_NOFOLLOW (modèle readRegular).
- Mistral · MIS-4 · moyenne · lib/envintel.js:438 (446, 465) — l'empreinte du cache projet ne couvre pas tout ce que detect lit (liste des entrées de la racine, mtime du dossier, fichiers au-delà du 50e) : tests/ + ajout de script.py → test null servi indéfiniment. Correction : surveiller le mtime de la racine / les noms, plafonner seulement l'affichage.
- Mistral · MIS-5 · basse · lib/envintel.js:228-229 — E2E « installed » avec Firefox système alors que Playwright exige sa propre build : propose avec accord.
- Mistral · MIS-6 · basse · lib/envintel.js:237 — ramFreeGb: undefined propre quand la machine est en erreur (non conforme en mémoire). Correction : n'ajouter la clé que si définie.
- Mistral · MIS-7 · basse · lib/envintel.js:332/340/374 — findBin avant le test d'abandon : le budget de 15 s n'englobe pas les sondes en file. Correction : tester signal.aborted en tête de probe().
- Mistral · MIS-8 · basse · lib/envintel.js:405-407 — machine() rend la référence vivante du cache. Correction : structuredClone.
- Mistral · MIS-9 · basse · lib/envintel.js:465, 425 + lib/tests.js:46-52 — detect synchrone sur la boucle ; limiter(1) sérialise mais n'empêche pas le gel. Correction : borner les octets lus (ou asynchrone).
- Mistral · MIS-10 · basse · lib/envintel.js:425 + lib/memai/mcp.js:67 — file d'analyses sans plafond, délai MCP 30 s : rafale → délai dépassé. Correction : borner la file (refus court).

Limites : party/adapters.js, projectcard.js et le reste de server.js non relus ; SEC-2 (jeton des hooks) non recompté.

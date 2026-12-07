# CSM natif Windows (WPF) : ce qui peut se faire

Améliorations possibles du natif Windows. Electron et Tauri ont chacun leur propre liste. Écarts détaillés avec
Electron : `ECARTS.md` ; parité : `PARITY.md`.

💡 idée de l'utilisateur (à faire quand il le demande) · ⏳ en cours · 🔎 à vérifier · ✅ fait

| État | Amélioration | Détails |
|---|---|---|
| 🔎 | Incident du 06/12 sur le PC : sessions disparues de CSM normal, groupes absents, « Synchro désactivée », aperçu Claude Design ouvert tout seul, PC bloqué. Cause à trouver sur le PC, puis correctif et test « deux moteurs sur la même machine, même code de synchro » | marche à suivre : `tauri/PLAN.md` § 2.1 (branche `feat/tauri`) |
| 💡 | Claude Design : ne plus ouvrir l'aperçu tout seul (un ancien lien qui réapparaît suffit aujourd'hui), puis bouton et liste des designs de la session, choix de celui à afficher | `MainWindow.xaml.cs` vers la ligne 600, `WebWindows.cs` |
| 💡 | Moteur neuf : expliquer « Synchro désactivée » (pas encore de code de synchro) et proposer de rejoindre la synchro de CSM normal de la machine | — |
| 💡 | Écarts restants avec Electron : #30 Piloter une autre machine, #33 anglais, #36 pilotage, #37-38 synchro (machines, place, plugins et fichiers reçus), #40 alertes du coffre, #41 Accès à configurer, #43 import .csmx, #49 tableau d'usage, #52 vue d'un salon, accessibilité | `ECARTS.md` |

# CI macOS et Windows (release.yml, workflow_dispatch sur feat/p1a-socle — aucune publication hors tag)

| passage | lien | résultat |
|---|---|---|
| 1 | https://github.com/vantaflow/claude-sessions-manager/actions/runs/50540702726 | serveur macOS ✗ (Node 22 : minuteur du budget « unref », boucle vide → tests annulés), serveur Windows ✗ (faux outils sans .exe, chemins Unix) ; app ✓, builds ✓ |
| 2 | https://github.com/vantaflow/claude-sessions-manager/actions/runs/50542258689 | serveur macOS ✓ ; serveur Windows ✗ (plateforme Linux simulée avec des chemins C:\, noms .exe, %TEMP% dans le profil) |
| 3 | https://github.com/vantaflow/claude-sessions-manager/actions/runs/50543764778 | serveur Windows ✗ (seuil du test de budget : 3 extensions par dossier) |
| 4 | https://github.com/vantaflow/claude-sessions-manager/actions/runs/50545091280 | **tout vert** : test (server, macos-15-intel) ✓, test (server, windows-latest) ✓, test (app, macos-15-intel) ✓, test (app, windows-latest) ✓, build macOS ✓, build Windows ✓, native-windows ✓ ; release : ignoré (pas de tag) |

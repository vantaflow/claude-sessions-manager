# CSM Tauri : ce qui peut se faire

Améliorations possibles de l'app Tauri (Windows et macOS). Electron et le natif Windows ont chacun leur propre
liste. Plan complet et inventaire : `PLAN.md`.

**En pause depuis le 07/12** (gain mesuré trop faible, voir PLAN.md § 2.4).

💡 idée de l'utilisateur (à faire quand il le demande) · ⏳ en cours · 🔎 à vérifier · ✅ fait

| État | Amélioration | Détails |
|---|---|---|
| ✅ | Plan et inventaire complet de la coquille Electron | `PLAN.md` |
| ✅ | Étape 0 : incident du natif compris et corrigé (3.99.53) | `PLAN.md` § 2.2 |
| 💡 | Étape 1 : squelette (fenêtre, serveur embarqué sur son port et son dossier, pont `csmNative` minimal), build CI Windows + macOS | `PLAN.md` § 4 |
| 💡 | Étape 2 : mesures face à Electron (mémoire, démarrage, terminal) ; on continue seulement si c'est nettement mieux | `PLAN.md` § 4 |
| 💡 | Barre de titre propre à CSM sous Windows et macOS | décision du 07/12, `PLAN.md` § 3.2 |
| 💡 | Étapes 3 à 6 : fenêtre, pastilles, icône, menus ; synchro entre moteurs et « Ramener ici » ; mises à jour signées ; parité puis décision | `PLAN.md` § 3 et 4 |

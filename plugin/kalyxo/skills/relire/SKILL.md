---
name: relire
description: "Relit les changements non commités (diff indexé, non indexé et nouveaux fichiers) avant un commit : remarques classées bloquant / important / mineur, avec fichier:ligne et correction proposée."
argument-hint: "[fichiers ou sujet à regarder]"
---

# /kalyxo:relire — relecture avant commit

1. Rassembler le changement : `git status --short`, `git diff`, `git diff --cached`, et le contenu des fichiers nouveaux (non suivis, hors `.gitignore`). Gros diff : commencer par `git diff --stat`, puis lire fichier par fichier.
2. Pour un diff de plus de ~300 lignes, confier une partie à l'agent `kalyxo:relecteur` (lui donner le diff dans la demande : il n'a pas Bash).
3. Chercher, dans l'ordre : bugs (logique, cas limites, null, concurrence, erreurs avalées), sécurité (secret en clair, injection, chemin non vérifié), régressions (comportement existant changé, tests supprimés), puis lisibilité. Vérifier chaque remarque en lisant le code autour : pas de supposition.
3 bis. Changement transactionnel (paiement, débit/crédit, solde, virement, facture, écriture comptable, SQL qui modifie des montants ou des statuts) : lancer aussi l'agent `kalyxo:transactions` avec le diff et reprendre ses points ; son « VERDICT : BLOQUÉ » est un **bloquant**.
4. Rendre une liste courte, la plus grave d'abord : `bloquant | important | mineur` — `fichier:ligne` — le problème en une phrase — la correction proposée. Rien à signaler : le dire en une ligne.
5. Ne rien modifier sans demande. L'utilisateur peut aussi utiliser « Relire » dans le panneau Modifications de Kalyxo.

## Règles communes
- Aucune ligne d'attribution dans les commits et les PR (ni `Co-Authored-By`, ni « Generated with »), sauf si le réglage de Kalyxo les demande.
- Secrets : seulement par le coffre de Kalyxo (variables d'environnement) ; jamais écrits dans un fichier, un commit ou une sortie.
- Azure DevOps : lecture seule. Ne rien y créer ni modifier (PR, work item, commentaire, branche distante, pipeline).
- Aucun push ni publication sans demande explicite de l'utilisateur dans le message qui a lancé la commande.

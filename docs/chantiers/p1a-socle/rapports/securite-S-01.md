# Revue de sécurité — S-01 (agent securite, plage 949a9d4..aae07a5), sortie enregistrée par la session principale

Bilan : 0 haute, 0 moyenne, 1 basse.

Protections vérifiées conformes : aucun shell et arguments constants (catalogue gelé, vérification au chargement) ; Windows .cmd/.bat (safeCmdPath, cmd.exe /d /s /c, windowsVerbatimArguments, chemin absolu de cmd.exe, CreateProcessW sans conversion best-fit) ; environnement minimal (minimalEnv + PATH/PATHEXT, test des variables piégées) ; rapport sans chemin ni sortie brute ; coût borné (8 sondes, délais, budget, killTree, maxBuffer, stdin fermé) ; pas de lancement involontaire (navigateurs par emplacement, souches Xcode, alias Microsoft Store, .com exclu).

### SEC-1 · basse · lib/envintel.js:124 (et 103, 171)
- Constat : defaultRun ne fixe pas de cwd (hérite du dossier du serveur) et findBin accepte les entrées relatives du PATH ; yarn (.yarnrc.yml yarnPath), rustc/cargo (rust-toolchain.toml), go (toolchain + GOTOOLCHAIN=auto), corepack (packageManager), shims asdf/mise lisent la configuration du dossier courant et peuvent télécharger ou exécuter autre chose.
- Préconditions : écrire dans le dossier de CSM ou ses parents, ou entrée relative dans le PATH du serveur ; risque accru si une story suivante lançait des sondes avec cwd = projet (non fiable).
- Correction : cwd vers un dossier neutre vide ; ignorer les entrées non absolues du PATH ; GOTOOLCHAIN=local, COREPACK_ENABLE_NETWORK=0, COREPACK_ENABLE_DOWNLOAD_PROMPT=0 ; documenter que les sondes ne tournent jamais avec cwd = projet (outils du projet détectés par présence de fichiers).

### À vérifier (non comptés)
- project(dir) (S-02/S-04) : allowedDir avec realpath avant toute lecture ; aucune sonde avec cwd = projet.
- parseVersion : premier motif pointé ; ancrer par outil si le rapport sort un jour de la machine.
- Cache DATA/envintel (S-02) : écriture atomique, droits, clé sha1(dir).

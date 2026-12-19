# Relecture adversariale (Claude) — chantier p1a-socle (agent adversarial, plage 949a9d4..02ee240), sortie enregistrée par la session principale

7 défauts : 0 haute, 4 moyennes, 3 basses. ADV-1 et ADV-2 reproduits par script (hors dépôt). test/envintel.test.js : 38 réussis, 1 ignoré ; aucun des cas ci-dessous couvert.

### ADV-1 · moyenne · lib/envintel.js:219 (et 222)
Recommandation test « installed » sans vérifier l'outil (Cargo.toml sans cargo → installed cargo test ; .sln sans dotnet ; pnpm-lock sans pnpm) ; PIT « gradle pitest » sans gradle global alors que gradlew existe. Attendu : proposé / limitation si absent, ./gradlew pitest si wrapper. Correction : relier chaque why à un outil du catalogue et tester isOn ; gradlew d'abord pour PIT.

### ADV-2 · moyenne · lib/envintel.js:163, 436-438
SAFE_NAME écarte « My App.sln » / « My App.csproj » de la liste ET de l'empreinte : files vide, cache périmé après suppression (detect renvoie null, project rend encore dotnet test). Correction : surveiller tous les noms qui correspondent ; ne filtrer que l'affichage avec une règle autorisant espace et lettres accentuées, sans saut de ligne ni contrôle.

### ADV-3 · moyenne · lib/envintel.js:483-493
Brief § 4 : détection paresseuse par section ; ici sections ne filtre que la sortie (toutes les sondes, analyse du projet même sans project). Correction : passer want à probeMachine, sauter project() si non demandé ; cache par section ou cache du seul rapport complet.

### ADV-4 · moyenne · lib/envintel.js:75
/usr/bin/java (souche macOS) absent de XCODE_STUBS : sans JDK, java -version → error (présent), fenêtre « installer un JDK » possible, cache 1 h. Correction : sous darwin, /usr/libexec/java_home ou /Library/Java/JavaVirtualMachines/* avant de sonder, sinon absent.

### ADV-5 · basse · lib/tests.js:49-51
has() ne suit plus les liens (existsSync les suivait) : Makefile / package.json / tests en lien → commande perdue dans le panneau Tests (critère 6, S-04 CA3). Correction : suivre les liens pour has() ; read() seulement si la cible est un fichier ordinaire < 1 Mo.

### ADV-6 · basse · lib/envintel.js:202, 444-446
Cache projet sans version de la détection : après une mise à jour qui change detect, l'ancien test est servi. Correction : DETECT_VERSION (ou version de l'app) dans la clé ou v.

### ADV-7 · basse · test/jsonschema.js:53 (et 51)
`k in s.properties` / `r in v` suivent le prototype : propriété inconnue « constructor » acceptée. Correction : Object.hasOwn.

### À vérifier
CI macOS / Windows non prouvée dans les preuves ; résultat incomplet jamais mis en cache (machine lente : sondes relancées à chaque appel) ; délai propre à un outil mis en cache 1 h ; minimalEnv retire JAVA_HOME et ProgramFiles (mvn / gradle sous Windows) ; dossier neutre jamais supprimé.

---
titre: Méthode Chantier et party mode
resume: Confier un développement complet à Claude, ou faire débattre plusieurs IA avant de décider.
groupe: Travailler
ordre: 8
---
Deux outils pour les gros sujets. La méthode **Chantier** mène un développement du début à la fin. Le **party mode** fait débattre plusieurs IA, puis c'est toi qui décides.

## Lancer un chantier

1. Ouvre une session dans le dossier du projet.
2. Tape `/chantier` suivi de ton besoin. Par exemple : `/chantier ajouter un export en PDF des factures`.
3. Appuie sur Entrée et laisse travailler.

Claude suit huit étapes : cadrer, concevoir, découper, réaliser, auditer, corriger, vérifier, livrer. Il ne te pose pas de questions en route. Il note ses choix et ses preuves dans le dossier `docs/chantiers` du projet.

Une action qui efface quelque chose ou sort du projet demande quand même ton accord.

- **Reprendre un chantier arrêté** : tape `/chantier` sans rien d'autre.
- **Changer une décision** : elles sont numérotées. Écris par exemple « DC-3 : plutôt en anglais ».

Un chantier consomme beaucoup de quota. Pour une petite correction, une demande normale suffit. Tu peux aussi poser un [plafond](limites-claude.md).

## Activer le party mode

1. Ouvre **Réglages › Party mode**.
2. Coche **Activer le party mode**.
3. Clique sur **Ouvrir le party mode…**.

Claude suffit pour débattre. Pour inviter aussi Mistral, une autre IA, clique sur **IA**, puis sur **Installer Mistral Vibe…**. Il te faudra un compte Mistral.

## Inviter Codex ou Antigravity

**Codex** vient d'OpenAI, **Antigravity** vient de Google. Kalyxo utilise ton compte et tes quotas chez eux. Cette partie est encore expérimentale.

1. Installe le programme depuis son site, puis connecte-toi dans un terminal.
2. Dans le party mode, clique sur **IA**.
3. À côté de son nom, clique sur **Vérifier**.

Kalyxo essaie alors de le faire sortir du dossier. S'il y arrive, il est refusé et ne reçoit rien.

## Lancer un débat

1. Clique sur **+ Nouveau débat**.
2. Écris la question dans **Sujet**.
3. Choisis le **Dossier** que les IA peuvent lire.
4. Vérifie les **Agents**. Chacun a un rôle, comme Architecte ou Avocat du diable.
5. Lis l'estimation, puis clique sur **Lancer le débat**.

Les IA proposent, se critiquent, puis donnent leur position finale. Une synthèse montre les accords et les désaccords. Rien n'est modifié dans ton dossier.

Pendant le débat, tu peux écrire un message ou cliquer sur **Pause**. À la fin, choisis **Copier**, **Enregistrer en .md** ou **Envoyer à une session…**.

Les fichiers lus partent chez le fournisseur de chaque IA : Anthropic pour Claude, Mistral pour Vibe, OpenAI pour Codex, Google pour Antigravity. Antigravity peut aussi faire une recherche Google : sa réponse porte alors la mention « a cherché sur le web ».

## Si ça ne marche pas

- **« dossier trop gros »** : choisis un sous-dossier. La limite est de 200 Mo.
- **Mistral n'est pas connecté** : clique sur **IA** et suis les étapes affichées, puis sur **Vérifier**.
- **Codex ou Antigravity est « à vérifier »** : clique sur **Vérifier**. La vérification est refaite après chaque nouvelle version du programme.
- **Antigravity est « refusée » à cause de tes réglages** : ils lui permettent déjà de lire d'autres dossiers. Retire ces règles `read_file` dans les réglages d'Antigravity.
- **« Consensus mou »** : personne n'a contredit personne. Clique sur **Un tour de plus**.

## Pour aller plus loin

[Chantier et party mode, dans le guide complet](guide.html#g8-panneau-modifications-chronologie-consommation)

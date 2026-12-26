# Journal des versions

Format inspiré de [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/) ; versions [SemVer](https://semver.org/lang/fr/).

## [Non publié]
### Ajouté
- Mémoire pour Claude Code sans l'application : un plugin gratuit, sur invitation, garde le résumé de chaque session et le redonne à la suivante. Résumés chiffrés sur l'ordinateur : le serveur ne peut pas les lire. Mon compte : corriger, supprimer et récupérer ses fiches, créer son compte avec une invitation.
- Rien en cours dans la liste ? Un bouton montre tes sessions en veille.
- Kalyxo sur un serveur : « Ne jamais mettre en veille » dans le menu d'une session.
- Mémoire IA : les fiches écrites par les sessions de ton serveur arrivent aussi sur tes ordinateurs. Une fiche oubliée d'un côté ne revient pas de l'autre.
- Historique : une partie « Sur le serveur » montre les conversations de ton serveur. Un appui en ouvre une, en lecture seule.
- « Reprendre ici » marche aussi pour une session créée sur le serveur. Elle arrive avec sa conversation et ses fichiers dans le dossier que tu choisis. Rien n'y est remplacé, et le dossier du serveur ne change pas.
- Kalyxo sur un serveur : « Savoir » cherche dans les documents et la mémoire que tes ordinateurs ont mis en ligne. « Demander à Claude » les cite.
- Tableau des sessions : « Où en est-on » montre chaque sujet et son étape : en cours, en test, à corriger (avec la raison), à approuver, en ligne.

### Modifié
- Téléphone : réglages, usage, nouvelle session, coffre, palette et historique tiennent dans l'écran. Les boutons sont plus grands au doigt.
- Panneau Modifications, GitHub : la raison de chaque test en échec, les propositions à approuver. Une série annulée ne s'affiche plus comme un échec.

## [3.146.0] — 2026-12-25
### Ajouté
- Kalyxo sur un serveur : « Mes fichiers ». Une session y dépose ce qui est fini, à télécharger depuis ton téléphone. Un lien direct marche 24 heures, sans code.
- Mon compte : « Mes sessions » et « Mes fichiers » s'ouvrent depuis le même menu. Un seul code suffit pour tout.
- Kalyxo sur un serveur : « Parcourir… » liste tes projets avec leur chemin complet et la session qui s'en sert. Un appui choisit le dossier.

### Corrigé
- File d'attente : un message pouvait attendre jusqu'à 10 minutes alors que personne n'écrivait. Kalyxo prenait les réponses automatiques du terminal pour du texte tapé.

### Modifié
- Nouvelles adresses : le site est sur kalyxo.cc/sessions, ton compte sur compte.kalyxo.cc, et tes sessions du serveur sur app.kalyxo.cc. La boutique d'extensions suit : cette version est nécessaire pour continuer à l'utiliser.

## [3.145.0] — 2026-12-25
### Ajouté
- Continuer sur le serveur : les dossiers ordinaires partent aussi, pas seulement les projets git. Kalyxo propose ceux dont parle la session, et « Ajouter un dossier… » en prend un autre.
- Reprendre ici : les fichiers faits sur le serveur reviennent. Rien n'est remplacé chez toi : un fichier changé là-bas arrive à côté, avec « (serveur) » dans son nom.
- Kalyxo sur un serveur : un bouton pour le redémarrer, en bas de la liste des sessions.

### Modifié
- Session partie sur le serveur : le bouton « Reprendre » de la barre la ramène, sans passer par le menu.
- La ligne de commande s'appelle `kalyxo`. L'ancien nom, `csm`, marche encore.

### Corrigé
- Kalyxo sur un serveur : après une mise à jour, la page se recharge toute seule. Elle ne demande plus de redémarrer le serveur.

## [3.144.0] — 2026-12-25
### Ajouté
- Session sur le serveur : une seule partout, jamais de doublon. « Reprendre ici » la retire du serveur, et un nouvel envoi remplace le précédent. Tes autres ordinateurs l'affichent « sur le serveur » et ne la relancent pas.
- Kalyxo sur un serveur : menu d'une session réduit à l'essentiel.

## [3.143.0] — 2026-12-25
### Ajouté
- Une session peut continuer sur ton serveur, ordinateur éteint. Clic droit sur la session, « Continuer sur le serveur… ». Tu choisis les projets et la discussion à envoyer. Il faut un serveur qui le propose.
- Session sur le serveur : le même historique des deux côtés. Avec la conversation complète, ce qui est écrit sur le serveur arrive aussi sur ton ordinateur, tout seul. « Reprendre ici » continue la même conversation.
- Avant l'envoi, Kalyxo te montre ce qui mérite attention : fichiers secrets, mots que tu veux garder pour toi, dépôt d'entreprise. C'est toi qui décides.
- Téléphone : barre sur une seule ligne, défilement au doigt dans la discussion, fenêtres et boutons plus lisibles.
- « Reprendre ici » ramène le travail. Le code arrive dans une branche à part, tes fichiers ne sont pas touchés.
- Une session qui continue sur le serveur ne peut plus être relancée par erreur sur l'ordinateur.

## [3.141.0] — 2026-12-25
### Ajouté
- Savoir : des pages par sujet, écrites par Claude d'après la mémoire de tes sessions. Où tu en es, ce qui est décidé, ce qui reste à faire, avec les sources.
- Savoir : tes pages peuvent être tenues à jour chaque nuit. Ajoute une note pour corriger Claude, il ne l'efface jamais.
- Savoir : la recherche et les questions à Claude trouvent aussi le texte de tes conversations. Elles restent sur ton ordinateur.

## [3.140.0] — 2026-12-25
### Ajouté
- Savoir : un assistant le crée avec toi en quatre étapes. À quoi il servira, quels dossiers, où le garder, puis un essai.
- Savoir : un dossier peut aussi être mis sur ton serveur, si ton serveur le propose. Tu le retrouves depuis tes autres ordinateurs, et depuis Claude, ChatGPT ou Mistral.
- Savoir : les PDF sont lus, page par page. Un PDF numérisé, sans texte, ne l'est pas.
- Savoir : les projets Azure DevOps ne partent jamais sur le serveur. Tu peux aussi écrire des mots interdits : un document qui en contient un reste sur ton ordinateur.

### Corrigé
- Mac : la mise à jour qui demande un mot de passe administrateur fonctionne.
- Outils de fabrication : versions sans faille connue de `tar` et `minimatch`. L'application installée n'était pas concernée.

## [3.139.1] — 2026-12-25
### Corrigé
- Mac : l'application s'appelle enfin « Kalyxo Sessions » dans Spotlight, le Finder et le dossier Applications. Le nom change tout seul à la prochaine mise à jour, et l'ouverture au démarrage est gardée.

## [3.139.0] — 2026-12-25
### Ajouté
- Boutique : cinq nouvelles extensions gratuites. Contrôle de sécurité, préparer une version, du besoin aux tickets, lire un document et comparer des solutions. La boutique en compte dix, toutes gratuites et signées.

## [3.138.2] — 2026-12-25
### Ajouté
- Savoir : choisis tes dossiers de documents, puis cherche dedans et dans la mémoire de tes sessions. Pose une question à Claude, il répond en citant ses sources. Tout reste sur ton ordinateur, sauf les extraits envoyés à Claude.
- Sessions : Claude peut chercher dans ton Savoir (outil `savoir`).
- Savoir : les documents Word, Excel, PowerPoint et LibreOffice sont lus.
- Boutique : deux nouvelles extensions gratuites, « Répondre à un e-mail » et « Découvrir un projet ».

### Corrigé
- Mon compte et administration du serveur : les fenêtres (renommer, confirmer…) ne sont plus transparentes.

### Sécurité
- Boutique : chaque extension est signée par Kalyxo, et l'application vérifie la signature avant de l'installer ou de la mettre à jour.

### Retiré
- Dépôt : documents de travail internes et fichiers du Microsoft Store, qui ne servaient plus.

### Auto-hébergement
- Serveur de synchro : mettre à jour le Worker (`installer.sh worker`) pour ce correctif.

## [3.136.0] — 2026-12-24
### Ajouté
- Écran Chantiers : démarre un développement avec une idée ou des documents, suis ses étapes et change les choix pris par Claude. Depuis Nouvelle session ou la palette.
- Boutique d'extensions (Réglages › Bibliothèque › Extensions) : installation en un clic et mise à jour automatique. Trois extensions gratuites pour commencer : compte rendu de réunion, enquête sur un bug et revue de code.
- Mon compte › Mon offre : changer d'offre soi-même. Seule la différence est payée ou remboursée.
- Au démarrage, Kalyxo rouvre les sessions qui étaient ouvertes sur ton autre ordinateur, si c'est le dernier utilisé et qu'il est éteint. Réglages › Sessions pour le couper.

### Modifié
- Party mode › IA : « Vérifier » disparaît une fois l'IA prête. Mistral a le même bouton que les autres, et les étapes de connexion ne s'affichent que s'il n'est pas connecté.
- Party mode : un dossier trop gros ne bloque plus le débat. Il démarre sans les fichiers, et c'est indiqué.
- Palette (Ctrl+K, ⌘+K sur Mac) : les sessions sont rangées par dernière utilisation (ouverte, mise en veille ou arrêtée), la plus récente en haut.

### Corrigé
- Extensions : l'affichage dédié d'une session se remplit sans demander d'accord. Claude ne peut écrire que ce fichier-là ; tout autre fichier demande toujours ton accord.

## [3.133.0] — 2026-12-24
### Ajouté
- Réglages plus simples : une nouvelle installation ne montre que l'essentiel. « Afficher les réglages avancés » montre le reste, et la recherche trouve tout. Rien ne change pour les installations existantes.

### Modifié
- Réglages › Synchronisation : un nouveau venu voit comment obtenir son code d'accès, avec un lien vers les offres.

### Auto-hébergement
- Serveur de synchro : appliquer `sync-worker/migrations/2026-12-24-changement-offre.sql` avant de le mettre à jour.

## [3.132.2] — 2026-12-23
### Corrigé
- Synchro : une session vide du même nom qu'une vraie, venue d'un autre ordinateur, est signalée en bas de la liste ; un clic, puis une confirmation, la retire de toutes tes machines. Rien n'est retiré sans toi.

## [3.132.1] — 2026-12-23
### Sécurité
- Moteur des fenêtres (Electron) mis à jour en 44.13.3 : corrige une faille importante connue.
- Outils de fabrication mis à jour.

### Auto-hébergement
- Composants du serveur de synchro mis à jour (undici, ws, sharp) : refaire `npm ci` dans `sync-worker`.

## [3.132.0] — 2026-12-23
### Ajouté
- Party mode : Codex (OpenAI) et Antigravity (Google) peuvent débattre avec Claude et Mistral, avec ton propre compte. Expérimental : Kalyxo vérifie d'abord, sur ton ordinateur, qu'ils ne peuvent ni sortir du dossier, ni écrire, ni lancer une commande qui agisse.

### Corrigé
- Réglages › Sécurité : le bloc « Code de secours » n'est plus collé au bord du cadre.

## [3.131.0] — 2026-12-23
### Ajouté
- Aide simple en ligne : une page courte par besoin (kalyxo.cc/sessions/aide), avec une recherche.
- Mon compte › Mon offre : offre, ordinateurs utilisés, prochain paiement, et ajout d'un nouveau code d'accès à un compte existant.
- Site, aide et guide en anglais.
- Guide en ligne : l'essentiel de chaque chapitre d'abord, les détails repliés, une recherche.

### Modifié
- Le dossier partagé s'appelle « Kalyxo Drive ». « CSM Partage » est renommé tout seul au démarrage, sans rien renvoyer ; un lien garde l'ancien chemin valable.
- Les skills et agents fournis s'appellent `/kalyxo:relire`, `/kalyxo:commit`… (avant : `/csm:…`). Les anciens noms déjà rangés dans un raccourci, un prompt, une tâche programmée ou une extension sont convertis.
- Réglages › Synchronisation : le champ s'appelle « Code d'accès », comme dans l'e-mail et sur la page des tarifs.
- Fenêtre Skills : les skills et agents sont rangés selon leur origine (fournis par Kalyxo, ajoutés par une extension, personnels, plugin Claude Code), avec une explication. La liste des extensions dit combien de skills et d'agents chacune apporte.
- Collaboration : après avoir saisi un code, Kalyxo dit que l'autre doit encore accepter la demande.

### Corrigé
- Mac : les raccourcis affichés dans les menus et les infobulles sont les bons (⌃⌥N, ⌃⌥G… et ⌘K).

### Auto-hébergement
- À appliquer avant le Worker : `sync-worker/migrations/2026-12-23-gestes.sql` (sans cette table, les paiements reçus échouent).
- `sync-worker/serve.mjs` : serveur de synchro lancé sans l'outil de développement, plus rapide et moins gourmand, avec les mêmes données.
- Paiements Creem : bonne adresse pour relire un abonnement (la clé a besoin du droit de lecture des abonnements).

## [3.130.2] — 2026-12-23
### Corrigé
- Synchro : un fichier du dossier partagé devenu trop gros (30 Mo), illisible ou renommé avec d'autres majuscules n'est plus supprimé sur les autres machines. Dossier déplacé : rempli de nouveau.
- Synchro : liste des sessions ou des modèles abîmée (coupure de courant) : reprise d'une copie, et plus aucune suppression envoyée aux autres machines.
- Synchro : connexion en direct refaite après une veille ou un changement de réseau.
- Synchro : ouvrir une session n'annule plus un renommage fait ailleurs entre-temps ; fichier reçu mais ouvert dans un autre programme, réessayé ; plus de 500 éléments envoyés en une fois.
- Compte : un ordinateur perdu se remplace sans l'aide du propriétaire du serveur. « Retirer » libère sa place dans l'offre.
- Compte : code de synchro changé ailleurs, le champ pour saisir le nouveau s'affiche ; les explications du serveur remplacent « HTTP 403 ».
- Abonnement : plus de rappel « ton accès se termine » quand il se renouvelle tout seul.

### Ajouté
- Dossier partagé : si plus de la moitié des fichiers disparaît d'un coup, Kalyxo demande avant de les supprimer ailleurs.
- Réglages › Synchronisation : fichiers trop gros ou bloqués, et horloge de l'ordinateur déréglée, signalés.
- Mon compte : nombre d'ordinateurs pris et permis par l'offre.

### Auto-hébergement
- Paiements Creem : un événement perdu est rattrapé en relisant l'abonnement (la clé doit pouvoir lire les abonnements). Garder les anciens produits dans `CREEM_PRODUCTS` : un abonné en place garde son offre même si le sien en est retiré.
- Worker à mettre à jour. Aucune migration.

## [3.130.1] — 2026-12-23
### Ajouté
- Collaboration : l'expéditeur voit ce que devient chaque message (livré, en attente, à valider, refusé). Un refus est annoncé à la session qui l'a écrit.
- Collaboration : présence réelle du contact (« en ligne », « hors ligne, vu le… »), contact parti ou fermé affiché, messages en attente comptés.
- Abonnement : e-mail du code d'accès mis en page, avec le logo ; la version texte reste jointe.

### Corrigé
- Collaboration : connexion morte après une veille ou un changement de réseau, refaite toute seule ; les messages manqués sont rattrapés.
- Collaboration : messages perdus quand les deux côtés écrivent en même temps, ou pendant une reconnexion.
- Collaboration : message pour une session verrouillée, occupée ou arrêtée, remis dès que possible, même après un redémarrage de Kalyxo.
- Collaboration : texte envoyé avec un fichier, livré à la session ; elle apprend aussi où le fichier est enregistré.
- Collaboration : message trop long refusé avec une explication, au lieu d'être coupé en silence.
- Collaboration : réponse du serveur perdue, message réessayé sans être reçu deux fois.
- Collaboration : retrait d'un contact sans réseau, annoncé dès le retour du réseau.

### Sécurité
- Collaboration : les garde-fous d'une session restent actifs jusqu'à la fin d'un message de contact, même si le partage est fermé, retiré ou coupé entre-temps.
- Collaboration : le nom choisi par un contact ne peut plus contenir de saut de ligne ni de guillemets.

### Auto-hébergement
- Worker à mettre à jour (ordre des messages). Aucune migration.

## [3.130.0] — 2026-12-23
### Ajouté
- « Tout effacer » et effacement à distance : aussi le dossier CSM Partage, `~/.claude`, la connexion au compte Claude et, au choix sur place, Kalyxo lui-même et le programme Claude Code (toujours à distance). Tes dossiers de code et tes autres machines ne sont pas touchés.
- Code de secours (Réglages › Sécurité) : efface un ordinateur perdu depuis la page Mon compte, même entièrement, quand tu n'as plus aucune autre machine. Montré une seule fois, à garder hors de tes ordinateurs.
- Effacement : compte rendu (« terminé » ou ce qui reste) dans Réglages › Sécurité, Mon compte et l'administration ; reprise après une coupure de courant.
- Dossier dans iCloud, Dropbox, OneDrive ou un autre service, sur un autre disque, ou avec un dépôt git : gardé, et signalé.

### Modifié
- « Tout effacer » se fait dans la fenêtre de l'app, plus depuis un navigateur ouvert sur l'adresse locale.
- Effacer une autre machine : depuis l'app, en tapant son nom exact. Pour tout effacer : aussi le mot de passe maître, ou Touch ID ou Windows Hello s'il n'est pas posé.
- Page Mon compte : effacer une machine y demande le code de secours, dès que ton compte a une machine récente.
- Réglages › À propos : plus court, et sans l'ancienne mention de la licence MIT.

### Corrigé
- Effacement interrompu juste après avoir été confirmé au serveur : la machine reprend, au lieu de garder ses données en étant annoncée effacée.
- Données de la version 1 : ne reviennent plus après « Tout effacer ».

### Sécurité
- Effacement complet à distance : ordre signé avec ton code de synchro, que le serveur ne peut pas fabriquer. Un ordre de l'administrateur n'efface que les données de Kalyxo.
- Effacer demande le mot de passe maître, s'il est posé, même pour un programme qui parle directement au serveur local.
- Pilotage à distance coupé dès le début d'un effacement.
### Auto-hébergement
- Migration `2026-12-23-effacement.sql` (ou `schema.sql`), à appliquer avant le Worker.
### Limite connue
- La déconnexion de Claude a été éprouvée avec un compte factice, sur Windows et macOS. Après un vol, déconnecte aussi tous les appareils depuis claude.ai.

## [3.129.8] — 2026-12-23
### Ajouté
- Méthode Chantier 2.4 : `/chantier:documenter` écrit la documentation d'une application existante (architecture, données, parcours, règles métier, exploitation, dette). Chaque affirmation renvoie à une ligne du code, vérifiée sans IA ; elle se met à jour et sert de départ aux chantiers suivants.
- Méthode Chantier : partir de documents ou d'une simple idée. Chaque question ouverte devient une décision déjà prise, avec sa raison, que tu changes quand tu veux ; seul ce qui en dépend est repris.
### Auto-hébergement
- Abonnements Creem : le code d'accès peut aussi partir par e-mail après le paiement (Resend, facultatif). Migration `2026-12-24-abonnements-mail.sql` à appliquer avant le Worker.

## [3.129.7] — 2026-12-23
### Ajouté
- Méthode Chantier 2.3 : chaque exigence a un numéro et une phrase vérifiable, et un contrôle sans IA la suit jusqu'à la story, au critère et au test qui la prouve. Une story sans preuve n'est pas finie.
- Méthode Chantier : rétrospective en fin de chantier (ce qui a échoué, trois leçons au plus), relue au début du suivant.
- Relecture adversariale en deux passes de plus : ce qui laisserait les tests au vert malgré un défaut, et chaque cas limite non traité.

## [3.129.6] — 2026-12-23
### Corrigé
- Windows : plus de page blanche à la place de l'icône après une mise à jour. L'icône est rangée hors du programme et les raccourcis (bureau, menu Démarrer, barre des tâches) sont réparés au démarrage.
- Windows : icône nette à toutes les tailles, avec un dessin simplifié pour les plus petites, près de l'horloge comprise.
### Modifié
- Licence : FSL-1.1-MIT à partir de cette version. Le code reste public et l'usage libre, sauf pour en faire un produit concurrent ; chaque version passe sous licence MIT après deux ans. Les versions précédentes restent sous MIT.
### Auto-hébergement
- Abonnements facultatifs avec Creem : le paiement affiche le code d'invitation, chaque mois payé prolonge l'accès, un remboursement y met fin. Migration `2026-12-24-abonnements.sql` à appliquer avant le Worker.

## [3.129.5] — 2026-12-23
### Modifié
- Les textes de l'application disent « Kalyxo » au lieu de « CSM », en français et en anglais. Le dossier « CSM Partage » et les commandes `/csm:…` gardent leur nom.
- Le dépôt GitHub s'appelle `kalyxo-sessions`. L'ancienne adresse continue de fonctionner : mises à jour et liens sont redirigés.

## [3.129.4] — 2026-12-23
### Modifié
- L'application s'appelle maintenant **Kalyxo Sessions** : fenêtre, icône, notifications, installeur. Sessions, réglages et mises à jour sont gardés.
- Mon compte › Mémoire : fiches mises en forme (demande, où on en est, ensuite), points retenus rangés par type et ouvrables d'un clic.
- Mon compte › Mémoire : toutes les fiches, par pages de 20. Avant, seulement les plus récentes.
- Administration du serveur : page refaite, en rubriques (Accueil, Comptes, Machines, Invitations, Salons, Journal, Entretien). L'accueil dit ce qui demande une action, l'empreinte d'un compte s'affiche en entier et se copie.
- Administration : offres par nombre de machines (Solo 2, Pro 5, Équipe 10) à la création d'une invitation, bouton « Prolonger ».

## [3.129.3] — 2026-12-23
### Corrigé
- Analyse Sonar de fin de tour : voit aussi le code changé par une commande dans un autre dossier que celui de la session. Elle affichait « Rien analysé ».
- Analyse Sonar : un message envoyé pendant que Claude travaille n'efface plus le suivi du tour.

## [3.129.2] — 2026-12-23
### Ajouté
- Réglages › Mémoire : la carte de la mémoire commune, comme dans Mon compte (fiches sur le serveur, applications connectées, jetons, adresse à donner aux autres IA).

### Modifié
- Mémoire commune : la case de CSM et le bouton de Mon compte règlent la même option, dans les deux sens. Une machine qui n'a jamais donné son accord le demande une fois.
- Mon compte : page refaite, en rubriques (Accueil, Mes machines, Mémoire, Stockage, Salons, Sécurité). L'accueil dit ce qui demande une action ; chaque machine n'apparaît qu'une fois, avec ses actions dans « Gérer ».
- Mon compte › Mémoire : « Mes fiches », pour chercher et lire les fiches envoyées au serveur.

### Corrigé
- Mon compte : « Rester connecté » rouvre l'espace même quand le gestionnaire de mots de passe a déjà rempli le code.

## [3.129.1] — 2026-12-23
### Modifié
- Réglages › Mémoire : « Mémoire lisible par le serveur » devient « Mémoire commune : toutes tes machines et tes autres IA », avec ce qu'elle apporte et ce qu'elle implique. Cocher la case active aussi l'option du compte : une seule confirmation.

### Corrigé
- Modèle changé avec `/model` pour une autre version du même (Opus 5.5 → 5.6) : retenu au prochain lancement.
- Windows : le coffre enregistre les secrets aussi quand CSM est lancé depuis PowerShell 7.
- Windows : boutons Réduire, Agrandir et Fermer assombris comme la page quand une fenêtre de réglages est ouverte.

### Retiré
- Application Windows native (aperçu) : arrêtée, elle n'est plus publiée. L'application Windows habituelle la remplace ; `CSM-natif` ne reçoit plus de mises à jour.

## [3.129.0] — 2026-12-23
### Ajouté
- Extensions : mise à jour automatique depuis leur lien (GitHub, gist, Azure DevOps, https), à l'ouverture puis chaque heure. Fichier importé : champ `updateUrl`, ou « Ajouter un lien de mise à jour » dans Réglages › Extensions.
- Nouveau jeton, nouvelle adresse, nouveaux experts ou autre lien : la mise à jour attend ton accord, avec les changements affichés. Réglage par extension : automatique, me demander, figer. Retour à la version d'avant.
- « Publier cette extension » : fichier signé et chiffré, à déposer à une adresse publique sans que son contenu soit lisible (`updateKey`, `updateSigner`).
- Auto-hébergement : inscription sur invitation (`SIGNUP=invite`), ou fermée (`closed`). Codes à usage unique, créés dans l'administration, pour un ami ou un accès à durée. Sans réglage, l'inscription reste libre.
- Serveur sur invitation : chaque compte a un nombre de machines ; une machine de plus attend l'accord du propriétaire du serveur. Réglages › Synchronisation affiche l'identifiant de cette machine.
- Accès à durée : rappel dans CSM 14 jours avant, 3 jours avant et le jour même, puis lecture seule 30 jours. Rien n'est effacé automatiquement.
- Administration : onglet Invitations, machines à approuver ou à refuser (avec leur code court), nombre de machines, fin d'accès, annuler un changement de code, rendre un compte supprimé. Alertes aussi vers ntfy.

### Modifié
- Extension importée et fournie par un plugin : la version la plus récente est utilisée, l'autre est signalée.
- Synchro : une version plus ancienne d'une extension ne remplace plus une plus récente. Une extension supprimée ne revient pas par une mise à jour faite sur une autre machine.
- Effacer une machine à distance se fait depuis une machine reconnue dès que le compte en a une. La page Mon compte coupe toujours l'accès d'une machine tout de suite.
- « Changer de code » garde l'ancien espace si tout n'a pas pu être synchronisé avant, et le serveur n'efface l'ancien que si le nouveau existe bien.
- Auto-hébergement : migration `2026-12-23-invitations.sql` (ou `schema.sql`), à appliquer avant le Worker.

### Corrigé
- « Changer de code » se termine quand l'ancien espace a bien été effacé mais que la réponse du serveur s'est perdue.

### Sécurité
- Mise à jour d'extension : adresses déguisées et caractères invisibles signalés, accord demandé.
- Extension signée : jamais remplacée par la synchro, seulement par son lien.
- Réglages des extensions illisibles (fichier abîmé) : extensions désactivées, et signalées dans la liste.
- Extension signée, supprimée puis revenue par la synchro sous un autre auteur : signalée, activation à confirmer.
- Coffre : une session ne peut plus créer un secret nommé `CSM_…`.
- Import et mise à jour par lien : adresses locales ou privées, redirections vers un autre hôte et réponses de plus de 256 Ko refusées.

### Vie privée
- Un serveur sur invitation reçoit une empreinte du matériel de la machine, jamais son numéro de série. `MACHINE_SECRET` renforce la protection de ces empreintes. Un serveur ouvert n'en demande pas.

## [3.128.0] — 2026-12-23
### Ajouté
- Mémoire lisible par le serveur, en option (désactivée par défaut, serveur de synchro auto-hébergé seulement). Elle s'active dans Mon compte et se confirme sur chaque machine ; l'administrateur du serveur peut alors lire la mémoire IA de ce compte. Secrets reconnus masqués, sessions verrouillées exclues.
- Une seule recherche, par mots et par le sens, dans la mémoire de toutes tes machines. Serveur injoignable : la recherche se fait sur la machine, comme avant.
- Accès en lecture seule pour d'autres IA : ChatGPT et Claude.ai par leur bouton de connecteur (page d'accord du serveur), Vibe ou un script par un jeton. Liste, dernier usage et révocation dans Mon compte.
- Auto-hébergement : service mémoire à part, avec installation, vérification, retour arrière et retrait (`memory-server/deploy/`).

### Modifié
- Auto-hébergement : `SYNC_KEYS` n'accepte que des clés d'accès dérivées (64 caractères hexadécimaux), jamais des codes.
- Auto-hébergement : nouvelles tables, à créer avant de mettre à jour le Worker (`schema.sql`, ou les migrations `memoire-*`).
- Une machine coupée ou à effacer dans le compte : les autres doivent être en 3.128 pour se synchroniser, et une nouvelle machine attend ton accord (Réglages › Sécurité). Sans cela, rien ne change pour les versions précédentes.
- Réglages › Sécurité : approuver ou refuser une machine, rétablir son accès, oublier une machine effacée. Dès qu'une de tes machines est en 3.128, ces gestes se font depuis CSM et plus depuis la page Mon compte.
- Une machine à approuver affiche un code court, que tu compares avant d'accepter.
- Une machine effacée à distance reste refusée tant que tu ne l'as pas réadmise.
- « Changer de code » marche aussi depuis une machine que l'espace ne reconnaît pas encore (après un vol) : l'ancien espace est alors gardé, et CSM dit comment le supprimer.
- Un code changé ou supprimé est désactivé pour de bon. Au changement de code, tes salons suivent le nouvel espace ; à la suppression de l'espace, ils sont fermés.
- Place d'un compte : la liste des sessions et les fichiers de salons en transit y sont comptés. 100 salons ouverts et 30 créations par jour au plus.
- Pilotage d'une autre machine dans la fenêtre de CSM : l'aperçu d'une application locale n'y est plus affiché.
- Auto-hébergement : migration `2026-12-22-securite-comptes.sql` (ou `schema.sql`), à appliquer avant le Worker ; `SPACE_MAX_MB` et `TOTAL_MAX_MB` règlent la place. Service mémoire : `MEMORY_TOTAL_MB` et `MEMORY_NEW_MB`.
- Compte au quota de mémoire (300 Mo, 10 000 fiches) : signalé dans Réglages › Mémoire, les nouvelles fiches restent sur la machine.

### Corrigé
- « Tout effacer » avec « effacer aussi mes données en ligne » : les données en ligne sont bien effacées.

### Sécurité
- Contrôle d'accès des machines : chaque machine a sa propre clé, donnée par le serveur et gardée dans le trousseau (macOS) ou protégée par Windows.
- Couper une machine, bloquer ou supprimer un espace prend effet aussitôt partout : synchro, pilotage, accès web, salons.
- Page Mon compte : navigateurs restés connectés déconnectables à distance. **Machine perdue : change toujours aussi de code.**
- Pilotage web et fenêtre : interface isolée. Dans un navigateur, les préférences d'affichage ne sont pas gardées et l'impression est indisponible.
- Synchro : protection du code et contrôle des données reçues renforcés. Un code créé avant la 3.8 et resté inutilisé depuis est refusé : crée-en un nouveau.
- Collaboration et sessions verrouillées : garde-fous renforcés.
- Administration : connexion renforcée. Un mot de passe en plus du code est conseillé.
- Serveur partagé : place réservée aux comptes en place, requêtes et créations bornées, alertes regroupées par compte.
- Dépendances `ws` et `semver` mises à jour.
- Désactiver l'option, supprimer son espace, changer de code ou effacer à distance : fiches, index et accès sont effacés du serveur. Service en panne : effacement repris tout seul, et réactivation refusée d'ici là.
- Service mémoire sous son propre compte système, sans accès au réseau, joint par le seul Worker avec des appels signés.
- Un compte ne peut ni épuiser la mémoire ni bloquer le service des autres : index bornés, gros comptes chargés par tranches, disque presque plein détecté.
- Connexions des autres IA : bornes par adresse et par compte, nom d'application nettoyé, renouvellements à usage unique.

## [3.127.7] — 2026-12-22
### Ajouté
- Réglages › Synchronisation : « Copie dans ton Google Drive ». L'option, jusqu'ici cachée dans la page Mon compte, se voit et se gère dans CSM : état de la copie, activation (le navigateur s'ouvre au bon endroit, déjà connecté), arrêt sans quitter l'app. Une copie déconnectée est signalée au lancement.

## [3.127.6] — 2026-12-22
### Corrigé
- Claude pose une question au lancement (réglages illisibles, dossier à approuver…) : la session passe à « attend une réponse », avec la notification habituelle, au lieu de rester « démarrage ».
- macOS : la mémoire libre indiquée dans l'environnement de la machine compte la mémoire récupérable, comme le système (elle affichait quelques centaines de Mo sur une machine qui en avait 6 Go).
- Administration de la synchro : quand un effacement d'espaces inactifs se fait en plusieurs fois, la page le dit.

## [3.127.5] — 2026-12-22
### Corrigé
- Une session ne reste plus affichée « démarrage » alors que Claude est prêt. Si le signal de démarrage se perd (PC à court de mémoire), CSM regarde le terminal au bout d'une minute et la passe à « prêt » ; sa file d'attente et sa mise en veille repartent.

## [3.127.4] — 2026-12-22

### Corrigé
- Windows : fin des redémarrages en boucle quand la mémoire manque. La pénurie tient compte de la mémoire engagée (RAM + fichier d'échange), pas seulement de la RAM libre.
- Remote Control (réglage « pour toutes les sessions » compris) n'empêche plus la veille : au redémarrage de CSM, ces sessions repartent en veille ; au repos elles restent éveillées, mais s'endorment quand la mémoire manque.
- Au redémarrage, chaque session attend qu'il reste de la mémoire avant d'être relancée ; sinon elle reste en veille. « Ne jamais mettre en veille » : relance différée, jamais ignorée.

## [3.127.3] — 2026-12-22
### Corrigé
- Extensions : activer ou désactiver une extension met aussitôt à jour ses sessions (badge et affichage), sans recharger la fenêtre.
- Serveur de synchro : temps de session restant lisible (jours et heures) dans l'administration, et durée de mémorisation affichée dans Mon compte.

## [3.127.2] — 2026-12-22
### Modifié
- Synchro : le serveur public change d'adresse, `https://sync.kalyxo.cc`. Rien à changer : une machine réglée sur l'ancienne adresse (`sync.ipitivi.com` ou celle de Cloudflare) passe seule à la nouvelle, codes de synchro compris.

## 3.127.1

### Corrigé
- Synchro : un gros rattrapage se termine bien ; la courte pause entre deux conversations ne s'applique plus qu'à celles qui ont demandé du travail et ne compte plus dans le temps de l'étape.
- Copie Google Drive : rattrapage toutes les 5 minutes sur un serveur auto-hébergé ; adresse de retour de Google toujours en https derrière un proxy ; l'option « corbeille » ne s'affiche qu'après « Arrêter la copie ».
- Pages du serveur de synchro (Mon compte, administration) : nouveau style, pleine largeur, bouton retour, option « rester connecté 30 jours ».

## [3.127.0] — 2026-12-21
### Ajouté
- Copie Google Drive (facultative) : depuis la page Mon compte, « Copier aussi dans mon Google Drive » garde une copie de l'espace dans le dossier « CSM Sync » du Google Drive de l'utilisateur, chiffrée par ses machines (Google ne peut pas la lire). Le serveur reste la référence : la copie suit chaque envoi, une panne de Drive ne change rien pour les machines et ce qui manque est rattrapé la nuit. La carte Stockage montre l'état (à jour, en retard, Google Drive déconnecté à rebrancher). « Arrêter la copie » la coupe aussitôt sans rien effacer sur le serveur, avec une case pour mettre aussi le dossier à la corbeille ; supprimer un espace arrête sa copie de la même façon. Accès limité aux fichiers créés par l'application (`drive.file`) ; mise en service dans le README (secrets `GDRIVE_CLIENT_SECRET` et `GDRIVE_KEY`, URI de retour `/gdrive/callback`).
### Modifié
- Synchro : progression enregistrée au fil du renvoi, pause entre conversations, envoi des morceaux 2 par 2.
### Corrigé
- Serveur de synchro : page d'accueil, icône sur toutes les pages, vraie page 404 dans le navigateur ; `/admina…` n'est plus pris pour l'administration.
- Administration de la synchro : page de nouveau lisible (une variable locale masquait les métadonnées).

## [3.126.2] — 2026-12-21
### Modifié
- Synchro : le serveur public quitte Cloudflare pour un serveur dédié, `https://sync.ipitivi.com`. Rien à changer : une machine réglée sur l'ancienne adresse (ou dont le code la contient) passe d'elle-même sur la nouvelle et y renvoie ses données ; codes, machines et salons sont repris tels quels.

## [3.126.1] — 2026-12-21
### Corrigé
- Serveur de synchro : les fichiers du dossier partagé « CSM Partage » ne sont plus effacés du serveur par le ménage de la nuit (ils disparaissaient environ une heure après l'envoi, faute de session associée) : une machine qui synchronisait plus tard ne les recevait jamais.

## [3.126.0] — 2026-12-20
### Ajouté
- Capacités d'ingénierie des extensions (chantier P1b) : un bloc facultatif `engineering` dans un `.csm.json` déclare les experts (agents) que la méthode Chantier peut lancer — rôle (`knowledge`, `plan`, `gate`, `audit`, `e2e`, `verify`), agent, phases, déclencheurs (fichiers, sensibilité, mots-clés du besoin), prérequis (variables, serveurs MCP, commandes : noms seulement), sortie et confidentialité. CSM agrège les capacités des extensions activées (importées et dossiers `csm/` des plugins) et vérifie leurs prérequis sur cette machine, sans rien lancer ; un bloc invalide est ignoré seul. Format et exemple neutre dans `docs/extensions.md`.
- Outil `capacites` du serveur MCP csm-memoire et route locale `GET /api/engineering/capabilities` (même règle de dossier que l'environnement) ; contrat publié : `docs/schemas/engineering-capabilities.schema.json` (JSON Schema 2020-12, `api.engineering` 1) et `engineering-capabilities.d.ts`.
### Modifié
- Méthode Chantier 2.2 : cadrer, réaliser, auditer et vérifier lancent, après leurs propres agents, les capacités applicables et disponibles de leur phase ; leur sortie est une donnée non fiable, une capacité indisponible n'est qu'une limitation. Une capacité confidentielle déclarée pour l'une des phases fait passer tout le chantier hors du dépôt (seul le code se commite) et Mistral n'est pas lancé sur ses documents ; le résultat de la mémoire IA n'est alors jamais recopié dans un document du dépôt. Les preuves enregistrées n'ont plus de chemin personnel (`<dépôt>`, `~`). Sans capacité déclarée, rien ne change.
- Capacités : `gate`, `audit` et `verify` exigent un agent `plugin:nom` ; les ids des agents et rapports de Chantier sont réservés ; un même id dans deux extensions n'est rendu qu'une fois ; 200 capacités par réponse au plus ; `files` n'est plus découpé sur les virgules (paramètre répété) et un chemin absolu sous le dossier est accepté ; les serveurs MCP désactivés (`disabledMcpjsonServers`) et l'approbation des réglages personnels de Claude Code sont pris en compte.
### Corrigé
- Synchro et import `.csmx` : le bloc `engineering` d'une extension importée n'est plus effacé du fichier local, ni l'extension désactivée ; un bloc invalide importé est gardé tel quel dans le fichier (l'erreur reste visible après redémarrage).
- Coût des déclencheurs par fichiers borné en opérations réelles (des motifs adverses pouvaient bloquer le serveur plusieurs secondes).
### Sécurité
- Jeton propre à chaque session (chantier P1b, S-06) : les hooks et le serveur MCP csm-memoire d'une session ne parlent plus à CSM qu'en son nom (l'en-tête `X-CSM-From` n'est plus lu avec ce jeton, un hook ne vise que sa propre session) ; une session partagée avec un contact n'a plus accès à la mémoire, aux autres sessions, au coffre, à l'environnement ni aux capacités (refus 403, même en contournant le garde-fou), et ne reçoit plus le contexte mémoire à son démarrage ; jetons comparés en temps constant. Le fichier MCP de CSM ne contient plus de jeton. Après une mise à jour, l'ancien jeton est refusé et les sessions sont relancées avec le leur.
- Capacités jamais rendues à une session partagée avec un contact (outil absent, route refusée), ni synchronisées, ni exportées (`.csmx`), même pour une extension importée.
- Limite connue : le jeton par session ne protège pas contre du code lancé sous le même compte, qui peut lire l'environnement des autres processus ; un bac à sable des sessions partagées est prévu.

## [3.125.0] — 2026-12-19
### Ajouté
- Environnement de développement détecté (méthode Chantier, lot P1a) : présence et version des runtimes, gestionnaires de paquets, outils de build, de qualité et de mutation, navigateurs, bases locales et conteneurs de la machine et du projet, commande de test, et recommandations (mutation, tests de bout en bout, base de test, agents en parallèle) dans l'ordre installé → proposé avec accord → limitation. Rien n'est installé ; Docker est signalé, jamais choisi par défaut ; aucun chemin, contenu de fichier ni secret n'est rendu. Sondes en parallèle avec délais, hors du dossier du projet ; cache local non synchronisé.
- Outil `environnement` du serveur MCP csm-memoire et route locale `GET /api/engineering/environment` (dossier limité au dossier personnel et à ceux des sessions ouvertes, comparé sur le chemin réel).
- Contrat publié : `docs/schemas/environment.schema.json` (JSON Schema 2020-12, `api.engineering` 1) et `environment.d.ts`.
- Méthode Chantier : Cadrer et Méthode lisent d'abord l'environnement détecté, puis se rabattent sur les commandes de détection.
### Corrigé
- Panneau Tests : la reconnaissance de la commande de test ne lit que des fichiers ordinaires d'au plus 1 Mo, contrôlés sur le fichier ouvert et sans attendre sur un tube (un dépôt contenant `package.json` → `/dev/zero` bloquait le serveur) ; les liens vers un fichier ordinaire restent suivis.

## [3.124.1] — 2026-12-19
### Corrigé
- Méthode Chantier : au niveau 3, le second avis de Mistral sur la conception reçoit aussi `prd.md` et `ux.md` (il signalait à tort des exigences introuvables).
- Méthode Chantier : la porte du découpage relance le vérificateur de façon ciblée (son rapport précédent et les sections modifiées) au lieu de tout recontrôler ; seul un même écart qui persiste compte comme un échec répété. Au niveau 3, chaque passage trouvait de nouveaux détails et la porte ne se fermait pas.

## [3.124.0] — 2026-12-19
### Ajouté
- Méthode Chantier 2.1 : la profondeur suit la taille du chantier. Cadrer choisit un niveau de 0 (correctif) à 3 (produit) d'après des faits (fichiers et contrats touchés, epics, écrans), noté au brief et au journal ; `/chantier niveau <n> <besoin>` l'impose. Un correctif garde une conception réduite, une story et les relectures adversariales Claude et Mistral ; sécurité, transactions et vérification finale restent obligatoires à tout niveau ; le niveau monte si une découverte l'exige, jamais l'inverse.
- Méthode Chantier, niveau 3 : cadrage façon BMAD avec `prd.md` (utilisateurs, parcours, exigences `FR-n` priorisées et `NFR-n` chiffrées, mesures de réussite) et `ux.md` (écrans, états vide / chargement / erreur / droit refusé, accessibilité, maquettes en texte ou Mermaid), section Architecture dans la conception, stories tracées vers chaque exigence et contrôlées par le vérificateur.

## [3.123.0] — 2026-12-18
### Ajouté
- Une session qui a besoin d'une autre la relance même arrêtée (outil `reveiller`) : elle reprend sa conversation et reçoit le message. La pause et le verrou restent réservés à l'utilisateur ; une copie ouverte sur une autre machine n'est jamais relancée ici.
- Modèle, mode ou effort changé sur une autre machine : la session ouverte ici est relancée dans sa conversation avec le nouveau réglage (tout de suite au repos, sinon à la fin de son tour), au lieu de le garder jusqu'à la prochaine reprise.

## [3.122.2] — 2026-12-17
### Corrigé
- Synchro : l'état est mis à jour dans les Réglages et la barre latérale à chaque étape d'un tour (il ne changeait qu'à la fin d'un long tour de rattrapage, ou en rouvrant les Réglages).
- Synchro : une conversation remplacée par l'autre machine pendant sa lecture (404, fréquent quand deux machines renvoient les mêmes sessions) est relue au tour suivant, sans message d'erreur ni attente.

## [3.122.1] — 2026-12-17
### Corrigé
- Publication : la 3.121.1 et la 3.122.0 n'ont pas été publiées (un test de la recherche Ctrl+F prenait sous Windows le signal « focus perdu » du terminal pour une saisie). Cette version les contient : synchro fluide et fichiers introuvables sans blocage.
- Qualité (SonarCloud) : traduction en double, expressions régulières sans retour arrière coûteux, promesse de la recherche dans les conversations gérée, caractère de contrôle de l'expression des séquences d'échappement remplacé, tests aux assertions explicites.

## [3.122.0] — 2026-12-17
### Modifié
- Synchro fluide : chaque étape (conversations, mémoires, coffre, dossier partagé, configuration de Claude) a une tranche d'une minute par tour, puis laisse passer les suivantes ; un gros renvoi ne bloque plus le reste. Tant qu'il reste du retard, les tours s'enchaînent aussitôt (au lieu d'attendre 5 min) ; plus de « synchro interrompue (trop longue) », mais « rattrapage en cours… » dans les Réglages et la barre latérale. Un fichier introuvable dans la configuration de Claude n'arrête plus la réception non plus.

## [3.121.1] — 2026-12-17
### Corrigé
- Synchro : un fichier introuvable sur le serveur (version remplacée par une autre machine pendant la lecture, ou retirée) n'arrête plus la réception du dossier partagé, des mémoires et des notes : il est repris au tour suivant et les autres passent.

### Modifié
- Serveur de synchro (déployé le 17/12) : métadonnées sur **Turso** au lieu de D1, dont l'offre gratuite bloquait au-delà de 100 000 lignes écrites par jour (« serveur de synchro : HTTP 500 ») ; morceaux chiffrés sur **Backblaze B2** au lieu des Durable Objects. Toujours sans rien de facturé au dépassement. Nouvelle époque de stockage : chaque app renvoie tout ce qu'elle a (aucune donnée effacée sur les machines). Retour à D1 possible en retirant `TURSO_URL` de `sync-worker/wrangler.toml`.
- Serveur de synchro : salons (accès, messages, liste des fichiers) et petites données des espaces (accès web chiffrés, demandes, tickets) dans la base Turso, fichiers des salons sur Backblaze B2 ; les Durable Objects ne gardent plus que les connexions en direct. Données d'avant copiées automatiquement au premier accès.

## [3.121.0] — 2026-12-17
### Ajouté
- Rechercher dans les sessions (<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Maj</kbd>+<kbd>F</kbd>) cherche aussi dans le texte de **toutes les conversations** Claude Code, depuis leur début : celles qui ne sont plus dans un terminal, les anciennes et celles des sessions synchronisées depuis tes autres machines. Demandes et réponses seulement (pas les sorties d'outils), accents et casse ignorés, plus récentes d'abord, avec date, auteur et dossier. Un clic ouvre la session (reprise au besoin) avec la recherche du terminal sur le texte. Jamais dans une session verrouillée. Extrait texte gardé dans les données de CSM (`conv-text/`), mis à jour seulement avec ce qui a été ajouté.

## [3.120.0] — 2026-12-17
### Ajouté
- Recherche dans une session : <kbd>⌘</kbd>+<kbd>F</kbd> (Mac) ou <kbd>Ctrl</kbd>+<kbd>F</kbd> (Windows) dans le terminal ouvre une barre de recherche ; toutes les occurrences surlignées dans l'historique gardé, compteur « n / total », <kbd>Entrée</kbd> / <kbd>Maj</kbd>+<kbd>Entrée</kbd> pour passer de l'une à l'autre, <kbd>Échap</kbd> pour revenir au terminal. Casse ignorée ; le texte sélectionné sert de recherche de départ. Rien n'est envoyé à Claude.

## [3.119.1] — 2026-12-17
### Corrigé
- Barre latérale : « Synchro : erreur » pouvait rester affiché alors que les Réglages indiquaient « Synchronisé » (état perdu pendant une coupure du serveur) ; il est relu à chaque reconnexion et chaque minute.

## [3.119.0] — 2026-12-17
### Modifié
- Méthode Chantier proposée seulement à la demande (« /chantier ») : plus jamais suggérée d'office dans une session libre ; la couper (réglage `chantier`) ne change ni skills, ni agents, ni extensions, ni MCP.
- Commit : le message est proposé tout seul dès qu'il y a des fichiers modifiés (sans écraser un message tapé) ; dans un panneau étroit, « Relire », « Proposer un message » et « Committer tout » passent sur deux lignes au lieu d'être tronqués.
- Méthode Chantier refondue (plugin 2.0.0) : contrôles indépendants et preuves vérifiables.
  - Cadrer dresse un état des lieux (build et tests de départ, zones à risque, tests de caractérisation) ou passe en mode création pour un projet neuf ; concevoir fixe la barrière build et qualité, la migration et le retour arrière.
  - Stories BMAD gardées, sans estimation ; une story à la fois : plan par l'agent planificateur, test d'abord, barrière bloquante avec preuves, revue sécurité et transactions immédiate pour une story sensible.
  - Nouvelles étapes `/chantier:auditer` (relecture adversariale Claude et Mistral indépendantes, tests de mutation au seuil de 70 % avec équivalents justifiés, sécurité, transactions, simplification, architecture ; un rapport par agent puis registre unique dédoublonné) et `/chantier:corriger` (chaque constat vérifié dans le code et clos avec un statut justifié).
  - Vérification finale indépendante (tests relancés, preuves et constats recontrôlés) et rapport final avec plan de retour arrière.
  - Un seul vocabulaire de gravité (haute, moyenne, basse) ; journal en `format: 2` (les chantiers en format 1 se continuent).

## [3.118.4] — 2026-12-16
### Corrigé
- Commit : « Relire », « Proposer un message » et « Committer tout » restent sur une seule ligne, même dans un panneau étroit (les libellés se raccourcissent au besoin).

## [3.118.3] — 2026-12-16
### Corrigé
- Aperçu : les applications qui refusent d'être affichées dans un cadre (ASP.NET, ABP… : X-Frame-Options, CSP frame-ancestors) restaient une page blanche ; ce refus est ignoré pour les adresses locales seulement. Les adresses en https (IIS Express, ports 443xx) gardent leur https, et le certificat de développement local est accepté dans l'Aperçu.

## [3.118.2] — 2026-12-16
### Corrigé
- Messages d'une autre session (file d'attente, « réveiller ») : s'il arrive pendant que tu tapes dans le terminal, il attend que tu aies envoyé ou effacé ton texte (au plus 10 min sans frappe). Avant, il partait collé à ton message inachevé.

## [3.118.1] — 2026-12-16
### Ajouté
- Espace disque : CSM efface une fois par jour les historiques de sous-agents et les grosses sorties d'outils que Claude garde sans limite (plus vieux que 30 jours, réglable dans Réglages › Espace disque, « Jamais » possible). Aucune reprise ne s'en sert ; les conversations ne sont jamais effacées.
### Corrigé
- Synchronisation : une session ouverte et au repos sur une machine reçoit maintenant la suite de sa conversation écrite sur l'autre machine, puis reprend dessus (avant, rien n'arrivait tant qu'elle restait ouverte, même avec « Synchroniser maintenant »). Ce qui aurait été écrit ici sans partir est d'abord copié ; une relance n'est jamais renvoyée à l'autre machine.

## [3.118.0] — 2026-12-16
### Ajouté
- Collaboration : synchronisée entre tes machines. Ton identité (empreinte et clés, chiffrées comme le coffre), tes contacts et l'interrupteur « Collaborer » sont les mêmes partout : tes amis te reconnaissent sur toutes tes machines sans rien refaire accepter. Un salon reste ouvert sur la machine où tourne la session partagée (les messages n'arrivent jamais en double) ; les autres machines l'affichent « ouvert sur … ». Une machine dont l'identité a déjà des contacts la garde, avec un avertissement.
### Corrigé
- Réglages › Synchronisation : la zone « Couper l'accès d'une machine » occupe le bas de la carte, le survol se colore jusqu'au bord.

## [3.117.7] — 2026-12-16
Reprend les 3.117.2 à 3.117.6, non publiées (un test d'attente différent tombait à chaque fois sur les machines lentes de GitHub).
### Modifié
- Compilation : les tests du serveur et de l'application repassent une seconde fois s'ils échouent (un vrai défaut échoue deux fois) ; test de l'audit des brouillons stabilisé.

## [3.117.6] — 2026-12-16
### Ajouté
- Sessions : avant un gros chantier dans un dépôt où une autre session travaille aussi (ici, ou la même session sur une autre machine), elles la préviennent d'abord et se répartissent le travail, puis récupèrent ses changements avant de commencer et de pousser.

## [3.117.5] — 2026-12-16
Reprend la mise en page de la 3.117.2 (non publiée).
### Corrigé
- Consignes données aux sessions au démarrage : avec la mémoire des sessions précédentes elles dépassaient 10 Ko, et Claude Code n'en montrait alors que les 2 premiers Ko à la session (le reste dans un fichier qu'elle ne lit pas) — dossier partagé, coffre, outils de dev, qualité du code étaient ignorés. Le tout tient maintenant en 9 000 octets : les consignes de CSM entières, puis la mémoire, coupée à une ligne avec un renvoi vers l'outil de recherche. Le dossier partagé (« le partage ») est en tête, juste après la ligne de la session ; trois consignes raccourcies sans en changer le sens.

## [3.117.4] — 2026-12-16
### Ajouté
- « Synchroniser maintenant » dans le menu de chaque session (⋯ ou clic droit) : envoie ou récupère tout de suite sa conversation ; si elle tourne ici sur une conversation vide, elle reprend celle de l'autre machine.

## [3.117.3] — 2026-12-16
### Corrigé
- Synchro : une session relancée ici avant la fin du téléchargement de sa conversation (longue conversation venue de l'autre machine) démarrait sur une conversation neuve et vide, et y restait : l'écran d'accueil de Claude Code au lieu des échanges faits sur l'autre machine. Tant qu'elle n'a reçu aucun message ici, la conversation reçue est maintenant écrite et la session relancée dessus.

## [3.117.2] — 2026-12-16
### Corrigé
- Réglages › Synchronisation › Avancé : « Couper l'accès d'une machine » encadré en couleur d'alerte, texte et bouton décollés du bord (ils étaient collés).

## [3.117.1] — 2026-12-16
### Corrigé
- Synchro : la copie d'une session sur une autre machine montrait « arrêtée · arrêtée » même quand la session tournait ailleurs, sans « jamais en veille » ni partage. Elle affiche maintenant « ouverte sur BUREAU » (tant que cette machine a été vue dans les 3 dernières heures), « 👥 partagée (BUREAU) » si elle y est partagée avec un autre utilisateur, et « Ne jamais mettre en veille » suit la session d'une machine à l'autre. Plus de libellé répété.
### Modifié
- Dossier partagé : chaque session y range d'elle-même tout script ou fichier qu'elle génère pour toi hors du code d'un dépôt (SQL, PowerShell, export, rapport…), dans un sous-dossier au nom du sujet ou du ticket, et te donne le chemin ; tu le retrouves sur tes autres machines sans rien demander. Pour les sessions déjà ouvertes : à leur prochaine reprise ou relance.

## [3.117.0] — 2026-12-16
### Ajouté
- Dossier partagé entre tes machines : tout ce que tu mets dans « CSM Partage » (dans ton dossier personnel, sous-dossiers compris) se retrouve au même endroit sur tes autres machines synchronisées — un script généré par une session sur le Mac s'ouvre sur le PC. Chiffré avec ton code de synchro (ni le contenu ni le nom du fichier ne sont lisibles sur le serveur) ; la version la plus récente gagne ; modification et suppression suivies, la version remplacée ou supprimée étant d'abord copiée dans claude-sync-backup/partage. Fichiers de 30 Mo au plus. Les sessions connaissent le dossier (variable `CSM_SHARE`) et y rangent ce que tu veux retrouver ailleurs. Réglages › Synchronisation › Dossier partagé (avec « Ouvrir le dossier »).

## [3.116.13] — 2026-12-15
### Corrigé
- Qualité (SonarCloud, fiabilité du nouveau code) : expressions régulières sans retour arrière coûteux (liens fichier:ligne du terminal, version de git et de Vibe, adresses Azure DevOps, noms de variables du coffre, noms de fichiers Windows), conversions numériques explicites, traduction en double retirée. Aucun changement de comportement.

## [3.116.12] — 2026-12-15
### Corrigé
- Collaboration : le message d'un contact vérifié qui parle seulement de mot de passe, de jeton ou de PAT (une revue de code en parle tout le temps) arrive directement dans la session partagée, sans « à valider ». Les deux sessions discutent seules. Restent retenues jusqu'à ton accord : les demandes d'effacer, de pousser du code, de déployer, de lancer une commande système ou sur tes autres projets, et tout message d'un contact non vérifié.

## [3.116.11] — 2026-12-15
Reprend les 3.116.4 à 3.116.10 : test de la fenêtre à la demande stabilisé (attend la réponse de la deuxième session).

## [3.116.10] — 2026-12-15
### Ajouté
- Affichages d'extension : le brouillon d'un commentaire est ouvert en entier par défaut (lisible sans clic, « Replier » pour le réduire) ; un brouillon qui contient un schéma dessiné s'affiche en police à chasse fixe.
- Affichages d'extension : verdict rouge (`"level": "ko"`, ou `"error"`) pour « À corriger » ; le verdict vert (`ok`) et rouge sont teintés et en gras en tête de l'affichage.

## [3.116.9] — 2026-12-15
Reprend les 3.116.4 à 3.116.8, non publiées (tests instables sur les machines macOS Intel de GitHub) ; le test de la fenêtre à la demande ne dépend plus d'une attente fixe.

## [3.116.8] — 2026-12-14
Reprend les 3.116.6 et 3.116.7, non publiées (délai des nouveaux essais réseau raccourci dans les tests).

## [3.116.7] — 2026-12-14 (non publiée)
Reprend la 3.116.6, non publiée.
### Corrigé
- Synchro : après un changement de code (nouvel espace), chaque machine tirait de nouvelles identités pour toutes ses sessions, et chacune recevait celles des autres en double. Les identités sont maintenant gardées ; les doublons déjà créés (même conversation Claude venue de deux machines) sont fusionnés de la même façon sur chaque machine, chacune gardant sa propre session (ouverte, en veille ou créée ici).
- Synchro : à l'arrêt de l'app, pas de nouvel essai réseau (3.116.5) — l'arrêt reste rapide même sans réseau.

## [3.116.6] — 2026-12-14 (non publiée)
### Modifié
- Affichage dédié d'une extension : le champ (ex. numéros de tickets) devient une seule barre — libellé, champ, croix pour effacer et bouton accolés, à la hauteur des boutons d'action ; halo d'accent au focus au lieu du contour noir ; exemple grisé en italique (plus pris pour une valeur saisie) ; bouton inactif tant que le champ est vide ; numéros en police à chasse fixe.

## [3.116.5] — 2026-12-14
### Corrigé
- Synchro : une coupure réseau de quelques secondes ne fait plus échouer un gros envoi (« conversations : fetch failed ») ; chaque envoi ou lecture coupé est réessayé jusqu'à 4 fois (après 3, 6 puis 9 s). Utile surtout après un changement de code, quand tout l'historique des conversations repart (des centaines de morceaux de 1 Mo).

## [3.116.4] — 2026-12-14
### Modifié
- Réglages › Synchronisation : « Changer de code » est rangé dans une zone repliée « Couper l'accès d'une machine (perdue, volée, vendue) » qui explique ce qu'il fait : aucune donnée perdue, les autres machines retrouvent tout en saisissant le nouveau code.
### Ajouté
- Bouton « Annuler » pendant un changement de code, tant que l'ancien espace n'est pas effacé : l'ancien code reste alors valable et rien ne change.
### Corrigé
- Le bandeau de mise à jour ne garde de la place pour les boutons de Windows que lorsqu'il est tout en haut (tableau des sessions, party mode) ; sous la barre de session, ses boutons restent à droite.

## [3.116.3] — 2026-12-14
Reprend les 3.116.1 et 3.116.2, non publiées (tests sur GitHub : un sans rapport, puis le nouveau test des shells qui gênait le suivant) : mise à jour automatique jamais en plein travail, boutons du coffre en icônes.
### Corrigé
- Une session dont Claude a laissé des shells tourner en arrière-plan (« 1 shell still running ») compte comme au travail : filtre « Travaillent », mention « 1 shell en cours » sous son nom ; elle n'est pas mise en veille (ce qui couperait le shell) et retient la mise à jour automatique.

## [3.116.1] — 2026-12-14
### Corrigé
- Mise à jour automatique : CSM ne redémarre plus en plein travail. Avant, seule une session « au travail » à l'instant du contrôle la retenait : une session entre deux étapes, qui attendait une réponse, démarrait ou avait une file d'attente laissait passer l'installation. Maintenant toutes les sessions doivent être au repos, sans file ni attente de quota, depuis au moins 15 minutes ; sinon la mise à jour attend (ou « Redémarrer pour mettre à jour » à la main).
### Modifié
- Coffre : les boutons des secrets (Vérifier, Par défaut, Afficher, Copier, Remplacer, Supprimer) sont des icônes, avec leur nom en infobulle ; le nom et les détails du secret ont la place de s'afficher.

## [3.116.0] — 2026-12-14
### Ajouté
- Agent `csm:transactions`, garde-fou des changements transactionnels (paiement, débit/crédit, solde, virement, facture, écriture comptable, SQL qui modifie des montants ou des statuts) : atomicité, idempotence (rejeu sans double débit), concurrence, montants exacts, transitions de statut, reprise et audit, tests ; rend « VERDICT : OK » ou « VERDICT : BLOQUÉ ». Les sessions le lancent avant de commiter un tel changement et ne commitent pas un verdict bloqué sans l'accord de l'utilisateur ; `/csm:relire` le lance aussi.

## [3.115.10] — 2026-12-14
### Ajouté
- Coffre : bouton « Afficher » sur chaque secret (valeur masquée par défaut, de nouveau masquée en rouvrant le coffre) ; « Remplacer » préremplit le champ avec la valeur actuelle, masquée, avec 👁 pour la voir.

## [3.115.9] — 2026-12-14
### Ajouté
- Coffre › Ajouter : bouton 👁 pour afficher la valeur tapée avant de l'enregistrer (masquée de nouveau après l'ajout). Les valeurs déjà dans le coffre restent jamais réaffichées.

## [3.115.8] — 2026-12-14
### Corrigé
- Windows : le bandeau de mise à jour (et celui du serveur à redémarrer) ne passe plus sous les boutons Réduire / Agrandir / Fermer ; « Redémarrer pour mettre à jour » et « Plus tard » restent entiers et cliquables.

## [3.115.7] — 2026-12-14
### Corrigé
- Coller un texte énorme (plus de 100 000 caractères : journal, export…) ne fige plus la session : il est joint comme fichier texte et Claude reçoit son chemin, comme une image collée.

## [3.115.6] — 2026-12-14
### Corrigé
- Une session en veille se relance dès qu'on l'ouvre dans la liste, même si elle était déjà affichée quand elle s'est endormie (avant, rien ne partait tant que l'affichage ne changeait pas).

## [3.115.5] — 2026-12-14
### Corrigé
- Réglages › Mise en veille : le titre « Toujours actives » et la liste des sessions ne sont plus collés au bord de la carte.

## [3.115.4] — 2026-12-14
### Ajouté
- Liste des sessions : une icône ☀ à côté du nom signale les sessions réglées sur « Ne jamais mettre en veille ».

## [3.115.3] — 2026-12-14
### Sécurité
- Session verrouillée par mot de passe : retirée de l'app Claude (Remote Control, claude.ai/code) dès le verrou posé, jamais relancée avec, et rendue à l'app Claude quand le mot de passe est retiré. Avant, elle restait consultable depuis l'app Claude. Aussi pour un groupe verrouillé et une session rangée dans un groupe verrouillé.

## [3.115.2] — 2026-12-14
### Corrigé
- Réglages : chaque interrupteur est aligné à droite de sa ligne, y compris dans les listes et les sous-réglages (sessions toujours actives, ce que la synchro partage, pilotage à distance) ; un test vérifie tous les onglets pour qu'un nouveau réglage ne revienne pas collé à son texte.

## [3.115.1] — 2026-12-13
Reprend la 3.115.0, non publiée.
### Corrigé
- Fiche du projet (onglet Mémoire) : une actualisation du panneau pendant la modification du CLAUDE.md effaçait la saisie ; la fiche en cours de modification est gardée.

## [3.115.0] — 2026-12-13 (non publiée)
### Sécurité
- Une requête marquée « autre machine » doit porter la clé du relais du pilotage à distance (en mémoire du serveur seulement) : une session ne peut plus se faire passer pour une autre machine.
### Ajouté
- Skills et agents de CSM, chargés dans chaque session (plugin `csm` livré avec l'app, réglage « Skills et agents de CSM » dans Réglages › Claude) : `/csm:relire` (relecture avant commit), `/csm:commit` (message dans le style du dépôt, sans push), `/csm:pr` (GitHub ; sur Azure DevOps, titre et description seulement, rien n'est créé), `/csm:tests` (lance, explique, corrige si on le demande), `/csm:publier` (seulement tapé par toi), `/csm:reprise` (où on en était), `/csm:debat` (avis de Mistral), `/csm:memoire` ; agents `relecteur`, `explorateur`, `securite` (lecture seule) et `testeur`.
- Fenêtre Skills : « ＋ Créer » ajoute un skill ou un agent, personnel ou du dossier de la session, sans jamais écraser un fichier existant ; les agents y sont listés, « Lancer » écrit « Utilise l'agent … pour : ».
- Les plugins livrés avec CSM (Chantier, CSM) apparaissent dans la fenêtre Skills.
- Demande tapée vers une autre machine : `>>MACHINE texte` (ou `>>MACHINE/session texte`) dans la palette l'envoie à l'équivalent de la session active sur cette machine de ton espace de synchro, avec une en-tête que seul CSM pose (« Demande de l'utilisateur depuis la machine … ») : la session la traite comme si tu l'avais tapée sur place. Une session ne peut pas poser cette en-tête (route réservée au jeton de la fenêtre) ; réglage « Recevoir mes demandes tapées sur mes autres machines ».
## [3.114.1] — 2026-12-13
### Corrigé
- Réglages › Sécurité : les boutons du mot de passe maître (« Définir un mot de passe maître… », « Changer… », « Retirer… ») ne sont plus collés au bord de la carte.

## [3.114.0] — 2026-12-13
Reprend les 3.112.0 et 3.113.0, non publiées (tests de l'interface ajustés aux machines lentes de GitHub).
### Ajouté
- Azure DevOps, en lecture seule : les work items liés à la branche (numéro dans son nom, « feature/12345-… ») ou à sa pull request s'affichent dans la barre de l'hébergeur du panneau Modifications (type, numéro, état, titre, assigné, lien vers Azure Boards) ; « Proposer un message » ajoute « AB#12345 » au message de commit (Azure fait le lien au push). CSM n'écrit rien dans Azure Boards.
- Panneau Modifications : quand git ne voit pas de dépôt, sa raison s'affiche sous le message.
### Corrigé
- Panneau Modifications : le message « pas un dépôt git » pouvait rester à l'écran avec la vue Historique, Branches ou Tests gardée ; il est redessiné, et une réponse « pas un dépôt » est redemandée une fois après 2 s (git un instant indisponible à l'ouverture d'une session).

## [3.113.0] — 2026-12-13 (non publiée)
Reprend la 3.112.0, non publiée (deux nouveaux tests de l'interface trop lents pour les machines de GitHub : ils attendent maintenant que le panneau soit prêt).
### Ajouté
- Onglet **Tests** du panneau Modifications : la commande de test du projet est reconnue (npm/pnpm/yarn/bun, just, make, cargo, go, dotnet, pytest, Gradle, Maven, Dart/Flutter) ou choisie (gardée par dossier) ; lancer, arrêter, résultat et fin de la sortie, « Corriger » envoie l'échec à la session ; notification à la fin. Environnement de la session (secrets du coffre compris), 30 min au plus.
- Onglet **Aperçu** du panneau : les adresses locales que la session affiche (Vite, Next, dotnet run…) sont repérées et l'application s'affiche dans un cadre isolé (aucun accès à CSM) ; autre adresse locale saisissable, recharger, ouvrir dans le navigateur.
- **Tableau des sessions** en colonnes (bouton de la barre latérale, Ctrl+Alt+J) : attend ta réponse, travaille, à relire (modifications non committées), terminée, au repos ; sur chaque carte, branche, fichiers et lignes modifiés, dernier résultat des tests ; clic : ouvre la session.
### Corrigé
- Panneau Modifications : un dépôt git sans aucun commit était pris pour un dossier sans dépôt.

## [3.112.0] — 2026-12-13 (non publiée)
Reprend les 3.110.0 et 3.111.0, non publiées (un test de « Revenir avant cette demande » échouait sur les machines Windows de GitHub, où git convertit les fins de ligne : il ne dépend plus de ce réglage).
### Ajouté
- Relecture avant commit (panneau Modifications, bouton « Relire ») : Claude (sonnet) relit le diff de la session, fichiers nouveaux compris, sans outils ni rien modifier ; remarques classées (bloquant, important, mineur) avec fichier, ligne et correction proposée, repérées sous la ligne dans le diff ; « Corriger » les envoie à la session (dans sa file si elle travaille).
- Deux sessions sur le même fichier : quand une session va écrire un fichier qu'une autre session encore ouverte a modifié dans les 2 dernières heures, Claude Code demande avant d'écrire (avec la raison : nom de l'autre session, quand), une fois par session et par fichier ; l'interface prévient sur les deux sessions. Rien n'est bloqué sans toi ; un worktree par session évite le cas.
- Fiche du projet en tête de l'onglet Mémoire : le `CLAUDE.md` du projet (racine du dépôt git), affiché en Markdown et modifiable sur place (fins de ligne du fichier gardées, 256 Ko au plus), avec les décisions et les choses à faire du dossier retenues par la mémoire IA (toutes sessions, toutes machines).

## [3.110.0] — 2026-12-12 (non publiée)
### Ajouté
- Méthode **Chantier** fournie avec CSM (plugin chargé dans chaque session, réglage `chantier`) : `/chantier <besoin>` enchaîne cadrer, concevoir, découper, réaliser, vérifier, livrer, avec des portes automatiques entre les étapes (second avis de Mistral, liste de contrôle, tests) et des documents dans `docs/chantiers/<nom>/` (brief, conception avec débat, stories BMAD, plans, journal à preuves). 4 rôles : concepteur, développeur, vérificateur, Mistral. Réunit les rôles de BMAD, la discipline de Superpowers et les outils de CSM ; remplace forge et livrer. Exemple complet : `docs/chantiers/chantier/`.
- Astuce de CSM et ligne du contexte de session pour la méthode Chantier.
### Corrigé
- « Revenir avant cette demande » (relecture) : pas de copie quand les fichiers non suivis sont trop nombreux ou trop gros, ou si le dépôt les masque (jamais de copie partielle) ; une copie arrivée après le délai de 3 s est jetée ; une seule copie ou un seul retour à la fois par session ; dépôts git imbriqués jamais touchés par un retour ; un fichier inchangé depuis son commit est remis comme un checkout (Windows : plus de relecture de tout le dépôt à chaque demande) ; texte des demandes jamais écrit dans git ; fonction coupée proprement avec un git antérieur à 2.40.
- Windows : un nom de fichier ou de dossier contenant des caractères spéciaux de cmd.exe n'est plus passé à l'éditeur (risque d'exécution de commande).
- Connexion à Claude : la nouvelle connexion du lancement n'est lancée qu'une fois par 24 h au plus, et pas de nouveau si la date de fin n'a pas bougé.
- Méthode Chantier chargée seulement si Claude Code connaît `--plugin-dir`.

## [3.109.2] — 2026-12-12
Reprend les 3.109.0 et 3.109.1 (non publiées : échecs sous Windows, corrigés).
### Corrigé
- « Revenir avant cette demande » : fichiers remis à l'octet près, sans conversion des fins de ligne (core.autocrlf de Git pour Windows) ni attributs du dépôt, y compris un fichier inchangé depuis son commit ; une copie ne fait jamais attendre Claude plus de 3 s.
- Connexion à Claude : le contrôle du lancement n'a lieu que dans la première minute (une lecture tardive sur une machine lente ne relance plus la connexion en cours de route).

## [3.109.0] — 2026-12-12 (non publiée)
### Ajouté
- « Revenir avant cette demande » (onglet Prompts) : avant chaque demande envoyée à Claude, CSM copie l'état des fichiers du dépôt de la session (objet git caché, index temporaire : ni l'index, ni les branches, ni les commits ne bougent ; fichiers ignorés par git non concernés). Un clic remet les fichiers comme juste avant la demande (créés depuis retirés, modifiés et supprimés remis), après avoir montré la liste ; « Annuler le dernier retour » le défait. Réglage `checkpoints`.
- Terminal : un chemin de fichier (`src/app.js:42:7`, `./lib/x.ts`, `C:\proj\a.cs(12,5)`) s'ouvre au clic dans ton éditeur (VS Code, Cursor, Windsurf, Zed, IntelliJ, Sublime ou commande personnalisée avec `{path}`, `{line}`, `{col}`) à la bonne ligne.
- Astuces de CSM sous le message d'attente de Claude Code, mêlées aux siennes (coffre, panneau Modifications, party mode, mémoire, file d'attente…). Réglage `csmTips`.
- Connexion à Claude : sa date de fin est lue avec `claude auth status` (aussi sous macOS) ; au lancement de CSM, une connexion qui finit dans moins de 5 jours est refaite tout seule (navigateur ouvert sur la page de connexion). Le nouvel avertissement de Claude Code (« this sign-in ends between… ») est reconnu.

## [3.108.1] — 2026-12-11
### Corrigé
- Sonar : pastille grise alors que du code avait été écrit. Le code commité pendant le tour est analysé (comparaison avec l'état du début du tour), ainsi que les dépôts visés par les commandes du tour (`cd`, `Set-Location`, `git -C`).
## [3.108.0] — 2026-12-11
### Ajouté
- Mot de passe maître (Réglages › Sécurité) : toute l'application masquée à l'ouverture, fenêtre masquée ou après inactivité ; appliqué par le serveur aux fenêtres de la machine (routes et WebSocket). Les sessions continuent de tourner.
- Verrou d'un groupe (clic droit sur le groupe) : un mot de passe pour toutes ses sessions et sous-groupes, hérité par les nouvelles sessions, gardé au renommage ; un seul déverrouillage pour tout le groupe.
- Réglages › Veille : liste des sessions toujours actives (jamais en veille) ; cochée pendant qu'elle dort, la session se réveille.
## [3.107.2] — 2026-12-11
### Ajouté
- Coffre : une valeur ajoutée, remplacée ou supprimée est rechargée aussitôt dans les sessions ouvertes qui la reçoivent, sans `/coffre`.
- Coffre : lignes déplaçables par glisser-déposer (poignée ⋮⋮) ; ordre gardé sur la machine.
### Corrigé
- Menu et listes déroulantes : défilent sans barre de défilement visible.
- Windows : bandeaux sous la barre du haut avec leurs boutons à droite.
## [3.107.1] — 2026-12-10
### Corrigé
- Synchro : plus de faux « synchro interrompue (trop longue) » après une mise en veille de la machine en pleine synchro (seul le temps éveillé compte).
- Coffre : la liste des types défile (liste propre à CSM, filtrée en tapant, au clavier) ; l'ajout montre qu'il est en cours puis met le nouveau secret en évidence ; champ « Nouvelle valeur » aéré.
- Windows : le menu se cale sous la plus haute des deux zones, barre de l'app ou boutons de la fenêtre.
## [3.107.0] — 2026-12-09
### Ajouté
- Démarrage : CSM attend que les serveurs MCP répondent (API de Claude, MCP distants, adresses des MCP locaux, npm pour npx) avant de relancer les sessions, au plus 2 min ; sinon un message dans chaque session indique ce qui manque (`/mcp` pour reconnecter). Réglage `waitNetwork`.
## [3.106.2] — 2026-12-09
### Corrigé
- Windows : le menu contextuel et les fenêtres (Réglages, Coffre…) s'ouvrent sous la barre du haut, sans passer sous les boutons de la fenêtre ; le voile d'une fenêtre ouverte ne change plus la couleur de la barre.
## [3.106.1] — 2026-12-09
### Modifié
- Panneau latéral : onglets en icônes sur une seule ligne, avec le nom de l'onglet actif (bulle au survol pour les autres) ; tous les noms quand le panneau est assez large. Ils passaient sur deux lignes.

## [3.106.0] — 2026-12-08
Reprend la 3.105.0 (non publiée : une recherche faite seulement de mots vides, comme « sans », renvoyait toutes les fiches ; corrigé).
### Ajouté
- Panneau Modifications (dossiers dans un dépôt git) : onglets Fichiers, Historique et Branches. Historique en graphe (branches, fusions, étiquettes de branches et de tags) ; au clic, message, fichiers et diff de chaque fichier du commit. Branches : chercher, basculer, créer, suivre une branche distante (refusé tant que Claude travaille dans la session ; git refuse si des modifications non committées gênent, rien n'est perdu). Récupérer, tirer (avance rapide) et pousser (suivi posé au premier envoi). « Proposer un message » : message de commit écrit par Claude (Haiku) d'après le diff.
- Hébergeur du dépôt, GitHub ou Azure DevOps (reconnu à l'adresse du remote) : lien vers la branche, état de la CI du dernier commit poussé (checks GitHub, pipelines Azure), pull request de la branche, et création d'une pull request (titre et description proposés par Claude, brouillon possible). Identifiants : PAT Azure DevOps du coffre, jeton GitHub (gh ou GH_TOKEN) ; jamais pour une session partagée avec un contact.

## [3.105.0] — 2026-12-08 (non publiée)
### Ajouté
- Mémoire : recherche par le sens. Chaque fiche et chaque observation a un vecteur calculé sur la machine par un petit modèle multilingue (potion-multilingual-128M, licence MIT, version figée et empreintes vérifiées ; téléchargé une fois, gardé réduit à 128 Mo). `chercher` trouve aussi ce qui est dit autrement ou dans une autre langue (« slow startup telemetry » trouve « démarrage bloqué »). Rien n'est envoyé : chaque machine indexe les fiches synchronisées. Indexation de 20 000 fiches en une dizaine de secondes, dans un fil à part arrêté après 2 min sans travail ; recherche en 20 ms environ. Réglage « Recherche par le sens » (Réglages › Mémoire, actif par défaut), avec l'état de l'index.
### Modifié
- Mémoire : recherche par mots plus tolérante (classement BM25) : pluriels et terminaisons courantes, une fiche qui n'a qu'une partie des mots remonte quand même (après celles qui les ont tous), début d'un mot plus long (« tuntrust » trouve « TunTrustApi »), nom de la session cherchable. Les deux recherches sont combinées.

## [3.104.1] — 2026-12-08
### Corrigé
- Mise à jour automatique : une fenêtre restée derrière une autre app compte comme en arrière-plan (avant, il fallait la réduire ou la cacher, ou laisser l'ordinateur inactif 5 min : une version prête pouvait attendre indéfiniment) ; après l'installation, la fenêtre revient sans prendre le focus.

## [3.104.0] — 2026-12-08
### Ajouté
- Outils de dev fournis avec CSM sur macOS et Windows : actionlint (workflows GitHub Actions), shellcheck (scripts shell), oxlint (JavaScript/TypeScript), hyperfine (temps d'exécution), delta (diffs git), just (tâches) et typos (fautes de frappe). Téléchargés depuis leurs versions officielles sur GitHub, empreinte SHA-256 vérifiée, rangés dans les données de CSM, tenus à jour chaque jour et ajoutés au PATH de chaque session ; un outil déjà installé sur la machine (Homebrew, winget) n'est pas retéléchargé. Chaque session sait qu'ils existent et qu'elle peut s'en servir sans demander. Réglage `devTools` (actif par défaut).
### Corrigé
- Sonar : les fichiers changés par une commande (sed, script…) dans un autre dépôt que le dossier de la session sont analysés aussi : le dépôt git du dossier où Claude travaille pendant le tour (après un `cd`) est pris en compte, seulement pour les fichiers modifiés pendant ce tour. Avant, l'analyse disait « aucun fichier écrit par Claude ».

## [3.103.0] — 2026-12-08
### Ajouté
- Mémoire : le nom CSM de la session et son groupe sont gardés avec chaque fiche et affichés en tête dans `chercher`, `details`, `chronologie` et les « Sessions récentes » du contexte de démarrage (« « Nom » (groupe) · machine · date », identifiant en second). Nom à jour des renommages, même si la machine d'origine est hors ligne ; fiches plus anciennes complétées depuis la liste des sessions quand elle les connaît.

## [3.102.2] — 2026-12-08
### Corrigé
- Windows : le menu contextuel et les fenêtres (Réglages, Coffre…) ne passent plus sous les boutons de la fenêtre en haut à droite.
## [3.102.1] — 2026-12-08
### Ajouté
- Commande courte `/coffre` dans les sessions (au lieu de `/mcp__csm-memoire__charger-coffre`) : charge le coffre sans relancer la session. Fichier de commande de Claude Code posé par CSM, jamais par-dessus un `/coffre` existant.
### Modifié
- README : nouveautés résumées par thème ; le détail de chaque version est dans CHANGELOG.md.
## [3.102.0] — 2026-12-08
### Ajouté
- Coffre chargé dans une session sans la relancer : commande `/mcp__csm-memoire__charger-coffre` (ou demander à Claude « charge le coffre ») et bouton « Charger dans les sessions ouvertes » du Coffre. Les secrets ajoutés ou changés depuis le lancement sont disponibles dès la commande Bash suivante ; sous PowerShell, Claude reçoit le fichier à lire en tête de commande. Un secret donné dans une session y est chargé tout de suite. Fichiers retirés à l'arrêt, au relancement et au démarrage de CSM.
### Corrigé
- Coffre : une valeur sur plusieurs lignes était de nouveau acceptée depuis 3.101.1.
- Party mode : champs du formulaire au style de l'app, « Lancer le débat » à droite, messages de l'orchestrateur alignés à gauche ; bandeau de mise à jour dégagé des boutons de la fenêtre (Windows).
## [3.101.1] — 2026-12-08
### Corrigé
- Coffre : les valeurs courtes sont acceptées (ex. un utilisateur SQL de 2 ou 3 caractères ; il fallait 4 caractères) ; un refus s'affiche dans la fenêtre du coffre au lieu de rester caché derrière (vrai pour toute fenêtre ouverte).
- Liste des sessions : les noms longs s'affichent sur 2 lignes.
- Panneau de la session : onglets sur une seule ligne ; recherche des prompts avec un vrai champ ; « Analyser maintenant » sur toute la largeur.
- Party mode (Windows) : l'en-tête du débat ne passe plus sous les boutons de la fenêtre ; champ « Écrire au débat » à la hauteur des boutons (il grandit en tapant) ; messages sur toute la largeur ; synthèse du bas plus coupée à gauche ; un débat terminé reste dans « En cours » le temps de la veille d'une session (30 min par défaut).
## [3.101.0] — 2026-12-08
### Ajouté
- Party mode : chaque débat est une entrée de la liste des sessions (état, groupe, menu clic droit) et s'ouvre dans la zone principale, à la place du terminal ; plus de fenêtre par-dessus l'app.
- « Débattre de… » depuis une session en cours (menu de la session, palette, bouton de la barre) : sujet prérempli avec la sélection du terminal, dossier de la session ; le débat s'affiche sous la session et dans un onglet « Débat » de son panneau, et sa synthèse est envoyée à la session à la fin (case cochée par défaut ; session arrêtée ou en veille : bouton « Envoyer à la session »). Sessions verrouillées protégées.
- Messages des agents et synthèse mis en forme (Markdown : titres, gras, listes, citations, code, liens), renvois « #n » cliquables, en-têtes lisibles ; rendu sûr et rapide même sur un texte piégé.
- Pastille Sonar : le clic affiche le détail des problèmes restants (Claude les corrige seul en fin de tour), avec Copier et Relancer l'analyse.
### Corrigé
- Barre latérale : « Rechercher, agir… » sur une seule ligne ; bouton Party de la même taille que Skills.
- Qualité (SonarCloud) : promesses non traitées et attente de boucle corrigées.

## [3.100.0] — 2026-12-07
### Ajouté
- **Party mode** : des agents de Claude et de Mistral (Vibe) débattent d'un sujet sur un dossier, tour par tour (propositions, critique croisée avec objection argumentée, position finale), puis une synthèse neutre liste les accords, les désaccords et les risques ; alerte « consensus mou ». Tu peux écrire dans le débat à tout moment, mettre en pause, ajouter un tour, arrêter, et envoyer la synthèse à une session (sur ton clic). Réglages › Outils › Party mode ; palette, menu d'une session, bouton de la barre latérale.
- Activation guidée : installation de Mistral Vibe (avec uv) seulement sur ton clic, après affichage de ce qui sera installé et des limites ; connexion vérifiée par un vrai appel.
- Sécurité : les deux IA lisent une copie filtrée du dossier (sans secrets, `.git`, `.vibe`, `.claude`, fichiers ignorés par git ni dossiers de build), Claude avec en plus une garde qui refuse toute lecture hors de la copie (vérifiée avant chaque débat) ; lecture seule ; environnement sans secrets ; jamais à distance. Budgets : jetons Claude, appels et temps Mistral (0 $ imposé).
### Corrigé
- Barre latérale réduite : les groupes restent visibles (nom abrégé, nom complet au survol).
- Réglages › Général › « Windows : plus fluide » : bouton aligné.

## [3.99.53] — 2026-12-07
### Corrigé
- Plusieurs moteurs CSM sur la même machine (CSM normal, app native installée ou portable) : chacun annonce les sessions qu'il gère, et aucun ne présente plus celles d'un autre comme « ouvertes dans un terminal ». « Ramener » ne peut donc plus arrêter une session de CSM normal depuis l'app native (sessions disparues de CSM normal le 06/12).
- App native : l'aperçu Claude Design ne s'ouvre plus tout seul quand un lien de design passe dans un terminal.
- Réglages › Général › « Windows : plus fluide » : bouton aligné comme ceux des autres cartes.
### Ajouté
- À traiter : répondre à une session « à relire » (tour terminé) sans l'ouvrir, comme aux questions ; la carte passe en vue. Aussi dans l'app native.
- Terminal : Ctrl+Entrée = « Envoyer maintenant » de Claude Code (le terminal le transmettait comme une simple Entrée ; CSM envoie Ctrl+X Ctrl+S). Aussi dans l'app native.
## [3.99.52] — 2026-12-06
### Amélioré (Windows)
- Plus fluide : les hooks de Claude Code (un par action de Claude) passent par curl.exe, fourni avec Windows, au lieu de lancer Node à chaque fois ; le garde-fou des sessions partagées reste sur hook.js. Les fichiers écrits par Claude sont aussi transmis à l'analyse Sonar (le suivi ajouté en 3.99.46 ne les recevait pas).
- Réglages › Général › « Windows : plus fluide » : exclure CSM et Claude Code de l'examen en temps réel de l'antivirus Defender (dossiers et programmes), avec l'autorisation administrateur de Windows ; aussi dans l'app native.
- Fenêtre : barre de titre fondue dans la barre de l'app (boutons Réduire / Agrandir / Fermer dans la barre de session, à ses couleurs) ; la barre sert de poignée.

## [3.99.51] — 2026-12-06
### Ajouté
- Connexion à Claude expirée : CSM lance le renouvellement tout seul ; le navigateur s'ouvre sur la page de Claude, il ne reste qu'à autoriser. Un essai abandonné n'est pas relancé avant 2 h. Réglage « Renouveler tout seul une connexion expirée » (Réglages › Quotas), actif par défaut.

## [3.99.50] — 2026-12-06
### Ajouté
- « Mon compte » (Réglages › Collaboration et Sécurité) s'ouvre directement sur ton espace, sans retaper le code de synchro : le code passe dans le fragment de l'adresse (#…), jamais envoyé au serveur, et la page l'efface aussitôt de l'adresse et de l'historique. Lien réservé à cette machine (pas en pilotage à distance).

## [3.99.49] — 2026-12-06
### Ajouté
- Terminal : bouton « ↓ tout en bas » en bas à droite, visible dès qu'on remonte dans la conversation ; un clic ramène au dernier message.

## [3.99.48] — 2026-12-05
### Amélioré (app native Windows)
- Démarrage après une mise à jour plus rapide : le serveur embarqué de la nouvelle version est extrait dès le téléchargement, en arrière-plan (avant : à la première ouverture, une vingtaine de secondes avec l'examen de l'antivirus).
## [3.99.47] — 2026-12-05
### Corrigé (app native Windows)
- Bandeau « Mise à jour du serveur (3.99.46 → 3.99.46) » affiché à tort, avec une relance inutile du serveur : la version de l'app (4 parties) était comparée à celle du serveur (3 parties).
## [3.99.46] — 2026-12-05
### Amélioré
- Analyse Sonar de fin de tour : elle regarde le code que Claude a vraiment écrit, où qu'il soit. Les dépôts git des fichiers modifiés pendant le tour sont analysés (pas seulement celui du dossier de la session), et hors git aussi : les fichiers écrits par Claude sont comparés à leur version d'avant le tour, seules les lignes nouvelles ou changées comptent (C# : projet cherché en remontant les dossiers).
- Quand rien n'a été analysé, la pastille Sonar affiche « – » et la raison, au lieu d'un « ✓ » trompeur.
## [3.99.45] — 2026-12-05
### Modifié (app native Windows)
- Chaque copie a son propre moteur et ne gêne plus les autres : CSM normal garde le port 7890 et ses données ; le natif installé a ses données dans %APPDATA%\claude-sessions-native ; chaque copie portable a les siennes à côté de l'exe (CSM-natif-data). Au premier lancement, chaque copie prend un port libre et le garde ; s'il est pris par un autre serveur, elle en choisit un autre. Les sessions, réglages, coffre et mémoire sont propres à chaque copie.
- Option « Compte Claude séparé » (Réglages › Général) : les sessions de la copie utilisent leur propre connexion à Claude, gardée dans ses données.
- La mise à jour automatique du serveur ne touche plus que le serveur de la copie (en 3.99.43 elle pouvait arrêter celui de CSM normal).
- Barre latérale compacte : les sessions ouvertes dans un terminal restent visibles et ramenables (Déplacer / Copier).
## [3.99.44] — 2026-12-05
### Corrigé (app native Windows)
- Terminal : les flèches et Tab restent dans le terminal (déplacement dans le texte, historique, Maj+Tab pour le mode de Claude) ; la flèche gauche faisait sortir le curseur vers les boutons de la barre latérale.
## [3.99.43] — 2026-12-05
### Ajouté (app native Windows)
- Le natif met à jour le serveur lui-même, sans CSM normal : quand le serveur en service est plus ancien que l'app, il l'arrête proprement (sessions mémorisées) et relance le serveur qu'il embarque, de la même version. Jamais pendant qu'une session travaille ou attend une réponse (nouvel essai toutes les 30 s) ; une seule tentative : si un CSM normal plus ancien reprend la main, le bandeau dit de le mettre à jour.
## [3.99.42] — 2026-12-05
### Corrigé (app native Windows)
- Bandeau « le serveur tourne une autre version » : quand le serveur est plus ancien que l'app native (Claude Sessions pas encore mis à jour), il indique de mettre Claude Sessions à jour ; sinon, où cliquer pour redémarrer le serveur. Il ne cite plus la commande « csm restart », absente quand Claude Sessions est installé comme app.
## [3.99.41] — 2026-12-05
### Corrigé
- Tests : le faux serveur de synchro coupe proprement ses connexions en fin de test (un « ECONNRESET » attendu faisait échouer la publication sous Windows). Reprend les 3.99.39 et 3.99.40 (ouverture sur « En cours », focus du terminal au choix d'une session).
## [3.99.40] — 2026-12-05
### Corrigé (app native Windows)
- Choisir une session (clic dans la liste, même sur celle déjà affichée) met le focus dans la saisie de son terminal : on peut taper tout de suite.
## [3.99.39] — 2026-12-05
### Modifié
- Claude Sessions s'ouvre toujours sur le filtre « En cours » (app normale et app native) ; le filtre choisi ensuite vaut jusqu'à la fermeture.
## [3.99.38] — 2026-12-05
### Corrigé (app native Windows)
- Barre latérale compacte : initiales des sessions dans des carrés arrondis entiers (elles étaient écrasées par la barre de défilement) ; bouton « Redémarrer pour installer » réduit à une icône (il était coupé), texte en infobulle.
## [3.99.37] — 2026-12-05
### Corrigé (app native Windows)
- Liste des sessions : « accessible depuis l'app Claude » affiché par un petit téléphone au trait devant l'état (comme l'app web), au lieu d'un emoji 📱 peu lisible en thème sombre.
## [3.99.36] — 2026-12-05
### Ajouté (app native Windows)
- Deux variantes : portable (`CSM-natif-Windows-x64-vX.exe`, rien d'installé) et installable (`CSM-natif-Setup-x64-vX.exe` : dans les programmes, menu Démarrer « Claude Sessions (natif) », désinstallation depuis Paramètres › Applications ; tes sessions et données sont gardées).
- Tâches programmées comme l'app web : prompt dans une session ou modèle de session, jours de la semaine ou date, nom, prochaine échéance, dernier résultat.
- Réglages › Mémoire complète : état des analyses, mémoire IA / intégrée / notes de Claude Code / claude-mem, filtres, fiches modifiables.
- Menus (clic droit, ⋯) aux couleurs du thème : plus de colonne blanche ni de séparateurs blancs en thème sombre.
- Coffre : résultat de « Vérifier » affiché dans la ligne (plus de boîte d'alerte), boutons alignés d'une ligne à l'autre, « Utiliser ici aussi » à côté de son explication.

### Corrigé
- Vide en bas du terminal quand une autre fenêtre (CSM normal, téléphone) avait affiché la même session à une autre taille : la taille est renvoyée au changement de session, au retour dans la fenêtre et à la reconnexion.
- Glisser-déposer d'une session vers un groupe ou un panneau : le terminal ne prend plus le focus pendant le clic.
- Réglages › Sessions : plantage en changeant d'éditeur pendant le chargement de la liste.
## [3.99.35] — 2026-12-05
### Ajouté (app native Windows, comme l'app web)
- Réglages › Sessions : liste des éditeurs réellement installés ; « Commande personnalisée » seulement quand elle est choisie ; état de RTK.
- Réglages › Qualité du code : état du moteur Sonar (installation, version, langages) et « Réessayer ».
- Après un réglage que Claude Code ne lit qu'au démarrage : proposition de relancer les sessions ouvertes.
- Diagnostic lisible (Actualiser, Copier le rapport) et Journaux filtrables avec les erreurs en couleur.
## [3.99.34] — 2026-12-05
### Ajouté (app native Windows, comme l'app web)
- Fenêtre Skills refaite : recherche par mots, groupes (personnels, plugins, dossier de la session), commandes et arguments, description dépliable, raccourcis ⌨ sur Ctrl+Maj+1…9 ; « Lancer » colle la commande sans l'envoyer.
- Recherche dans les sessions : un résultat par ligne avec le terme surligné ; un clic amène le terminal à la ligne trouvée.
- Bienvenue : vérification de l'installation (Claude Code installé et connecté, git) avec la commande d'installation à copier et « Se connecter à Claude ».
- Annonce de la mémoire IA, une fois (Compris / Couper).
## [3.99.33] — 2026-12-05
### Ajouté (app native Windows, comme l'app web)
- Bandeau quand la connexion à Claude expire bientôt (Renouveler, Plus tard pendant 24 h) et notification une fois par jour.
- Bandeau quand le serveur tourne une autre version que l'app (revérifié à chaque reconnexion).
- Ligne de session comme l'app web : ⇄ machine d'origine, ⏸ reprise après quota, ⏳ prompts en attente, état, crayon au survol et double-clic pour renommer.
## [3.99.32] — 2026-12-05
### Ajouté (app native Windows, comme l'app web)
- Réglages changés ailleurs (autre fenêtre, autre machine) appliqués aussitôt : thème, barre compacte, groupes.
- Réglages › Modèles › Lancer ouvre la Nouvelle session pré-remplie avec le modèle (à relire avant de créer) ; suppression d'un modèle confirmée.
- Session d'une extension affichée en mode Affichage par défaut ; le choix Terminal est gardé par session.
- Notification et message quand une session est mise en pause par son plafond de quota.

### Corrigé
- App native : un modèle choisi depuis la palette gardait le modèle et le mode par défaut au lieu des siens.
## [3.99.31] — 2026-12-05
### Ajouté (app native Windows, comme l'app web)
- En-tête de la session : prompts en attente et heure de reprise après quota (clic : file d'attente), type de session d'une extension, ⌨ machine de la dernière saisie, double-clic sur le nom pour renommer, infobulles du nom et du dossier (identifiant de session).
- Barre latérale : bouton Skills et bouton « barre compacte » ; pastille du nombre de sessions qui attendent sur l'icône de la barre des tâches ; heure de réinitialisation des quotas 5 h et 7 j.

### Corrigé
- App native : le titre « (n) Claude Sessions » ne suivait pas les changements d'état ; une session créée alors qu'aucune n'est affichée s'affiche désormais (comme l'app web).
## [3.99.30] — 2026-12-05
### Ajouté (app native Windows, comme l'app web)
- Centre d'attention refait : autorisations (à risque en premier, lectures seules repérées), questions avec réponse directe (brouillon gardé pendant les mises à jour), tâches terminées à relire (Voir les modifications, Marquer comme vu) ; « Autoriser les lectures seules (n) » ; une seule fenêtre ; le bouton « À traiter » compte aussi les tâches à relire.
- Vue partagée : Oui / Toujours / Non dans l'en-tête d'un panneau dont la session demande une autorisation ; numéro de la session (Ctrl+Alt+n) et branche du worktree ; session glissée depuis la liste sur un panneau ; bandeau d'aide masquable.
- Session terminée affichée : marquée vue.
## [3.99.29] — 2026-12-05
### Ajouté (app native Windows, comme l'app web)
- Palette (Ctrl+K) refaite comme l'app web : sections Sessions, Actions, Prompts (dont ceux des extensions), Skills, Modèles, Conversations ; recherche approchante sans accents avec le terme surligné ; derniers choix en tête ; « > » actions, « / » prompts, « @ » skills ; Ctrl+Entrée ouvre la session dans un panneau ; toutes les actions de l'app web (dispositions, mode focus, barre compacte, groupes, éditeur, Explorateur, terminal, accès depuis l'app Claude…).
- Bibliothèque de prompts : Insérer (collé dans la saisie de Claude, sans Entrée) et Envoyer (mis en file d'attente si la session travaille) ; {selection} reprend le texte sélectionné dans le terminal ; recherche approchante.
- Envoyer à plusieurs sessions (Ctrl+Alt+B, palette, menu de la session) : sessions affichées cochées, file d'attente si une session travaille.
- Menu de la session : Insérer un prompt…, Envoyer à plusieurs sessions…, plafond de quota avec ses seuils.

### Corrigé
- App native : l'étiquette d'un prompt créé ou modifié se perdait (envoyée en liste au lieu de texte).
## [3.99.28] — 2026-12-05
### Ajouté (app native Windows, comme l'app web)
- Panneau latéral ancré à droite des sessions (au lieu d'une fenêtre séparée figée sur une session) : il suit la session active, se rafraîchit en fin de tour et toutes les 20 s, garde onglet et ouverture.
- Modifications : branche, ↑ en avance / ↓ en retard, fichiers avec lettre d'état colorée, ↺ annuler un fichier, Proposer un message, Committer tout, fusion d'un worktree, diff coloré ; pastille du nombre de fichiers sur l'icône de la barre.
- Chronologie (icônes, outil, chemin relatif, heure), Mes prompts (recherche, Copier, Réutiliser), Mémoire (sujets et observations, autres sessions du dossier, Analyser maintenant), Consommation (tableaux, barres par jour, sessions les plus gourmandes).
- Menu de la session : Modifications, Chronologie, Consommation, Mes prompts, Skills, Mémoire, Exporter la conversation (Markdown enregistré ou copié, imprimer / PDF).

## [3.99.27] — 2026-12-05
### Ajouté (app native Windows, comme l'app web)
- Liste des sessions refaite comme l'app web : épinglées, groupes déclarés puis portés par les sessions, sous-groupes en retrait, repli d'un clic (gardé d'une ouverture à l'autre), nombre de sessions par groupe (sous-groupes compris), groupes vides visibles (« Glisse une session ici »).
- Titres de groupe : boutons + (sous-groupe), ✎ (renommer), ✕ (supprimer) au survol, double-clic pour renommer, menu du clic droit (nouvelle session dans ce groupe, sous-groupe, renommer, déplacer, supprimer).
- Glisser une session sur un groupe ou entre deux sessions (ordre), glisser un groupe sur un autre (sous-groupe).
- « Déplacer vers le groupe » en sous-menu listant les groupes.
- Lignes de session : numéro 1 à 9 (Ctrl+Alt+n), point « non lu », infobulle (dossier, branche, état) ; titre de la fenêtre « (n) Claude Sessions ».

## [3.99.26] — 2026-12-05
### Ajouté (app native Windows, comme l'app web)
- Menu du clic droit dans le terminal : Copier, Copier tel quel, Coller, Joindre un fichier, Tout sélectionner (écran visible), Effacer l'écran, Zoom, puis le menu de la session.
- Copie remise en forme (Ctrl+C et « Copier ») : lignes coupées par Claude Code recollées, retrait et espaces de fin retirés (port exact de copytext.js, mêmes résultats vérifiés).
- Glisser-déposer de fichiers sur un terminal (ou ailleurs dans la fenêtre : session active) : chemins collés dans la saisie.
- Vignettes des pièces jointes au-dessus du terminal (8 au plus), aperçu de l'image au clic, vidées à l'envoi du message.
- Messages courts dans l'app (« Ajouté — il sera envoyé avec ton message »…).

## [3.99.25] — 2026-12-05
### Ajouté (app native Windows, comme l'app web)
- Raccourcis Ctrl+Alt : H (historique), 1 à 9 (session n), ↑ ↓ (session précédente / suivante), A (prochaine qui attend), G (modifications), P (prompts), K (skills), E (éditeur), I (à traiter), U (usage), F (mode focus), ← → (panneau) ; ils marchent aussi quand le terminal a le focus. AltGr n'est jamais pris pour un raccourci (@ # € …). Ctrl+H n'est plus pris par l'app (Ctrl+Alt+H, comme l'app web).
- Zoom du terminal : Ctrl+= / Ctrl+− / Ctrl+0.
- Disposition, panneaux, filtre de la liste et zoom gardés d'une ouverture à l'autre.
- native/ECARTS.md : inventaire des écarts avec l'app web, tenu à jour.

## [3.99.24] — 2026-12-05
### Corrigé (app native Windows : fonctions cassées)
- Extensions : la case « Activer » désactivait l'extension (mauvais champ envoyé) ; page refaite comme l'app web (provenance, description ou compteurs, « Mettre à jour » seulement pour une extension importée par lien, « Supprimer » seulement si elle n'est pas fournie par un plugin, erreur affichée).
- Synchronisation : « Créer un code » et « Activer » n'activaient pas la synchro ; refaite comme l'app web (guide de première utilisation, code masqué avec Afficher / Copier, Synchroniser maintenant, Désactiver, état détaillé).
- Skills : « Lancer » tapait /nom au lieu de la commande exacte (/plugin:nom pour un skill de plugin).
- Verrouillage : « Verrouiller maintenant » ouvrait la boîte de mot de passe ; le ticket de déverrouillage n'était pas gardé (routes d'une session déverrouillée refusées) ; ajout de Changer / Retirer le mot de passe et du reverrouillage automatique (fenêtre réduite, inactivité).
- Notifications : « Ne pas déranger », notifications, son et rappels n'étaient pas appliqués ; son synthétisé comme l'app web, boutons Tester le son / Tester la notification.

## [3.99.23] — 2026-12-05
### Corrigé (app native Windows)
- Mise à jour automatique comme l'app Electron : la nouvelle version est téléchargée et vérifiée dès qu'elle est trouvée, puis installée toute seule dès que la fenêtre est en arrière-plan ou l'ordinateur inactif depuis 5 min (jamais pendant qu'une session travaille), ou en quittant l'app. Le réglage « redémarrer tout seul » est actif par défaut (avant : il fallait qu'il soit explicitement activé, il ne l'était jamais) ; raisons d'attente notées dans update.log.

## [3.99.22] — 2026-12-05
### Corrigé (app native Windows)
- Un clic sur une adresse web du terminal l'ouvre dans le navigateur (comme l'app web), y compris une adresse coupée en fin de ligne ; glisser pour sélectionner n'ouvre rien.

## [3.99.21] — 2026-12-05
### Corrigé (app native Windows)
- Copier depuis le terminal : Ctrl+C copie le texte sélectionné à la souris (comme l'app web) ; sans sélection, Ctrl+C reste l'interruption de Claude.

## [3.99.20] — 2026-12-05
### Corrigé (app native Windows)
- Ctrl+V colle aussi le texte : le terminal avalait la touche sans rien coller ; le texte passe maintenant par la même interception que les images (collage « bracketed »).

## [3.99.19] — 2026-12-05
### Corrigé (app native Windows)
- Nouvelle session : les cartes de modèles occupent toute la largeur (4 colonnes, ou 3, 5, 2 pour qu'aucune carte ne reste seule sur la dernière rangée) ; titres et descriptions sur deux lignes au lieu d'être coupés.

## [3.99.18] — 2026-12-05
### Modifié (app native Windows)
- Nouvelle session comme l'app web : modèles en cartes (Session vide, mes modèles, modèles des extensions avec leur nom en badge), filtres Tous / Mes modèles / chaque extension avec leur nombre, recherche au-delà de 6 modèles ; champ propre au modèle (« Numéros des points »…) dont la valeur remplace {input} dans le premier message ; type de session de l'extension appliqué.
- Coller une image (Ctrl+V) comme l'app web : le chemin est collé (collage « bracketed ») et Claude Code l'affiche « [Image #1] » au lieu du chemin en clair.
- Plus de pastilles arrondies : boutons et badges rectangulaires à coins de 6 px.

## [3.99.17] — 2026-12-05
### Corrigé
- App native Windows sans l'app Electron : le serveur embarqué est vérifié (nombre de fichiers noté à l'extraction, contrôlé à chaque lancement) et extrait de nouveau s'il est incomplet (« Cannot find module ./lib/ansi » vu en 3.99.11) ; s'il ne démarre pas, nouvel essai, puis la vraie erreur du serveur s'affiche au lieu de « injoignable ».
- Synchro : chiffrement et compression des données synchronisées (mémoire, mémoire IA, coffre, règles et skills) sans bloquer le serveur ; la compression synchrone pouvait le figer plusieurs secondes.

### Ajouté
- Diagnostic : un serveur figé note l'étape de synchro en cours, et un démarrage lent nomme le module coupable (server.log).

## [3.99.16] — 2026-12-05
### Modifié (app native Windows)
- Menu de disposition comme l'app web : 4 choix avec leur icône (Une session, Deux côte à côte, Deux l'une sous l'autre, Quatre), le choix en cours surligné ; nouvelle disposition « Deux l'une sous l'autre » ; l'icône du bouton montre la vue en cours.

## [3.99.15] — 2026-12-05
### Corrigé (app native Windows)
- Ctrl+V colle enfin les images et fichiers copiés : le composant terminal collait lui-même le texte et ne transmettait jamais la touche (la 3.99.11 ne l'interceptait donc pas). Ctrl+V est maintenant vu avant lui ; le texte garde le collage du terminal.
- Bouton Affichage / Terminal des sessions d'extension : icône dans le groupe des outils, au lieu d'une pastille de texte.

## [3.99.14] — 2026-12-05
### Modifié
- App native Windows : icône à fond orange (même dessin), pour la distinguer de l'app Electron dans la barre des tâches et Alt+Tab.

## [3.99.13] — 2026-12-05
### Ajouté (app native Windows)
- « Tout en haut » et « Tout en bas » à droite du terminal, visibles quand la conversation dépasse l'écran (grisés à l'extrémité atteinte).

### Modifié (app native Windows)
- Connexion : l'étape en cours s'affiche (« Démarrage du serveur CSM… 3 s », « Préparation du serveur » à la première ouverture d'une version, « Connexion… ») ; serveur interrogé toutes les 100 ms au lieu de 500 ms pendant son démarrage, extraction du serveur embarqué hors du fil de la fenêtre ; durée de démarrage notée dans update.log.

## [3.99.12] — 2026-12-05
### Corrigé
- Windows : coffre vide après un démarrage lent (PowerShell au-delà de 20 s, antivirus) : « Vérifier » répondait « PAT inconnu » et les sessions ne recevaient pas leurs secrets. Les valeurs sont maintenant relues 15 s, 1 min puis 5 min après un échec, et à la demande ; délai porté à 60 s pour ce chargement.
- Windows : lancement plus rapide. La langue et le fuseau horaire sont lus dans le registre au lieu de PowerShell, qui figeait le serveur de 2 à 20 s au démarrage (0,85 s au lieu de 2,6 s mesurés hors démarrage de la machine).
- App native : mise à jour vérifiée toutes les heures (au lieu de 6 h) ; page Réglages › À propos complète (versions, « Rechercher une mise à jour », installation, notes de version, dossier des données) ; dans le Coffre, « Utiliser ici aussi » n'est plus coupé.

## [3.99.11] — 2026-12-05
### Corrigé (app native Windows)
- Plus rapide : les messages du serveur (sortie des terminaux, états) ne bloquent plus la réception jusqu'à leur affichage, la liste n'est plus reconstruite toutes les 30 s, la fin des terminaux n'est plus recopiée à chaque morceau de sortie, liste virtualisée.
- Ctrl+V dans un terminal : une image du presse-papiers (capture d'écran) est collée (PNG enregistré, chemin tapé : Claude la lit) ; des fichiers copiés donnent leurs chemins ; le texte est collé comme avant.
- Icône de l'app (fenêtres, barre des tâches, zone de notification).
- Barre de la session : nom et chemin calés à gauche (plus de grand vide avant le titre).
- Filtres de la liste au format de l'app web : boutons de même largeur, nombre en gras de la couleur de l'état.

## [3.99.10] — 2026-12-04
### Corrigé
- Barre de la session : plus de trou entre un nom court (« CSM », « docs ») et le chemin ; le nom n'a plus de largeur minimale, le chemin se raccourcit avant lui quand la place manque.
- README et captures du site à jour (barre compacte, sans crayon).

## [3.99.9] — 2026-12-04
### Modifié
- Sessions : quand les garde-fous du modèle signalent un message, Claude Code ne bascule plus tout seul vers un autre modèle ; le refus s'affiche et la session reste sur le modèle choisi (`CLAUDE_CODE_DISABLE_REFUSAL_FALLBACK` donné à chaque session).
- Barre de la session : le crayon « Renommer » est retiré (il laissait un trou entre le nom et le chemin) ; celui de la liste suffit, ainsi que le double-clic sur le nom et <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>R</kbd>.
- CI : tests du serveur et de l'app Electron en jobs parallèles à côté de l'empaquetage (≈ 8 min au lieu de 14), caches d'Electron ; publication seulement si tout est vert.
- App native Windows : barre compacte (disposition en une icône, outils regroupés, Pause et Fermer en icônes), statut et Sonar en icônes, chemin à droite du nom, coffre en 3 champs, raccourci Back-office ↗ ; crayon retiré de la barre.

## [3.99.8] — 2026-12-04
### Modifié
- Barre de la session : le statut (prêt, travaille, attend…) et l'analyse Sonar passent à droite, juste avant la disposition, en icônes du même format que les outils (état Sonar en petite pastille dans le coin, libellés en infobulle) ; le chemin du dossier est à droite du nom, sur une seule ligne centrée.
- Coffre : le PAT par défaut (★) est donné à toutes les sessions (global), plus seulement aux dépôts de son organisation ; l'encart « PAT d'un dossier » est retiré (les choix déjà faits restent respectés).
- Coffre : ajout en trois champs. Type cherché dans une seule liste (PAT, tokens des services, autre secret), Nom qui est aussi la variable d'environnement (sans espace), Valeur ; les champs trousseau et variable sont retirés. Un secret rangé par une session (outil `coffre`) prend aussi un nom de variable.
- Coffre : un secret dont la variable est `AZURE_DEVOPS_PAT` s'affiche comme un PAT, avec **Vérifier** et **Par défaut**.

### Ajouté
- Raccourci **Back-office ↗** (panneau Contacts) : ouvre le back-office avec le code TOTP du moment déjà saisi, calculé avec le secret rangé dans le coffre (type « Back-office CSM (secret TOTP) »). Le code passe après le # de l'adresse, jamais au serveur ; le secret ne quitte pas le coffre.

## [3.99.7] — 2026-12-04
### Corrigé
- Fenêtre « A JavaScript error occurred in the main process — Object has been destroyed » (vue sur Mac) : quand la fenêtre est recréée (serveur local injoignable, affichage figé), un événement tardif de l'ancienne fenêtre détruite ne la touche plus. Une erreur imprévue du processus principal est écrite dans le journal (`update.log`) au lieu d'ouvrir une fenêtre d'erreur bloquante.

## [3.99.6] — 2026-12-04
### Corrigé
- Coffre : hors macOS, un secret reçu avec une cible trousseau macOS et la variable d'un service (`SONAR_TOKEN` venu du Mac) n'attend plus « Utiliser ici aussi » : le trousseau est sans effet ailleurs, la variable est posée et donnée aux sessions.
- Qualité (SonarCloud) : promesses volontairement non attendues marquées comme telles (journal d'audit du Worker, presse-papiers, envois de fichiers), champs du panneau Contacts associés à un libellé. Aucun changement de comportement.
- La 3.99.5 n'a pas été publiée (un test listait les outils des sessions sans le nouvel outil `coffre`) : elle est incluse ici.

## [3.99.5] — 2026-12-04 (non publiée)
### Ajouté
- Outil `coffre` des sessions (serveur MCP `csm-memoire`) : un secret que tu donnes dans une session (PAT, jeton, clé d'API) est rangé dans le coffre par la session elle-même, chiffré, synchronisé avec tes autres machines et donné aux sessions suivantes par sa variable. Ajout seulement (aucune lecture, rien de remplacé), variables dangereuses refusées, indisponible dans une session partagée avec un contact.
- Coffre : SonarQube / SonarCloud (`SONAR_TOKEN`) parmi les tokens de services.

### Corrigé
- Coffre : les sessions ne savaient pas ce qu'il contenait. Le contexte donné à chaque session liste maintenant les secrets qu'elle a (nom et variable d'environnement, jamais la valeur) et cite les autres, avec la marche à suivre pour un accès qui manque, au lieu de ne parler que du PAT Azure DevOps.
- Coffre : un PAT Azure DevOps rangé comme secret libre (variable `AZURE_DEVOPS_PAT`) n'était jamais donné aux sessions ; il est maintenant traité comme un PAT, choisi selon l'organisation du dossier, même quand la variable de Windows contient une ancienne valeur.
- Coffre : une variable posée par le coffre est donnée aux sessions même si CSM a été lancé avant sa pose.

## [3.99.4] — 2026-12-04
### Modifié
- Barre d'une session compacte : la disposition des panneaux tient en une seule icône (celle de la vue en cours), qui ouvre les 4 choix ; Modifications (nombre de fichiers en pastille), Ouvrir, Joindre, Relancer et ⋯ regroupés en un bloc d'icônes ; Pause et Fermer en icônes ; libellés en infobulle. Statut et Sonar : deux pastilles de la même famille (fond teinté de leur couleur, même hauteur).

### Corrigé
- Tests de l'app sous Windows : au démarrage, la fenêtre recréée par le garde-fou « page restée inachevée » (machine lente) est suivie ; la 3.99.3 n'avait pas été publiée pour cette raison (elle est incluse ici).

## [3.99.3] — 2026-12-04
### Modifié
- Barre de la session : le nom passe en premier. Il n'est plus plafonné à 260 px et s'affiche en entier quand la place le permet ; s'il est coupé, les libellés des boutons partent d'abord (icônes avec infobulles). Le type de session (ex. « TICKET WFC ») est passé sous le nom, à côté du dossier ; la file d'attente à côté du statut ; le crayon de renommage n'apparaît qu'au survol ; « À traiter » garde une icône quand son libellé disparaît. Le nom complet s'affiche en infobulle.
 — 2026-12-04
### Modifié
- Page Mon compte : « Ouvrir » pilote la machine **sans mot de passe** (tu es déjà connecté avec ton code). La machine dépose sur le serveur sa clé d'accès web chiffrée par une clé tirée du code de synchro (le serveur ne la lit pas) ; la page la déchiffre et la remet à l'onglet de pilotage. Le lien seul (favori, autre appareil) demande toujours le mot de passe. Les accès déjà créés en profitent dès que la machine est à jour.
- Page Mon compte servie avec la même politique d'isolement que la page de pilotage (`Cross-Origin-Opener-Policy: same-origin`).

## [3.99.1] — 2026-12-04
### Ajouté
- **Version native Windows** (aperçu) publiée avec chaque release : `CSM-natif-Windows-x64-v….exe`, un seul exécutable (runtime .NET, serveur CSM et Node compris, rien à installer), mis à jour par un manifeste signé. Écrite en WPF avec le terminal de Windows Terminal ; mêmes réglages, sessions et synchro que l'app (même serveur). Une version macOS native suivra, dans son propre langage.

## [3.99.0] — 2026-12-04
*Pas de release à part : publiée dans la 3.99.1.*
### Ajouté
- Page **Mon compte** : « Créer l’accès web… » (ou « Changer le mot de passe… ») pour chaque machine, dans « Piloter une machine depuis ce navigateur ». Le mot de passe est choisi sur la page et ne la quitte pas ; la clé d’accès est transmise à la machine chiffrée par le code de synchro (le serveur ne la lit pas). La machine l’installe dès que CSM y est ouvert, seulement si « Autoriser le contrôle à distance » y est coché (réglage modifiable seulement sur la machine) ; sinon la page affiche le refus. CSM signale chaque accès ainsi créé.
- Serveur de synchro : demandes d’accès web (`/web-request`), gardées chiffrées jusqu’à ce que la machine les prenne, machine prévenue en direct.

## [3.98.8] — 2026-12-04
### Modifié
- Le bouton ⋯ de l'en-tête d'une session ouvre le même menu que le clic droit sur la session (Ouvrir dans…, Copier le chemin, Partager avec…, Demander de l'aide…, Copier l'identifiant de session, Fermer… y manquaient).

## [3.98.7] — 2026-12-04
### Corrigé
- Réglages › Mémoire : la carte Mémoire IA n'est plus recouverte en bas par la zone de recherche ; son libellé passe en titre court avec l'aide en gris dessous.

## [3.98.6] — 2026-12-04
### Corrigé
- Pastille Sonar dans un en-tête étroit : la ligne du nom est contrôlée par la position réelle de ses éléments. Le test échouait sous Windows parce que la fenêtre de test, cachée, n'est ajustée que par le filet de 3 s ; il attend maintenant cet ajustement. Publie aussi la 3.98.3 et la 3.98.4 (icône radar), restées bloquées par ce test.

## [3.98.5] — 2026-12-04
### Corrigé
- Publication de la 3.98.4 (pastille Sonar en icône radar) : un test comparait la pastille au statut même quand celui-ci est masqué dans une fenêtre étroite.

## [3.98.4] — 2026-12-04
### Modifié
- Pastille Sonar : une icône radar à la place du mot « Sonar », suivie de l'état (… en cours, ✓, nombre de problèmes, ! en erreur), dans la couleur de l'état. Le détail reste dans l'infobulle.

## [3.98.3] — 2026-12-04
### Corrigé
- En-tête d'une session dans une fenêtre étroite : la pastille Sonar n'est plus rognée. Les libellés des boutons se retirent d'abord, et la pastille garde toujours sa taille.

## [3.98.2] — 2026-12-04
### Corrigé
- Réglages : la fenêtre prend la hauteur de l'écran, et la barre latérale se resserre sur un écran bas pour tout afficher sans barre de défilement. Seule la page de droite défile, et seulement si son contenu dépasse.

## [3.98.1] — 2026-12-03
### Corrigé
- Un message pouvait être perdu quand un réglage de lancement venait de changer (langue des réponses, RTK…) : la session, relancée 800 ms après la fin de son tour pour prendre le réglage, coupait le message tapé ou envoyé par la file d'attente (envoi groupé compris) entre-temps. La relance attend maintenant la fin de ce nouveau tour.
- Tests de l'app fiabilisés (vue partagée, collage d'un long texte) : conditions vérifiées à intervalle fixe, même quand la fenêtre de test est cachée.

## [3.98.0] — 2026-12-03
### Modifié
- Réglages refaits : barre latérale en 4 groupes (Préférences, Données et partage, Outils, Aide), chaque page en cartes avec un titre et une ligne d'aide grise sous chaque réglage, interrupteurs à droite, options rarement touchées repliées sous « Avancé ».
- Pages nouvelles ou regroupées : **Sessions** (nouvelle session, veille, Claude Code), **Quotas** (affichage, file d'attente, connexion à Claude), **Qualité du code** (Sonar), **Bibliothèque** (modèles de session, prompts, extensions, tâches programmées, en sous-onglets), **Maintenance** (export / import, diagnostic, journaux). La mémoire IA passe dans la page **Mémoire**.
- Synchronisation : état et machines en haut, « Quoi synchroniser » en une liste, fréquence, nom de la machine, racines, serveur, changement de code et pilotage à distance sous « Avancé ». Sécurité : « Tout effacer sur cette machine » replié.

### Ajouté
- Recherche dans les réglages (en haut de la fenêtre) : n'affiche que les réglages dont le libellé ou l'aide contient les mots tapés, toutes pages confondues ; Échap pour revenir.

## [3.97.0] — 2026-12-03
### Ajouté
- Envoyer un fichier à un contact (Réglages › Collaboration : 📎 sur sa fiche, ou glisser-déposer) : chiffré par morceaux de bout en bout, déposé sur le serveur de synchro 24 h au plus (100 Mo par fichier, 300 Mo en attente par contact), proposé au destinataire (Enregistrer, Ailleurs…, Refuser), empreinte vérifiée, nom nettoyé, jamais d'écrasement, accusé de réception.
- Outil `ami` : paramètre `fichier` (fichier du projet à joindre) ; hors du dossier de la session ou fichier de secrets → attend l'accord de l'utilisateur.
- Serveur de synchro : stockage temporaire des fichiers chiffrés dans le salon (`/salon/file`).

## [3.96.3] — 2026-12-03
### Corrigé
- Windows : la surveillance du serveur local pouvait ne jamais relancer un serveur arrêté. Sous Windows, une connexion refusée met jusqu'à 2 s à échouer, ce qui était pris pour un serveur figé encore présent ; seul un serveur qui accepte la connexion est désormais considéré comme présent.

## [3.96.2] — 2026-12-03
### Modifié
- La pastille Sonar a la même taille que celle du statut de la session (même hauteur, même police, même arrondi).

## [3.96.1] — 2026-12-03
### Modifié
- La pastille Sonar reste à droite du statut de la session, sur la même ligne (placée dessous en 3.96.0, elle agrandissait l'en-tête de la session).

## [3.96.0] — 2026-12-03
### Ajouté
- Collaboration repensée (Réglages › Collaboration) : profil (nom, empreinte, lien **Mon compte**), contacts mutuels ajoutés par un code court (`K7QM-4XPA`, usage unique, 24 h, invitation chiffrée sur le serveur de synchro) et acceptés des deux côtés, fiches de contact (ce que tu partages, ce qu'il partage, en ligne, vérifié), messages à valider, demandes de contact.
- Menu d'une session : **Partager avec…** (partage par contact, cloisonné : tes contacts ne se voient pas entre eux) et **Demander de l'aide…** (choisir la session d'un contact, la réponse revient dans ta session) ; 🤝 sur les sessions partagées.
- Outil `ami` : destinataire désigné par personne et session (« la session Front de Karim »), consignes de travail à deux (chacun sa partie, proposer avant de toucher ce qui concerne l'autre, ne jamais casser l'autre en premier).
- Garde-fous : message reçu dangereux retenu jusqu'à ton accord (ou chaque message, au choix par contact) ; message envoyé contenant un secret, un chemin hors du projet ou le nom d'une autre session retenu ; actions de la session pendant une demande d'un contact contrôlées (Claude Code te demande pour effacer, pousser, déployer, commande système, fichier hors du projet ou de secrets) ; une session partagée ne reçoit jamais le coffre ni la mémoire de CSM, ne voit pas tes autres sessions et ne peut pas appeler CSM.
- Serveur de synchro : codes de contact courts (`/invites`, usage unique, essais limités).

### Modifié
- Pastille Sonar affichée sous le statut de la session.

### Corrigé
- Tests : le faux Claude lisait mal un message collé arrivé en plusieurs morceaux (test des salons instable, vu sur la CI Windows).

## [3.95.2] — 2026-12-03
### Corrigé
- Windows : CSM se refermait tout seul au démarrage, plusieurs fois de suite, quand l'installation silencieuse d'une mise à jour n'avait pas pris (relancée dans l'ancienne version, l'app réinstallait aussitôt au lancement). Chaque installation est désormais notée : si l'app redémarre encore dans l'ancienne version, l'échec est écrit dans update.log et la même version n'est plus installée au lancement ; l'installation automatique (fenêtre cachée, aucune session au travail) la retente une fois au plus, puis seul le bouton « Redémarrer pour mettre à jour » l'installe. Une installation réussie est notée elle aussi.
- Windows : avant de lancer l'installeur, l'app attend la fin réelle du serveur local (jusqu'à 20 s) et de ses terminaux, et plus seulement que son port soit libéré : un serveur encore en train de sortir gardait des fichiers de l'app ouverts et faisait échouer l'installation.

## [3.95.1] — 2026-12-03
### Modifié
- Le menu « Amis » s'appelle désormais **Collaboration** (Réglages › Collaboration), en français comme en anglais.
- Page Mon compte : section « Piloter une machine depuis ce navigateur », avec un bouton **Ouvrir** pour chaque machine pilotable (son mot de passe d'accès web est demandé) et la marche à suivre pour en ajouter une.

### Corrigé
- Menu Collaboration entièrement traduit en anglais (mode d'emploi, réglages, invitations, vue d'un salon, demande du nom) : il restait en français.

## [3.95.0] — 2026-12-03
### Ajouté
- Page Mon compte : détail de la place par catégorie ; renommer une machine (nom repris dans CSM et le backoffice) ou la retirer de la liste ; « À mettre à jour » à côté de la version ; liens d'accès web au pilotage à distance listés (sans aucun secret) et révocables ; mes salons (liste chargée à la demande, fermer) ; export de l'activité en CSV ; suppression de tout l'espace (données en ligne et code), confirmée par SUPPRIMER.
- Nouvelle machine dans l'espace de synchro : notification sur les autres machines connectées, même en « ne pas déranger ».

### Modifié
- Page Mon compte : pas d'actualisation automatique pendant qu'une fenêtre de confirmation est ouverte.

## [3.94.1] — 2026-12-03
### Corrigé
- Serveur local arrêté sans prévenir (vu juste après une mise à jour automatique sous Windows) : la fenêtre restait affichée, liste figée sur des statuts périmés et terminaux blancs. L'app surveille désormais le serveur (toutes les 5 s) : plus rien sur son port, il est relancé seul et la page se reconnecte (sessions et terminaux reviennent) ; figé mais vivant, on attend sans jamais le tuer. Pendant la coupure, un bandeau « Serveur local injoignable » s'affiche et la liste est grisée.
- Fin du serveur toujours tracée : ligne « arrêt du serveur » dans server.log, et sa sortie d'erreur gardée dans server-stderr.log (plantage natif). Un arrêt sans aucune trace signale désormais un arrêt forcé.
- Terminaux en noir et blanc quand le serveur avait été relancé depuis une session Claude Code (son outil Bash exporte NO_COLOR=1, transmis à toutes les sessions) : le serveur fixe lui-même TERM et COLORTERM et retire NO_COLOR pour chaque terminal.
- Collage d'un long texte dans un terminal : le texte est maintenant écrit dans la session par petits morceaux, dans l'ordre, sans jamais couper une séquence de contrôle. Écrit d'un coup, il pouvait être tronqué ou mélangé sous Windows et le terminal se figeait.
- RTK : extraction refusée sous Windows quand le tar de Git Bash passait devant celui de Windows (« Cannot connect to C: resolve failed ») ; le tar de Windows est appelé directement.

## [3.94.0] — 2026-12-03
### Ajouté
- Page **Mon compte** sur le serveur de synchro (`/compte`, lien dans Réglages › Sécurité) : avec son seul code de synchro (qui ne quitte pas le navigateur), chaque utilisateur voit ses machines (version de CSM, dernière connexion), coupe ou rétablit l'accès d'une machine, l'efface ou annule l'effacement, bloque puis débloque son espace, et voit l'activité récente. Un blocage de l'administrateur ne se lève pas d'ici.
- Backoffice : couper l'accès d'une seule machine ; version de CSM de chaque machine (« À mettre à jour », filtre) ; place maximale propre à un espace ; onglets Journal (actions et connexions, 90 jours), Salons (liste, fermer) et Nettoyage (espaces inactifs) ; alertes vers un webhook Discord ou Slack (secret `ALERT_WEBHOOK`).
- L'app envoie sa version au serveur de synchro et indique quand l'accès de la machine a été coupé.

### Corrigé
- Backoffice : une machine active pouvait apparaître hors ligne (elle ne se signale qu'une fois toutes les 10 minutes).

## [3.93.4] — 2026-12-03
### Ajouté
- Serveur de synchro : connexion au backoffice avec le seul code TOTP. Sans le secret `ADMIN_PASSWORD_HASH`, la page ne demande plus de mot de passe ; `node scripts/admin-setup.mjs --totp-seul` le retire en gardant le secret TOTP (l'application d'authentification continue de marcher). Les limites d'essais sont inchangées.

## [3.93.3] — 2026-12-02
### Corrigé
- Derniers points de fiabilité relevés par SonarCloud : traductions anglaises en double retirées (mêmes textes affichés), rafraîchissements de la palette de commandes dont l'échec n'était pas géré, titre de la vue d'un salon lisible par les lecteurs d'écran avant le chargement.

## [3.93.2] — 2026-12-02
### Corrigé
- Serveur de synchro, salons : un message refusé par le salon (clé incorrecte, salon fermé) laissait la requête à moitié lue, ce qui pouvait faire échouer la requête suivante (erreur 500). Le message est maintenant lu en entier (taille bornée) avant d'être transmis au salon.

## [3.93.1] — 2026-12-02
### Corrigé
- **Problèmes de fiabilité et de sécurité relevés par SonarCloud** (porte qualité du nouveau code repassée en A) : promesses dont l'échec n'était pas géré, tris sans fonction de comparaison, expressions régulières au temps d'exécution potentiellement quadratique (réécrites, résultats identiques), caractères de contrôle dans les regex, programmes système appelés par leur chemin complet, droits des exécutables posés limités à l'utilisateur, écriture d'un fichier .md limitée au chemin choisi dans la boîte native, accessibilité de quelques champs. Aucun changement de comportement.
- Worker : déploiement en CI sans scripts d'installation des paquets (`npm ci --ignore-scripts`).

## [3.93.0] — 2026-12-02
### Ajouté
- **Choix de ton nom** au premier lancement (utilisateurs de la synchronisation ; « Plus tard » le redemande au lancement suivant) : montré à tes amis dans les salons, et envoyé au serveur de synchro (en-tête `x-csm-user`) pour le backoffice, qui l'affiche au lieu d'« Espace sans libellé » (sinon les noms des machines).
- **Mode d'emploi** des sessions entre amis, pas à pas, dans Réglages › Amis et dans le README.
### Modifié
- **Choix des sessions par recherche** (Inviter, Rejoindre, sessions partagées d'un salon) : nom, dossier ou groupe, plusieurs sessions dès l'invitation, ✕ pour retirer ; fini la liste de toutes les sessions.

## [3.92.1] — 2026-12-02
### Modifié
- **Backoffice d’administration repensé**, de la connexion au tableau de bord : carte de connexion (mot de passe affichable, code en 6 cases avec avance automatique et collage, erreurs expliquées : code incorrect, trop d’essais, non configuré) ; tableau de bord avec chiffres clés servant de filtres (espaces, actifs 24 h, bloqués, effacements en attente), recherche, espaces en cartes (machines en ligne ou hors ligne, dates relatives, état de blocage et d’effacement), fenêtres de confirmation (EFFACER à taper, raison du blocage) au lieu des boîtes du navigateur, notifications, temps de session restant, thème clair ou sombre, mobile, clavier.
### Corrigé
- Backoffice : la carte de connexion restait affichée une fois connecté ; « Session expirée » s’affichait à la première visite.

## [3.92.0] — 2026-12-02
### Ajouté
- **Tout effacer sur cette machine** (Réglages › Sécurité) : données de CSM et conversations Claude Code de ses sessions, secrets que CSM a posés hors de l'app ; cette machine seule ; données en ligne en option. Confirmation EFFACER ; jamais depuis le pilotage à distance.
- **Effacement à distance d'une machine** depuis une autre machine de l'espace : ordre posé sur le serveur de synchro, exécuté à la prochaine connexion de la machine visée (410), confirmé ; annulable ; les autres machines jamais touchées.
- **Backoffice d'administration** du serveur de synchro (`/admin`) : mot de passe (PBKDF2) + code TOTP, session de 30 min, limite d'essais ; espaces, machines vues, activité, place ; bloquer un espace, effacer une machine ou toutes, libellés. Mise en place : `sync-worker/scripts/admin-setup.mjs`.
### Sécurité
- Le serveur de synchro connaît maintenant l'identifiant et le nom de chaque machine (en-têtes envoyés par l'app), pour l'effacement ciblé et le backoffice ; les données restent chiffrées et illisibles pour lui.

## [3.91.1] — 2026-12-02
### Corrigé
- **RTK : toujours la dernière version.** Une vieille copie de `rtk` installée ailleurs (ex. `C:\rtk.exe`) passait devant celle que CSM tient à jour : l'outil Bash de Claude Code recharge le profil du shell avant chaque commande et refait le PATH. Symptômes : « No hook installed — run rtk init -g » sur chaque commande, commandes réécrites par un ancien RTK. CSM passe maintenant à chaque session un script `CLAUDE_ENV_FILE` (lu avant chaque commande Bash) qui remet son RTK en tête du PATH, puis lit le script `CLAUDE_ENV_FILE` de l'utilisateur s'il en avait un. Vaut aussi avec le hook `rtk hook claude` branché par l'utilisateur.

## [3.91.0] — 2026-12-02
### Ajouté
- **Sessions partagées par salon.** Un salon (projet commun avec un ami) relie plusieurs sessions de chaque côté, choisies une à une (aucune par défaut) ; les autres sessions ne voient rien du salon. Chacun reçoit la liste signée des sessions partagées par l'autre (nom, identifiant).
- **Envoi adressé.** L'outil `ami` prend la session destinataire (nom ou identifiant ; d'office s'il n'y en a qu'une) ; nouvel outil `amis` (salons de la session, sessions partagées par l'ami). Le message reçu dit de quelle session il vient. Message vers une session non partagée : refusé.
- **Vue du salon** (Réglages › Amis › Voir le salon) : les sessions des deux côtés, ce que fait chacune (statut et action en cours), et le fil des échanges entre elles.
- **Activité partagée** en trames éphémères (jamais stockées par le serveur), chiffrées et signées : sessions partagées seulement, 120 caractères, jetons, clés et mots de passe masqués, rien pour une session verrouillée, jamais vers un ami pas autorisé ; désactivable par salon.
### Sécurité
- Anti-rejeu : un message déjà reçu (même signature) n'est jamais relivré ; une activité de plus de 2 minutes est refusée. Le serveur de synchro relaie les trames éphémères sans les garder (4 Ko, 1500 par heure et par salon).

## [3.90.0] — 2026-12-02
### Ajouté
- **Salons avec d'autres utilisateurs (Réglages › Amis).** Une de tes sessions et celle d'un ami s'écrivent directement (outil `ami` du serveur MCP csm-memoire), sans copier-coller. Désactivé par défaut (« Accepter les messages d'autres utilisateurs », jamais changé à distance). Seules les personnes autorisées (liste par empreinte) voient leurs messages livrés ; celle qui rejoint une invitation attend ton accord (messages mis de côté), celle dont tu colles le code est autorisée d'office. Identité par CSM (nom et clé Ed25519, empreinte à comparer de vive voix, bouton « Vérifié »), messages signés (clé inconnue refusée et signalée), chiffrés de bout en bout ; code d'invitation à usage unique portant l'empreinte de celui qui invite. Le serveur de synchro gagne un Durable Object « Salon » (messages chiffrés seulement, 500 gardés, 300 par heure). Garde-fous : 30 messages envoyés par heure et par salon, pause, départ, fermeture par le créateur. Les deux CSM doivent être en 3.90.0 ou plus.

## [3.89.0] — 2026-12-01
### Modifié
- **Un message vers une autre machine va à l'équivalent de la session qui écrit.** Une session demandait du travail sur une autre machine et le message tombait chez une autre session (par exemple « CSM ») : la copie de la même session y était arrêtée, donc masquée de `sessions` et refusée par `reveiller`. Maintenant, `reveiller` avec `machine` et sans `session` écrit à l'équivalent (même session synchronisée) ; arrêté, il est relancé dans sa conversation (en pause ou verrouillé : réservé à l'utilisateur). `sessions` le montre (« ton équivalent »). Le message reçu dit comment répondre (session et machine d'origine), et le contexte des sessions l'explique. Les deux machines doivent être en 3.89.0 ou plus.

## [3.88.0] — 2026-12-01
### Ajouté
- **Les sessions se parlent d'une machine à l'autre.** Avec la synchronisation, l'outil `sessions` liste aussi les sessions des autres machines, et `reveiller` (nouveau paramètre `machine`, facultatif) leur écrit ou les réveille : utile pour demander à une session d'une autre machine ce qu'elle seule peut faire (clé, accès, réseau). Passage par le relais chiffré du pilotage à distance, en accès limité aux routes des sessions entre elles : la machine appelée n'est pas pilotable et n'affiche pas de pilote ; une requête venue d'une autre machine n'est jamais relayée plus loin. Réglage « Aussi avec les sessions de mes autres machines » (coché par défaut, jamais changé à distance). Les deux machines doivent être en 3.88.0 ou plus.

## [3.87.2] — 2026-12-01
### Corrigé
- **macOS : l'app ne démarrait plus après une mise à jour interrompue** (« Library not loaded: Electron Framework »). La mise à jour s'installe quand l'app se ferme ; l'ancienne version était vidée puis la nouvelle recopiée (~400 Mo). Un Mac éteint ou redémarré pendant cette copie laissait une app incomplète. La nouvelle version est maintenant copiée à côté, puis échangée en deux renommages : une coupure garde l'ancienne version intacte.

## [3.87.1] — 2026-12-01
### Corrigé
- Test de la liste des outils du serveur MCP csm-memoire mis à jour (la 3.87.0 n'est pas sortie).

## [3.87.0] — 2026-12-01
### Ajouté
- **Une session peut réveiller une autre session en veille.** Les messages de Claude Code (SendMessage) n'atteignent pas une session en veille : son Claude est arrêté. Chaque session reçoit deux outils de CSM (serveur MCP csm-memoire) : `sessions` liste les autres sessions et leur état, `reveiller` réveille une session dans sa conversation avec un message, reçu dès qu'elle est prête et signé de la session d'origine. Sur une session éveillée, le message part tout de suite si elle est prête, à la fin de son tour si elle travaille. Une session en pause, arrêtée ou verrouillée reste réservée à l'utilisateur. Le contexte donné à chaque session l'explique. Suit le réglage « Accepter les messages entre sessions ».

## [3.86.0] — 2026-12-01
### Ajouté
- **Chaque session sait qu'elle tourne dans CSM.** Au démarrage, à la reprise, après `/clear` et après un compactage, Claude reçoit le contexte de la session (nom, groupe, dossier, worktree) et les règles de CSM qui s'appliquent : sessions voisines et messages entre elles, ne jamais arrêter CSM ni les autres `claude`, veille, pause et reprise sur une autre machine, messages automatiques (file d'attente, demandes programmées, plafond de quota), mémoire IA, secrets du coffre, commits sans signature, analyse Sonar, Remote Control. Une règle n'apparaît que si elle s'applique. Réglages › Général (activé par défaut).

## [3.85.2] — 2026-12-01
(La 3.85.1 n'a pas été publiée : un test n'était pas à jour.)

### Corrigé
- **« Réduire dans la zone de notification » manquait au clic droit sur une session** : le menu reprenait celui du bouton ⋯ en retirant son dernier élément, qui était devenu cette entrée (et le doublon « Arrêter » restait). L'entrée est de retour en fin de menu, « Arrêter » n'y figure plus qu'une fois. Si l'icône de la zone de notification n'a pas pu être créée, la fenêtre est réduite dans la barre des tâches au lieu de ne rien faire.
### Modifié
- **Skills disponibles** liste aussi les commandes (`~/.claude/commands`, celles du dossier et des plugins), marquées « commande », avec *Lancer* et les raccourcis. Elles étaient déjà synchronisées entre machines (Agents et commandes) mais n'apparaissaient pas dans la fenêtre.

## [3.85.0] — 2026-11-30
### Ajouté
- **Qualité du code : analyse Sonar** (Réglages › Général, ou par session). À la fin de chaque tour, les lignes que Claude vient d'écrire sont analysées avec les règles Sonar ; s'il y a des problèmes, Claude les corrige avant de rendre la main (3 fois au plus par tour, réglable), puis la session attend l'utilisateur avec la liste. Tout se passe sur la machine, sans compte ni serveur : règles Sonar pour Roslyn pour le C# (projet non modifié), via `dotnet build` ou, pour les projets .NET Framework, MSBuild de Visual Studio ; moteur de SonarQube for IDE pour JavaScript, TypeScript, Python, Java, Go, PHP, HTML et XML. Un seul moteur, lancé au besoin, en priorité basse, arrêté après 5 minutes sans analyse. Pastille Sonar dans la barre de la session.
### Corrigé
- Serveur de synchro : beaucoup de sessions supprimées d’un coup (500) pouvaient échouer (erreur 500), le serveur faisait deux requêtes par session. Une seule requête pour toutes maintenant. Déjà déployé sur le serveur public.

## [3.84.3] — 2026-11-30
### Corrigé
- **« Synchro : erreur » (HTTP 500)** : le serveur de synchro public gardait les conversations chiffrées dans Cloudflare R2, désactivé sur le compte. Elles sont maintenant dans la base du Durable Object de chaque espace, incluse dans l'offre Workers gratuite, sans moyen de paiement : au-delà des limites, l'envoi échoue, rien n'est facturé. Place par espace : 900 Mo.
### Ajouté
- Serveur de synchro : stockage interchangeable (`STORE`). Durable Objects par défaut, stockage compatible S3 en secours (Backblaze B2 : 10 Go gratuits), R2 toujours possible. Procédure de bascule dans le README.
- Quand le serveur de synchro repart de zéro (nouvelle « époque » de stockage), l'app renvoie tout ce qu'elle a : conversations, règles, skills, agents, notes de Claude, mémoires et coffre. Avant, seules les conversations étaient renvoyées.

## [3.84.2] — 2026-11-29
3.84.1 n'a pas été publiée (un test de la compilation Windows supposait un comportement propre à macOS et Linux) ; tout ce qui suit est dans cette version.

### Corrigé
- **Historique identique après réouverture d'une session.** En 3.84.0, une session dont le terminal avait été libéré était relue depuis la sortie gardée par le serveur (2 Mo). Pour une session qui redessine beaucoup (indicateur de Claude Code), cela pouvait montrer moins loin en arrière qu'avant. La fenêtre garde maintenant une copie compacte du terminal avant de le libérer (texte, couleurs, ses 10 000 lignes et la position de défilement) ; à la réouverture, elle la réaffiche et le serveur n'envoie que la suite écrite entre-temps. Si une session cachée écrit plus que ce que garde le serveur, un repère le signale à l'endroit du saut.
- Terminaux gardés entiers : les sessions affichées, celles qui attendent une réponse et les **3** dernières ouvertes (6 en 3.84.0). Les autres sont gardées en copie compacte (moins de 1 Mo pour 10 000 lignes). Mesure avec 20 sessions ouvertes l'une après l'autre (`npm run bench`) : page à 235 Mo, contre 591 Mo en 3.83.

## [3.84.0] — 2026-11-28
### Amélioré
- **Fenêtre plus légère avec beaucoup de sessions.** Seuls les terminaux utiles restent en mémoire : les sessions affichées, les 6 dernières ouvertes et celles qui attendent une réponse. Les autres sessions continuent de tourner ; le serveur garde leur sortie et n'envoie à la fenêtre qu'un signal d'activité (pastille « non lu »). Ouvrir une de ces sessions recrée son terminal avec tout son historique. Mesure avec 20 sessions actives (`npm run bench`) :
  - mémoire de la page : 591 → 175 Mo (application entière : 976 → 556 Mo) ;
  - processeur de la page quand toutes les sessions écrivent : 8,9 → 3,6 s pour 15 s ;
  - ouverture de l'app jusqu'à la fin de la relecture des historiques : 2,3 → 0,6 s ;
  - en contrepartie, la première ouverture d'une session qui n'était plus en mémoire prend environ 0,1 s de plus (relecture de son historique).
- **Rechercher dans les sessions** cherche aussi dans les sessions sans terminal en mémoire (recherche faite par le serveur).
- Le client natif, le pilotage à distance et les versions précédentes reçoivent toujours toute la sortie, comme avant.

## [3.83.3] — 2026-11-27
### Corrigé
- **« Reprendre » sous Windows** : le correctif de la 3.83.2 couvre maintenant aussi Claude Code installé par npm (le cas courant sous Windows), lancé par node.exe et cli.js. Pendant sa mise à jour, cli.js disparaît ou change alors que node.exe reste : la session partait quand même et s’arrêtait aussitôt. Elle attend maintenant la fin de la mise à jour, comme sous macOS.
- Un Claude Code présent mais pas encore lançable (fichier verrouillé pendant son remplacement, surtout sous Windows) ne donne plus « Échec du lancement » : nouvel essai toutes les 3 s, 2 min au plus.

## [3.83.2] — 2026-11-27
### Corrigé
- **« Reprendre » ne demande plus plusieurs clics.**
  - Pendant une mise à jour de Claude Code, son programme disparaît un instant et CSM prenait un autre Claude Code de la machine, souvent bien plus ancien (Homebrew, nvm). Celui-ci ne connaît pas les options d'aujourd'hui (Remote Control) : la session s'arrêtait aussitôt. Elle attend maintenant la fin de la mise à jour (« mise à jour de Claude Code… », 2 min au plus) et démarre seule.
  - Une session synchronisée récupère d'abord la dernière version de sa conversation sur l'autre machine. Cette étape n'avait pas de limite et rien ne s'affichait pendant ce temps : la session semblait ne pas réagir. Elle est maintenant limitée à 20 s et affichée (« récupération de la conversation… »).

## [3.83.1] — 2026-11-27
### Modifié
- Filtre **En veille** : il compte maintenant toutes les sessions qui ne tournent pas (arrêtées, en pause ou endormies), et plus seulement celles endormies par la veille automatique. En cours et En veille font donc le total des sessions.

## [3.83.0] — 2026-11-26
### Ajouté
- Filtre **En veille** dans la barre latérale : seulement les sessions endormies.
### Modifié
- Les filtres tiennent sur deux lignes, tous de la même largeur : En cours et En veille, puis Travaillent et Attendent. « Toutes » est retiré : un clic sur le filtre actif le retire et réaffiche toutes les sessions.

## [3.82.2] — 2026-11-26
### Corrigé
- Publication des versions 3.80.0 à 3.82.1 : elles n'avaient pas été publiées, car un test du filtre par état échouait sur macOS (machine de compilation plus lente). Le test attend maintenant que la session soit au repos. Cette version contient toutes leurs nouveautés : filtres Travaillent, Attendent et En cours, proverbes marocains, Alt/Cmd+Entrée pour aller à la ligne, liens du terminal cliquables.

## [3.82.1] — 2026-11-26
### Corrigé
- **Les liens du terminal s'ouvrent de nouveau au clic.** Les versions récentes de Claude Code affichent leurs adresses comme des liens de terminal (OSC 8). Pour ces liens, le terminal demandait une confirmation puis ouvrait une fenêtre vide, que l'app bloquait : rien ne s'ouvrait. Ils s'ouvrent maintenant dans le navigateur comme les adresses écrites en clair (http et https seulement).

## [3.82.0] — 2026-11-26
### Ajouté
- Filtre **En cours** dans la barre latérale : seulement les sessions lancées, quel que soit leur état ; les sessions arrêtées, en pause ou en veille sont masquées. Il rejoint Toutes, Travaillent et Attendent, avec son nombre.

## [3.81.0] — 2026-11-25
### Ajouté
- **Proverbes marocains** dans les messages d'attente en darija : 26 proverbes (« Li fatek blila fatek b7ila… », « Li bgha l3ssel yssber l9riss nhel… », « Dreb l hdid ma hdou skhoun… »), soit 235 messages en tout.
- **Retour à la ligne dans le message à Claude** : Alt+Entrée (Windows et Mac) ou Cmd+Entrée (Mac) va à la ligne sans envoyer le message, comme Option+Entrée dans un terminal.

## [3.80.0] — 2026-11-25
### Ajouté
- **Filtre par état dans la barre latérale** : Toutes, Travaillent ou Attendent, avec le nombre de sessions de chaque état, comme dans l'app native. Les groupes sans session correspondante sont masqués, et le choix est gardé d'une ouverture à l'autre. Il est masqué en barre latérale compacte.

## [3.79.1] — 2026-11-25
### Modifié
- Messages d'attente en darija : nouvelle liste de 209 messages, classés en darija de développeur, humour marocain, messages courts, humour IT (SQL, API, Git, Docker), autodérision et darija dramatique. Les mots vulgaires de la liste précédente sont retirés.

## [3.79.0] — 2026-11-24
### Ajouté
- **Coffre : tokens de services**. Nouveau type « Token d'un service » avec 26 services prêts, dont Turso (jeton et URL de la base), GitHub, GitLab, Cloudflare, OpenAI, Gemini, Mistral, OpenRouter, Groq, Hugging Face, Supabase, Neon, Vercel, Netlify, Fly.io, Railway, Firebase, Expo, Stripe, Sentry, Postman, et des bots Discord, Telegram et Slack.
  - Le nom et la variable d'environnement que lisent leur CLI et leurs SDK sont préremplis, par exemple `TURSO_AUTH_TOKEN` ou `GH_TOKEN`. « Autre service… » laisse choisir la variable.
  - Comme les autres secrets, le token est gardé par le système, partagé chiffré entre tes machines et donné aux sessions de l'app par sa variable. Sous Windows, les nouveaux terminaux le reçoivent aussi.
  - **Sur tes autres machines**, la variable d'un service de la liste est posée toute seule, sans « Utiliser ici aussi ». C'est aussi le cas des tokens déjà reçus. Une variable inconnue attend toujours ton accord.
- **Messages d'attente en darija** : 15 de plus (« Kan9elleb… », « Nchoufou… », « Rah jay… », « T9ad inchallah… », « Wa9ila l9itha… », « Merge conflict? Allah yster… », « Fin mchaw les logs?… »…), 127 en tout.

## [3.78.0] — 2026-11-24
### Ajouté
- **Messages d'attente de Claude en darija marocaine** (Réglages › Général, activé par défaut) : pendant que Claude travaille, « Polishing… » ou « Thinking… » deviennent « Kan-khemem a sahbi… », « Sber m3aya chwia… », « Kan7fer f had lcode… », « Had lbug 3endo contrat CDI… », parmi 34. CSM passe le réglage `spinnerVerbs` de Claude Code à chaque session ; décoché, ce sont les messages d'origine. Les sessions ouvertes le prennent à leur prochaine relance.

## [3.77.0] — 2026-11-24
### Modifié
- **Toutes les sessions joignables (Remote Control), activé par défaut** : chaque session, anciennes comprises, est lancée avec Remote Control dès qu'un compte claude.ai est connecté. Rien n'est ajouté avec une clé API. Elle reçoit ainsi les messages des sessions de tes autres machines synchronisées : Claude Code ne joint une session d'une autre machine que par Remote Control. Elle reste aussi pilotable depuis l'app Claude et claude.ai/code. Une session s'en retire par clic droit, et la case se décoche dans Réglages › Général. La veille reste possible : endormie, la session reçoit le message à son réveil.

## [3.76.0] — 2026-11-24
### Ajouté
- **Faire confiance au dossier de chaque session** (Réglages › Général, activé par défaut) : Claude Code ne demande plus « Do you trust the files in this folder? » au lancement d'une session, quel que soit le dossier. Avant chaque lancement, CSM inscrit le dossier comme approuvé dans la configuration de Claude Code (`~/.claude.json`, ou celle de `CLAUDE_CONFIG_DIR`), sans toucher au reste du fichier.
- **Accepter les messages entre sessions** (Réglages › Général, activé par défaut) : les sessions de l'app reçoivent les messages de tes autres sessions (SendMessage) même si leurs modes d'autorisation diffèrent, par exemple une session en bypass et une en auto. Avant, Claude Code les retenait (« message held by the receiving session ») jusqu'à expiration. Le réglage `crossSessionInbound: "accept"` est passé à chaque session ; ce qu'un message demande reste soumis aux autorisations habituelles. Les sessions ouvertes le prennent à leur prochaine relance.

### Modifié
- **Une session fermée sur une autre machine est fermée ici aussi**, même si elle tourne ici. Si Claude est en train de répondre, elle est fermée à la fin de la réponse en cours, 15 min au plus. Avant, elle restait ouverte ici et était renvoyée aux autres machines, où elle réapparaissait.

- **Redémarrage de l'app plus léger** (mise à jour, reboot) : une session au repos qui n'est pas affichée reste en veille au lieu d'être relancée, et se réveille quand tu l'affiches ou lui envoies un message. Avant, toutes repartaient ensemble : des dizaines de Claude et de hooks lancés d'un coup saturaient la machine, et des hooks de démarrage échouaient (« SessionStart:resume hook failed »). Restent relancées les sessions affichées, « Ne jamais mettre en veille », Remote Control, ou avec une file d'attente ou un premier prompt. Sans effet si la veille est sur « jamais ».

### Retiré
- « Quitter et arrêter toutes les sessions » (menu de la zone de notification) : Fermer arrête une session et la retire partout, et Quitter laisse les sessions tourner.

## [3.75.0] — 2026-11-23
### Ajouté
- **Veille des sessions** (Réglages › Général, 30 min par défaut) : une session au repos depuis le délai choisi (15 min à 4 h, ou jamais) est mise en veille. Son Claude est arrêté et libère sa mémoire (100 à 500 Mo chacun), la carte reste dans la liste avec la mention « en veille ». Elle reprend sa conversation dès qu'on l'affiche, qu'on lui envoie un message (envoi direct ou groupé, file d'attente, tâche programmée) ou qu'on la reprend. Jamais mise en veille : une session qui travaille, attend une réponse, a une file d'attente ou une commande encore en cours (lancée par Claude en arrière-plan), affichée dans une fenêtre (ici ou chez un pilote), verrouillée, ouverte à l'app Claude (Remote Control) ou réglée sur « Ne jamais mettre en veille » (clic droit). Clic droit › « Mettre en veille » le fait tout de suite.
- **Mémoire presque pleine** (activé par défaut) : quand l'ordinateur manque de mémoire (macOS : peu de mémoire libre ou swap plus grand que la moitié de la mémoire), les sessions au repos depuis le plus longtemps (au moins 5 min) sont mises en veille sans attendre le délai, trois à la fois.

### Modifié
- **Fermer retire la session partout** : sur toutes tes machines synchronisées, pas seulement sur celle-ci. Comme avant, elle est d'abord mise en pause, sa mémoire enregistrée et sa conversation synchronisée ; la conversation reste dans l'Historique. Une machine où elle tourne encore la garde. « Supprimer… » disparaît du menu, qui faisait doublon ; le choix du worktree (garder, fusionner, supprimer) passe par Fermer.
- Rattrapage à la mise à jour : les sessions fermées sur une machine avant cette version, restées « en pause » sur les autres, y sont retirées aussi, sauf celles reprises ou modifiées ailleurs depuis.

## [3.74.2] — 2026-11-20
### Corrigé
- Pilotage à distance : une machine endormie (veille, capot fermé) ou coupée du réseau sans fermeture restait « en ligne » pour le serveur de synchro. Le pilote attendait 15 s puis recevait « la machine ne répond pas ». Le serveur ne retient plus une connexion sans signal de vie depuis 75 s : la machine est annoncée hors ligne tout de suite. Le pilote passe aussi toujours par la connexion la plus récente de la machine, pas par une ancienne restée en mémoire, et la fermeture tardive d'une ancienne connexion ne coupe plus les pilotes de la nouvelle.

### Ajouté
- Machine pilotable gardée éveillée : tant que le pilotage à distance est autorisé, CSM empêche la mise en veille automatique (inactivité). L'écran peut s'éteindre ; capot fermé, macOS endort quand même un portable sauf sur secteur avec un écran externe.

## [3.74.1] — 2026-11-18
### Modifié
- token-optimizer désinstallé au lancement de l'app (puis toutes les 6 h) s'il est là : son service en arrière-plan (tableau de bord : launchd sur macOS, Planificateur de tâches sous Windows, systemd sous Linux) arrêté par son propre désinstalleur puis retiré par nom, le plugin désinstallé de Claude Code, sa marketplace retirée et ses données supprimées. La synchro des plugins ne le réinstalle plus jamais depuis une autre machine.

## [3.74.0] — 2026-11-18
### Ajouté
- **RTK fourni avec CSM** (Réglages › Général, activé par défaut) : l'app télécharge RTK (rtk-ai/rtk, édition `rtk-oss` sous Apache-2.0) depuis ses versions publiées, vérifie son empreinte SHA-256, le range dans son dossier de données et le met à jour chaque jour. Son hook `rtk hook claude` est ajouté aux réglages de chaque session, nouvelle ou ancienne, à son lancement ou à sa reprise, avec `rtk` dans le PATH de la session ; rien n'est écrit dans `~/.claude`. Les sessions ouvertes au premier téléchargement sont relancées dans leur conversation à la fin de leur tour. Un hook RTK déjà présent dans `~/.claude/settings.json` n'est pas doublé.

### Retiré
- Option « Utiliser token-optimizer à la place de RTK » et vérification `/token-optimizer:quick` au lancement des sessions (3.73) : l'app n'installe plus le plugin token-optimizer et ne touche plus à RTK.

## [3.73.0] — 2026-11-14
### Ajouté
- Vérification rapide **token-optimizer** au lancement : si le plugin token-optimizer est installé pour Claude Code, chaque nouvelle session reçoit `/token-optimizer:quick` en premier message (bilan du contexte en 10 lignes). Jamais à la reprise d'une conversation, ni pour un modèle qui a son propre premier message, ni pour une session d'extension. Se coupe dans Réglages (« Vérification rapide token-optimizer au lancement des nouvelles sessions »).
- Réglage **« Utiliser token-optimizer à la place de RTK »** (coupé par défaut) : installe le plugin token-optimizer s'il manque et retire RTK s'il est installé (son hook dans `~/.claude/settings.json`, la ligne `@RTK.md` de `CLAUDE.md`, le programme `rtk`). Tout est mis de côté dans le dossier de sauvegarde de l'app, rien n'est effacé ; un autre programme nommé `rtk` n'est jamais touché. Vérifié au démarrage puis toutes les 6 h.

## [3.72.2] — 2026-11-12
### Corrigé
- Synchro : une session fermée sur une machine (**Fermer**) n'y revenait jamais, même reprise, renommée et utilisée tous les jours sur une autre machine : elle restait invisible là où on l'avait fermée, avec sa conversation. Elle revient maintenant dès qu'elle est reprise ailleurs (plus en pause). Les sessions déjà fermées sont réexaminées une fois au premier lancement.
- Mise à jour sur macOS : un téléchargement coupé par le réseau (Wi-Fi ou VPN qui change, connexion réinitialisée) n'était retenté qu'au contrôle suivant, 30 minutes plus tard. Jusqu'à 3 nouveaux essais partent maintenant dans la minute.

## [3.72.1] — 2026-11-11
### Corrigé
- Pilotage à distance : la machine pilotée ne gardait plus sa connexion au serveur après une coupure silencieuse (veille, changement de réseau ou de VPN). Elle se croyait connectée, le serveur ne la voyait plus : tous les pilotes étaient refusés (navigateur : « Connexion interrompue (réseau). Nouvel essai dans 5 s… ») jusqu'au redémarrage de CSM. Elle envoie maintenant un signal de vie toutes les 30 s et refait la connexion après 75 s sans réponse.

## [3.72.0] — 2026-11-11
### Ajouté
- **Claude in Chrome dans toutes les sessions** (Réglages › Général, activé par défaut) : chaque session est lancée avec `--chrome`, y compris les sessions créées avant, à leur prochain lancement ou reprise. L'option n'est jamais enregistrée dans les arguments de la session. `--no-chrome` dans les arguments d'une session l'exclut. Rien n'est ajouté si la version de Claude Code ne connaît pas `--chrome`.

## [3.71.4] — 2026-11-06
### Corrigé
- Mise à jour sur macOS : une installation lancée deux fois en même temps (version prête au lancement, puis bouton **Redémarrer pour mettre à jour** pendant l'arrêt du serveur) faisait tourner deux scripts de remplacement qui se détruisaient l'un l'autre : l'app disparaissait du dossier Applications et il fallait réinstaller le `.dmg` à la main. Une seule installation part désormais, quel que soit le déclencheur, et le script de remplacement refuse de tourner en double. Aucune recherche de version ne vide plus le dossier d'attente pendant une installation.
- Empaquetage macOS (CI) : nouvel essai quand `hdiutil` n'arrive pas à éjecter l'image du `.dmg`.

## [3.71.3] — 2026-11-05
Publie les correctifs des 3.71.1 et 3.71.2 (builds Windows en échec sur des tests fragiles).

### Tests
- Mémoire IA, une fiche par sujet : le test attend la mise à jour de la fiche de la session, écrite après celle de l'ancien sujet.

## [3.71.2] — 2026-11-05
Non publiée (build Windows en échec sur un test).

### Tests
- Pilotage à distance : l'ouverture est réessayée si le relais n'est pas encore prêt juste après la publication de la machine (502 sur un runner lent).

## [3.71.1] — 2026-11-05
### Corrigé
- Barre latérale : le bouton Skills passe en haut, à droite de « Rechercher, agir… » ; dans le pied, « Historique » n'est plus tronqué (boutons-icônes resserrés). Si la barre est trop étroite pour tout, Historique passe en icône seule (nom en info-bulle) au lieu d'un mot coupé ou d'un bouton poussé hors de la barre.

## [3.71.0] — 2026-11-05
### Modifié
- **Skills disponibles : une fenêtre à part**, plus un onglet du panneau de la session (qui laissait croire à la liste des skills utilisés par la session). Bouton **Skills** dans la barre latérale, <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>K</kbd>, ⋯ › Skills disponibles. Elle liste tous les skills utilisables dans CSM : personnels, plugins activés, puis ceux du dossier de la session active ; **Lancer** écrit `/nom` dans la session active et ferme la fenêtre. Raccourcis <kbd>Ctrl</kbd>+<kbd>Maj</kbd>+<kbd>1</kbd>…<kbd>9</kbd> et palette (`@`) inchangés.

### Corrigé
- Pied de la barre latérale : le libellé « Historique » se resserre au lieu de pousser le dernier bouton hors de la barre.

## [3.70.1] — 2026-11-05
Première publication de l'onglet Skills (la 3.70.0 n'a pas été publiée : build Windows en échec).

### Tests et build
- Build : Electron vérifié après l'installation et retéléchargé s'il manque (téléchargement raté en silence sur le runner Windows).
- Coffre : le PAT Azure DevOps de la machine (variable `AZURE_DEVOPS_PAT` du compte) n'est plus transmis aux sessions de test, qui l'auraient reçu à la place du choix du coffre.
- Synchro de la configuration de Claude : « liste lue une fois par synchro » compte les tours réellement faits (la synchro automatique pouvait s'intercaler et faire échouer le test au hasard). L'état de la synchro donne le nombre de tours complets (`rounds`).

## [3.70.0] — 2026-11-05
### Ajouté
- **Skills de la session** (onglet **Skills** du panneau, <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>K</kbd>, ⋯ › Skills de la session) : tous les skills que Claude Code connaît dans la session (pas les commandes `commands/*.md`), avec ce que fait chacun, rangés par provenance (ce dossier, personnels, un groupe par plugin activé). Recherche ; **Lancer** écrit `/nom ` dans la saisie, sans valider. Les plugins coupés (réglages de Claude Code ou du dossier, claude-mem quand la mémoire IA est active) n'apparaissent pas.
- **Raccourcis de skills** : le bouton ⌨ range un skill sur <kbd>Ctrl</kbd>+<kbd>Maj</kbd>+<kbd>1</kbd>…<kbd>9</kbd> (depuis le terminal aussi ; <kbd>Ctrl</kbd> sur Mac, où <kbd>⌘</kbd>+<kbd>Maj</kbd>+<kbd>3</kbd>/<kbd>4</kbd>/<kbd>5</kbd> sont les captures d'écran). Les raccourcis sont rappelés en haut de l'onglet.
- Palette (<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>K</kbd>) : section **Skills** ; le préfixe `@` n'affiche qu'eux.

## [3.69.5] — 2026-11-04
### Corrigé
- Le bouton ☰ de la version mobile apparaissait aussi sur ordinateur, à gauche du nom de la session.

### Documentation
- Site : section « Nouveautés 3.61 → 3.69 », blocs « Mémoire IA » et « Sur téléphone » avec leurs captures ; toutes les captures refaites (chemin propre, sans message d'accueil). README : captures de la mémoire IA et de la version mobile.

## [3.69.4] — 2026-11-04
### Corrigé
- **Anciennes sessions de la mémoire IA : plus rapide et suivi visible.** La suivante part 15 s après la fin de la précédente (au lieu d'une par minute au plus) ; les sessions déjà analysées entre-temps sont passées sans attendre. Réglages › Général montre en direct la session en cours d'analyse, ce qu'il reste, et la raison d'une pause (quota 5 h au-dessus de 70 %, analyse d'une session en cours).
- Build : test des sauvegardes de la synchro qui lisait la taille d'une copie en train d'être effacée.

## [3.69.3] — 2026-11-04
### Corrigé
- Réglages › Mémoire : un seul défilement, celui de la page (la liste des fiches et celle des observations avaient chacune le leur). L'explication et les filtres (source, recherche, dossier) restent épinglés en haut.

## [3.69.2] — 2026-11-04
### Modifié
- Plus d'encart « Mémoire IA » par-dessus le terminal au démarrage : il répétait le résumé que Claude Code affiche désormais en couleurs dans le terminal, et en cachait une partie. Le détail reste dans l'onglet Mémoire du panneau.

## [3.69.1] — 2026-11-04
### Corrigé
- Build Windows : le test de l'export Markdown lisait le fichier avant la fin de son écriture (vide sur une machine lente). Cette version publie enfin tout ce qui est décrit en 3.68.1 à 3.69.0.

## [3.69.0] — 2026-11-04
### Modifié
- **Résumé au démarrage : la session active seulement, en couleurs.** Il ne montre plus les dernières sessions du dossier, mais la mémoire de la conversation que tu ouvres : le sujet en cours puis les sujets terminés, où on en est, la suite, les choses à faire et les décisions. Dans le terminal, il est en couleurs, comme claude-mem. Une session pas encore analysée n'affiche rien. Les autres sessions du dossier restent dans l'onglet Mémoire du panneau.
- Contient aussi tout ce qui est décrit en 3.68.1 à 3.68.4 (versions non publiées : builds macOS bloqués chez GitHub).
## [3.68.4] — 2026-11-04
### Corrigé
- Build : un test de la mémoire IA échouait sur les machines de GitHub chargées (signal de fin de tour arrivé tard) ; il demande maintenant l'analyse lui-même. Cette version contient tout ce qui est décrit en 3.68.1 à 3.68.3.

## [3.68.3] — 2026-11-04
### Corrigé
- Build macOS fait sur une machine Mac Intel de GitHub : les Mac arm64 étaient saturés, le job n'était jamais attribué et la 3.68.1 comme la 3.68.2 n'ont pas pu être publiées. L'app reste produite pour les Mac Apple Silicon et Intel. Cette version contient tout ce qui est décrit en 3.68.1 et 3.68.2.

## [3.68.2] — 2026-11-04
### Corrigé
- **Pilotage depuis un navigateur (téléphone) : « connexion fermée ».** La page n'expliquait pas pourquoi. Elle le dit maintenant : machine hors ligne (CSM fermé, ordinateur en veille, redémarrage pour une mise à jour) ou réseau coupé. À l'ouverture, elle réessaie seule toutes les 5 s pendant 2 minutes, et elle se reconnecte dès que le navigateur du téléphone revient au premier plan.
- Téléphone : le bandeau « Pilotage à distance · Se déconnecter » ne cache plus le nom de la session (bande au-dessus de l'interface).
## [3.68.1] — 2026-11-04
### Corrigé
- **Molette dans Claude Code plein écran** (`"tui": "fullscreen"`) : quand le terminal avait perdu le suivi de la souris (interface rechargée), la molette faisait défiler l'historique des demandes au lieu de la conversation. Elle part maintenant comme une molette, ce que Claude Code attend.
- Panneau latéral : les onglets passent sur deux lignes au lieu d'être coupés à droite ; dans l'onglet Mémoire, la flèche d'un sujet est à côté de son titre.
- Encart Mémoire IA : l'état et la suite des sessions sont moins écourtés.
## [3.68.0] — 2026-11-04
### Ajouté
- **Version mobile** (pilotage depuis le navigateur d'un téléphone, et fenêtre de moins de 760 px de large) :
  - la liste des sessions passe dans un tiroir (bouton ☰) et une seule session s'affiche ;
  - la barre ne garde que les icônes ; les fenêtres et le panneau prennent tout l'écran ;
  - une zone de saisie en bas envoie le texte à Claude, avec les touches qui manquent au clavier du téléphone : Échap, Tab, Maj+Tab, flèches, Ctrl+C, Entrée ;
  - le terminal ne prend plus le focus à l'ouverture d'une session, pour que le clavier du téléphone ne couvre pas l'écran.
## [3.67.1] — 2026-11-04
### Corrigé
- **Résumé de la mémoire IA au démarrage, bien visible.** Claude Code ne le montrait qu'en une ligne sous sa barre d'état, vite effacée au réaffichage. L'app l'affiche maintenant elle-même, dans un encart « Mémoire IA » en haut à droite du terminal : sessions récentes du dossier, où elles en sont, la suite, les choses à faire, et un bouton « Détail » vers le panneau Mémoire. L'encart se ferme avec ✕, dès que Claude se met au travail, ou au bout de 2 minutes.
- **claude-mem n'est plus proposé à la désactivation.** Il reste actif dans Claude Code hors de l'app (console, terminal) ; seules les sessions de l'app le coupent et utilisent la mémoire IA.
## [3.67.0] — 2026-11-04
### Ajouté
- **Mémoire IA visible dans le terminal.** Comme claude-mem, un résumé s'affiche au démarrage de la session (nouvelle session, reprise, `/clear`). Il donne les 5 dernières sessions du dossier, avec leur sujet, où elles en sont, la suite, et les choses à faire.
- **Onglet « Mémoire » du panneau latéral** (⋯ › Mémoire de la session) : la mémoire IA de la session, rangée. Le sujet en cours, puis les sujets terminés, avec la demande, où on en est et la suite ; les observations sont groupées par type. L'onglet montre l'état de l'analyse et les dernières sessions du dossier, avec un bouton « Analyser maintenant ». Il se met à jour dès qu'une fiche est écrite.

### Corrigé
- **Copier depuis le terminal** : un paragraphe copié arrivait haché, parce que Claude Code coupe ses lignes à la largeur de la fenêtre ; le retrait et les espaces de fin passaient aussi. Les lignes coupées sont maintenant recollées, le retrait et les espaces de fin retirés ; le code et les listes gardent leurs lignes. Clic droit › « Copier tel quel » donne la sélection brute.
- Windows : <kbd>Ctrl</kbd>+<kbd>Maj</kbd>+<kbd>C</kbd> et <kbd>Ctrl</kbd>+<kbd>Inser</kbd> copient, <kbd>Maj</kbd>+<kbd>Inser</kbd> colle. Avant, <kbd>Ctrl</kbd>+<kbd>Maj</kbd>+<kbd>C</kbd> était envoyé à Claude.
## [3.66.3] — 2026-11-03
### Corrigé
- **Pilotage : quitter rompt la connexion.** « Revenir sur cette machine » laissait le tunnel ouvert (et le signe de vie de la 3.66.2 le gardait en vie) : la machine pilotée gardait son bandeau « Pilotée à distance ». « Revenir » ferme le tunnel ; une fenêtre qui quitte la machine pilotée (autre page, fenêtre fermée) le ferme en 3 s ; un tunnel dont aucune fenêtre ne se sert est fermé au bout d'une minute.
- Menu « Piloter une autre machine » : sous son bouton, à largeur fixe (il prenait toute la largeur de la fenêtre).

## [3.66.2] — 2026-11-03
### Corrigé
- **Bandeau « Pilotée à distance » resté affiché** après la fin d'un pilotage : quand le relais perdait l'avis de fermeture, la machine pilotée croyait le pilote toujours là. Les pilotes (CSM et navigateur) envoient un signe de vie toutes les 30 s ; un pilote muet depuis 2 minutes est retiré. « Couper » retire aussi tout de suite les pilotes restés affichés.

## [3.66.1] — 2026-11-03
### Corrigé
- **CSM figé pendant une réanalyse** (Windows surtout) : la mémoire IA lisait et décodait la conversation par blocs de 32 Mo (pic de mémoire au-delà de 500 Mo, serveur qui ne répond plus plusieurs secondes). Lecture par blocs de 4 Mo avec une pause entre deux : sur une conversation de 200 Mo, 27 ms de blocage au plus par bloc au lieu de 195 ms.

## [3.66.0] — 2026-11-03
### Ajouté
- **Mémoire IA : une fiche par sujet.** Une longue session passe d'un sujet à l'autre ; quand Haiku voit que la suite traite d'un autre sujet, le précédent devient une fiche à part (résumé et observations), au lieu de finir en observations d'une seule fiche titrée d'après le dernier sujet. **Réanalyser par sujets** (Réglages › Mémoire, fiche d'une session) reprend une conversation depuis le début pour la découper.
### Corrigé
- Une conversation n'est plus analysée par deux machines : seulement par celle où Claude la fait tourner (la copie apportée par la synchro n'est pas réanalysée ailleurs, quota compté une fois ; les anciennes sessions d'une autre machine non plus).

## [3.65.2] — 2026-11-03
### Changé
- **Mémoire IA quasi en temps réel** : une session de l'app reste souvent ouverte des heures et n'était presque jamais analysée (25 minutes d'inactivité, ou sa fin). Analyse maintenant 3 minutes après une réponse de Claude, et au plus 20 minutes après le premier échange non analysé, même si la session travaille sans arrêt ; seule la partie nouvelle part chez Haiku.

## [3.65.1] — 2026-11-03
### Corrigé
- Pilotage à distance : plus de faux bandeau « Le serveur tourne une ancienne version » pendant une reconnexion du tunnel (prendra effet quand la machine pilotée aura la version suivante).
- Pilotage à distance : après « Couper » sur la machine pilotée, le navigateur revient au mot de passe et ne se reconnecte plus (l'interface encore affichée rouvrait le tunnel à sa requête suivante, et la machine se voyait de nouveau pilotée) ; dans CSM, le bandeau annonce la coupure.
- Accès web au pilotage : « Se déconnecter et oublier » reconnectait au lieu de revenir au mot de passe (la page n'était pas rechargée, seul le fragment de l'adresse restant le même).

## [3.65.0] — 2026-11-03
### Ajouté
- **Anciennes sessions dans la mémoire IA** : Réglages › Général › *Mémoire IA* › « Analyser les anciennes sessions » fait passer chez Haiku les sessions de la mémoire intégrée d'avant la 3.62 (celles dont la conversation est sur cette machine), une à la fois, une par minute au plus, les plus récentes d'abord, en pause au-delà de 70 % du quota 5 h ; liste gardée d'un lancement à l'autre, « Arrêter » la vide.

## [3.64.4] — 2026-11-03
### Corrigé
- **Plus aucune mise à jour proposée depuis la 3.59.1** (Mac et Windows) : le module des mises à jour lisait l'adresse des versions dans la section « build » de package.json, absente de l'app empaquetée ; il plantait au lancement, sans rien écrire (« Recherche de mises à jour… » sans fin). L'adresse est fixe ; une erreur de ce module est désormais écrite dans update.log ; test du module chargé comme dans l'app empaquetée. **Depuis la 3.59.1 à 3.64.3, installer la 3.64.4 à la main une fois** (.dmg ou .exe de la page des versions) ; les suivantes viendront seules.

## [3.64.3] — 2026-11-03
### Corrigé
- **Mises à jour plus proposées** : une vérification lancée au démarrage sans réseau (réveil de l'ordinateur) attendait une réponse pour toujours, et bloquait toutes les suivantes (« Recherche de mises à jour… » sans fin, bouton sans effet). Chaque requête a maintenant un délai (30 s, 10 min pour le téléchargement), et une vérification restée en suspens est abandonnée.

## [3.64.2] — 2026-11-03
### Corrigé
- **Compilation des applications** (Mac, Windows) en échec depuis la 3.62 : les versions 3.62 à 3.64.1 n'avaient pas été distribuées. Le message d'accueil de la mémoire IA, en bas à droite, couvrait le bouton « Envoyer » de la vue partagée : il s'affiche maintenant en haut à droite. Tests de l'application mis à jour (mémoire IA cochée par défaut, message d'accueil vu une seule fois).

## [3.64.1] — 2026-11-03
### Corrigé
- **Session en double après la saisie d'un code de synchro** : une session créée juste après avoir saisi un nouveau code apparaissait deux fois (« créée sur <cette machine> »). La remise à zéro liée au changement de code n'arrivait qu'au cycle suivant, après un premier envoi de la session ; elle se fait maintenant tout de suite, avant toute attribution d'identité (défaut présent depuis la 3.8, vérifié contre le vrai serveur de synchro).

## [3.64.0] — 2026-11-03
### Ajouté
- **Pilotage à distance d'une machine** : depuis CSM sur une autre machine de l'espace (bouton 🖥 de la barre latérale, palette), toute la fenêtre affiche et pilote le CSM d'une machine qui l'autorise (Réglages › Synchronisation › *Pilotage à distance*, coupé par défaut) : sessions, terminaux en direct, nouvelles sessions, réglages, coffre. Claude continue de tourner sur la machine pilotée.
- **Depuis un navigateur sans CSM** : lien personnel et mot de passe (12 caractères au moins, vérifié dans le navigateur, 10 essais par heure).
- Chiffré de bout en bout par le relais du serveur de synchro (Durable Object) : clés par connexion, rejeu refusé, aucun port ouvert. Interrupteur, mot de passe web, code de synchro et arrêt de l'app restent réservés à la machine elle-même. Bandeau « Pilotée à distance depuis … · Couper » ; qui a tapé en dernier dans chaque session.
- Worker : relais `/relay`, accès web `/web-access`, `/web/unlock` (essais limités), `/web/relay`, page `/web` ; table `csm_web`.
- Défense en profondeur (un pilote a aussi un terminal sur la machine pilotée) : le code de synchro n'est jamais renvoyé à un pilote ; réservés à la machine elle-même en plus : connexion de Claude Code, extensions, plugins, règles et skills reçus, export / import `.csmx`, verrouillage d'une session, ouverture d'un éditeur ; un navigateur ne lit pas les valeurs du coffre. Trames chiffrées envoyées et reçues dans l'ordre (file par connexion), gros messages découpés (replay des terminaux), morceaux bornés ; essais du mot de passe web comptés de façon atomique ; la fenêtre n'ouvre que le mandataire annoncé par CSM.

## [3.63.0] — 2026-11-03
### Ajouté
- **Coffre des PAT et secrets** (bouton 🔑 de la barre latérale, palette) : PAT Azure DevOps et secrets gardés par le système (trousseau macOS, DPAPI sous Windows), jamais réaffichés (« Copier » après confirmation).
- **PAT choisi selon le projet** : organisation Azure DevOps tirée du remote git du dossier ; les PAT du coffre sont essayés en arrière-plan (connexion anonyme = refusé) et le premier accepté est gardé et partagé ; donné aux sessions dans `AZURE_DEVOPS_PAT` et `AZURE_DEVOPS_EXT_PAT`. Avertissement avec le lien de création si aucun ne marche. PAT par défaut et PAT par dossier.
- Cibles facultatives (service du trousseau, variable d'environnement de l'utilisateur) ; une valeur changée hors de l'app y est reprise et diffusée.
- Sécurité (revue) : valeurs transmises au trousseau par l'entrée standard de `security` (jamais sur une ligne de commande visible par `ps`), messages d'erreur sans les arguments ; un PAT n'est donné qu'aux dépôts d'une organisation qui l'accepte (ou au dossier choisi à la main) ; une cible reçue d'une autre machine n'est posée qu'avec ton accord, sauf `AZURE_DEVOPS_*` et secrets demandés par une extension activée ; une cible occupée par un autre outil n'est jamais écrasée sans confirmation ; écritures des valeurs une par une, fichier illisible jamais réécrit par-dessus ; réception retentée après un échec.
- Synchro chiffrée du coffre (`syncSecrets`), sans jamais écraser : conflit montré quand une valeur a changé des deux côtés ; suppressions propagées. Import des PAT déjà présents proposé une fois.
### Changé
- Mémoire IA : une session verrouillée par mot de passe n'est ni analysée, ni cherchable par Claude, ni donnée au démarrage tant qu'elle reste verrouillée.
- Worker de synchro : éléments du coffre (`sec-`) gardés par le ménage nocturne.

## [3.62.0] — 2026-11-03
### Ajouté
- **Mémoire IA des sessions** (cochée par défaut, rien à faire) : à la fin de chaque session lancée par l'app (ou après 25 minutes d'inactivité), Haiku (`claude -p`, ton abonnement) écrit un résumé fiable (sujet, demande, où on en est réellement, prochaine étape) et jusqu'à 15 observations typées (décisions, corrections, découvertes, changements, à faire, préférences). Seule la suite d'une session reprise est analysée. Une analyse à la fois, reportée près de la limite du quota, suspendue après 3 échecs.
- Contexte de démarrage court (4 000 caractères au plus) : notes « À retenir », 5 sessions récentes du dossier, puis décisions et choses à faire.
- Serveur MCP **csm-memoire** passé à chaque session de l'app : Claude cherche dans toute la mémoire (outils `chercher`, `details`, `chronologie`), toutes machines confondues.
- Fiches partagées chiffrées par la synchro (préfixe `ob-`, le serveur ne voit rien) ; « Oublier » propagé.
- Réglages › Mémoire › *Mémoire IA* : chercher, renommer, retirer une observation, analyser maintenant, oublier. Message d'accueil unique avec « Couper ».
### Changé
- claude-mem remplacé : la mise à jour repasse une seule fois sur la mémoire intégrée, claude-mem est coupé pour les sessions de l'app et l'app propose de le désactiver dans Claude Code s'il est installé. Un choix claude-mem reçu d'une machine en version antérieure est ignoré.
- La dernière réponse d'une session qui n'est qu'un message d'erreur (API surchargée, interruption) n'est plus présentée comme « où on en est ».
- Worker de synchro : les fiches de la mémoire IA (`ob-`) sont gardées par le ménage nocturne et comptées avec la mémoire.
- Robustesse (revue) : une fiche oubliée ou corrigée pendant une analyse n'est jamais écrasée ; une fiche reçue d'une autre machine n'est pas ré-analysée depuis le début (date de la dernière ligne analysée) ; transcripts lus par fenêtres de 32 Mo, lignes énormes ignorées ; Windows : `claude.cmd` (installation npm) lancé par son `cli.js` ; quota périmé ignoré ; sessions inactives reprogrammées après un redémarrage ; fiche effacée par un ancien Worker renvoyée.

## [3.61.0] — 2026-11-03
### Amélioré
- **Conversations deux fois plus légères sur le serveur de synchro** : compression brotli au lieu de gzip avant chiffrement (mesure sur de vraies conversations : 19 % de la taille d'origine au lieu de 39 %, et plus rapide). Cela garde l'espace de synchro dans l'offre gratuite de Cloudflare et permet des conversations deux fois plus longues sous la limite de 40 Mo.
- Compatibilité : les conversations gzip déjà envoyées restent lues ; le brotli n'est écrit que si toutes les machines vues depuis 30 jours sont en 3.61 ou plus (version publiée par chaque machine). Variable `CSM_SYNC_BROTLI=0` pour le désactiver.

## [3.60.1] — 2026-11-02
### Tests
- Test de synchro « une relance n'écrase jamais le travail d'une autre machine » rendu indépendant de la synchro automatique (version partielle envoyée entre une question et sa réponse). La 3.60.0 n'a pas été publiée (compilation macOS en échec sur ce test).

## [3.60.0] — 2026-11-02
### Corrigé
- **Le terminal ne défilait plus** : Claude Code (2.1.31x) essaie un nouvel affichage plein écran (écran alternatif, souris prise) ; dans le terminal de l'app, la molette ne faisait plus défiler, et l'historique gardé, la recherche dans les terminaux et la discussion d'avant une compaction ne fonctionnaient plus. Les sessions sont lancées en affichage classique (`CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN=1`).
### Ajouté
- Réglages › Terminal › **Affichage classique de Claude Code** (coché par défaut) ; décoché, le plein écran de Claude Code. Sessions ouvertes : relance proposée.

## [3.59.1] — 2026-11-02
### Corrigé
- Windows : le serveur pouvait s'arrêter net (corruption mémoire 0xC0000374) au redémarrage d'une session, le même terminal étant arrêté deux fois ; un terminal n'est désormais arrêté qu'une fois.
- Export Markdown : si le dossier Téléchargements est introuvable, la boîte d'enregistrement s'ouvre sur le dossier personnel au lieu d'échouer.
- Tests rendus fiables sous Windows (fins de ligne, délais de la synchro, centre d'attention).

## [3.59.0] — 2026-11-02
Analyse complète de l'app : 41 anomalies corrigées, chacune avec un test.
### Sécurité
- **Mises à jour signées** : les `latest*.yml` (empreintes des installeurs) sont signés à la compilation (ed25519, clé du projet) ; l'app vérifie la signature avant de télécharger (Windows) ou d'installer (macOS). Une version publiée sans cette signature n'est jamais installée.
- Extensions : plus de frappes injectées dans le terminal (caractères de contrôle retirés de tout texte envoyé à Claude) ; noms de variables d'environnement sensibles refusés pour les jetons ; une extension reçue par la synchro ou un export arrive désactivée.
- Texte collé dans les sessions (file d'attente, prompts, renommage) débarrassé des caractères de contrôle ; messages WebSocket invalides ignorés.
### Synchro
- Une relance qui n'ajoute que des lignes techniques est datée juste après la version reçue : elle ne passe plus jamais devant de vrais messages d'une autre machine pas encore envoyés.
- Une conversation n'est plus remplacée sous une session qui démarre (verrou par session, abandon du téléchargement si elle tourne).
- Serveur : une suppression refusée n'efface plus la conversation ; une conversation effacée du serveur est renvoyée ; dates à plus d'1 h dans le futur refusées ; suppressions purgées après 90 jours et plus comptées dans la limite de lignes ; morceaux orphelins nettoyés.
- Un envoi refusé par le serveur n'est plus noté comme fait ; un échec de la liste des sessions ne bloque plus les conversations ; échecs durables (espace plein) réessayés de plus en plus espacés, sans recompresser à chaque tour.
- Un seul tour de synchro à la fois (le garde-fou de 10 min ne lance plus un second tour en parallèle).
- La version envoyée correspond toujours aux octets envoyés (empreinte calculée dans le même flux).
- Plugins : une liste illisible ne propage plus de désinstallations ; retraits en masse retenus (alerte dans Réglages › Synchronisation).
- Export / import `.csmx` en flux (plus de conversation chargée d'un bloc), date d'origine des conversations gardée, éléments en échec comptés et affichés.
- Identité de la machine gardée à part : une perte de l'état de synchro ne crée plus de doublons dans claude-mem.
### Sessions
- Deux relances simultanées ne laissent plus de `claude` orphelin ; la sortie d'un ancien processus ne se mélange plus à la session relancée.
- Le compactage (ou `/clear`) ne fait plus passer une session pour « prête » en plein travail et n'annule plus le plafond de quota ; la file d'attente n'envoie plus de message trop tôt.
- Dossier de travail disparu : la session n'est plus lancée dans le dossier personnel, elle l'indique.
- Reprise automatique du plafond de quota réessayée si elle échoue.
- Modèle d'un sous-agent ignoré pour le modèle de la session ; nom de session commençant par « - » accepté par Remote Control.
- Panneau Modifications : « Annuler » sur un fichier ajouté ou renommé fonctionne ; plus de verrou git pris par l'affichage.
- Accents et emojis intacts dans les longs textes ; `sessions.json` illisible mis de côté au lieu d'être remplacé par une liste vide ; ménage des fichiers temporaires et de la mémoire des sessions supprimées.
- Recherche de Claude Code au démarrage : 2 s → quelques ms (doublons écartés, versions gardées).
### Interface
- « Enregistrer en Markdown » fonctionne de nouveau dans l'app.
- Réordonner les sessions n'efface plus les terminaux.
- Échap ne valide plus « Plafond de quota » ni « Nouvelle session ».
- « À traiter » ne perd plus la réponse en cours de frappe ; une demande déjà réglée n'est plus validée par erreur.
- Réglages numériques bornés (une taille de police à 0 ne casse plus le terminal) ; réglages illisibles mis de côté.
- Une vérification de mise à jour en échec ne fait plus perdre la version prête.
- Raccourcis Ctrl+Alt (AltGr sous Windows) ignorés pendant une saisie ; « Mes prompts » garde le focus.
- Textes restés en français dans l'interface anglaise traduits.

## [3.58.2] — 2026-10-31
### Corrigé
- **`transcript-backup` remplissait le disque** (50 Go en 3 jours, +1,6 Go/heure sur un PC) : une conversation trop grosse pour partir (plus de 40 Mo compressée) restait « modifiée des deux côtés » à chaque synchro, et sa propre version encore sur le serveur était retéléchargée et recopiée en entier toutes les 5 minutes. Plus de copie de sa propre version ni d'une conversation qui ne peut pas partir ; une conversation présente à deux endroits n'est plus recopiée à chaque téléchargement (l'état de chaque fichier est retenu).
- **macOS : sessions qui s'arrêtaient aussitôt (code 1), sans Remote Control et avec d'anciens modèles seulement** : pendant une mise à jour de Claude Code (fichier absent un instant), l'app prenait le premier `claude` du PATH, souvent un Claude Code Homebrew périmé, et le gardait jusqu'au redémarrage. Elle prend maintenant le plus récent des Claude Code installés, et revient au meilleur dès qu'il réapparaît (vérifié toutes les minutes pendant une heure).
- Copies bornées : jamais deux fois la même version d'une conversation, au plus 3 par conversation, 30 jours et 1 Go en tout (la plus récente de chaque conversation est toujours gardée). Les copies accumulées par les versions précédentes sont réduites au démarrage.
## [3.58.1] — 2026-10-30
### Tests
- Test du plafond de quota en plein travail rendu indépendant de la vitesse de la machine (la 3.58.0 n'a pas été publiée : compilation macOS en échec sur ce test).
## [3.58.0] — 2026-10-30
### Ajouté
- **Guide de première utilisation de la synchro** (Réglages › Synchronisation, tant qu'aucun code n'est réglé) : créer un code sur une seule machine, le copier, le coller sur l'autre dans « J'ai déjà un code », vérifier « ✓ Synchronisé » et la liste des machines.
### Corrigé
- **Synchro bloquée après « Failed to allocate memory »** : une conversation de 100-200 Mo était chargée, compressée et chiffrée d'un bloc ; sur une machine à court de mémoire, la compression échouait hors de portée de la synchro, qui restait « en cours » jusqu'au redémarrage de l'app. Les conversations s'envoient et se reçoivent maintenant **en flux**, morceau par morceau (même format : compatible avec les machines pas encore à jour), et un tour de synchro qui dépasse 10 minutes est abandonné pour laisser repartir le suivant.
- **Champ du code de synchro qui semblait désactivé** (thème clair : fond gris dans une carte blanche, texte d'exemple pâle) : les champs des fenêtres ont un fond blanc et une bordure nette, le texte d'exemple dit « Colle ou tape le code ici », et le curseur s'y place à l'ouverture de la page tant qu'aucun code n'est réglé.

## [3.57.2] — 2026-10-26
### Corrigé
- **Travail d'une autre machine écrasé par une relance** : au démarrage de l'app, les sessions étaient relancées avec la copie locale de leur conversation avant la synchro ; la relance y ajoutait quelques lignes techniques, la copie devenait « la plus récente » et partait par-dessus le travail fait sur l'autre machine. Désormais, chaque session récupère la dernière version de sa conversation avant d'être relancée, et des lignes techniques sans message ne l'emportent jamais sur l'autre machine (la version d'ici est copiée dans `transcript-backup`). Si de vrais messages ont été écrits des deux côtés, la plus récente gagne et la version de l'autre machine est d'abord copiée (`transcript-backup/<date>/<heure>-<machine>-<conversation>.jsonl`).

## [3.57.1] — 2026-10-26
### Modifié
- **« Coût estimé » renommé « Équivalent API »** (tableau de bord, panneau Consommation) : c'est ce que les tokens coûteraient via l'API payante, pas une facture ; avec un abonnement Claude rien n'est facturé en plus. Libellés précisés en conséquence (« non facturé, inclus dans ton abonnement », « Sessions les plus gourmandes »).

## [3.57.0] — 2026-10-25
### Ajouté
- **Discussion passée visible après un redémarrage de l'app** (mise à jour, reboot) : le contenu du terminal de chaque session est gardé sur le disque (`DATA/scrollback`, son dernier Mo, rien pour une session verrouillée, effacé avec la session) et réaffiché au-dessus de la conversation reprise. Avant, l'écran repartait vide et une conversation compactée ne montrait plus que « Conversation compacted ».
- **Discussion d'avant la compaction**, lue dans la conversation : affichée à la reprise quand rien n'est gardé (première reprise, session venue d'une autre machine par la synchro, *Relancer*). Claude Code n'affiche que ce qui suit la compaction.

## [3.56.0] — 2026-10-24
### Modifié
- **Mise à jour installée en quittant ou en relançant l'app, sans rien demander.** Quitter avec une version prête (menu de l'icône, ⌘Q, ou fermeture de la fenêtre quand elle quitte l'app) l'installe au passage : le serveur s'arrête proprement et les sessions reprennent au prochain lancement, sur la nouvelle version. Au lancement, une version déjà téléchargée (ou prête dans les 3 premières minutes) s'installe aussitôt, même après « Plus tard » ; la vérification part 3 s après le lancement au lieu de 20. Le menu de l'icône indique *Quitter et installer la version…*. macOS : seulement si l'app peut être remplacée sans mot de passe administrateur.

## [3.55.2] — 2026-10-24
### Corrigé
- **Terminaux figés par moments** : pendant qu'une session travaillait, la synchro relisait et compressait toute sa conversation toutes les 2 minutes dans la boucle principale du serveur ; pour une conversation de 60 Mo, tout se figeait environ 0,8 s à chaque fois (sortie des terminaux et saisie en retard), et plusieurs envois simultanés pouvaient saturer la mémoire (« Array buffer allocation failed »). Lecture et compression passent maintenant en arrière-plan, une conversation de plus de 20 Mo part au plus toutes les 10 minutes pendant le travail, et une conversation déjà trop grosse pour la synchro n'est plus relue à chaque fois. La version 3.55.1 n'a pas été publiée (tests Windows restés ouverts après leur fin) : son contenu arrive avec celle-ci.
### Ajouté
- `server.log` note chaque blocage du serveur de plus d'une seconde (« lenteur », avec la mémoire utilisée), pour diagnostiquer les lenteurs.

## [3.55.0] — 2026-10-23
### Corrigé
- **Historique du terminal effacé à la compaction** : Claude Code efface l'écran et l'historique de défilement (`ESC[2J ESC[3J`) quand il compacte la conversation et à `/clear`, si bien que tout ce qui était affiché disparaissait. L'historique est maintenant gardé : l'écran effacé passe dans le défilement, au-dessus. Réglage *Terminal › Garder l'historique affiché…* (activé par défaut ; décoché = comportement d'origine).

## [3.54.0] — 2026-10-19
### Corrigé
- **Nom des sessions quand elles se parlent** : les autres sessions voyaient un nom tiré du dossier (« Message from @downloads-55 », « projects-3c ») au lieu du nom donné dans l'app. Le nom de la session est maintenant son nom pour Claude Code (`/rename`) : passé au lancement (`--name`, si la version de Claude Code le connaît ; sinon porté par la conversation à la reprise), appliqué aussitôt à une session ouverte quand on la renomme dans l'app (`/rename`, ou dès la fin d'une demande d'autorisation), et sur les autres machines quand le nom arrive par la synchro.
### Ajouté
- `/rename` tapé dans une session renomme aussi la session dans l'app (et sur les autres machines).

## [3.53.0] — 2026-10-19
### Ajouté
- **Modèle Claude suivi en cours de session** : changé avec `/model` dans Claude Code, le modèle réellement utilisé (lu dans la conversation à la fin de chaque tour) remplace celui de la création dans les arguments de la session ; la relance, la reprise et les autres machines (synchro) l'utilisent. Un alias et l'identifiant complet du même modèle (« opus », « claude-opus-5-5 ») ne changent rien.

## [3.52.4] — 2026-10-18
### Corrigé
- **Quota remis à zéro avant sa date** (barre latérale bloquée à 100 % alors que Claude Code affichait 0 %) : dans une même fenêtre, l'app ne gardait que le relevé le plus haut, pour écarter les valeurs anciennes des sessions inactives ; un quota remis à zéro sans changer sa date de réinitialisation était donc ignoré. Le relevé gardé est maintenant celui de la session qui a échangé avec Claude le plus récemment ; un relevé plus ancien est écarté, même plus haut.
- **Plafond de quota** : une session mise en pause reprend dès que le quota repasse sous son seuil (remise à zéro anticipée), sans attendre la date de réinitialisation, si la reprise automatique est cochée ; le seuil peut de nouveau se déclencher dans la même fenêtre.

## [3.52.3] — 2026-10-18
### Corrigé
- **Plafond de quota sur une session qui ne s'arrête jamais de travailler** : la demande d'enregistrer et de se mettre en pause attendait la fin du tour en cours, qui pouvait ne jamais venir (session enchaînant les commandes) ; la session continuait au-delà du seuil. La demande part maintenant tout de suite, même en plein travail (Claude Code la prend au tour suivant), et la pause suit la fin du tour qui la traite, pas celle du tour en cours. Seule une demande d'autorisation en attente la retarde (le texte y répondrait).

## [3.52.2] — 2026-10-18
### Corrigé
- **Ramener une session de terminal qui travaillait** (« Déplacer ») : l'arrêt du terminal interrompait sa tâche, et dans l'app elle attendait sans rien faire (il fallait taper « continue »). Elle reçoit maintenant « continue » dès qu'elle est prête et reprend la tâche d'elle-même.

## [3.52.1] — 2026-10-18
### Corrigé
- **Ramener une session de terminal** (« Déplacer ») arrêtait le terminal sans relancer la session dans l'app quand Claude Code indiquait un autre dossier que celui de la conversation (session passée dans un worktree, dossier changé en cours de route) : `--resume` ne trouvait pas la conversation (« No conversation found ») et s'arrêtait. La session reprend maintenant dans le dossier enregistré dans la conversation. Une session de terminal sans aucun message échangé s'ouvre sur une nouvelle conversation au lieu d'échouer (« Copier » aussi).

## [3.52.0] — 2026-10-18
### Ajouté
- **Commits et PR sans signature de Claude** (Réglages › Général › *Signer les commits et les PR faits par Claude*, décoché par défaut) : les sessions lancées par l'app reçoivent le réglage `attribution` de Claude Code vide (et `includeCoAuthoredBy: false` pour les anciennes versions) ; plus de `Co-Authored-By: Claude…`, de « Generated with Claude Code » ni de lien de session. Sessions ouvertes : appliqué à leur relance, proposée par l'app.

## [3.51.1] — 2026-10-18
### Corrigé
- Barre latérale : l'état de la synchro (« Synchronisé · machine ») était coupé (« Synchroni… ») sur la ligne des boutons du bas ; il a de nouveau sa propre ligne, sous les quotas, et le bouton Historique retrouve son libellé.

## [3.51.0] — 2026-10-17
### Ajouté
- **Nouvelle session : plafond de quota** dès la création (5 h, 7 jours, reprise automatique ; « aucun » par défaut). Les modèles le gardent (*Enregistrer comme modèle*, depuis le formulaire ou depuis une session) et le réappliquent ; il suit les modèles synchronisés.

## [3.50.0] — 2026-10-17
### Ajouté
- **Plafond de quota d'une session** (⋯ › Plafond de quota…, palette) : un seuil sur le quota 5 h et/ou 7 jours. Atteint, Claude reçoit la demande d'enregistrer où il en est (notes de reprise, commit du travail en cours sans pousser) — à la fin du tour en cours s'il travaille — puis, sa réponse terminée, la session se met en pause comme avec *Mettre en pause* (mémoire et synchro), avec une notification. Option de reprise automatique à la réinitialisation du quota atteint, avec un message pour continuer. Seuil déjà dépassé au moment du réglage : appliqué tout de suite. Message modifiable.

## [3.49.1] — 2026-10-16
### Ajouté
- **Sous-groupes** : un groupe peut en contenir d'autres, sur plusieurs niveaux. Bouton **+** au survol du titre d'un groupe, clic droit › *Nouveau sous-groupe…* ou *Déplacer le groupe vers…*, palette, ou glisser le titre d'un groupe sur un autre. Affichage en retrait sous le parent, qui compte les sessions de ses sous-groupes et les masque tous une fois replié. Renommer ou déplacer un groupe emmène ses sous-groupes et leurs sessions ; en supprimer un fait remonter ses sessions dans le parent. Stockés comme chemin « Parent/Enfant » : synchronisés, exportés, et lisibles par une version plus ancienne (groupe nommé « Parent/Enfant »). Nom de groupe complet jusqu'à 120 caractères. La version 3.49.0 n'a pas été publiée (test Windows en échec) : son contenu arrive avec celle-ci.

## [3.48.0] — 2026-10-16
### Ajouté
- **Changer d'ordinateur sans synchronisation** : Réglages › Export / import. *Exporter les sessions…* écrit un fichier `.csmx` avec toutes les sessions de la machine, leurs conversations, les groupes, les modèles, les extensions importées et la mémoire des sessions, chiffré si un mot de passe est donné (AES-256-GCM, scrypt). *Choisir un fichier .csmx…* sur le nouvel ordinateur : aperçu des sessions, puis import ; « Reprendre » continue chaque conversation. Dossiers retrouvés d'un système à l'autre, rien en double, aucune conversation existante remplacée, fichier lu en flux (conversations de plusieurs centaines de Mo). Session verrouillée : exportée sans sa conversation.

## [3.47.2] — 2026-10-15
### Corrigé
- Barre du haut : le halo de la pastille d'état (session en cours ou en attente) n'est plus coupé à gauche du nom (rogné depuis la 3.46.3).

## [3.47.1] — 2026-10-14
### Corrigé
- Barre du haut (3.46.3) : le compactage passe par un minuteur au lieu de `requestAnimationFrame`, que Windows n'exécute pas dans une fenêtre couverte ou masquée ; recalcul aussi au redimensionnement de la fenêtre et, en secours, toutes les 3 s si elle déborde encore. Les versions 3.46.3 et 3.47.0 n'ont pas été publiées (test Windows en échec) : leur contenu arrive avec celle-ci.

## [3.47.0] — 2026-10-14
### Ajouté
- **Extensions : champ à remplir.** Un modèle peut déclarer `input` (`label`, `placeholder`) : le champ s'affiche en haut de Nouvelle session et sa valeur remplace `{input}` dans le premier message (vide : aucun premier message). Un type de session peut déclarer `input` (`label`, `placeholder`, `button`, `send`) : un champ dans son affichage, dont le bouton envoie `send` à la session avec la saisie. Format : docs/extensions.md.

## [3.46.3] — 2026-10-14
### Corrigé
- **Barre du haut coupée à droite** (« Fermer » hors de vue, macOS surtout) : les seuils de largeur fixes ne tenaient plus compte du badge de type, du bouton Affichage, de Pause ni du centre d'attention. La barre mesure maintenant son contenu et se compacte par paliers tant qu'elle déborde : icônes seules pour Ouvrir et Modifications, puis pour tous les boutons, puis message d'état masqué, puis seconde ligne.

## [3.46.2] — 2026-10-13
### Corrigé
- **macOS : installation automatique des mises à jour** de nouveau active. Depuis la 3.24, la vérification appelait une fonction inexistante (`macWritable`) : l'erreur se répétait chaque minute et la mise à jour attendait toujours un clic.
- Script de mise à jour macOS : un seul descripteur pour son journal, refermé aussitôt par l'app.
### Performances
- Réglages gardés en mémoire, relus seulement s'ils ont changé (avant : fichier relu et décodé à chaque appel, plusieurs fois par seconde).
- Journal des fichiers reçus (configuration de Claude) raccourci toutes les 200 entrées au lieu d'être relu à chaque entrée.
- Consommation et export : chemin des conversations pris dans le cache du serveur ; sessions extérieures : historique lu seulement s'il y en a une à nommer.
### Tests
- `npm run lint` (ESLint, noms non définis dans le serveur et Electron), lancé avant `npm test`.

## [3.46.1] — 2026-10-13
### Corrigé
- **Horloges décalées entre machines** : une suite de conversation écrite ici après une version reçue d'une machine dont l'horloge avance était refusée par le serveur (jugée plus ancienne) et ne partait jamais ; elle est maintenant datée après la version reçue.
- `sessions.json` écrit dans un fichier temporaire puis renommé : une extinction pendant l'écriture ne le laisse plus tronqué.
- Fichier de l'interface illisible : la réponse est coupée au lieu de laisser une erreur non gérée.
- Interruption (Ctrl+C, Échap) : troisième vérification à 4,5 s pour les disques lents.
### Performances
- Morceaux d'une conversation envoyés et reçus 4 à la fois.
- Chemin des conversations et clés dérivées du code de synchro gardés en mémoire.
- `server.log` ramené à son dernier Mo au démarrage s'il dépasse 5 Mo.

## [3.46.0] — 2026-10-13
### Corrigé
- **Synchro de l'état final à la fermeture** : arrêt du serveur (installation d'une mise à jour, *Quitter et arrêter toutes les sessions*, *Redémarrer le serveur*) suivi d'une **dernière synchro** (au plus 12 s) avant de sortir. Avant, ce qui n'était pas encore parti (renommage, mise en pause, fin de conversation) attendait le prochain démarrage de cette machine. Sous Windows, l'arrêt terminait même le serveur net, sans aucun enregistrement : il passe maintenant par une demande d'arrêt propre.
- Synchro aussi lancée à la **mise en veille**, à l'**extinction**, au **verrouillage de l'écran** et à la fermeture de la session Windows.
- **Conversation avancée sur deux machines** (l'une éteinte avant d'avoir envoyé la sienne) : la plus récente gagne toujours, mais la version remplacée est d'abord **copiée** dans `transcript-backup/<date>/` du dossier de données (gardée 30 jours) ; avant, elle était perdue.
- **Nouvelle session › Groupe** : liste déroulante de **tous les groupes** (même vides), *(aucun)* par défaut — la session va dans « Sans groupe » si rien n'est choisi — et *Nouveau groupe…*. Le champ précédent ne proposait que le groupe déjà saisi (celui de la session active).

## [3.45.2] — 2026-10-13
Regroupe les 3.45.0 et 3.45.1, jamais publiées (test du premier lancement écrit pour une machine en français ; les machines de compilation sont en anglais).

## [3.45.1] — 2026-10-13 (non publiée)
### Corrigé
- Démarrage lent : une page dont le script n'a jamais démarré (plantage du GPU) est de nouveau recréée après 25 s ; seules une page qui attend le serveur, ou un serveur pas encore prêt, ont droit aux 3 min (la 3.45.0, jamais publiée, attendait aussi dans ce cas).

## [3.45.0] — 2026-10-13 (non publiée)
### Corrigé
- **Premier lancement sur une machine sans Claude Code** : installé après l'ouverture de l'app, il est maintenant trouvé sans rien redémarrer (le serveur, qui continue de tourner quand on ferme l'app, ne le cherchait qu'à son démarrage : relancer l'app ne suffisait pas). Une session lancée sans Claude Code explique quoi installer au lieu de « File not found ».
- **Démarrage lent de l'ordinateur** : la fenêtre n'est plus détruite et rechargée en boucle quand la page attend simplement le serveur (ouverture de session et sessions Claude relancées en même temps) ; seule une page dont le script n'a jamais démarré est recréée après 25 s, une page qui attend l'est au bout de 3 min. Le journal `update.log` dit à quelle étape elle attendait.
### Ajouté
- **Assistant de premier lancement** : vérifie aussi que Claude Code est **connecté à un compte** ; sinon **Se connecter à Claude** ouvre la connexion depuis l'app. Claude Code absent : commande d'installation à copier et **Vérifier de nouveau**.
- **Affichage d'une session typée toujours à jour après une action** (publication, réassignation, pièce jointe…) : Claude a pour consigne de réécrire l'affichage aussitôt ; s'il finit son tour sans l'avoir fait, l'app le lui demande une fois (l'affichage ne reste plus sur « à publier »).
- Tests : premier lancement sur une machine neuve (Claude Code installé en cours de route, puis connexion).

## [3.44.0] — 2026-10-13
### Ajouté
- **Synchro en temps réel** : dès qu'une machine envoie un changement (sessions, conversations, mémoire, règles, skills, agents, plugins…), le serveur de synchro prévient les autres, qui se synchronisent en quelques secondes au lieu d'attendre le relevé de 30 s ou la fréquence choisie (connexion WebSocket, un Durable Object Cloudflare par espace ; le serveur ne voit toujours que des données chiffrées). Serveur injoignable ou auto-hébergé sans cette fonction : relevés habituels, nouvel essai de connexion de plus en plus espacé.
- **Plus tard** sur le bandeau de mise à jour : il se ferme, et la version ne s'installe plus seule jusqu'au prochain lancement de l'app ; à appliquer quand tu veux (Réglages › À propos, menu de l'icône). Une version plus récente est reproposée.
- Affichage d'une session typée, lot de plusieurs éléments : **‹ Élément précédent** à côté de « Élément suivant › ».
### Corrigé
- **La configuration de Claude reçue s'applique bien toute seule** : la 3.41 n'avait changé que la valeur par défaut, et les réglages déjà enregistrés gardaient « Me demander avant d'appliquer… » coché. La case est décochée une fois sur chaque machine (elle reste recochable).
- Fichiers reçus qui ne se synchronisent plus (`skills/synced/`, depuis la 3.41) : retirés de « Fichiers reçus » au lieu d'y attendre indéfiniment.
- « Synchroniser maintenant » et Pause lancent une synchro complète qui commence à ce moment-là, au lieu de reprendre une synchro déjà en cours (qui pouvait avoir manqué les derniers changements).

## [3.43.0] — 2026-10-13
### Modifié
- **Réduire laisse l'app dans la barre des tâches** (Dock sur Mac) : elle n'est plus envoyée d'office dans la zone de notification, où son icône disparaissait de la barre des tâches. L'option « Réduire dans la zone de notification » des réglages est retirée.
### Ajouté
- **⋯ › Réduire dans la zone de notification** (aussi dans la palette et le clic droit sur l'icône près de l'horloge ; sur Mac « Réduire dans la barre des menus », aussi dans le menu Fenêtre) : range l'app près de l'horloge quand tu le choisis.

## [3.42.0] — 2026-10-12
### Modifié
- **Fermer retire la session de la liste** de cette machine (la conversation reste dans l'Historique). Synchronisée, elle est d'abord mise en pause, sa mémoire enregistrée et tout synchronisé, puis gardée « en pause » sur tes autres machines ; elle ne revient pas ici. « Supprimer… » la retire de toutes les machines ; « Pause » l'arrête en la gardant dans la liste.
### Corrigé
- Affichage d'une session typée (extension) : la vue défile de nouveau quand elle dépasse la hauteur de la fenêtre ; les sections repliables (preuves, détails…) étaient tassées et leur contenu coupé.

## [3.41.1] — 2026-10-12
### Corrigé
- **Fenêtre restée vide (noire) après un plantage du GPU** : la fenêtre recréée pouvait rester bloquée en plein chargement (barre du haut affichée, liste des sessions et terminal vides, plus aucune connexion au serveur) sans être considérée comme « figée ». L'app vérifie désormais que la page est prête dans les 25 s qui suivent chaque chargement, et recrée la fenêtre sinon ; serveur et sessions intacts.

## [3.41.0] — 2026-10-12
### Modifié
- **La configuration de Claude se synchronise toute seule** : règles, skills, agents, commandes et plugins reçus s'appliquent sans validation (désinstallations de plugins comprises). La case « Me demander avant d'appliquer… » (Réglages › Synchronisation) est décochée par défaut ; ce qui attendait encore s'applique à la synchro suivante. Chaque changement reste noté et se restaure d'un clic.
- L'index des notes de Claude Code (`memory/MEMORY.md`) est **fusionné** au lieu d'être remplacé : une note ajoutée sur une machine ne disparaît plus de l'index quand une autre machine l'a modifié en même temps.
### Corrigé
- `skills/synced/` (skills du compte claude.ai, téléchargées par Claude Code lui-même sur chaque machine) n'est plus synchronisé : il ne revient plus « à valider » à chaque mise à jour de l'autre machine.

## [3.40.0] — 2026-10-09
### Modifié
- **Fermer garde la session dans la liste**, ici comme sur les autres machines : c'est une mise en pause (arrêt, mémoire enregistrée, tout synchronisé), puis l'app passe à une autre session ; « Reprendre » la relance dans sa conversation.
### Ajouté
- **Supprimer…** (⋯, clic droit, palette) : retire la session de la liste, sur toutes les machines si elle est synchronisée, après confirmation ; la conversation reste dans l'Historique. Le choix du worktree (garder, fusionner, supprimer) passe par là.

## [3.39.0] — 2026-10-09
### Modifié
- **Fermer ne supprime plus une session synchronisée de tes autres machines** : elle est d'abord mise en pause, sa mémoire enregistrée et tout synchronisé (conversation comprise), puis retirée de cette machine seulement ; ailleurs, elle reste « en pause » et se reprend. Elle ne revient pas sur la machine où elle a été fermée.
### Ajouté
- ⋯ › **Supprimer de toutes les machines…** (session synchronisée, avec confirmation) : l'ancien comportement, quand on veut vraiment la retirer partout.

## [3.38.0] — 2026-10-09
### Ajouté
- **Pause** (barre du haut, ⋯ › Mettre en pause) : la session s'arrête mais reste dans la liste, ici et sur les autres machines, marquée « en pause » ; avant de rendre la main, sa mémoire est enregistrée et tout est synchronisé, conversation comprise. « Reprendre » continue la conversation, sur n'importe quelle machine.
- **Mes prompts** (panneau latéral, onglet Prompts, Ctrl/⌘+Alt+P, ⋯ › Mes prompts) : toutes les demandes de la session, numérotées et datées, avec recherche, Copier et Réutiliser.
### Corrigé
- Raccourcis Ctrl+Alt (panneau Modifications, Prompts…) tapés dans le terminal : traités une seule fois (le panneau ne s'ouvrait plus puis se refermait aussitôt).
- « Fermer » rappelle qu'il retire la session de toutes les machines synchronisées (README) ; pour l'interrompre en la gardant partout, utiliser Pause.

## [3.37.1] — 2026-10-09
### Corrigé
- Cadre noir autour du terminal (depuis la 3.36.9) : la marge du terminal prend la couleur de fond du thème.

## [3.37.0] — 2026-10-09
### Ajouté
- **Affichage des types de session refait** (lecture en 10 secondes) : **verdict** mis en avant (conclusion en une phrase, icône selon le niveau), **fil d'avancement**, carte **Prochaine étape** avec son bouton, diagnostic et actions côte à côte, **commentaire replié** sur une ligne d'aperçu (« Relire »), sections de détail regroupées et repliées en bas. Meta en pastilles.
- **Lots** (`items`) : une ligne par élément (numéro, état, risque, verdict) et le détail de l'élément choisi, compteurs par état, « Élément suivant ».
- Le texte d'un brouillon en cours de relecture n'est plus perdu quand Claude met l'affichage à jour.

## [3.36.9] — 2026-10-09
### Corrigé
- **Bas du terminal coupé** : la marge du haut du terminal n'était pas comptée dans le calcul du nombre de lignes, et les dernières lignes (saisie, barre d'état) passaient sous le bord, davantage avec le zoom. La marge est maintenant comptée ; un contrôle régulier réajuste un terminal qui déborderait encore.

## [3.36.8] — 2026-10-09
### Corrigé
- Usage de Claude : la liste « Cette machine / Toutes les machines » prenait toute la largeur et renvoyait « Fermer » à la ligne ; elle reste dans la ligne du titre.

## [3.36.7] — 2026-10-09
### Ajouté
- Affichage des types de session : sections **repliables** (`"fold": true` : titre et nombre d'éléments, ouverture d'un clic, état gardé pendant les mises à jour), textes longs réduits à quelques lignes avec « Voir plus », brouillon à la hauteur de son texte. Les consignes données à Claude l'invitent à garder l'essentiel en tête et le détail replié.
### Corrigé
- Sections clé / valeur (`kv`) affichées « [object HTMLElement] ».

## [3.36.6] — 2026-10-09
### Corrigé
- Windows : « Échec du lancement : Cannot create process, error code: 193 » avec Claude Code installé par npm. L'app ne prend plus le script `claude` sans extension ; elle choisit `claude.exe`, sinon lance le script de Claude Code avec node (sans passer par `cmd.exe`), sinon `claude.cmd`.

## [3.36.5] — 2026-10-09
### Corrigé
- Le badge du type de session reste visible en fenêtre étroite (la 3.36.4 le masquait ; version non publiée, tests de compilation en échec).

## [3.36.4] — 2026-10-09 (non publiée)
### Corrigé
- Barre du haut : plus de bouton coupé à droite (session d'un type d'extension, fenêtre étroite). Les libellés se réduisent d'abord (Modifications, Ouvrir), puis Reprendre, Fermer et Terminal/Affichage ne gardent que leur icône ; le nom reste lisible ; en fenêtre très étroite, les boutons passent sur une seconde ligne.

## [3.36.3] — 2026-10-09
### Corrigé
- Fenêtre « Accès à configurer » : plus reconstruite pendant la saisie (le jeton tapé n'est plus perdu).

## [3.36.2] — 2026-10-09
### Corrigé
- Fenêtre « Accès à configurer » : une vérification lancée avant l'enregistrement d'un jeton ne la rouvre plus juste après.

## [3.36.1] — 2026-10-09
### Corrigé
- Tests : les jetons d'accès ne touchent plus au trousseau ni aux variables du compte (build Windows).

## [3.36.0] — 2026-10-09
### Ajouté
- **Jetons d'accès des extensions** : une extension déclare les secrets dont ses outils ont besoin (`secrets` : nom, explication, lien, variable d'environnement, entrée du trousseau). Au démarrage, s'il manque, une fenêtre **Accès à configurer** le demande avec le lien **Obtenir le jeton** ; il est rangé dans le trousseau macOS, une variable de l'utilisateur sous Windows, ou un fichier 0600 sous Linux, jamais renvoyé à l'interface. Voir docs/extensions.md.
### Corrigé
- Réglages › Synchronisation : le code masqué n'affiche plus « … » (les points tiennent dans la case) ; affiché, il n'est plus coupé.

## [3.35.2] — 2026-10-08
### Corrigé
- « Claude is waiting for your input » (rappel de Claude Code après une minute d'inactivité) ne fait plus passer la session en « attend une réponse » ni n'apparaît dans le centre d'attention : la session reste prête.
- Usage de Claude : boutons de période (« 7 jours », « 30 jours ») tronqués ; la ligne du titre passe à la ligne en fenêtre étroite.

## [3.35.1] — 2026-10-08
### Corrigé
- **Heure affichée une heure trop tard sous Windows** (Maroc passé à GMT, données de fuseaux d'Electron plus anciennes) : l'app suit maintenant le décalage de Windows, comme déjà sur macOS.
- Bouton de la barre latérale compacte : la flèche s'inverse quand la barre est réduite, et son libellé dit « Déplier » / « Réduire ».

## [3.35.0] — 2026-10-08
### Ajouté
- **Usage de Claude** : période Jour / 7 jours / 30 jours ; quota 5 h avec heures, prévision hachurée et seuil de pause ; **quota 7 jours avec sa propre prévision** (historique conservé) ; tâches planifiées avec « Ajouter » et leur cible ; vue **toutes les machines** (agrégats chiffrés via la synchro, option « Usage de Claude », jamais de conversation).
- **Palette** : résultats par sections (Sessions, Actions, Prompts, Modèles, Conversations), terme surligné, préfixes `>` (commandes) et `/` (prompts), **Ctrl/⌘+Entrée** ouvre une session dans un panneau, « Synchroniser maintenant », dossier et machine d'origine de chaque session.
- **Réglages › Synchronisation** : carte d'en-tête (code masqué, Afficher / Copier, Synchroniser maintenant, état), options en interrupteurs, machines en cartes avec « Ajouter une machine ».
- **Espace de travail** : chemin complet sous le nom de la session et état en pastille ; « Synchronisé · machine » sur la ligne des boutons ; recherche « Rechercher, agir… » avec Ctrl K ; rappel de file d'attente.
- **Vue partagée** : bandeau d'aide masquable, numéro des sessions, boutons **Oui / Toujours / Non** dans le panneau qui demande une autorisation.
- **Nouvelle session** : premier message visible, case « Verrouiller par mot de passe », raccourci affiché, « Dépôt git détecté · branche … » sous le dossier, bouton « Lancer la session ».
- **Centre d'attention** : commande demandée isolée dans un bloc, « Voir les modifications » pour un résultat à relire.
### Corrigé
- Document d'usage synchronisé : recalculé aussitôt si la machine est renommée.
## [3.34.1] — 2026-10-08
### Corrigé
- « Erreur JavaScript dans le processus principal : EPIPE » à la vérification des mises à jour (sortie standard fermée).
- « Création impossible : Terminal is not defined » : une fenêtre chargée pendant le redémarrage du serveur (mise à jour) se recharge seule ; **F5** recharge la fenêtre.
- Quota de la barre latérale et de l'usage différent de celui de la console : la valeur ancienne d'une session inactive n'écrase plus la plus récente ; dernière valeur toujours transmise, relevée toutes les 10 s.
- Notifications « Ta connexion à Claude expire… » envoyées par les instances de test (développement) : plus aucune notification système depuis une instance de test.
- Nouvelle session : modèles sur une ligne, quatre par rangée, sans défilement.

## [3.34.0] — 2026-10-08
### Ajouté
- **Extensions par lien** : Réglages › Extensions accepte un lien GitHub (fichier, dossier, dépôt entier : `.csm.json` à la racine, dans `csm/` ou `extensions/`), un gist ou une adresse https. Dépôt privé via la CLI GitHub connectée (jeton envoyé seulement à l'API GitHub, sans redirection). **Mettre à jour** réimporte depuis le même lien.
- **Modèles nombreux** (Nouvelle session) : filtres par provenance (Tous, Mes modèles, chaque extension) et recherche, cartes compactes ; plus de liste à faire défiler.
### Corrigé
- Réglages › Extensions n'affichait aucune extension installée (identifiant en double avec la liste des sessions ouvertes dans un terminal).
- **Noms des sessions entre machines** : la liste des sessions (noms, groupes, épinglage…) est relevée toutes les 30 s au lieu d'attendre la synchro complète ; un nom reçu est aussi écrit dans la conversation (`claude --resume`). Une session fantôme créée par une ancienne version à partir d'un document de synchro est retirée.
- **Quotas absents de la barre latérale** avec une barre d'état personnelle : l'app relève désormais les quotas puis affiche la barre d'état de l'utilisateur telle quelle (`statusline.js --relay`).
### Modifié
- **Site refait** dans le style Atelier (clair / sombre, polices intégrées, icônes dessinées) avec de vraies captures : nouveautés 3.33, vue partagée, centre d'attention, usage de Claude, extensions, modèles, synchro (conversations, groupes, modèles, extensions, plugins). Captures régénérables par `node test/site-shots.js` (instance isolée, contenu de démonstration).

## [3.33.1] — 2026-10-08
### Modifié
- Icônes dessinées (traits, couleur du thème) à la place des emoji : recherche, historique, nouveau groupe, réglages, barre compacte, renommer, modifications, ouvrir, joindre, plus d'actions, dispositions, actions des groupes. Libellés accessibles (lecteurs d'écran) sur les boutons-icônes.

## [3.33.0] — 2026-10-08
### Ajouté
- **Usage de Claude** (refonte, étape 4) : <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>U</kbd>, palette ou clic sur les quotas de la barre latérale. Sessions actives, demandes à traiter, temps de travail de Claude du jour (dont « sans toi », via la file d'attente), coût estimé jour / 7 jours ; quota 5 h avec historique et prévision de la limite ; prochaines tâches planifiées ; détail par session.

## [3.32.0] — 2026-10-08
### Ajouté
- **Centre d'attention** (refonte, étape 3) : bouton « À traiter N » dans la barre du haut, <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>I</kbd>, palette. Autorisations de toutes les sessions avec leur contexte (Autoriser, Toujours pour ce projet, Refuser), commandes risquées signalées en premier, « Autoriser les lectures seules » ; questions avec réponse directe ; tâches terminées à relire.

## [3.31.0] — 2026-10-08
### Modifié
- **Nouvelle session** (refonte, étape 2) : modèles présentés en cartes (« Partir d'un modèle », ceux des extensions marqués de leur nom), modèle Claude en boutons (Opus, Sonnet, Haiku, Défaut).
### Ajouté
- **Vue partagée** : barre « Envoyer à N panneaux » sous la grille, pour envoyer un même message à toutes les sessions affichées (mis en file si une session travaille).

## [3.30.0] — 2026-10-08
### Modifié
- **Nouvelle interface « Atelier »** (1re étape de la refonte) : graphite et argile en sombre, ivoire en clair, contraste vérifié ; polices IBM Plex Sans et JetBrains Mono intégrées (licence OFL, aucune connexion) ; barre latérale, en-tête de session (état en pastille), fenêtres, palette, réglages et terminal redessinés.
### Ajouté
- Bas de la barre latérale : quotas **5 h** et **7 jours** (barres, pourcentage, heure de réinitialisation) et état de la synchro.
### Corrigé
- Réglages : les cases à cocher ne prennent plus la hauteur d'un champ de saisie (options moins espacées).
- Terminaux réajustés quand la police arrive après leur ouverture, et quand la fenêtre redevient visible.

## [3.29.0] — 2026-10-08
### Modifié
- Une extension fournie par un plugin ne voyage plus seule : elle n'arrive qu'**avec son plugin** (dont elle utilise les skills et agents), installé par la synchro des plugins. Les copies reçues seules (3.27) sont retirées ; celles publiées par une machine encore en 3.27 sont ignorées.

## [3.28.0] — 2026-10-08
### Ajouté
- Synchro des **plugins Claude Code** : les machines d'un espace ont les mêmes plugins (marketplaces GitHub). Plugin reçu : validation dans Réglages › Synchronisation (« Plugins à valider ») si « Me demander… » est coché, sinon installation automatique. Une machine qui n'a pas un plugin ne le fait jamais retirer ailleurs ; une désinstallation réelle est propagée et toujours proposée, jamais appliquée seule. Marketplaces locaux jamais partagés.
### Corrigé
- Réglages ouverts directement sur la page Extensions (palette, lien) : la liste se charge (avant : seulement après un clic sur l'onglet).

## [3.27.0] — 2026-10-08
### Ajouté
- Synchro des **extensions fournies par un plugin** : copiées sur les machines qui n'ont pas le plugin (« reçue de *machine* (plugin *nom*) ») ; une machine qui a le plugin garde sa version ; seule la version la plus haute circule (pas d'aller-retour entre deux versions) ; copie retirée quand le plugin est désinstallé à la source, et gardée en réserve si le plugin local est désinstallé.

## [3.26.0] — 2026-10-08
### Ajouté
- Synchro des **extensions** importées : installées sur toutes les machines de l'espace (chiffrées), désactivation et suppression comprises ; « reçue de *machine* » dans Réglages › Extensions. Option dans Réglages › Synchronisation. Les extensions des plugins restent propres à chaque machine.
- Synchro du **type de session** (affichage dédié d'une extension) avec la session.
### Corrigé
- File d'attente : la limite des 5 h affichée par Claude est prise en compte même quand la fin du tour arrive avant ce message (machine chargée).
- Extensions d'un plugin : visibles dès l'installation du plugin (plus d'attente).

## [3.25.0] — 2026-10-08
### Ajouté
- **Extensions** : un fichier `.csm.json` ajoute des modèles de session, des prompts et des types de session (affichage dédié rempli par Claude : résumé, tableaux, chronologie, cases à cocher, brouillon à relire ; boutons d'action qui envoient une demande à la session). Purement déclaratif, rien n'est exécuté dans l'app. Import dans Réglages › Extensions (ou glisser-déposer), activation, suppression ; un plugin Claude Code peut en fournir (dossier `csm/`). Format : docs/extensions.md ; exemple : extensions/revue-de-code.csm.json.

## [3.24.0] — 2026-10-08
### Ajouté
- Pastille avec le **nombre** de sessions en attente sur l'icône : overlay de la barre des tâches Windows (avant : un point) et icône du Dock sur macOS quand la pastille native est masquée (app non signée).
- Réglages › Notifications › **Tester la notification** : en montre une et indique par quel moyen elle passe (native ou repli macOS) et quoi régler si rien ne s'affiche.
### Corrigé
- Notifications : passent par l'app sur Windows aussi (clic = fenêtre au premier plan sur la session), plus par l'API du navigateur intégré.
- macOS : la mise à jour ne demande plus le mot de passe à chaque version. App modifiable : remplacée sur place sans mot de passe ; installée par un autre compte : mot de passe demandé une seule fois, puis l'app est attribuée à l'utilisateur.
- README : exemple de groupe neutre.

## [3.23.0] — 2026-10-07
### Modifié
- **Place sur le serveur de synchro : 1 Go par espace** (au lieu de 200 Mo).
- Réglages › Synchronisation › Machines : la barre s'intitule « Place sur le serveur de synchro » et détaille ce qui l'occupe (conversations, configuration de Claude, claude-mem, mémoire intégrée, avec le nombre d'éléments) ; unités cohérentes avec la limite (« 94 Mo sur 1 Go » au lieu de « 94,2 Mo sur 209,7 Mo »).

## [3.22.2] — 2026-10-06
### Corrigé
- **Réglages lus au démarrage par Claude Code** (langue des réponses, mémoire, compactage, barre d'état) : les sessions déjà ouvertes gardaient l'ancien réglage (par exemple « always answer in English » après avoir choisi Français). Après un changement, l'app propose maintenant de les relancer dans leur conversation : tout de suite si elles sont au repos, à la fin de leur tour sinon.

## [3.22.1] — 2026-10-06
### Corrigé
- **Langue des réponses** : avec l'interface en « Automatique », les sessions recevaient « always answer in English » sur un Mac en français (Node lancé par l'app ne connaît pas la langue du système et répond en-US). La langue vient maintenant de l'app (langues préférées du système), sinon des réglages de macOS / Windows, sinon de LANG ; inconnue, rien n'est imposé. Relancer les sessions déjà ouvertes pour qu'elles la prennent.

## [3.22.0] — 2026-10-05
### Ajouté
- **Langue des réponses de Claude** : les sessions lancées par l'app répondent toujours dans la langue de l'interface (français par défaut pour une app en français), via le réglage `language` de Claude Code. Réglages › Général : autre langue, ou garder le réglage de Claude Code. Le `claude` du terminal n'est pas modifié.

## [3.21.1] — 2026-10-05
### Modifié
- Aperçu des images jointes : propre à chaque session et affiché seulement sur la session active (plus sur les autres panneaux de la vue partagée) ; il ne montre que les images du message en cours et disparaît à l'envoi (avant : les 8 dernières, estompées, restaient affichées).

## [3.21.0] — 2026-10-05
### Ajouté
- **Connexion à Claude qui expire** (« Your login expires in 3 days · run /login to renew ») : bandeau 🔑 quelques jours avant l'expiration (5 par défaut) et notification quotidienne ; **Renouveler** lance la connexion depuis l'app (`claude auth login` en arrière-plan), le navigateur s'ouvre sur la page de Claude, et le code éventuel se colle dans l'app. Seule la date d'expiration est lue, jamais les jetons. Réglages › Général : activer, nombre de jours.
### Corrigé
- Tests : lien de dépôt créé en jonction sous Windows (sans droits admin).

## [3.20.0] — 2026-10-04
### Ajouté
- **Aperçu des images jointes** : miniatures en haut à droite du terminal (encadrées pour le message en cours, estompées une fois envoyées, les 8 dernières) ; clic = l'image en grand avec son nom ; ✕ pour les masquer. Lues sur la machine, rien de plus n'est envoyé.

## [3.19.3] — 2026-10-03
### Corrigé
- **Fenêtre noire** sous forte charge (mémoire saturée) : quand macOS ou Windows tue l'affichage ou le GPU, la fenêtre est recréée automatiquement (de même si elle reste figée plus de 20 s), sans toucher au serveur ni aux sessions. <kbd>Cmd</kbd>+<kbd>R</kbd> et le nouveau « Recharger la fenêtre » du menu de l'icône la recréent aussi quand la page est morte.

## [3.19.2] — 2026-10-02
### Corrigé
- Menu clic droit (terminal, session) : il ne déborde plus en bas d'une fenêtre basse ; il reste dans la fenêtre et défile (molette ou flèches) jusqu'au dernier élément.

## [3.19.1] — 2026-10-02
### Corrigé
- **Thème clair** : le code et les diffs de Claude Code (couleurs prévues pour un fond sombre, y compris en RVB) restent lisibles : le terminal ajuste tout texte trop proche du fond (contraste minimal 4,5:1). Panneau Modifications : couleurs des lignes ajoutées / supprimées et du texte adaptées au thème clair ; barres de défilement aussi.
- Réglages › Synchronisation : le bouton s'appelle « Changer de code (couper l'accès d'une machine)… ».

## [3.19.0] — 2026-10-02
### Ajouté
- **Écran Mémoire** (Réglages › Mémoire) : recherche plein texte et filtres (dossier, machine) dans la mémoire intégrée, les notes de Claude Code et claude-mem (lecture seule). Une fiche se renomme, reçoit une note **« À retenir »** (donnée à Claude en premier au démarrage dans ce dossier), perd une demande ou une réponse fausse (elle ne revient pas), ou s'**oublie** (plus jamais donnée ni recréée) ; les corrections suivent la synchro. Les notes de Claude Code se modifient ou se suppriment (copie gardée 30 jours).
- **Machines de la synchro** (Réglages › Synchronisation › Machines) : liste des machines de l'espace (nom, système, version, mémoire, dernière synchro), place occupée sur le serveur, **Retirer** une machine de la liste, **Changer de code…** (nouvel espace, données de cette machine renvoyées, ancien espace effacé du serveur : l'ancien code est refusé).
- Worker : `GET /usage` (place occupée) et `DELETE /space` (effacement complet d'un espace), testés.
### Corrigé
- Mémoire intégrée : un dossier atteint par un lien symbolique (par exemple `/var` → `/private/var` sur macOS) est reconnu comme le même projet.
- Tests : ne joignent plus jamais le serveur de synchro public.

## [3.18.0] — 2026-10-02
### Ajouté
- **La file d'attente suit le quota** : près de la limite des 5 h (seuil réglable, 95 % par défaut, lu par la barre d'état de l'app) ou au message « 5-hour limit reached ∙ resets … » de Claude Code, la file se met en pause (badge ⏸) et repart seule à la réinitialisation ; les sessions coupées par la limite reçoivent « continue ». Réglages › Général.
- **Demandes programmées** (Réglages › Programmées) : un prompt dans une session, ou un modèle de session lancé, à heure fixe, une fois ou certains jours ; passe par la file d'attente si la session est occupée ; échéance manquée de moins de 2 h rattrapée.
- **Fichiers de ~/.claude reçus : validation, journal, restauration.** Règles, skills, agents et commandes reçus attendent ton accord (case cochée par défaut) ; chaque changement reçu est noté avec sa machine d'origine, **Restaurer** remet la version d'avant ; copies effacées après 30 jours.
- **Worker testé et déployé automatiquement** : `sync-worker/` a ses tests (`npm test`, D1 et R2 locaux) et un workflow GitHub Actions qui les lance et déploie au tag (secret `CLOUDFLARE_API_TOKEN`).
### Sécurité
- Synchro de ~/.claude : plus aucune écriture à travers un lien symbolique, hors de ~/.claude (chemin réel vérifié) ni dans un dossier caché ; bit exécutable non synchronisé ; taille et décompression bornées à la réception.
- Choix de mémoire reçu d'une autre machine : claude-mem n'est plus installé sans accord (proposition dans Réglages) ; le choix n'est publié qu'après un choix fait sur la machine.
- Worker : place occupée comptée par le serveur à chaque morceau (plus la taille annoncée par l'app), au plus 200 morceaux en attente par espace, ménage nocturne par lots et recalcul de la place ; ancienne création de code par le serveur (applis < 3.8) retirée.
### Corrigé
- Synchro de ~/.claude : un fichier devenu trop gros, illisible ou un dossier momentanément inaccessible n'est plus pris pour supprimé (ni propagé) ; suppressions massives bloquées avec avertissement ; une copie par remplacement (la version d'origine n'est plus écrasée), rien remplacé si la copie échoue ; envoi refusé par le serveur (autre machine plus rapide) repris au cycle suivant, aussi pour la mémoire intégrée ; dossier de configuration avec « / » final (Windows) ; préfixe du dossier personnel comparé exactement ; fichiers temporaires ignorés.
- Une conversation introuvable n'empêche plus la synchro des suivantes ; « Reprendre » relit toujours la liste du serveur.
- Nouvelle installation : le partage de la mémoire ne se recoche plus au 2ᵉ démarrage ; une mémoire désactivée (3.13-3.14) reste désactivée.
- Réglages ouverts : les choix changés par une autre machine s'affichent ; installation de claude-mem en échec retentée toutes les 30 min.
- Worker : pagination des sessions au-delà de 1 000 lignes modifiées ; plafond de lignes par espace exact.

## [3.17.0] — 2026-10-02
### Modifié
- **Serveur de synchro** : les conversations chiffrées sont stockées dans **Cloudflare R2** (10 Go gratuits) au lieu de la base D1 (500 Mo), qui ne garde plus que les métadonnées. La place occupée est tenue dans un compteur : plus aucune requête ne relit toutes les lignes. Les morceaux envoyés mais jamais validés sont effacés chaque nuit. Espaces existants migrés, rien à faire dans l'app.
- **Moins de lectures** : la liste du serveur est lue une seule fois par synchronisation (au lieu de 4 : conversations, claude-mem, mémoire intégrée, configuration de Claude).
- Héberger son propre serveur : créer aussi le bucket R2 (`npx wrangler r2 bucket create csm-sync-chunks`).

## [3.16.1] — 2026-10-02
### Ajouté
- Réglages › À propos : bouton **Redémarrer pour mettre à jour** dès qu'une nouvelle version est prête, à côté de *Rechercher des mises à jour*.

## [3.16.0] — 2026-10-02
### Ajouté
- **Le choix de la mémoire est synchronisé** : passer de la mémoire intégrée à claude-mem (ou l'inverse) sur une machine fait passer toutes les machines du même espace, et claude-mem s'y installe au besoin. Une machine qui rejoint l'espace prend le choix déjà partagé. Chiffré, avec la case *Mémoire des sessions*.

## [3.15.0] — 2026-10-02
### Modifié
- **Mémoire des sessions : un seul choix, clair.** Réglages › Général › *Mémoire des sessions : laquelle utiliser ?* propose deux options expliquées : **Mémoire intégrée** (recommandé, rien à installer) ou **claude-mem** (installé automatiquement). Les choix « Les deux » et « Aucune » disparaissent : « Les deux » devient claude-mem, « Aucune » devient la mémoire intégrée.
- **Synchro** : une seule case *Mémoire des sessions* partage la mémoire choisie, au lieu de deux cases (mémoire intégrée, claude-mem).
- La case *Mémoire de Claude* de la configuration de Claude s'appelle maintenant *Notes de Claude Code*, pour ne plus la confondre avec la mémoire des sessions.

## [3.14.0] — 2026-10-02
### Ajouté
- **Synchro de la configuration de Claude** entre les machines (Réglages › Synchronisation › *Configuration de Claude*). Elle couvre :
  - les règles : `~/.claude/CLAUDE.md`, les `.md` qu'il importe et `~/.claude/rules` ;
  - les skills : `~/.claude/skills` ;
  - les agents et commandes : `~/.claude/agents` et `~/.claude/commands` ;
  - la mémoire de Claude : les dossiers `memory/` de `~/.claude/projects`, avec les chemins traduits d'une machine à l'autre.

  Les fichiers sont chiffrés. Les créations, modifications et suppressions suivent, et la version la plus récente gagne. Un fichier remplacé ou supprimé est d'abord sauvegardé dans `claude-sync-backup`. Chaque catégorie a sa case.

## [3.13.0] — 2026-10-02
### Ajouté
- **Choix du moteur de mémoire** (Réglages › Général › *Mémoire des sessions*). Quatre choix : mémoire de Claude Sessions (par défaut), claude-mem, les deux, ou aucune.
  - claude-mem est **installé automatiquement** quand il est choisi et absent. L'état de l'installation s'affiche dans Réglages.
  - Il est activé ou coupé pour les sessions de l'app seulement, via `enabledPlugins` dans leur fichier `--settings`. Le terminal n'est pas touché.
- **Compactage automatique** (Réglages › Général). Par défaut, les sessions de l'app compactent à **la fenêtre complète du modèle**. Autres choix : vers 400 000 tokens, vers 200 000 tokens, ou le réglage de Claude Code.
- À propos : « Créé par Vanta Flow », avec un lien vers son profil GitHub.
### Corrigé
- **Compactage en boucle** : `CLAUDE_CODE_AUTO_COMPACT_WINDOW` réglé bas dans `~/.claude/settings.json` (128000 par exemple) faisait compacter vers 95 000 tokens, toutes les quelques minutes, même avec Opus 1M. Il est maintenant remplacé pour les sessions de l'app.
- Après un compactage, la mémoire des sessions n'est plus réinjectée : le résumé la contient déjà.
### Modifié
- L'ancienne case *Mémoire des sessions* est migrée vers le nouveau choix : cochée devient la mémoire de Claude Sessions, décochée devient *Aucune*.
- Avec la mémoire de Claude Sessions (le choix par défaut), claude-mem n'est plus chargé dans les sessions de l'app. Pour le garder, choisir *Les deux*.

## [3.12.0] — 2026-10-02
### Ajouté
- **Mémoire des sessions, sans claude-mem** (Réglages › Général, activée par défaut).
  - Chaque session lancée par l'app est résumée au fil de l'eau : demandes, fin des réponses de Claude, fichiers modifiés, branche et machine.
  - Au démarrage d'une session, Claude reçoit (hook `SessionStart`) les 6 sessions les plus récentes du même dossier, puis la liste des autres dossiers récents.
  - La mémoire complète est gardée en Markdown, un fichier par dossier (`memory/projects/`), que Claude peut lire et fouiller.
  - Aucun plugin ni appel d'API : seule la suite du transcript est lue à la fin de chaque tour.
- **Mémoire partagée entre machines** (Réglages › Synchronisation › *Mémoire des sessions*, cochée par défaut).
  - Les résumés sont chiffrés de bout en bout, comme les conversations.
  - Une session commencée sur le Mac donne son contexte à la suivante sur le PC, dans le même projet.
  - Si un résumé a changé des deux côtés, la version la plus récente gagne.
- `GET /api/memory` : liste des fiches mémoire.

## [3.11.1] — 2026-09-30
### Corrigé
- **Mise à jour automatique jamais déclenchée sur une app laissée ouverte** : les nouvelles versions n'étaient cherchées qu'au lancement puis toutes les 6 h (ou au retour sur la fenêtre après 1 h), donc une version sortie pendant que l'app tournait en arrière-plan n'était ni téléchargée ni installée. Vérification désormais toutes les 30 minutes, fenêtre cachée comprise.

### Ajouté
- Journal `update.log` dans le dossier de données : étapes de la mise à jour et raison de l'attente d'une installation automatique.

## [3.11.0] — 2026-09-30
### Ajouté
- **Fréquence de synchronisation réglable** (Réglages › Synchronisation › *Synchroniser automatiquement*) : toutes les 5, 10, 30 minutes ou toutes les heures (5 min par défaut). Les changements faits sur la machine partent toujours tout de suite ; « Synchroniser maintenant » force une synchro. Le nouvel intervalle s'applique sans redémarrer.

### Modifié
- La synchro automatique passe de toutes les 30 secondes à toutes les 5 minutes par défaut (moins de trafic, moins de réveils).

## [3.10.0] — 2026-09-30
### Ajouté
- Mises à jour (Windows et macOS) : installation et redémarrage automatiques. Une version prête s'installe seule dès que la fenêtre est réduite ou cachée en arrière-plan (l'app revient alors cachée) ou que l'ordinateur est inactif depuis 5 min, jamais pendant qu'une session travaille ; les sessions sont restaurées. Réglage « Installer la mise à jour et redémarrer tout seul » (activé par défaut). Sur macOS, reste manuel si le remplacement de l'app demande un mot de passe administrateur.

## [3.9.1] — 2026-09-30
### Corrigé
- Mémoire synchronisée : « version de claude-mem trop ancienne » se répare tout seul. Quand la base de mémoire de l'app a été créée par un claude-mem trop ancien, l'app met claude-mem à jour (commande claude plugin update), relance sa mémoire avec la nouvelle version, qui migre la base, puis reprend la synchro (au plus une tentative toutes les 6 h ; étapes affichées dans Réglages › Synchronisation). La version de claude-mem réellement installée est utilisée en priorité.

## [3.9.0] — 2026-09-29
### Ajouté
- Groupes : boutons ✎ (renommer) et ✕ (supprimer) au survol de l'en-tête, double-clic sur le nom pour renommer, commandes de la palette « Renommer / Supprimer le groupe ». Renommer vers un groupe existant fusionne.
- Synchro de la mémoire claude-mem (option cochée par défaut) : les sessions de l'app ont leur propre base claude-mem, dont observations, résumés et prompts sont envoyés chiffrés et chargés sur chaque machine de l'espace — une machine qui saisit le code récupère toute la mémoire à sa première synchro. Le `claude` du terminal système garde sa mémoire locale, jamais touchée.
### Corrigé
- macOS : la mise à jour automatique fonctionne enfin — téléchargement du .dmg de l'architecture, empreinte sha512 vérifiée, remplacement de l'app et relance au redémarrage (repli sur le lien de téléchargement en cas d'échec).

## [3.8.0] — 2026-09-29
### Sécurité (audit complet)
- Synchro : le code ne quitte plus les machines. Il est tiré localement ; le serveur ne reçoit qu'une clé d'accès dérivée (HKDF) dont il ne garde que l'empreinte, et ne peut donc plus déchiffrer. Les anciens espaces sont rattachés automatiquement ; créer un nouveau code est recommandé pour un chiffrement strict.
- Synchro : les sessions (nom, dossier, arguments…) sont chiffrées et authentifiées ; les arguments repris d'une autre machine sont limités au modèle, au mode (hors bypassPermissions) et à l'effort (un serveur ou un tiers ne peut plus faire exécuter de commande via --settings, --dangerously-skip-permissions…). Couleur, groupe et nom validés.
- Synchro : chiffrement lié à l'élément (session, version, date) : un serveur ne peut plus échanger deux conversations ni en remettre une ancienne ; identifiant de conversation vérifié avant d'en faire un nom de fichier. HTTPS exigé (sauf serveur local).
- Serveur de synchro : limites par adresse (/64 en IPv6), par espace (5000 lignes, 200 Mo) et au total.
- Verrouillage : l'identifiant de conversation d'une session verrouillée n'est plus exposé, et --resume / --continue dans les arguments d'une nouvelle session sont refusés comme « Reprendre ». Essais de mot de passe limités aussi par HTTP (5 puis attente croissante).
- Les sessions ne reçoivent plus le jeton complet de l'API : un jeton dédié n'ouvre que la route des hooks (tout ce que Claude exécute en héritait).
- Fichiers de données (jeton, réglages, sessions, état de synchro) créés en lecture/écriture pour l'utilisateur seul.
### Ajouté
- Synchro : liste des groupes (vides compris, dans l'ordre, réunie à la première synchro) et modèles de session (chiffrés) ; le déplacement d'une session entre groupes suit sur les autres machines. Choix de ce qui est synchronisé : conversations, groupes, modèles (Réglages › Synchronisation › À synchroniser).

## [3.7.0] — 2026-09-29
### Ajouté
- Groupes : bouton 🗂 « Nouveau groupe » (barre latérale, palette) ; un groupe créé reste visible vide. Glisser une session sur le titre d'un groupe (ou sur une session de ce groupe) l'y déplace ; menu « Déplacer vers le groupe… » ; clic droit sur un groupe : nouvelle session dedans, renommer (les sessions suivent), supprimer.

## [3.6.0] — 2026-09-29
### Ajouté
- Barre d'état des quotas dans chaque session : 5 h / 7 j avec l'heure et le délai de réinitialisation, contexte utilisé, modèle (`5h 20% ↻ 13:21 (2h09) · 7j 90% ↻ jeu 18:44 (2j7h)`). Fournie seulement si tu n'as pas ta propre `statusLine` Claude Code ; réglage dans Réglages › Général.

## [3.5.1] — 2026-09-29
### Modifié
- Terminal : plus de barre de défilement (inutile : la molette fait défiler, et en plein écran c'est Claude qui défile).

## [3.5.0] — 2026-09-29
### Ajouté
- Synchro : les **conversations** suivent maintenant les sessions d'une machine à l'autre (historique et contexte). « Reprendre » sur le PC continue la conversation commencée sur le Mac, et inversement. Chiffrées de bout en bout (AES-256-GCM, clé dérivée du code de synchro) : le serveur ne peut pas les lire. Réglage « Synchroniser aussi les conversations » (activé par défaut). Nécessite la mise à jour du serveur de synchro (sync-worker, nouvelles tables D1).
### Corrigé
- Terminal : avec Claude Code en plein écran (`"tui": "fullscreen"`), la barre de défilement de xterm restait figée (c'est Claude qui fait défiler) ; elle est masquée dans ce mode.

## [3.4.4] — 2026-09-29
### Corrigé
- Barre du haut : elle reste sur une seule ligne. Le titre, le dossier et le message se tronquent (…) en premier ; quand la fenêtre est étroite, le message puis le dossier sont masqués ; les boutons restent toujours visibles.

## [3.4.3] — 2026-09-29
### Corrigé
- macOS : les sessions ne démarrent plus en « env: node: No such file or directory » (code 127) quand l'app est lancée avec un PATH minimal (shell de connexion trop lent au démarrage). Le serveur complète le PATH avec les emplacements usuels de node/claude (fnm, nvm, volta, Homebrew…) et le dossier réel de claude ; délai du shell de connexion porté à 10 s.
- Fenêtre « Nouvelle session » : plus de défilement horizontal, les listes déroulantes restent dans leur colonne.
- Barre du haut : les boutons passent à la ligne quand la fenêtre est étroite au lieu d'être rognés.

## [3.4.2] — 2026-09-28
### Corrigé
- L'heure affichée (dernière synchro, etc.) suit le fuseau du système même quand les données de fuseaux embarquées par Electron sont périmées (ex. Maroc passé à GMT le 20/09/2026 : l'app affichait GMT+1).

## [3.4.1] — 2026-09-28

### Modifié
- **Code de synchro créé en un clic** : Réglages › Synchronisation › **Créer un code** demande au serveur un code court (`XXXX-XXXX-XXXX-XXXX-XXXX`), l'enregistre en base (empreinte seulement) et l'affiche en clair avec **Copier**. Sur une autre machine, **J'ai déjà un code** puis **Activer**. Plus besoin de configurer le serveur à la main ; les codes créés avant restent valables. Le serveur limite la création de codes et refuse tout code inconnu (#27).

## [3.4.0] — 2026-09-28

### Ajouté
- **Synchronisation de la liste des sessions entre machines** (PC ↔ Mac) : nom, dossier, modèle et options, groupe, épinglage, couleur, accès téléphone. Les conversations restent locales. Désactivée par défaut ; s'active en collant un **code de synchro** (Réglages › Synchronisation). Chaque code est un espace isolé sur un serveur Cloudflare (Worker + D1, dans `sync-worker/`) qui n'accepte que les clés autorisées. Une session venue d'ailleurs apparaît arrêtée avec un badge ⇄ ; « Reprendre » ouvre une nouvelle conversation dans le dossier traduit (dossier personnel automatique, alias pour les autres). La modification la plus récente gagne ; les suppressions se propagent (#27).

### Modifié
- **Son des notifications coupé par défaut**, y compris sur les installations existantes (une fois ; il se rallume dans Réglages › Notifications).

## [3.3.3] — 2026-09-25

### Corrigé (tests manuels sur Mac, #1)
- **État après Ctrl+C / Échap** : la session repasse à « prêt (interrompu) » (Claude Code n'appelle aucun hook dans ce cas) (#32).
- **Session en attente de permission** : l'afficher ne la marque plus « prête » ; le rouge reste tant que Claude attend (#32).
- **macOS sans signature Apple** : notifications par AppleScript et point rouge sur l'icône du Dock (le centre de notifications refuse les apps non signées) ; un seul rebond du Dock par attente ; Cmd+W garde l'icône dans le Dock ; couleur du point rouge de la barre de menus (#33).
- **Déplacer / Copier depuis un terminal** : la conversation garde son modèle (lu dans le transcript) au lieu de repasser en opus.
- Palette : « Aucun résultat » n'est plus écrasé sur deux lignes.

## [3.3.2] — 2026-09-25

### Modifié
- Délais plus larges : hooks de Claude (15 s), démarrage du serveur par l'app (30 s), arrêt du serveur avant redémarrage / mise à jour (15 s) — évite une session bloquée sur « démarrage » ou un faux « le serveur ne démarre pas » sur une machine chargée.
- Guide : astuce `/theme` pour les couleurs de Claude Code en thème clair ; fiche et captures du Microsoft Store (`store-assets/`).

## [3.3.1] — 2026-09-25

### Corrigé (retours des tests sur Mac, #1)
- **Premier lancement sur macOS récent** : procédure mise à jour (Réglages Système › Confidentialité et sécurité › *Ouvrir quand même*, ou `xattr -cr`) ; « clic droit › Ouvrir » ne suffit plus.
- **Menus macOS** entièrement traduits (Édition, Fenêtre étaient en anglais), selon la langue du système ; ajout de Réglages… (⌘,) dans Fichier.
- **Chemins de `claude` et `node` avec fnm** : les dossiers temporaires par shell (`fnm_multishells`) sont remplacés par leur emplacement réel.

### Préparé
- Paquet Microsoft Store (nom réservé : « Claude Sessions Manager ») — voir STORE.md (#29).

## [3.3.0] — 2026-09-25

### Ajouté
- **Accès depuis l'app Claude (téléphone) et claude.ai/code** grâce à la fonction Remote Control de Claude Code : case dans « Nouvelle session », bascule pour une session ouverte (⋯, palette, sans relancer), réglage pour toutes les nouvelles sessions, badge 📱 ; la session garde son nom dans l'app Claude et se reconnecte après un redémarrage (#28).

### Corrigé
- « + Nouvelle » : un nom, un groupe, un mode, un premier prompt ou des arguments saisis juste après l'ouverture de la fenêtre pouvaient être effacés (le clic était pris pour un modèle de session).

## [3.2.2] — 2026-09-25

### Ajouté
- **Bibliothèque de prompts pré-remplie** au premier lancement : 8 prompts prêts à l'emploi (relire, tests, expliquer, commit, bug, plan, documenter, résumer), modifiables.
- **Enregistrer une session comme modèle** (⋯, clic droit, palette) : reprend son dossier, son groupe, son modèle et son mode.
- Écrans vides explicatifs (modèles) avec bouton pour créer directement ; la liste « Modèle de session » est toujours visible dans « Nouvelle session ».

## [3.2.1] — 2026-09-25

### Modifié
- **Thème automatique par défaut** : « Système » suit le mode clair / sombre de Windows et macOS en direct (Clair et Sombre restent disponibles) ; la fenêtre s'ouvre directement dans la bonne couleur.
- **Mises à jour** : vérification aussi au retour sur la fenêtre (au plus une fois par heure), en plus du lancement et des 6 h.
- **Documentation** : le README devient un guide complet (22 sections : sessions, groupes, vue partagée, worktrees, verrouillage, notifications, réglages, raccourcis, dépannage…), publié aussi sur le site (`guide.html`, généré depuis le README par `npm run guide`). Les anciens liens du README restent valides (ancres de compatibilité).

## [3.2.0] — 2026-09-25

### Ajouté
- **Verrouiller une session par mot de passe** (menu ⋯, clic droit, palette ou <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>L</kbd>). Le verrou est appliqué par le serveur : tant qu'une fenêtre n'a pas déverrouillé la session, elle n'en reçoit ni l'affichage ni l'historique, sa saisie est ignorée et les actions sensibles (modifications, export, chronologie, file d'attente, fermeture) sont refusées ; le titre est masqué dans l'historique. Mot de passe haché (scrypt), essais limités, indice facultatif. Reverrouillage automatique quand la fenêtre est réduite ou après une inactivité (Réglages › Sécurité). Le verrou protège l'affichage dans l'application : les transcripts de Claude Code restent des fichiers locaux.
- **Réduire dans la zone de notification** (Windows) / la barre de menus (macOS) au lieu de la barre des tâches ; clic sur l'icône = afficher / masquer ; menu de l'icône avec la liste des sessions et leur état (clic = y aller) ; point rouge sur l'icône quand une session attend ; infobulle avec le nombre de sessions. Réglages « réduire » et « fermer » dans Général.

## [3.1.0] — 2026-09-25

### Travail en parallèle
- **Une session = un worktree git** : option à la création (nouvelle branche dans `<dépôt>.worktrees/`), badge de branche, fermeture avec « garder / fusionner puis supprimer / supprimer » (#10).
- **Vue partagée** : 1, 2 (colonnes ou lignes) ou 4 sessions côte à côte ; glisser une session sur un panneau ; <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>←</kbd>/<kbd>→</kbd> pour changer de panneau (#11).
- **Panneau Modifications** : fichiers modifiés, diff coloré, annuler un fichier, commit (message proposé), fusion du worktree (#12).
- **Groupes, épinglage, couleur** dans la barre latérale (#13) ; **modèles de session** (dossier, modèle, mode, worktree, groupe, premier prompt) (#14).

### Confort et suivi
- **Palette de commandes** <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>K</kbd> : sessions, conversations, modèles, prompts, actions (#5).
- **Interface en anglais** (langue du système ou réglage) (#15).
- **Bibliothèque de prompts** avec variables `{dossier}`, `{branche}`, `{nom}`, `{selection}` (#16) ; **file d'attente** de prompts envoyés quand la session a fini (#17) ; **envoi groupé** à plusieurs sessions (#18).
- **Recherche** dans tous les terminaux ouverts <kbd>Ctrl</kbd>+<kbd>Maj</kbd>+<kbd>F</kbd> (#19).
- **Consommation** : tokens et coût estimé par session, 5 h / jour / 7 jours, graphique, sessions les plus coûteuses (#20) ; **chronologie** des outils utilisés (#21).
- **Alertes** : son, ne pas déranger, rappel si une session attend, alerte si elle travaille trop longtemps, alertes coupées par session (#22).
- **Export** d'une conversation en Markdown, copie, impression / PDF (#24).
- **Assistant** de premier lancement (#25) ; **mode focus** et **barre latérale compacte** (#26) ; **thème clair**.

### Fondations
- **Mises à jour automatiques** (Windows : téléchargement en arrière-plan, installation au redémarrage ; macOS : notification + lien) (#3).
- **Ouvrir dans** l'éditeur (VS Code, Cursor, Windsurf, Zed, IntelliJ, Sublime ou commande personnalisée), l'Explorateur / le Finder, un terminal (#4).
- **Réglages** partagés entre l'app et le navigateur (#6) ; **Diagnostic** avec rapport à copier (#7) ; **Journaux** filtrables (#23).
- **Tests de bout en bout** avec un faux `claude` (serveur + application Electron via Playwright), exécutés dans la CI avant chaque release (#8).

### Corrigé
- Glisser une image affichait « Échec : route » quand l'app se branchait sur un serveur plus ancien : bandeau « serveur ancien » et redémarrage en un clic, sessions restaurées (#2).
- Une instance de test (autre port) avait le même verrou d'instance unique que l'app installée.

## [3.0.0] — 2026-09-25
- Application de bureau Windows / macOS (Electron) : fenêtre dédiée, icône de barre des tâches / de menus, serveur embarqué, sécurité renforcée (isolation, CSP, permissions), rendu GPU, installeur NSIS et `.dmg`.
- Projet open source (MIT), site GitHub Pages, politique de confidentialité.

## [2.x]
- Paquet npm Windows / macOS et commande `csm` ; renommage des sessions ; images et fichiers (glisser-déposer, coller, Joindre) ; menu clic droit.

## [1.x]
- Plusieurs sessions Claude Code dans une fenêtre, état en direct via hooks, historique, reprise automatique après redémarrage, import des sessions ouvertes dans un terminal.

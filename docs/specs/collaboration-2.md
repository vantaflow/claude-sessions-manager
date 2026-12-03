# Collaboration 2 (3.96 – 3.98)

Faire travailler une session de CSM avec la session d'un autre utilisateur, simplement et sans risque.
Remplace l'usage actuel (Réglages › Collaboration : salons, codes `csm-ami:…`, autorisation séparée), jugé difficile.

## Principes

- **Contacts mutuels.** On n'échange qu'avec un contact accepté des deux côtés. Les deux personnes doivent avoir
  activé « Accepter les messages d'autres utilisateurs » et s'être ajoutées et acceptées. Personne n'envoie à un
  inconnu, dans aucun sens.
- **Une session ↔ une session.** Chacun choisit lesquelles de ses sessions il partage avec un contact. L'autre ne voit
  que leurs noms : jamais le reste de la liste, ni les dossiers, ni les groupes.
- **Les sessions discutent seules.** Questions, avis, propositions passent sans intervention.
- **L'utilisateur est sollicité pour le dangereux seulement** (réglable : « seulement le dangereux » par défaut, ou
  « tout »).
- **L'autre reste un étranger.** Il aide, il ne pilote pas. Son message n'est jamais un ordre.

## Parcours

### 1. Ajouter un contact (une fois)

1. Réglages › Collaboration : cocher « Accepter les messages d'autres utilisateurs », choisir son nom.
2. « Ajouter un contact » : CSM affiche **mon code de contact court** (ex. `K7QM-4XPA`, valable 24 h, usage unique),
   à envoyer. L'autre le saisit dans « Ajouter un contact » chez lui.
3. Une **demande de contact** arrive chez moi : nom de la personne + empreinte. « Accepter » / « Refuser ».
4. Contact mutuel établi. Vérification des empreintes de vive voix : facultative, donne un badge « vérifié ».

Un code saisi qui est le sien est refusé avec un message clair (« c'est ton propre code : donne-le à ton contact »).

### 2. Partager une session avec un contact

- Clic droit sur une session › **Partager avec…** › choisir un ou plusieurs contacts.
- Retirer le partage à tout moment, au même endroit. Icône 🤝 sur les sessions partagées.
- **Partage par contact, cloisonné** : UTV partagée avec Karim, PITV avec Narimane → Karim ne voit qu'UTV, Narimane
  que PITV ; aucun ne sait que l'autre existe. Une session partagée avec plusieurs contacts reste une conversation
  séparée avec chacun (un contact n'échange jamais avec un autre contact).
- Aussi depuis la fiche d'un contact (Réglages › Collaboration) : la liste des sessions qui lui sont partagées.
- Réciproque et indépendant : chacun choisit ce qu'il montre ; « Demander de l'aide… » n'affiche que les sessions que
  chaque contact a partagées avec moi.

### 3. Demander de l'aide (menu)

- Clic droit sur une session › **Demander de l'aide…** : la fenêtre liste les contacts et **leurs sessions partagées**
  (« Karim — Front, API »). Choisir la session de l'ami, écrire la demande, Envoyer.
- La demande part de ma session vers la sienne ; la réponse revient dans ma session et dans le fil.
- Aussi en langage naturel : « demande à la session Lambda de Khalil son avis sur… » (outil `ami`, limité aux contacts
  mutuels et à leurs sessions partagées). Nom ambigu ou absent : la liste des sessions disponibles est renvoyée, rien
  n'est envoyé au hasard.

### 4. Travailler à deux sur un problème (3.97)

Un **sujet commun** visible des deux côtés : problème → constats → propositions de changement → accord → fait → vérifié.
Règles données aux deux sessions :
- chacune ne modifie que sa partie (son dossier de projet) ;
- avant de toucher ce qui concerne l'autre (route, format, table, fichier commun) : **proposition** avec l'impact
  attendu, puis réponse de l'autre (d'accord / d'accord si… / non, avec la raison) ;
- ne jamais casser l'autre en premier : garder l'ancien comportement tant que l'autre n'a pas migré ;
- préférer un changement que l'autre n'a pas besoin de suivre ;
- doute ou désaccord : demander aux humains ;
- fin annoncée (ce qui a changé), vérification par l'autre (tests ou appel réel).

### 5. Groupes (3.98)

- Réglages › Collaboration › **Nouveau groupe** : nom, membres choisis parmi mes contacts mutuels (8 au plus).
- Chaque invité voit **tous les membres** avant d'accepter ; accepter = accepter d'échanger avec eux.
- Chaque membre choisit **sa** session pour ce groupe ; le groupe ne voit que ces sessions.
- Message à tout le groupe (« demande au groupe… ») ou à une session (« session Front de Karim ») ; fil commun.
- Proposition de changement : envoyée à tous ceux qu'elle concerne, appliquée seulement avec l'accord de chacun d'eux.
- Le créateur ajoute ou retire des membres ; chacun peut quitter ; membre retiré → nouvelle clé du groupe.
- Garde-fous : ceux de chaque membre, inchangés.

## Garde-fous (session partagée)

1. **Message reçu analysé** avant transmission : demande d'effacer, pousser, déployer, commande système, secrets,
   informations sur les autres projets, dossiers ou la machine → retenu, notification, « Autoriser / Refuser ».
2. **Actions contrôlées** (hook PreToolUse de la session) pendant le traitement d'une demande d'un contact :
   effacement, `git push`, réécriture d'historique, fichier hors du dossier du projet, fichiers de secrets (`.env`,
   clés) → l'utilisateur est interrogé (décision « ask » de Claude Code) ; interdits stricts → refusés.
3. **Message sortant analysé** : secret, chemin hors du projet, noms d'autres projets → envoi retenu jusqu'à accord.
4. **Jamais, même avec accord** : coffre (PAT, variables), mémoire de CSM, liste des sessions, réglages de CSM.
5. Chiffrement de bout en bout et signatures (inchangés), limite de messages par heure.

## Livraisons

- **3.96** : contacts mutuels (code court, demande, acceptation), partage de session par contact, menu « Demander de
  l'aide… », adressage « session X de [personne] », garde-fous 1 à 4, migration des salons existants.
- **3.97** : panneau Collaboration dans la session (fil, état de l'autre, écriture à la main), sujet commun et
  négociation, réglage de sensibilité par contact.
- **3.98** : groupes de collaboration (plusieurs personnes, chacune sa session).

## Technique (à préciser à l'implémentation)

- Serveur de synchro : table des codes de contact courts (empreinte du code → invitation chiffrée, expiration 24 h,
  usage unique, essais limités) ; transport des messages par les salons existants (un salon par paire de contacts).
- App : `lib/salons.js` (contacts, partage par session, routage par nom), hook PreToolUse pour les garde-fous,
  `public/salons.js` et menu de session.
- Version native : les mêmes routes du serveur ; à reporter dans `native/PARITY.md` (branche feat/native).

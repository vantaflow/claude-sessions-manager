# Kalyxo sur un serveur

Kalyxo sans écran sur un serveur Linux, ouvert depuis un navigateur avec le code de synchro.

- `porte.js`, `page.js` : seule entrée depuis Internet. Le code reste dans le navigateur ; la porte vérifie la clé qui en est tirée auprès du serveur de synchro.
- `deploy/` : services systemd, réseau isolé des sessions, exemples Caddy et `porte.env`.
- `CSM_SERVER=1` : Kalyxo hébergé, jamais relié au compte de synchro (`lib/settings.js`).

`/etc/kalyxo-porte/cles` contient les empreintes (SHA-256) des clés d'accès admises, une par ligne. Après un changement de code, y mettre la nouvelle.

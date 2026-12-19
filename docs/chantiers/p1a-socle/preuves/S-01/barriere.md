$ npm run lint
  0 errors and 3 warnings potentially fixable with the `--fix` option.

$ oxlint lib/envintel.js test/envintel.test.js
(corrigé : paramètre inutilisé retiré ; oxlint relancé : 0 avertissement, 0 erreur)
$ node --test --test-force-exit test/envintel.test.js
ℹ tests 14
ℹ pass 13
ℹ fail 0
$ node --test --test-force-exit --test-name-pattern="[Ee]nvironnement|tests du projet|Chantier" test/server.test.js test/party.test.js
ℹ tests 8
ℹ pass 8
ℹ fail 0

## Après correction de SEC-1
$ oxlint lib/envintel.js test/envintel.test.js
$ npm run lint
  0 errors and 3 warnings potentially fixable with the `--fix` option.

$ node --test --test-force-exit test/envintel.test.js
ℹ tests 15
ℹ pass 14
ℹ fail 0

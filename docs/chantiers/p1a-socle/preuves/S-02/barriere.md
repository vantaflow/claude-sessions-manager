$ npm run lint
  0 errors and 3 warnings potentially fixable with the `--fix` option.

$ oxlint lib/envintel.js test/envintel.test.js
$ node --test --test-force-exit test/envintel.test.js
ℹ tests 25
ℹ pass 24
ℹ fail 0
$ node --test --test-force-exit --test-name-pattern="[Ee]nvironnement|tests du projet|Chantier" test/server.test.js test/party.test.js
ℹ tests 8
ℹ pass 8
ℹ fail 0

$ npm run lint
  0 errors and 3 warnings potentially fixable with the `--fix` option.

$ oxlint lib/envintel.js test/envintel.test.js test/jsonschema.js docs/schemas/environment.d.ts
(aucune ligne = aucun avertissement)
$ node --test --test-force-exit test/envintel.test.js
ℹ tests 32
ℹ pass 31
ℹ fail 0
$ node --test --test-force-exit --test-name-pattern="[Ee]nvironnement|tests du projet|Chantier" test/server.test.js test/party.test.js
ℹ tests 8
ℹ pass 8
ℹ fail 0

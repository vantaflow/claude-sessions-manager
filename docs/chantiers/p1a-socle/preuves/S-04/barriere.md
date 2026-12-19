$ npm run lint
  0 errors and 3 warnings potentially fixable with the `--fix` option.

$ oxlint lib/engineering.js lib/envintel.js lib/memai/mcp.js server.js lib/tests.js test/envintel.test.js
lib/memai/mcp.js:72:68: warning eslint(no-unused-expressions): Expected expression to be used help: Consider using this expression or removing it
server.js:494:47: warning unicorn(no-useless-fallback-in-spread): Empty fallbacks in spreads are unnecessary help: Spreading falsy values in object literals won't add any unexpected properties, so it's unnecessary to add an empty object as fallback.
server.js:665:50: warning eslint(no-control-regex): Unexpected control characters help: Avoid matching control characters in regular expressions. If intentional, disable this rule for the expression.
(3 avertissements oxlint sur des lignes existantes non touchées par la story — mcp.js:72, server.js:494 et 665 — : dette de départ, non corrigés ici)
$ node --test --test-force-exit test/envintel.test.js
ℹ tests 38
ℹ pass 37
ℹ fail 0
$ node --test --test-force-exit --test-name-pattern="[Ee]nvironnement|tests du projet|Chantier" test/server.test.js test/party.test.js
ℹ tests 11
ℹ pass 11
ℹ fail 0

$ npm run lint
  0 errors and 3 warnings potentially fixable with the `--fix` option.

$ oxlint (fichiers touchés par les corrections)
lib/party/adapters.js:9:16: warning eslint(no-unused-vars): Variable 'execFile' is declared but never used. Unused variables should start with a '_'. help: Consider removing this declaration.
lib/envintel.js:191:38: warning eslint(no-useless-escape): Unnecessary escape character '[' help: Replace `\[` with `[`.
(2 avertissements ci-dessus corrigés aussitôt : execFile inutilisé dans adapters.js, échappement inutile dans SAFE_NAME ; oxlint relancé : aucun)
$ node --test --test-force-exit test/envintel.test.js
ℹ tests 55
ℹ pass 54
ℹ fail 0
$ node --test --test-force-exit test/party.test.js
ℹ tests 91
ℹ pass 90
ℹ fail 0

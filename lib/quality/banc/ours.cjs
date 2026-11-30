// Banc : analyse la liste de fichiers avec notre moteur ; JSON [{ file, line, rule, severity, message }] + temps.
const fs = require('fs');
const { analyze } = require(process.argv[2]);
(async () => {
  const files = fs.readFileSync(process.argv[3], 'utf8').split(/\r?\n/).filter(Boolean), out = [];
  const t0 = Date.now();
  for (const f of files) for (const i of await analyze(f, fs.readFileSync(f, 'utf8'))) out.push({ file: f, ...i });
  fs.writeFileSync(process.argv[4], JSON.stringify(out, null, 1));
  console.log(`${files.length} fichiers, ${out.length} remarques, ${Date.now() - t0} ms`);
})();

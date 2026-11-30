// Banc : compare Sonar et notre moteur sur les mêmes fichiers. node compare.cjs sonar.json ours.json
const fs = require('fs');
const sonar = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), ours = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
const rk = r => String(r).split(':').pop();
// règle Sonar -> notre règle équivalente
const MAP = {
  S1481: 'B05', S1854: 'B05', S1764: 'B01', S6679: 'B01', S1871: 'B02', S3923: 'B02', S2486: 'B03', S108: 'B03|B07', S1763: 'B04', S1656: 'B06',
  S2068: 'S01', S6418: 'S01', S6437: 'S01', S2077: 'S02', S3649: 'S02', S1523: 'S03', S138: 'M01', S107: 'M02', S134: 'M03', S3776: 'M04', S1541: 'M04',
  S4144: 'M05', S106: 'M06', S2228: 'M06', S4507: 'M06', S125: 'M07', S1135: 'M08', S1134: 'M08',
};
const TOL = { M01: 3, M02: 3, M03: 3, M04: 3, M05: 5, B03: 2, B07: 2 };
const key = f => f.toLowerCase();
const byFile = new Map();
for (const o of ours) { const k = key(o.file); (byFile.get(k) || byFile.set(k, []).get(k)).push({ ...o, r: o.rule.replace('CSM-', '') }); }
const stats = {}, unmapped = {}, matchedOurs = new Set();
for (const s of sonar) {
  const r = rk(s.rule), m = MAP[r];
  if (!m) { unmapped[r] = (unmapped[r] || 0) + 1; continue; }
  const st = stats[r] || (stats[r] = { n: 0, found: 0, ours: m });
  st.n++;
  const hit = (byFile.get(key(s.file)) || []).find(o => new RegExp(`^(${m})$`).test(o.r) && Math.abs(o.line - s.line) <= (TOL[o.r] ?? 1));
  if (hit) { st.found++; matchedOurs.add(hit); }
}
const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
const total = Object.values(stats).reduce((a, s) => a + s.n, 0), found = Object.values(stats).reduce((a, s) => a + s.found, 0);
console.log(`Sonar : ${sonar.length} remarques ; ${total} relèvent de règles que nous avons (${pct(total, sonar.length)} %) ; nous en retrouvons ${found} (${pct(found, total)} %)\n`);
console.log('règle Sonar  →  nôtre      trouvées');
for (const [r, s] of Object.entries(stats).sort((a, b) => b[1].n - a[1].n)) console.log(`  ${r.padEnd(8)} → ${s.ours.padEnd(8)} ${String(s.found).padStart(4)} / ${String(s.n).padEnd(4)} ${pct(s.found, s.n)} %`);
const mine = {};
for (const list of byFile.values()) for (const o of list) { const m = mine[o.r] || (mine[o.r] = { n: 0, ok: 0 }); m.n++; if (matchedOurs.has(o)) m.ok++; }
console.log('\nnos règles : confirmées par Sonar');
for (const [r, m] of Object.entries(mine).sort((a, b) => b[1].n - a[1].n)) console.log(`  ${r.padEnd(5)} ${String(m.ok).padStart(4)} / ${String(m.n).padEnd(4)} ${pct(m.ok, m.n)} %`);
console.log('\nrègles Sonar que nous ne cherchons pas (les plus fréquentes)');
for (const [r, n] of Object.entries(unmapped).sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log(`  ${r.padEnd(8)} ${n}`);
fs.writeFileSync(process.argv[3].replace(/\.json$/, '-unconfirmed.json'), JSON.stringify([...byFile.values()].flat().filter(o => !matchedOurs.has(o)), null, 1));

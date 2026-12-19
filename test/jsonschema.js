'use strict';
// Validateur JSON Schema minimal (outil de test, aucune dépendance) : seulement les mots-clés utilisés par
// docs/schemas/*.schema.json. Strict : un mot-clé inconnu ou un $ref non local lève une exception, pour qu'un
// schéma ne puisse jamais s'appuyer sur une règle que ce validateur ignorerait en silence.
const KEYWORDS = new Set(['type', 'required', 'properties', 'additionalProperties', 'enum', 'items', 'const', 'pattern', '$ref', '$defs']);
const ANNOTATIONS = new Set(['$schema', '$id', '$comment', 'title', 'description']);

function resolve(root, ref) {
  const m = /^#\/\$defs\/([\w-]+)$/.exec(String(ref));
  if (!m || !root.$defs?.[m[1]]) throw new Error(`$ref non pris en charge ou introuvable : ${ref}`);
  return root.$defs[m[1]];
}
function checkKeywords(s) {
  for (const k of Object.keys(s)) if (!KEYWORDS.has(k) && !ANNOTATIONS.has(k)) throw new Error(`mot-clé non pris en charge : ${k}`);
}
const typeOk = (t, v) => (t === 'object' ? v !== null && typeof v === 'object' && !Array.isArray(v)
  : t === 'array' ? Array.isArray(v) : t === 'integer' ? Number.isInteger(v) : t === 'null' ? v === null
    : t === 'number' ? typeof v === 'number' && Number.isFinite(v) : typeof v === t);

// erreurs [{ path, keyword, message }] ; tableau vide = conforme
function validate(root, data) {
  const errors = [];
  const walk = (s, v, at) => {
    if (s === true) return;
    if (s === false) { errors.push({ path: at, keyword: 'false', message: 'interdit' }); return; }
    checkKeywords(s);
    if (s.$ref) { walk(resolve(root, s.$ref), v, at); return; }
    if (s.type !== undefined) {
      const types = [].concat(s.type);
      if (!types.some(t => typeOk(t, v))) { errors.push({ path: at, keyword: 'type', message: `attendu ${types.join('|')}` }); return; }
    }
    if ('const' in s && v !== s.const) errors.push({ path: at, keyword: 'const', message: `attendu ${JSON.stringify(s.const)}` });
    if (s.enum && !s.enum.includes(v)) errors.push({ path: at, keyword: 'enum', message: `hors liste` });
    if (s.pattern && typeof v === 'string' && !new RegExp(s.pattern, 'u').test(v)) errors.push({ path: at, keyword: 'pattern', message: `ne suit pas ${s.pattern}` });
    if (Array.isArray(v) && s.items) v.forEach((x, i) => walk(s.items, x, `${at}/${i}`));
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const r of s.required || []) if (!(r in v)) errors.push({ path: `${at}/${r}`, keyword: 'required', message: 'manquant' });
      for (const [k, x] of Object.entries(v)) {
        if (s.properties && k in s.properties) walk(s.properties[k], x, `${at}/${k}`);
        else if (s.additionalProperties === false) errors.push({ path: `${at}/${k}`, keyword: 'additionalProperties', message: 'propriété inconnue' });
        else if (s.additionalProperties && typeof s.additionalProperties === 'object') walk(s.additionalProperties, x, `${at}/${k}`);
      }
    }
  };
  walk(root, data, '');
  return errors;
}
// parcours du schéma sans données : un mot-clé non pris en charge échoue même dans une branche non traversée
function checkSchema(root) {
  const walk = s => {
    if (typeof s === 'boolean') return;
    checkKeywords(s);
    if (s.$ref) resolve(root, s.$ref);
    for (const x of Object.values(s.properties || {})) walk(x);
    for (const x of Object.values(s.$defs || {})) walk(x);
    if (s.items) walk(s.items);
    if (s.additionalProperties && typeof s.additionalProperties === 'object') walk(s.additionalProperties);
  };
  walk(root);
}

module.exports = { validate, checkSchema };

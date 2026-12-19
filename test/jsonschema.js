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
const TYPE_TESTS = {
  object: v => v !== null && typeof v === 'object' && !Array.isArray(v),
  array: v => Array.isArray(v),
  integer: v => Number.isInteger(v),
  null: v => v === null,
  number: v => typeof v === 'number' && Number.isFinite(v),
};
const typeOk = (t, v) => (TYPE_TESTS[t] ? TYPE_TESTS[t](v) : typeof v === t);

// erreurs [{ path, keyword, message }] ; tableau vide = conforme
function validate(root, data) {
  const errors = [];
  const add = (path, keyword, message) => errors.push({ path, keyword, message });
  const walk = (s, v, at) => {
    if (s === true) return;
    if (s === false) { add(at, 'false', 'interdit'); return; }
    checkKeywords(s);
    if (s.$ref) { walk(resolve(root, s.$ref), v, at); return; }
    if (!checkType(s, v, at)) return;
    checkValue(s, v, at);
    if (Array.isArray(v) && s.items) v.forEach((x, i) => walk(s.items, x, `${at}/${i}`));
    if (TYPE_TESTS.object(v)) checkObject(s, v, at);
  };
  const checkType = (s, v, at) => {
    if (s.type === undefined) return true;
    const types = [s.type].flat();
    if (types.some(t => typeOk(t, v))) return true;
    add(at, 'type', `attendu ${types.join('|')}`);
    return false;
  };
  const checkValue = (s, v, at) => {
    if ('const' in s && v !== s.const) add(at, 'const', `attendu ${JSON.stringify(s.const)}`);
    if (s.enum && !s.enum.includes(v)) add(at, 'enum', 'hors liste');
    if (s.pattern && typeof v === 'string' && !new RegExp(s.pattern, 'u').test(v)) add(at, 'pattern', `ne suit pas ${s.pattern}`);
  };
  const checkObject = (s, v, at) => {
    for (const r of s.required || []) if (!Object.hasOwn(v, r)) add(`${at}/${r}`, 'required', 'manquant');
    for (const [k, x] of Object.entries(v)) {
      if (s.properties && Object.hasOwn(s.properties, k)) walk(s.properties[k], x, `${at}/${k}`);
      else if (s.additionalProperties === false) add(`${at}/${k}`, 'additionalProperties', 'propriété inconnue');
      else if (s.additionalProperties && typeof s.additionalProperties === 'object') walk(s.additionalProperties, x, `${at}/${k}`);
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

// traduction TypeScript (.d.ts) : chaque objet du schéma qui a des propriétés obligatoires porte un title, et
// l'interface de ce nom déclare chacune d'elles (non facultative) → { interface: corps } ; lève une exception sinon
function checkDts(root, dts) {
  const blocks = {};
  for (const m of dts.matchAll(/export interface (\w+) \{([^}]*)\}/g)) blocks[m[1]] = m[2];
  const objs = [];
  const walk = s => {
    if (!s || typeof s !== 'object') return;
    if (s.required) objs.push(s);
    for (const v of Object.values(s.properties || {})) walk(v);
    for (const v of Object.values(s.$defs || {})) walk(v);
    if (s.items) walk(s.items);
  };
  walk(root);
  for (const s of objs) {
    if (!s.title) throw new Error('objet obligatoire sans title : ' + JSON.stringify(s.required));
    if (!blocks[s.title]) throw new Error('interface manquante : ' + s.title);
    for (const r of s.required) if (!new RegExp(`^\\s*${r}\\s*:`, 'm').test(blocks[s.title])) throw new Error(`${s.title}.${r} non déclaré`);
  }
  return blocks;
}

module.exports = { validate, checkSchema, checkDts };

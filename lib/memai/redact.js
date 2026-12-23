'use strict';
// Masquage des secrets avant l'envoi d'une fiche en clair au service mémoire du serveur (chantier « mémoire IA
// centralisée », D-15). Motifs connus (jetons GitHub, OpenAI / Anthropic, Stripe, AWS, Google, GitLab, npm, Hugging
// Face, jetons de lecture de la mémoire (mem_…), JWT, PAT Azure DevOps, Slack, clés privées, mots de passe Password=/Pwd=, URL user:pass@, Bearer) et valeurs
// du coffre de cette machine remplacés par « [secret masqué] ». Les fiches gardées ici ne changent pas
// (recherche locale intacte) ; seule la copie envoyée est masquée.
//
// Limites connues : un secret d'un format inconnu et absent du coffre passe tel quel ; une suite de 52 lettres
// minuscules et chiffres 2-7 (forme d'un ancien PAT Azure) est masquée même si ce n'en est pas un.
const MASK = '[secret masqué]';
// Quantificateurs bornés et texte tronqué (MAX_TEXT) : temps de masquage borné même sur un champ piégé (revue sécurité
// S-03, SEC-5 : le motif JWT était quadratique sur « eyJ-eyJ-… »). Les motifs dont la valeur suit un nom (mot de passe,
// URL, Bearer) gardent le nom et ne masquent que la valeur.
const PATTERNS = [
  [/-----BEGIN [A-Z ]{0,40}PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]{0,40}PRIVATE KEY-----|$)/g, MASK], // clé privée (coupée : jusqu'au bout)
  [/\bgithub_pat_[A-Za-z0-9_]{22,255}/g, MASK], // GitHub, jeton à portée fine
  [/\bgh[pousr]_[A-Za-z0-9]{30,255}/g, MASK], // GitHub classique, OAuth, applis
  [/\bsk-[A-Za-z0-9_-]{20,512}/g, MASK], // OpenAI, Anthropic (sk-ant-…), sk-proj-…
  [/\b[sr]k_(?:live|test)_[A-Za-z0-9]{10,255}/g, MASK], // Stripe (clé secrète, clé restreinte)
  [/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, MASK], // AWS
  [/\bAIza[\w-]{35}/g, MASK], // Google (clé d'API)
  [/\bglpat-[\w-]{20,255}/g, MASK], // GitLab
  [/\bnpm_[A-Za-z0-9]{36,255}/g, MASK], // npm
  [/\bhf_[A-Za-z0-9]{30,255}/g, MASK], // Hugging Face
  [/\bmem_(?:at_|rt_)?[0-9a-f]{64,96}/gi, MASK], // jeton de lecture de la mémoire (Mon compte), accès et renouvellement OAuth
  // JWT : seulement au début d'une suite de [\w-] (sinon chaque « eyJ » d'une longue suite repartait : quadratique)
  [/(?<![\w-])eyJ[\w-]{2,4096}\.eyJ[\w-]{2,4096}\.[\w-]{2,4096}/g, MASK],
  [/\b[A-Za-z0-9]{76}AZDO[A-Za-z0-9]{4}\b/g, MASK], // PAT Azure DevOps (84 caractères, depuis 2024)
  [/\b[a-z2-7]{52}\b/g, MASK], // PAT Azure DevOps (52 caractères en base32 minuscule)
  [/\bxox[abposr]-[A-Za-z0-9-]{10,512}/g, MASK], // Slack
  // mot de passe d'une chaîne de connexion ou d'une configuration (Password=…, Pwd=…), valeur entre guillemets comprise
  [/(password|pwd)(\s{0,8}=\s{0,8})(?:"[^"\r\n]{0,4096}"|'[^'\r\n]{0,4096}'|[^\s;'",]{1,4096})/gi, `$1$2${MASK}`],
  // identifiants dans une URL (https://moi:secret@hôte, postgres://admin:secret@…)
  [/(:\/\/[^\s:@/]{1,256}:)[^\s@/]{1,1024}@/g, `$1${MASK}@`],
  [/\b(Bearer\s{1,8})[\w.~+/=-]{20,4096}/gi, `$1${MASK}`], // en-tête Authorization
];
const MIN_VALUE = 8; // valeur du coffre plus courte (identifiant, « oui ») : pas masquée, trop de faux positifs
const MAX_TEXT = 16384; // texte plus long (champ inconnu de la fiche, non borné par store.js) : tronqué dans la copie envoyée

// tronqué à MAX_TEXT, sans la fin d'un mot coupé (un secret coupé en deux ne laisse pas partir son début)
function clip(s) {
  if (s.length <= MAX_TEXT) return s;
  let e = MAX_TEXT;
  while (e > 0 && /[\w.~+/=-]/.test(s[e - 1])) e--;
  return s.slice(0, e);
}

function maskText(text, values) {
  let s = typeof text === 'string' ? text : text == null ? '' : String(text);
  // valeurs du coffre d'abord (la plus longue en premier), sans regex : caractères spéciaux pris tels quels ; avant la
  // coupe, pour qu'une valeur à cheval sur la limite soit masquée entière
  const vals = Array.isArray(values) ? values.filter(v => typeof v === 'string' && v.length >= MIN_VALUE).sort((a, b) => b.length - a.length) : [];
  for (const v of vals) if (s.includes(v)) s = s.split(v).join(MASK);
  s = clip(s);
  for (const [re, to] of PATTERNS) s = s.replace(re, to);
  return s;
}

// copie de la fiche, chaque texte masqué ; nombres inchangés ; l'entrée n'est pas modifiée. Identifiants (id, of, v,
// type) gardés tels quels seulement à la racine de la fiche et de chacune de ses observations : ailleurs (champ
// imbriqué, champ inconnu), un « id » est un texte comme un autre
const KEEP = new Set(['id', 'of', 'v', 'type']);
const KEEP_MAX = 200;
function walk(x, values) {
  if (typeof x === 'string') return maskText(x, values);
  if (Array.isArray(x)) return x.map(y => walk(y, values));
  if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, walk(v, values)]));
  return x;
}
function level(o, values, root) {
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k,
    typeof v === 'string' && KEEP.has(k) && v.length <= KEEP_MAX ? v
      : root && k === 'obs' && Array.isArray(v) ? v.map(x => (x && typeof x === 'object' && !Array.isArray(x) ? level(x, values, false) : walk(x, values)))
        : walk(v, values)]));
}
const maskEntry = (e, values) => (e && typeof e === 'object' && !Array.isArray(e) ? level(e, values, true) : walk(e, values));

module.exports = { maskText, maskEntry, MASK, MIN_VALUE, MAX_TEXT };

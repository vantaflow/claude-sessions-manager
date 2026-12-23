'use strict';
// Comparaison de deux versions d'une extension : laquelle est la plus récente, ce qui demande l'accord de
// l'utilisateur (plus de droits, autre adresse) et ce qui change dans les textes qui guident Claude.

const { reveal, invisibles, addresses } = require('./exttext');

// -1, 0, 1 ; null si l'une des deux n'est pas une version « 1.2.3 » (suffixe -beta.1 accepté, +build ignoré)
const VER = /^v?(\d{1,9}(?:\.\d{1,9}){0,3})(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;
function compareVersions(a, b) {
  const x = VER.exec(String(a || '')), y = VER.exec(String(b || ''));
  if (!x || !y) return null;
  const n = x[1].split('.').map(Number), m = y[1].split('.').map(Number);
  for (let i = 0; i < 4; i++) if ((n[i] || 0) !== (m[i] || 0)) return (n[i] || 0) < (m[i] || 0) ? -1 : 1;
  if (!x[2] || !y[2]) return x[2] === y[2] ? 0 : x[2] ? -1 : 1; // 1.0.0-beta avant 1.0.0
  const p = x[2].split('.'), q = y[2].split('.');
  for (let i = 0; i < Math.max(p.length, q.length); i++) {
    if (p[i] === undefined || q[i] === undefined) return p[i] === undefined ? -1 : 1;
    if (p[i] === q[i]) continue;
    const pn = /^\d+$/.test(p[i]), qn = /^\d+$/.test(q[i]);
    if (pn && qn) { if (Number(p[i]) !== Number(q[i])) return Number(p[i]) < Number(q[i]) ? -1 : 1; continue; }
    if (pn !== qn) return pn ? -1 : 1;
    return p[i] < q[i] ? -1 : 1;
  }
  return 0;
}

const byCode = (a, b) => (a < b ? -1 : Number(a > b)); // ordre des codes, le même sur toutes les machines (pas celui de la langue)
// JSON stable (clés triées) : un bloc réécrit dans un autre ordre n'est pas un changement
function canon(v) {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort(byCode).map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',')}}`;
  return JSON.stringify(v) ?? 'null';
}
function strings(v, out = []) {
  if (typeof v === 'string') out.push(v);
  else if (v && typeof v === 'object') for (const x of Object.values(v)) strings(x, out);
  return out;
}
const byId = list => new Map((list || []).map(x => [x.id, x]));
const lines = o => Object.entries(o).filter(([, v]) => v !== '' && v !== null && v !== undefined).map(([k, v]) => `${k}: ${v}`).join('\n');
// textes qui guident Claude ou lui sont envoyés, et noms affichés : [clé, genre, nom affiché, texte]
function guidance(ext) {
  const out = [['names', 'labels', '', lines({ name: ext.name, author: ext.author })]];
  for (const t of ext.sessionTypes || []) {
    out.push([`type/${t.id}`, 'instructions', t.name, t.instructions]);
    out.push([`typen/${t.id}`, 'labels', t.name, lines({ name: t.name, badge: t.badge })]);
    for (const a of t.actions || []) {
      out.push([`action/${t.id}/${a.id}`, 'action', `${t.name} · ${a.label}`, a.send]);
      out.push([`actionn/${t.id}/${a.id}`, 'labels', `${t.name} · ${a.label}`, lines({ label: a.label, confirm: a.confirm })]);
    }
    if (t.input) {
      out.push([`input/${t.id}`, 'action', `${t.name} · ${t.input.button || t.input.label || ''}`, t.input.send]);
      out.push([`inputn/${t.id}`, 'labels', t.name, lines({ label: t.input.label, placeholder: t.input.placeholder, button: t.input.button })]);
    }
  }
  for (const p of ext.prompts || []) {
    out.push([`prompt/${p.id}`, 'prompt', p.title, p.text]);
    out.push([`promptn/${p.id}`, 'labels', p.title, lines({ title: p.title, tags: p.tags })]);
  }
  for (const t of ext.templates || []) {
    out.push([`tpl/${t.id}`, 'template', t.name, t.prompt]);
    out.push([`tplo/${t.id}`, 'templateOptions', t.name, lines({ name: t.name, description: t.description, cwd: t.cwd, model: t.model, mode: t.mode || 'default', type: t.type, group: t.group, worktree: t.worktree, label: t.input?.label, placeholder: t.input?.placeholder })]);
  }
  return out;
}
// boutons qui demandent confirmation avant, et plus après : même bouton, même message ou même libellé, ou bouton
// confirmé disparu alors qu'un nouveau apparaît sans confirmation (renommé)
function lostConfirm(a, b) {
  const all = e => (e.sessionTypes || []).flatMap(t => t.actions.map(x => ({ key: `${t.id}/${x.id}`, ...x })));
  const was = new Map(all(a).map(x => [x.key, x])), now = new Map(all(b).map(x => [x.key, x])), asked = [...was.values()].filter(x => x.confirm);
  const gone = asked.some(x => !now.has(x.key));
  return [...now.values()].filter(x => {
    const old = was.get(x.key);
    if (x.confirm || (old && !old.confirm && old.send === x.send && old.label === x.label)) return false;
    return old?.confirm || (!old && gone) || asked.some(y => y.send === x.send || y.label === x.label);
  });
}

// a, b : extensions validées ; ea, eb : blocs engineering bruts ; link : adresse de mise à jour suivie aujourd'hui.
// reasons : ce qui demande l'accord ; changes : textes changés, avant et après. Une clé n'y figure jamais.
function compare(a, b, { ea, eb, link = '' } = {}) {
  const reasons = [], changes = [];
  const add = (k, v = '') => reasons.push({ k, v: reveal(String(v).slice(0, 200)) });
  const change = (kind, name, before, after) => changes.push({ kind, name: reveal(String(name || '').slice(0, 120)), before: reveal(before), after: reveal(after) });
  const sa = byId(a.secrets), sb = byId(b.secrets);
  for (const [id, x] of sb) if (canon(sa.get(id)) !== canon(x)) add(sa.has(id) ? 'secretChanged' : 'secret', `${x.name} (${x.env})`);
  if (canon(a.secrets) !== canon(b.secrets)) change('secrets', '', JSON.stringify(a.secrets, null, 2), JSON.stringify(b.secrets, null, 2));
  const update = ['updateUrl', 'updateKey', 'updateSigner'];
  const body = e => Object.fromEntries(Object.entries(e).filter(([k]) => !update.includes(k) && k !== 'engineering'));
  const ta0 = strings([body(a), ea]), tb0 = strings([body(b), eb]), known = addresses(ta0);
  for (const h of addresses(tb0)) if (!known.has(h)) add('address', h);
  // plus de caractères invisibles qu'avant, ou d'autres
  const ia = invisibles(ta0), more = [...invisibles(tb0)].filter(([c, n]) => n > (ia.get(c) || 0));
  if (more.length) add('invisible', more.slice(0, 5).map(([c, n]) => `${c} × ${n}`).join(', '));
  if (canon(ea ?? null) !== canon(eb ?? null)) {
    if (eb !== undefined) add(ea === undefined ? 'engineering' : 'engineeringChanged', [...new Set((Array.isArray(eb?.capabilities) ? eb.capabilities : []).map(c => String(c?.agent || '')).filter(Boolean))].join(', '));
    change('engineering', '', ea === undefined ? '' : JSON.stringify(ea, null, 2), eb === undefined ? '' : JSON.stringify(eb, null, 2));
  }
  if (b.updateUrl && b.updateUrl !== (a.updateUrl || link)) { add('updateUrl', b.updateUrl); change('updateUrl', '', a.updateUrl || link, b.updateUrl); }
  if (b.updateSigner && b.updateSigner !== a.updateSigner) add('updateSigner');
  if (b.updateKey && b.updateKey !== a.updateKey) add('updateKey');
  const ta = byId(a.templates);
  const tb = byId(b.templates), planGone = [...ta.values()].some(t => t.mode === 'plan' && !tb.has(t.id));
  for (const t of tb.values()) {
    const old = ta.get(t.id);
    if (t.mode === 'acceptEdits' && old?.mode !== 'acceptEdits') add('acceptEdits', t.name);
    else if (t.mode === 'acceptEdits' && (t.cwd !== old.cwd || t.worktree !== old.worktree)) add('scope', t.name);
    else if (t.mode !== 'plan' && (old?.mode === 'plan' || (!old && planGone))) add('leavePlan', t.name);
  }
  for (const x of lostConfirm(a, b)) add('noConfirm', x.label);
  const ga = new Map(guidance(a).map(x => [x[0], x])), gb = new Map(guidance(b).map(x => [x[0], x]));
  for (const [k, [, kind, name, text]] of gb) if ((ga.get(k)?.[3] || '') !== (text || '')) change(kind, name, ga.get(k)?.[3], text);
  for (const [k, [, kind, name, text]] of ga) if (!gb.has(k) && text) change(kind, name, text, '');
  if (a.description !== b.description) change('description', '', a.description, b.description);
  return { reasons, changes };
}

module.exports = { compareVersions, compare, canon };

'use strict';
// Moteur de qualité de code de CSM : un seul moteur pour tous les langages.
// Chaque fichier est découpé en arbre syntaxique par tree-sitter (WebAssembly, dans le processus : ni Java, ni
// serveur, ni Docker), puis passé aux règles ci-dessous. Les règles sont écrites une fois, sur les notions communes
// à tous les langages (conditions, blocs, catch, comparaisons, déclarations, appels, chaînes) : les types de nœuds
// varient d'une grammaire à l'autre, d'où les motifs (expressions régulières) plutôt que des noms exacts.
// Sévérité : « bloquant » (bug, faille, code mort : Claude doit corriger) ou « conseil » (maintenabilité).
const path = require('path');

const EXT = {
  '.cs': 'c_sharp', '.kt': 'kotlin', '.kts': 'kotlin', '.java': 'java', '.js': 'javascript', '.mjs': 'javascript', '.cjs': 'javascript',
  '.jsx': 'javascript', '.ts': 'typescript', '.mts': 'typescript', '.cts': 'typescript', '.tsx': 'tsx', '.py': 'python', '.dart': 'dart',
  '.swift': 'swift', '.go': 'go', '.rs': 'rust', '.php': 'php', '.rb': 'ruby', '.c': 'c', '.h': 'c', '.cpp': 'cpp', '.cc': 'cpp',
  '.cxx': 'cpp', '.hpp': 'cpp', '.sh': 'bash', '.bash': 'bash', '.scala': 'scala', '.lua': 'lua',
};
const languageOf = file => EXT[path.extname(file).toLowerCase()] || null;

// ---------------------------------------------------------------- familles de nœuds (toutes grammaires)
const FUNC = /^(function_declaration|function_definition|function_item|method_declaration|method_definition|constructor_declaration|local_function_statement|function_expression|arrow_function|lambda_expression|anonymous_function|function_signature_with_body|method|singleton_method|func_literal|closure_expression|function_body_with_signature|secondary_constructor|init_declaration)$/;
const IF = /^(if_statement|if_expression|if)$/;
const LOOP = /^(for_statement|for_in_statement|foreach_statement|for_each_statement|enhanced_for_statement|while_statement|do_statement|while_expression|for_expression|loop_expression|do_while_statement|for|while|until)$/;
const CATCH = /^(catch_clause|catch_block|except_clause|rescue)$/;
const SWITCH_CASE = /^(switch_section|switch_case|when_entry|case_clause|match_arm|switch_block_statement_group|expression_case|default_case|case_statement)$/;
const BLOCK = /^(block|statement_block|compound_statement|control_structure_body|statements|function_body|declaration_list|do_block|body_statement|consequence)$/;
const JUMP = /^(return_statement|throw_statement|break_statement|continue_statement|jump_expression|raise_statement|throw_expression|return_expression|break_expression|continue_expression|return|break|continue)$/;
const BINARY = /^(binary_expression|comparison_operator|equality_expression|comparison_expression|conjunction_expression|disjunction_expression|boolean_operator|binary_operator|infix_expression|relational_expression|logical_and_expression|logical_or_expression)$/;
const ASSIGN = /^(assignment|assignment_expression|assignment_statement|augmented_assignment|directly_assignable_expression)$/;
const DECL = /^(initialized_variable_definition|static_final_declaration|variable_declarator|property_declaration|short_var_declaration|let_declaration|initialized_identifier|local_variable_declaration|lexical_declaration|variable_declaration)$/;
const IDENT = /^(identifier|simple_identifier|variable_name|name|field_identifier|shorthand_property_identifier|interpolated_identifier|property_identifier)$/;
const STRING = /^(string|string_literal|interpreted_string_literal|raw_string_literal|line_string_literal|verbatim_string_literal|template_string|string_fragment|encapsed_string|interpolated_string_expression|multi_line_string_literal|raw_string)$/;
const CALL = /^(call_expression|invocation_expression|call|method_invocation|function_call|function_call_expression|member_call_expression|scoped_call_expression|method_call_expression)$/;
const COMMENT = /comment/;
const CMP_OPS = new Set(['==', '!=', '===', '!==', '<', '>', '<=', '>=', '&&', '||', 'and', 'or', '-', '/', '%', '^', '&', '|', '<>']);
const SECRET_NAME = /(password|passwd|pwd|secret|api[_-]?key|apikey|private[_-]?key|access[_-]?key|client[_-]?secret|credential|(access|auth|api|bearer|refresh|secret)[_-]?token|^token$)/i;
const SECRET_VALUE = [
  /AKIA[0-9A-Z]{16}/, /ghp_[A-Za-z0-9]{36}/, /github_pat_[A-Za-z0-9_]{40,}/, /xox[baprs]-[A-Za-z0-9-]{10,}/, /sk-[A-Za-z0-9]{20,}/,
  /-----BEGIN (RSA |EC |OPENSSH |)PRIVATE KEY-----/, /AIza[0-9A-Za-z_-]{35}/, /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\./,
  /(password|pwd)=[^;"'\s]{3,}/i,
];
const SQL = /\b(select\s[\s\S]*?\sfrom|insert\s+into|update\s+[\w.[\]"`]+\s+set|delete\s+from|exec(ute)?\s+\w)/i;
const DEBUG_CALL = /^(console\.(log|debug|trace)|print|println|System\.out\.print(ln)?|System\.err\.print(ln)?|debugPrint|var_dump|print_r|dd|puts|pp|fmt\.Print(ln|f)?|Debug\.WriteLine|dump)$/;
const EVAL_CALL = /^(eval|exec|Function|execScript)$/;

const norm = s => String(s).replace(/\s+/g, ' ').trim();
const OPERATOR = /operator$|^(equality_operator|relational_operator|comparison_op)$/;
// opérandes et opérateur d'une expression binaire (l'opérateur est un nœud nommé dans certaines grammaires)
function binaryParts(n, text) {
  const kids = n.namedChildren.filter(x => !isComment(x));
  const opNode = kids.find(x => OPERATOR.test(x.type));
  const ops = kids.filter(x => x !== opNode);
  if (ops.length !== 2) return null;
  return { l: ops[0], r: ops[1], op: opNode ? opNode.text.trim() : text.slice(ops[0].endIndex, ops[1].startIndex).trim() };
}
// nom appelé : tout ce qui précède la liste d'arguments (« System.out.println », « console.log », « eval »)
function calleeText(n, text) {
  const args = n.childForFieldName('arguments') || n.namedChildren.find(x => /argument|call_suffix/.test(x.type));
  return norm(text.slice(n.startIndex, args ? args.startIndex : n.endIndex)).replace(/[?!]$/, '');
}
// corps d'une fonction (Dart : signature et corps sont deux nœuds voisins)
// une valeur qui peut être un secret : assez longue, sans espace, pas un mot, pas un chemin ni une clé de traduction
function looksSecret(v) {
  if (v.length < 6 || v.length > 200 || /\s/.test(v) || /^\$\{|^%|^\{\d|^<|^\*+$/.test(v)) return false;
  if (/example|exemple|changeme|xxx|dummy|test|placeholder|your[_-]?/i.test(v)) return false;
  if (/^[\w.-]+\.(json|xml|config|txt|key|pem|pfx|p12)$/i.test(v) || /^[./\\]|:\/\//.test(v)) return false; // fichier, chemin, adresse
  if (/^\d+$/.test(v)) return v.length >= 12;
  const letters = /[a-z]/i.test(v), digits = /\d/.test(v), symbols = /[^a-z0-9]/i.test(v);
  return (letters && digits) || (letters && symbols && v.length >= 8) || v.length >= 20;
}
// nom de ce qui reçoit la chaîne : variable, propriété, clé, argument nommé (pas le texte d'alentour)
function ownerName(str, text) {
  for (let a = str.parent, i = 0; a && i < 4; a = a.parent, i++) {
    const k = a.childForFieldName('key') || a.childForFieldName('name') || a.childForFieldName('left');
    if (k && k.startIndex < str.startIndex) return norm(k.text).replace(/^["'`]|["'`]$/g, '').split(/[.\s>:]/).pop();
    if (DECL.test(a.type) || ASSIGN.test(a.type) || /pair|named_argument|keyword_argument|property_declaration|equals_value_clause|initializer/.test(a.type)) {
      let id = a.namedChildren.find(x => IDENT.test(x.type) && x.startIndex < str.startIndex);
      if (!id) for (const k2 of a.namedChildren) { if (k2.startIndex >= str.startIndex) break; const st = [k2]; while (st.length && !id) { const x = st.shift(); if (IDENT.test(x.type)) id = x; else st.push(...x.namedChildren); } if (id) break; } // Kotlin : nom dans variable_declaration
      if (id) return id.text;
      if (/equals_value_clause|initializer/.test(a.type)) continue;
      return null;
    }
  }
  return null;
}
const sameWord = (name, value) => name.replace(/[^a-z0-9]/gi, '').toLowerCase() === value.replace(/[^a-z0-9]/gi, '').toLowerCase();
const FUNC_OF = lang => (lang === 'dart' ? /^(function_body|function_expression_body|lambda_expression)$/ : FUNC);
const lineOf = n => n.startPosition.row + 1;
const isComment = n => COMMENT.test(n.type);
const LIMITS = { functionLines: 80, params: 7, nesting: 4, complexity: 15, dupLines: 8 };

// ---------------------------------------------------------------- règles
// Chaque règle : { id, title, severity, check(ctx) } ; ctx.report(node|line, message)
const RULES = [
  {
    id: 'CSM-B01', title: 'Mêmes expressions des deux côtés de l’opérateur', severity: 'bloquant',
    check(c) {
      c.each(BINARY, n => {
        const parts = binaryParts(n, c.text);
        if (!parts) return;
        const { l, r, op } = parts;
        if (!CMP_OPS.has(op) || norm(l.text) !== norm(r.text) || /^\d+(\.\d+)?$/.test(l.text.trim())) return;
        c.report(n, `« ${norm(l.text).slice(0, 40)} ${op} ${norm(r.text).slice(0, 40)} » : les deux côtés sont identiques (erreur de copie ?)`);
      });
    },
  },
  {
    id: 'CSM-B02', title: 'Branches identiques', severity: 'bloquant',
    check(c) {
      c.each(IF, n => {
        const cons = n.childForFieldName('consequence') || n.namedChildren.find(x => BLOCK.test(x.type));
        let alt = n.childForFieldName('alternative') || n.namedChildren.find(x => /^else/.test(x.type)) || n.namedChildren.filter(x => BLOCK.test(x.type))[1];
        if (!cons || !alt) return;
        if (/^else/.test(alt.type)) { const inner = alt.namedChildren.find(x => !isComment(x)); if (!inner || IF.test(inner.type)) return; alt = inner; }
        if (IF.test(alt.type)) return; // else if : chaîne de conditions, comparée par la règle suivante
        const strip = s => norm(s).replace(/^\{\s*|\s*\}$/g, '');
        if (strip(cons.text) && strip(cons.text) === strip(alt.text)) c.report(n, 'les branches « si » et « sinon » font la même chose : la condition ne sert à rien');
      });
    },
  },
  {
    id: 'CSM-B03', title: 'Exception avalée (catch vide)', severity: 'bloquant',
    check(c) {
      c.each(CATCH, n => {
        if (n.descendantsOfType ? n.namedChildren.some(isComment) || c.hasComment(n) : false) return;
        const next = n.nextNamedSibling;
        const body = [...n.namedChildren].reverse().find(x => BLOCK.test(x.type)) || (next && BLOCK.test(next.type) && !CATCH.test(next.type) ? next : n);
        if (body !== n && c.hasComment(body)) return;
        const raw = body === n ? c.text.slice(n.startIndex, n.endIndex) : body.text;
        const inner = body === n ? (raw.includes('{') ? raw.replace(/^[^{]*\{/, '') : raw.replace(/^[^:]*:/, '')) : raw;
        if (norm(inner).replace(/[{}]|\bpass\b|\bnil\b/g, '').trim() === '') c.report(n, 'exception attrapée puis ignorée : la traiter, la journaliser ou expliquer en commentaire pourquoi on l’ignore');
      });
    },
  },
  {
    id: 'CSM-B04', title: 'Code inatteignable', severity: 'bloquant',
    check(c) {
      c.each(/./, n => {
        if (!BLOCK.test(n.type) && !SWITCH_CASE.test(n.type) && n.type !== 'program' && n.type !== 'source_file') return;
        const kids = n.namedChildren.filter(x => !isComment(x));
        for (let i = 0; i < kids.length - 1; i++) {
          if (!JUMP.test(kids[i].type)) continue;
          const next = kids[i + 1];
          if (/label|case|default|else|catch|finally|when|elif|rescue|ensure|section/.test(next.type)) continue;
          c.report(next, 'code jamais exécuté : il suit un return, throw, break ou continue');
          break;
        }
      });
    },
  },
  {
    id: 'CSM-B05', title: 'Variable locale jamais utilisée', severity: 'bloquant',
    check(c) {
      c.each(FUNC_OF(c.lang), f => {
        const body = f.childForFieldName('body') || f;
        const idents = [];
        c.walk(body, x => { if (IDENT.test(x.type)) idents.push(x); });
        c.walk(body, d => {
          if (!DECL.test(d.type) && !(c.lang === 'python' && d.type === 'assignment' && d.parent?.type === 'expression_statement')) return;
          if (d.type === 'lexical_declaration' || d.type === 'local_variable_declaration' || (d.type === 'variable_declaration' && c.lang !== 'kotlin')) return; // leurs déclarateurs sont vus un à un
          const target = d.childForFieldName('name') || d.childForFieldName('left') || d.namedChildren.find(x => IDENT.test(x.type)) || d.namedChildren.find(x => !/type|kind|modifier|builtin|annotation/.test(x.type));
          if (!target) return;
          const id = IDENT.test(target.type) ? target : c.first(target, x => IDENT.test(x.type));
          if (!id || /^_/.test(id.text) || id.text.length < 2) return;
          if (d.type === 'short_var_declaration' && /,/.test(d.childForFieldName('left')?.text || '')) return;
          const used = idents.some(x => x.text === id.text && x.startIndex !== id.startIndex) || new RegExp(`[$]\\{?${id.text}\\b|\\{${id.text}\\b`).test(body.text.replace(id.text, ''));
          if (!used) c.report(id, `variable « ${id.text} » déclarée mais jamais utilisée`);
        });
      });
    },
  },
  {
    id: 'CSM-B06', title: 'Affectation à soi-même', severity: 'bloquant',
    check(c) {
      c.each(ASSIGN, n => {
        const l = n.childForFieldName('left') || n.namedChildren[0], r = n.childForFieldName('right') || n.namedChildren[n.namedChildren.length - 1];
        if (l && r && l !== r && norm(l.text) === norm(r.text) && /^[=:]$|^:=$/.test(c.text.slice(l.endIndex, r.startIndex).trim())) c.report(n, `« ${norm(l.text)} » est affecté à lui-même`);
      });
    },
  },
  {
    id: 'CSM-S01', title: 'Secret écrit en dur', severity: 'bloquant',
    check(c) {
      const seen = new Set();
      c.each(STRING, str => {
        if (str.parent && STRING.test(str.parent.type)) return; // morceau d'une chaîne déjà vue
        const value = str.text.replace(/^[@$]?[rbfu]?["'`]{1,3}|["'`]{1,3}$/gi, '');
        let hit = SECRET_VALUE.some(re => re.test(value)) ? 'valeur au format d’une clé ou d’un mot de passe' : '';
        if (!hit && looksSecret(value)) {
          const name = ownerName(str, c.text);
          if (name && SECRET_NAME.test(name) && !sameWord(name, value) && (!/^token$/i.test(name) || value.length >= 20)) hit = `« ${name} » : mot de passe, jeton ou clé écrit en dur`;
        }
        if (hit && !seen.has(lineOf(str))) { seen.add(lineOf(str)); c.report(str, `${hit} : le lire d'une variable d'environnement, d'un coffre ou d'une configuration non versionnée`); }
      });
    },
  },
  {
    id: 'CSM-S02', title: 'Requête SQL construite par concaténation', severity: 'bloquant',
    check(c) {
      c.each(/^(binary_expression|additive_expression|template_string|interpolated_string_expression|string_interpolation|f_string|encapsed_string|line_string_literal|string)$/, n => {
        if (!SQL.test(n.text)) return;
        const concat = BINARY.test(n.type) || n.type === 'additive_expression'
          ? /\+|\.|\|\|/.test(c.text.slice(n.namedChildren[0]?.endIndex ?? 0, n.namedChildren[1]?.startIndex ?? 0)) && n.namedChildren.some(x => !STRING.test(x.type) && !/literal/.test(x.type))
          : /interpolation|\$\{|\{[^}]+\}/.test(n.namedChildren.map(x => x.type).join(' ') + (n.type === 'string' && c.lang === 'python' && /^f/i.test(n.text) ? ' interpolation' : ''));
        if (concat && !(n.parent && /^(binary_expression|additive_expression)$/.test(n.parent.type) && SQL.test(n.parent.text))) c.report(n, 'requête SQL construite avec des valeurs collées dans le texte (injection SQL) : utiliser des paramètres');
      });
    },
  },
  {
    id: 'CSM-S03', title: 'Exécution de code dynamique (eval)', severity: 'bloquant',
    check(c) {
      c.each(CALL, n => {
        const callee = calleeText(n, c.text);
        if (EVAL_CALL.test(callee) && ['javascript', 'typescript', 'tsx', 'python', 'php', 'ruby'].includes(c.lang)) c.report(n, `« ${callee}(…) » exécute du code fabriqué à l'exécution : faille d'injection`);
      });
    },
  },
  {
    id: 'CSM-B07', title: 'Bloc vide', severity: 'bloquant',
    check(c) {
      c.each(new RegExp(`${IF.source}|${LOOP.source}`), n => {
        const body = n.childForFieldName('consequence') || n.childForFieldName('body') || n.namedChildren.find(x => BLOCK.test(x.type));
        if (!body || !BLOCK.test(body.type) || c.hasComment(body)) return;
        if (norm(body.text).replace(/[{}]|\bpass\b/g, '').trim() === '') c.report(n, 'bloc vide : le remplir, le supprimer ou expliquer en commentaire pourquoi il est vide');
      });
    },
  },
  {
    id: 'CSM-M01', title: 'Fonction trop longue', severity: 'conseil',
    check(c) { c.each(FUNC_OF(c.lang), f => { const n = f.endPosition.row - f.startPosition.row + 1; if (n > LIMITS.functionLines) c.report(f, `fonction de ${n} lignes (au-delà de ${LIMITS.functionLines}) : la découper`); }); },
  },
  {
    id: 'CSM-M02', title: 'Trop de paramètres', severity: 'conseil',
    check(c) {
      c.each(FUNC, f => {
        const p = f.childForFieldName('parameters') || f.namedChildren.find(x => /parameter/.test(x.type));
        const n = p ? p.namedChildren.filter(x => !isComment(x)).length : 0;
        if (n > LIMITS.params) c.report(f, `${n} paramètres (au-delà de ${LIMITS.params}) : les regrouper dans un objet`);
      });
    },
  },
  {
    id: 'CSM-M03', title: 'Imbrication trop profonde', severity: 'conseil',
    check(c) {
      const NEST = new RegExp(`${IF.source}|${LOOP.source}|${CATCH.source}|^(try_statement|try_expression|switch_statement|switch_expression|when_expression|match_expression)$`);
      c.each(NEST, n => {
        let depth = 0;
        for (let a = n; a; a = a.parent) { if (FUNC.test(a.type)) break; if (NEST.test(a.type) && !(IF.test(a.type) && /^else/.test(a.parent?.type || ''))) depth++; }
        if (depth === LIMITS.nesting + 1) c.report(n, `${depth} niveaux d'imbrication (au-delà de ${LIMITS.nesting}) : sortir tôt (return) ou extraire une fonction`);
      });
    },
  },
  {
    id: 'CSM-M04', title: 'Fonction trop complexe', severity: 'conseil',
    check(c) {
      const BR = new RegExp(`${IF.source}|${LOOP.source}|${CATCH.source}|${SWITCH_CASE.source}|^(conditional_expression|ternary_expression|elvis_expression)$`);
      c.each(FUNC, f => {
        let n = 1;
        c.walk(f, x => { if (x !== f && FUNC.test(x.type)) return false; if (BR.test(x.type)) n++; if (BINARY.test(x.type) && /&&|\|\||\band\b|\bor\b/.test(c.text.slice(x.namedChildren[0]?.endIndex ?? 0, x.namedChildren[1]?.startIndex ?? 0))) n++; });
        if (n > LIMITS.complexity) c.report(f, `complexité ${n} (au-delà de ${LIMITS.complexity}) : trop de chemins possibles, simplifier ou découper`);
      });
    },
  },
  {
    id: 'CSM-M05', title: 'Code dupliqué', severity: 'conseil',
    check(c) {
      const lines = c.text.split('\n').map(l => norm(l));
      const seen = new Map(), N = LIMITS.dupLines;
      for (let i = 0; i + N <= lines.length; i++) {
        const win = lines.slice(i, i + N);
        if (win.filter(l => l.length > 3 && !/^[{}()[\];,]*$/.test(l)).length < N - 1) continue;
        const k = win.join('\n');
        if (seen.has(k) && i - seen.get(k) >= N) { c.report(i + 1, `${N} lignes identiques à celles de la ligne ${seen.get(k) + 1} : mettre ce code en commun`); i += N - 1; continue; }
        if (!seen.has(k)) seen.set(k, i);
      }
    },
  },
  {
    id: 'CSM-M06', title: 'Affichage de débogage', severity: 'conseil',
    check(c) {
      c.each(CALL, n => {
        const callee = calleeText(n, c.text);
        if (DEBUG_CALL.test(callee)) c.report(n, `« ${callee} » : affichage de débogage, utiliser le journal (logger) de l'application`);
      });
    },
  },
  {
    id: 'CSM-M07', title: 'Code mis en commentaire', severity: 'conseil',
    check(c) {
      c.each(COMMENT, n => {
        const lines = n.text.split('\n').map(l => l.replace(/^\s*(\/\/+|#+|\/\*+|\*+\/?|--)\s?/, '').trim()).filter(Boolean);
        const code = lines.filter(l => /[;{}]\s*$|^(if|for|while|return|var|let|const|val|def|public|private|int|string)\b.*[(=;{]/.test(l));
        if (code.length >= 2 && code.length >= lines.length / 2) c.report(n, 'code laissé en commentaire : le supprimer (il reste dans l’historique git)');
      });
    },
  },
  {
    id: 'CSM-M08', title: 'TODO ou FIXME laissé', severity: 'conseil',
    check(c) { c.each(COMMENT, n => { const m = /\b(TODO|FIXME|XXX|HACK)\b/.exec(n.text); if (m) c.report(n, `« ${m[1]} » laissé dans le code : terminer ou créer une tâche`); }); },
  },
];

// ---------------------------------------------------------------- moteur
let ready = null, Parser, Language;
const langs = new Map();
async function parserFor(lang) {
  if (!ready) ready = (async () => { ({ Parser, Language } = require('web-tree-sitter')); await Parser.init(); })();
  await ready;
  if (!langs.has(lang)) {
    const wasm = require.resolve(`tree-sitter-wasms/out/tree-sitter-${lang}.wasm`);
    langs.set(lang, Language.load(wasm));
  }
  const p = new Parser(); p.setLanguage(await langs.get(lang)); return p;
}

// Analyse un fichier : [{ line, rule, severity, message }]. options.lines (Set) : seulement ces lignes.
async function analyze(file, text, { lines = null, ignore = new Set() } = {}) {
  const lang = languageOf(file);
  if (!lang) return [];
  const parser = await parserFor(lang);
  const tree = parser.parse(text);
  const out = [], seen = new Set();
  const ctx = {
    lang, text, root: tree.rootNode,
    walk(n, fn) { const st = [n]; while (st.length) { const x = st.pop(); if (fn(x) === false && x !== n) continue; for (let i = x.namedChildCount - 1; i >= 0; i--) st.push(x.namedChild(i)); } },
    each(re, fn) { ctx.walk(tree.rootNode, x => { if (re.test(x.type)) fn(x); }); },
    first(n, test) { let r = null; ctx.walk(n, x => { if (!r && x !== n && test(x)) r = x; }); return r; },
    hasComment(n) { let f = false; ctx.walk(n, x => { if (isComment(x)) f = true; }); return f; },
  };
  for (const rule of RULES) {
    if (ignore.has(rule.id)) continue;
    ctx.report = (at, message) => {
      const line = typeof at === 'number' ? at : lineOf(at);
      const k = `${rule.id}|${line}`;
      if (seen.has(k) || (lines && !lines.has(line))) return;
      seen.add(k);
      out.push({ line, rule: rule.id, severity: rule.severity, message });
    };
    try { rule.check(ctx); } catch (e) { if (process.env.CSM_QUALITY_DEBUG) console.error(rule.id, e); }
  }
  tree.delete?.();
  return out.sort((a, b) => a.line - b.line);
}

module.exports = { analyze, languageOf, RULES, LIMITS, EXT };

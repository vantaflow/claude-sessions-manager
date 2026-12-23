// Worker d'essai D-17 : vérifie que le Worker, sous wrangler dev, joint un service sur 127.0.0.1 et sert un MCP
// distant en Streamable HTTP sans état, réponses en JSON (pas de flux SSE). Jamais déployé.
// Journal : seulement la méthode, l'id JSON-RPC (nombre ou chaîne courte validée), des tailles et des statuts (jamais
// les termes ni le texte des fiches). Appels au service signés comme ceux du vrai Worker (src/memory-routes.js).
import { signMemory } from '../../src/memory-routes.js';
const PROTOCOL = '2025-06-18';
const TOOLS = [{
  name: 'chercher',
  description: 'Cherche dans la mémoire IA du compte.',
  inputSchema: { type: 'object', properties: { query: { type: 'string' }, limit: { type: 'number' } }, required: ['query'] },
}];
// journal : id JSON-RPC seulement s'il est un nombre ou une chaîne courte sûre, méthode seulement si connue
const METHODS = new Set(['initialize', 'notifications/initialized', 'tools/list', 'tools/call']);
const logId = id => (Number.isSafeInteger(id) ? id : typeof id === 'string' && /^[\w.-]{1,40}$/.test(id) ? id : '?');
const logMethod = m => (METHODS.has(m) ? m : '?');
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });
const rpcError = (id, code, message, status = 200) => json({ jsonrpc: '2.0', id: id ?? null, error: { code, message } }, status);

async function call(env, id, params) {
  if (params?.name !== 'chercher') return rpcError(id, -32602, 'outil inconnu');
  const q = String(params.arguments?.query || '');
  const body = JSON.stringify({ q, limit: Number(params.arguments?.limit) || 10 });
  const ts = Date.now(), space = env.MEMORY_PROBE_SPACE;
  const sig = await signMemory(env.MEMORY_SECRET, { method: 'POST', path: '/search', space, ts, body });
  const r = await fetch(String(env.MEMORY_URL).replace(/\/$/, '') + '/search', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-memory-space': space, 'x-memory-ts': String(ts), 'x-memory-sig': sig }, body,
  });
  const text = await r.text();
  console.log(`[essai] tools/call chercher id=${logId(id)} octets=${body.length}/${text.length} statut=${r.status}`);
  if (!r.ok) return json({ jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: `service mémoire : ${r.status}` }] } });
  // résultats rendus comme données (jamais interprétés) ; structuredContent doit être un objet
  return json({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text }], structuredContent: { results: JSON.parse(text) } } });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/health') return json({ ok: true });
    if (url.pathname !== '/mcp') return json({ error: 'introuvable' }, 404);
    if (req.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } });
    const accept = req.headers.get('accept') || '';
    if (!accept.includes('application/json') || !accept.includes('text/event-stream')) return rpcError(null, -32000, 'Accept doit inclure application/json et text/event-stream', 406);
    let msg;
    try { msg = await req.json(); } catch { return rpcError(null, -32700, 'JSON invalide', 400); }
    const { id, method, params } = msg || {};
    console.log(`[essai] ${logMethod(method)} id=${id == null ? '-' : logId(id)}`);
    if (id === undefined || id === null) return new Response(null, { status: 202 }); // notification
    if (method === 'initialize') return json({ jsonrpc: '2.0', id, result: { protocolVersion: PROTOCOL, capabilities: { tools: {} }, serverInfo: { name: 'csm-memoire-essai', version: '0.0.0' } } });
    if (method === 'tools/list') return json({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
    if (method === 'tools/call') return call(env, id, params);
    return rpcError(id, -32601, 'méthode inconnue');
  },
};

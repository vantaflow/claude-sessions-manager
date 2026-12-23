// Corps d'une requête lu avec une borne (src/memory-routes.js, src/memory-mcp.js).
// corps lu en flux avec un compteur, borné (null → 413 ; SEC-3 de la revue S-02) : content-length vérifié d'abord quand
// il est donné ; sinon rien n'est plus gardé dès que la borne est dépassée. Le reste de l'envoi est alors lu et jeté
// (DRAIN_MAX octets ou DRAIN_MS au plus, sans rien garder), puis la lecture s'arrête : sans cela, workerd coupe la
// connexion avec des octets non lus et le client perd le 413 (même mécanique que memory-server/lib/app.js)
const DRAIN_MAX = 8 * 1024 * 1024, DRAIN_MS = 1000;
export async function readBody(req, max) {
  if (Number(req.headers.get('content-length')) > max) return null;
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader(), parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) { await drain(reader); return null; }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const x of parts) { out.set(x, at); at += x.length; }
  return out;
}
async function drain(reader) {
  const end = Date.now() + DRAIN_MS;
  let timer, dropped = 0;
  const late = new Promise(r => { timer = setTimeout(() => r(null), DRAIN_MS); });
  try {
    while (dropped <= DRAIN_MAX && Date.now() < end) {
      const r = await Promise.race([reader.read(), late]);
      if (!r || r.done) break;
      dropped += r.value.length;
    }
  } catch { /* envoi interrompu par le client */ } finally { clearTimeout(timer); }
}

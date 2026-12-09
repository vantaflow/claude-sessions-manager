'use strict';
// Au démarrage de CSM, le réseau (Wi-Fi, VPN) n'est pas toujours prêt : les sessions relancées tout de suite voient
// leurs serveurs MCP dépasser le délai de connexion (azure-devops, Cloudflare…) et restent sans eux jusqu'à un /mcp
// tapé à la main. Avant de relancer les sessions, on attend que les serveurs MCP répondent (au plus maxMs) :
// résolution DNS + connexion TCP sur 443, rien n'est envoyé. Réglage « waitNetwork » (activé par défaut).
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');

// hôtes à joindre : l'API de Claude, les MCP distants (url), les adresses citées par les MCP locaux, npm pour npx
function mcpHosts(file = path.join(os.homedir(), '.claude.json')) {
  const hosts = new Set(['api.anthropic.com']);
  let cfg; try { cfg = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return [...hosts]; }
  const servers = [cfg.mcpServers, ...Object.values(cfg.projects || {}).map(p => p?.mcpServers)].filter(Boolean);
  for (const group of servers) for (const s of Object.values(group)) {
    if (!s || typeof s !== 'object') continue;
    const text = JSON.stringify({ url: s.url, args: s.args, env: s.env });
    for (const m of text.matchAll(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})/gi)) hosts.add(m[1].toLowerCase());
    if (/azure-devops/i.test(text)) hosts.add('dev.azure.com');
    if (/^npx(\.cmd)?$/i.test(path.basename(String(s.command || '')))) hosts.add('registry.npmjs.org');
  }
  return [...hosts].filter(h => !/^(localhost|127\.|0\.0\.0\.0)/.test(h));
}

function reachable(host, ms = 4000) {
  return new Promise(resolve => {
    const sock = net.connect({ host, port: 443 });
    const done = ok => { sock.destroy(); resolve(ok); };
    sock.setTimeout(ms, () => done(false));
    sock.once('connect', () => done(true));
    sock.once('error', () => done(false));
  });
}

// résout { ok, waited, missing } : ok dès que tous les hôtes répondent, sinon après maxMs avec ceux qui manquent
async function waitNetwork({ hosts = mcpHosts(), maxMs = 120000, everyMs = 5000 } = {}) {
  const t0 = Date.now();
  let missing = hosts;
  for (;;) {
    const res = await Promise.all(missing.map(h => reachable(h)));
    missing = missing.filter((_, i) => !res[i]);
    if (!missing.length) return { ok: true, waited: Date.now() - t0, missing };
    if (Date.now() - t0 + everyMs >= maxMs) return { ok: false, waited: Date.now() - t0, missing };
    await new Promise(r => setTimeout(r, everyMs));
  }
}

module.exports = function (ctx) {
  ctx.waitNetwork = opts => (ctx.getSettings?.()?.waitNetwork === false ? Promise.resolve({ ok: true, waited: 0, missing: [] }) : waitNetwork(opts));
};
module.exports.mcpHosts = mcpHosts;
module.exports.waitNetwork = waitNetwork;

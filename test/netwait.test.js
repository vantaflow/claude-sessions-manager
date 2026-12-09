'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { mcpHosts, waitNetwork } = require('../lib/netwait');

test('mcpHosts : API de Claude, MCP distants, adresses des MCP locaux, npm pour npx', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nw-')), 'c.json');
  fs.writeFileSync(f, JSON.stringify({
    mcpServers: { cf: { type: 'http', url: 'https://mcp.example.com/sse' }, ado: { command: 'npx', args: ['-y', '@azure-devops/mcp', 'org'] }, loc: { url: 'http://localhost:3000' } },
    projects: { '/p': { mcpServers: { x: { command: 'node', args: ['s.js', '--api=https://api.other.io/v1'] } } } },
  }));
  assert.deepStrictEqual(mcpHosts(f).sort(), ['api.anthropic.com', 'api.other.io', 'dev.azure.com', 'mcp.example.com', 'registry.npmjs.org']);
  assert.deepStrictEqual(mcpHosts(f + '.absent'), ['api.anthropic.com']);
});

test('waitNetwork : rend la main au plus tard après maxMs, avec les hôtes qui manquent', async () => {
  const r = await waitNetwork({ hosts: ['injoignable.invalid'], maxMs: 300, everyMs: 100 });
  assert.strictEqual(r.ok, false);
  assert.deepStrictEqual(r.missing, ['injoignable.invalid']);
  assert.ok(r.waited < 5000);
});

test('waitNetwork : rien à joindre, prêt tout de suite', async () => {
  const r = await waitNetwork({ hosts: [], maxMs: 1000 });
  assert.strictEqual(r.ok, true);
});

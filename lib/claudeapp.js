'use strict';
// Effacement complet (lib/erase.js) : retire le programme Claude Code de cette machine, après sa déconnexion. Installations
// reconnues : installeur officiel, npm (global, nvm, fnm), Homebrew, winget. Une installation inconnue est laissée, et signalée.
// Chaque suppression passe par lib/saferm.js ; Homebrew et winget retirent eux-mêmes ce qu'ils ont posé.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRemover } = require('./saferm');

const real = p => { try { return fs.realpathSync.native(p); } catch { return ''; } };
const there = p => { try { fs.lstatSync(p); return true; } catch { return false; } };
const ls = d => { try { return fs.readdirSync(d); } catch { return []; } };
const PKG = path.join('node_modules', '@anthropic-ai', 'claude-code');
const isPackage = d => { try { return JSON.parse(fs.readFileSync(path.join(d, 'package.json'), 'utf8')).name === '@anthropic-ai/claude-code'; } catch { return false; } };

// chemins où une commande « claude » peut se trouver : le PATH et les emplacements usuels
function places({ home, env, win, system }) {
  const names = win ? ['claude.exe', 'claude.cmd'] : ['claude'], h = (...a) => path.join(home, ...a);
  const node = (d, ...tail) => ls(h(...d)).map(v => h(...d, v, ...tail));
  const dirs = [...String(env.PATH || env.Path || '').split(path.delimiter).filter(d => path.isAbsolute(d)), h('.local', 'bin'),
    ...node(['.nvm', 'versions', 'node'], 'bin'), ...node(['.local', 'share', 'fnm', 'node-versions'], 'installation', 'bin'),
    ...(win && env.APPDATA ? [path.join(env.APPDATA, 'npm')] : []), ...(system && !win ? ['/opt/homebrew/bin', '/usr/local/bin'] : [])];
  // le dossier de la commande sous son vrai nom (fnm : dossiers temporaires par terminal)
  return [...new Set(dirs.map(d => real(d)).filter(Boolean).flatMap(d => names.map(n => path.join(d, n))))].filter(there);
}

// true : plus aucun Claude Code connu ; false : il en reste un
async function removeProgram({ home = os.homedir(), env = process.env, platform = process.platform, system = true, run }) {
  const win = platform === 'win32', share = path.join(home, '.local', 'share', 'claude');
  let ok = true;
  const rm = async (p, entry) => {
    const r = await createRemover({ home, expected: [{ path: p, ...entry }] }).remove(p);
    if (!r.ok) { ok = false; console.error('[effacement] programme Claude Code : ' + (r.refused || r.left + ' élément(s) resté(s)')); }
  };
  const tool = async (cmd, args, bin) => { await run(cmd, args, { timeout: 120000, env }); if (there(bin)) ok = false; };
  const inShare = r => [share, real(share)].filter(Boolean).some(s => r.startsWith(s + path.sep));
  for (const p of places({ home, env, win, system })) {
    if (!there(p)) continue; // déjà retiré avec un autre
    const r = real(p), dir = path.dirname(p), brew = /^(.*)[\\/]Caskroom[\\/](claude-code(?:@[\w.-]+)?)[\\/]/.exec(r);
    const pkg = [win ? path.join(dir, PKG) : '', r.includes(PKG + path.sep) ? r.slice(0, r.indexOf(PKG + path.sep) + PKG.length) : ''].find(d => d && isPackage(d));
    if (dir === real(path.join(home, '.local', 'bin')) && (win ? /\.exe$/i.test(p) : inShare(r) || (!r && fs.lstatSync(p).isSymbolicLink()))) await rm(p, { repo: true });
    else if (brew) await tool(path.join(brew[1], 'bin', 'brew'), ['uninstall', '--cask', '--force', brew[2]], p);
    else if (win && /[\\/]WinGet[\\/]/i.test(p + r)) await tool('winget.exe', ['uninstall', '--id', 'Anthropic.ClaudeCode', '--exact', '--silent', '--disable-interactivity'], p);
    // paquet npm installé pour tout le compte (jamais la dépendance d'un projet)
    else if (pkg && (win ? pkg === path.join(dir, PKG) : pkg === path.join(path.dirname(dir), 'lib', PKG))) {
      await rm(pkg, { repo: true, local: true });
      for (const n of win ? ['claude', 'claude.cmd', 'claude.ps1'] : ['claude']) if (there(path.join(dir, n))) await rm(path.join(dir, n), { repo: true, local: true });
    } else { ok = false; console.error('[effacement] programme Claude Code : installation inconnue, laissée'); }
  }
  for (const d of [share, path.join(home, '.local', 'state', 'claude'), path.join(home, '.cache', 'claude')]) if (there(d)) await rm(d, { repo: true });
  return ok;
}
module.exports = { removeProgram };

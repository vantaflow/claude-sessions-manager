'use strict';
// Texte d'un message de conversation Claude Code, et messages qui n'en sont pas (commandes, rappels du système).
function textOf(c) {
  if (typeof c === 'string') return c;
  return Array.isArray(c) ? c.filter(p => p?.type === 'text').map(p => p.text).join('\n') : '';
}
const noise = t => !t || /^\s*<(command-|local-command|system-reminder|bash-|user-memory|task-notification)/.test(t) || t.startsWith('[Request interrupted');
module.exports = { textOf, noise };

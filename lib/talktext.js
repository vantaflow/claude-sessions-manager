'use strict';
// Texte d'un message de conversation Claude Code, et messages qui n'en sont pas (commandes, rappels du système).
const textOf = c => typeof c === 'string' ? c : Array.isArray(c) ? c.filter(p => p && p.type === 'text').map(p => p.text).join('\n') : '';
const noise = t => !t || /^\s*<(command-|local-command|system-reminder|bash-|user-memory|task-notification)/.test(t) || /^\[Request interrupted/.test(t);
module.exports = { textOf, noise };

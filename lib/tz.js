'use strict';
// Fuseau horaire : Electron embarque ses propres données de fuseaux (ICU), parfois plus
// anciennes que celles du système (ex. Maroc passé à GMT le 20/09/2026, inconnu d'ICU 2025c).
// Si l'heure JS diverge de celle du système (macOS : date, Windows : TimeZoneInfo), on force TZ sur le décalage du système.
// À appeler avant toute utilisation de Date ; TZ est hérité par le renderer et server.js.
const { execFileSync } = require('child_process');

function parseOffset(s) {
  const m = /^([+-])(\d{2})(\d{2})/.exec(String(s).trim());
  if (!m) return null;
  const min = Number(m[2]) * 60 + Number(m[3]);
  return m[1] === '-' ? -min : min;
}

// reg query … /v ActiveTimeBias → décalage en minutes à l'est d'UTC (DWORD non signé : -60 s'écrit 0xffffffc4)
function winBias(out) {
  const m = /ActiveTimeBias\s+REG_DWORD\s+0x([0-9a-f]+)/i.exec(String(out));
  if (!m) return null;
  const v = Number.parseInt(m[1], 16); // DWORD non signé → entier signé sur 32 bits (0xFFFFFF88 = -120)
  return 0 - (v > 0x7fffffff ? v - 0x100000000 : v); // 0 - x : jamais -0
}

// Décalages en minutes à l'est d'UTC. Renvoie la zone Etc à imposer, ou null.
function fixZone(sysMin, jsMin) {
  if (sysMin == null || jsMin == null || sysMin === jsMin || sysMin % 60) return null;
  const h = sysMin / 60;
  return h === 0 ? 'Etc/GMT' : 'Etc/GMT' + (h > 0 ? '-' : '+') + Math.abs(h); // signes inversés
}

// Décalage du système en minutes à l'est d'UTC (Windows : celui de Windows, pas celui d'ICU).
function systemOffset() {
  if (process.platform === 'win32') {
    // ActiveTimeBias du registre (minutes à l'ouest d'UTC, heure d'été comprise) : PowerShell figeait le lancement
    const out = execFileSync((process.env.SystemRoot || 'C:\\Windows') + '\\System32\\reg.exe', ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\TimeZoneInformation', '/v', 'ActiveTimeBias'],
      { encoding: 'utf8', timeout: 3000, windowsHide: true });
    return winBias(out);
  }
  return parseOffset(execFileSync('/bin/date', ['+%z'], { encoding: 'utf8', timeout: 2000 }));
}

function alignTimezone() {
  if (process.env.TZ) return null;
  try {
    const sys = systemOffset();
    const zone = fixZone(sys, -new Date().getTimezoneOffset());
    if (zone) process.env.TZ = zone;
    return zone;
  } catch { return null; }
}

module.exports = { parseOffset, fixZone, alignTimezone, winBias };

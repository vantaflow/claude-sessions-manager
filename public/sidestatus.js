'use strict';
// Bas de la barre latérale (refonte Atelier) : quotas 5 h et 7 jours (barre d'état de Claude Code) et état de la synchro.
(() => {
  const $ = s => document.querySelector(s);
  let quota = null, sync = null;
  const hm = ts => { const d = new Date(ts); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const DAYS = ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'];
  const when = ts => {
    if (!ts) return '';
    const d = new Date(ts), today = new Date().toDateString() === d.toDateString();
    return today ? hm(ts) : `${t(DAYS[d.getDay()])} ${hm(ts)}`;
  };
  function line(label, q) {
    const pct = Math.max(0, Math.min(100, Math.round(q.pct)));
    const row = document.createElement('div'); row.className = 'q';
    const a = document.createElement('span'); a.textContent = label;
    const b = document.createElement('span'); b.textContent = `${pct} %${q.resetAt ? ` · ${t('reset')} ${when(q.resetAt)}` : ''}`;
    row.append(a, b);
    const bar = document.createElement('div'); bar.className = 'qbar';
    const i = document.createElement('i'); i.style.width = `${pct}%`; i.className = pct >= 90 ? 'max' : pct >= 70 ? 'hi' : '';
    bar.append(i);
    return [row, bar];
  }
  // gardées par l'utilisateur (Annuler) : plus proposées pendant 7 jours sur cette machine
  const KEPT = 'csm.shellsKept';
  const kept = () => { try { return JSON.parse(localStorage.getItem(KEPT)) || {}; } catch { return {}; } };
  const keep = id => { try { localStorage.setItem(KEPT, JSON.stringify({ ...kept(), [id]: Date.now() })); } catch { } };
  // session vide en double, venue d'une autre machine : proposée au retrait, jamais retirée sans confirmation
  function shellsRow(x, n) {
    const row = document.createElement('button'); row.type = 'button'; row.className = 'syncLine shells';
    row.textContent = n > 1 ? `${n} ${t('sessions vides en double')}` : t('1 session vide en double');
    row.onclick = async () => {
      if (!confirm(`${t('Retirer la session vide')} « ${x.name} » (${x.origin}) ?\n\n${t('Sa conversation est vide. Elle sera retirée de toutes tes machines ; la vraie session du même nom reste, et le fichier de la conversation aussi. Si elle est ouverte sur une autre machine, ou si tu viens d’y écrire, annule : elle ne sera plus proposée pendant 7 jours.')}`)) { keep(x.id); render(); return; }
      try { await api('POST', `/api/sync/shells/${x.id}/remove`); toast(t('Session vide retirée')); } catch (e) { toast(e.message, true); }
      await loadSync();
    };
    return row;
  }
  function render() {
    const box = $('#sideStatus'); if (!box) return;
    const parts = [];
    if (quota?.five) parts.push(...line(t('Quota 5 h'), quota.five));
    if (quota?.seven) parts.push(...line(t('Quota 7 j'), quota.seven));
    // état de la synchro : sur sa propre ligne, sous les quotas (dans le bas de la barre latérale, à côté des
    // boutons, le texte était coupé : « Synchroni… »)
    if (sync?.enabled) {
      const machine = window.csmFeatures?.syncMachine;
      const row = document.createElement('div'), dot = document.createElement('b'), txt = document.createElement('span');
      row.className = `syncLine${sync.lastError ? ' bad' : ''}`;
      row.title = sync.lastError || (sync.lastOk ? `${t('Dernière synchro')} : ${hm(sync.lastOk)}` : '');
      txt.textContent = sync.lastError ? t('Synchro : erreur') : sync.catchingUp ? t('Synchro : rattrapage en cours…') : `${t('Synchronisé')}${machine ? ` · ${machine}` : sync.lastOk ? ` · ${hm(sync.lastOk)}` : ''}`;
      row.append(dot, txt);
      parts.push(row);
      const left = (sync.shells || []).filter(x => Date.now() - (kept()[x.id] || 0) >= 7 * 864e5);
      if (left.length) parts.push(shellsRow(left[0], left.length));
    }
    box.replaceChildren(...parts);
    box.hidden = !parts.length;
  }
  async function loadQuota() { try { quota = await api('GET', '/api/quota'); } catch { } render(); }
  async function loadSync() { try { sync = await api('GET', '/api/sync'); } catch { } render(); }
  window.addEventListener('csm:quota', loadQuota);
  window.addEventListener('csm:sync', e => { sync = e.detail || sync; render(); });
  window.addEventListener('csm:ready', () => { loadQuota().catch(() => { }); loadSync().catch(() => { }); });
  // les messages « sync » envoyés pendant une coupure du serveur sont perdus : état relu à chaque reconnexion
  // et chaque minute (sinon « Synchro : erreur » restait affiché alors que les Réglages disaient « Synchronisé »)
  window.addEventListener('csm:online', () => { loadQuota().catch(() => { }); loadSync().catch(() => { }); });
  setInterval(() => { loadSync().catch(() => { }); }, 60e3); // relit et redessine (« reset 13:21 » / jour à jour)
})();

'use strict';
// Mot de passe maître (côté page) : écran plein qui masque toute l'application tant que la fenêtre n'est pas
// déverrouillée. Le serveur l'applique (lib/master.js) : sans ticket, routes refusées (423) et WebSocket fermé (4001).
// Chargé avant app.js : api() et connect() attendent csmMaster.wait() puis réessaient.
(() => {
  const KEY = 'csm.masterTicket';
  let waiters = [], shown = false;
  const M = window.csmMaster = {
    get ticket() { try { return sessionStorage.getItem(KEY) || ''; } catch { return ''; } },
    set ticket(v) { try { if (v) sessionStorage.setItem(KEY, v); else sessionStorage.removeItem(KEY); } catch { } },
    enabled: false,
    wait: () => new Promise(r => waiters.push(r)),
    show,
  };
  const call = async (method, url, body) => {
    const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-CSM-Token': document.querySelector('meta[name="csm-token"]').content, 'X-CSM-Master': M.ticket }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || r.statusText);
    return j;
  };
  const tr = s => (typeof t === 'function' ? t(s) : s);
  function show(hint) {
    if (shown) return; shown = true;
    const ov = document.createElement('form');
    ov.id = 'masterLock';
    ov.innerHTML = `<div class="lockbox"><div class="lockic">🔒</div><h3>Claude Sessions Manager</h3><p class="hint">${tr('CSM est verrouillé. Les sessions continuent de tourner.')}</p>
      <input type="password" autocomplete="current-password" placeholder="${tr('Mot de passe maître')}"><p class="lockhint hint"></p><p class="lockerr err"></p><button class="primary">${tr('Déverrouiller')}</button></div>`;
    document.body.appendChild(ov);
    const inp = ov.querySelector('input'), btn = ov.querySelector('button');
    const setHint = h => { ov.querySelector('.lockhint').textContent = h ? `${tr('Indice')} : ${h}` : ''; };
    setHint(hint);
    if (hint === undefined) call('GET', '/api/master').then(r => setHint(r.hint)).catch(() => { });
    setTimeout(() => inp.focus(), 30);
    ov.onsubmit = async e => {
      e.preventDefault();
      if (!inp.value) return;
      btn.disabled = true;
      try {
        M.ticket = (await call('POST', '/api/master/unlock', { password: inp.value })).ticket;
        ov.remove(); shown = false;
        const w = waiters; waiters = []; w.forEach(r => r());
      } catch (err) { ov.querySelector('.lockerr').textContent = tr(err.message); btn.disabled = false; inp.select(); inp.focus(); }
    };
  }
  // reverrouiller maintenant (fenêtre masquée, inactivité, raccourci) : ticket oublié, page rechargée sous l'écran
  M.lockNow = async () => {
    if (!M.enabled || !M.ticket) return;
    await call('POST', '/api/master/lock').catch(() => { });
    M.ticket = '';
    location.reload();
  };
  call('GET', '/api/master').then(r => { M.enabled = r.enabled; if (r.enabled && !r.unlocked) show(r.hint); }).catch(() => { });

  // Réglages › Sécurité : définir, changer, retirer
  M.settingsCard = () => {
    const box = document.querySelector('#masterCard');
    if (!box) return;
    box.innerHTML = `<h3>${tr('Mot de passe maître')}</h3><p class="hint">${tr('Verrouille toute l’application à l’ouverture, quand la fenêtre est masquée ou après l’inactivité réglée ci-dessus. Les sessions continuent de tourner.')}</p>
      <div class="acts">${M.enabled ? `<button type="button" data-m="set">${tr('Changer…')}</button><button type="button" data-m="lock">${tr('Verrouiller maintenant')}</button><button type="button" data-m="del" class="danger">${tr('Retirer…')}</button>` : `<button type="button" data-m="set" class="primary">${tr('Définir un mot de passe maître…')}</button>`}</div>`;
    box.querySelectorAll('[data-m]').forEach(b => {
      b.onclick = async () => {
        const F = window.csmFeatures;
        try {
          if (b.dataset.m === 'lock') return M.lockNow();
          if (b.dataset.m === 'set') {
            const r = await F.askPassword({ title: tr('Mot de passe maître'), needCurrent: M.enabled });
            if (!r) return;
            M.ticket = (await call('POST', '/api/master/set', r)).ticket; M.enabled = true;
            toast(tr('Mot de passe maître enregistré'));
          } else {
            const r = await F.askPassword({ title: tr('Retirer le mot de passe maître'), needCurrent: true, confirmNew: false, hintField: false });
            if (!r) return;
            await call('POST', '/api/master/remove', { password: r.current }); M.enabled = false; M.ticket = '';
            toast(tr('Mot de passe maître retiré'));
          }
        } catch (e) { toast(tr(e.message), true); }
        M.settingsCard();
      };
    });
  };
  document.addEventListener('DOMContentLoaded', () => M.settingsCard());
})();

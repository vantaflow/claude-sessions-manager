'use strict';
// Réglages › Sécurité : effacement à distance d'une autre machine, « Tout effacer » sur cette machine (lib/wipe.js).
(() => {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const dlg = $('#dlgSettings');
  const sec = dlg?.querySelector('section[data-st=security]');
  if (!sec) return;
  const when = t => t ? new Date(t).toLocaleString() : '';

  async function renderMachines() {
    const ul = $('#wipeMachines');
    let d; try { d = await api('GET', '/api/wipe/machines'); } catch (e) { ul.innerHTML = `<li class="empty"><small>${esc(e.message)}</small></li>`; return; }
    $('#accountHint').hidden = !d.sync || !/^https?:\/\//.test(d.account || '');
    if (d.account) $('#accountLink').href = d.account;
    if (!d.sync) { ul.innerHTML = `<li class="empty"><small>${t('Synchronisation désactivée : pas d\'effacement à distance.')}</small></li>`; return; }
    const others = d.devices.filter(x => x.dev !== d.me), blocks = d.blocks || [], pending = d.pending || [];
    // machines hors de la liste : à approuver, ou effacées et gardées à l'écart
    const row = (dev, name, st, acts) => `<li data-dev="${esc(dev)}"><div><b>${esc(name)}</b><small>${st}</small></div><span class="acts">${acts}</span></li>`;
    const act = (a, label, cls = '') => `<button data-do="${a}"${cls ? ` class="${cls}"` : ''}>${t(label)}</button>`;
    const extra = pending.map(x => row(x.dev, x.name || x.dev, x.admin ? `<b class="warn">${t('nombre de machines atteint : attend l’accord du propriétaire du serveur')}</b>` : `<b class="warn">${t(x.joined ? 'ajoutée à ton compte : confirme-la si c’est la tienne. Avant, elle ne peut ni changer le code ni effacer. Code :' : 'nouvelle machine à approuver : seulement si elle affiche ce code')} <span class="code">${esc(x.code || '?')}</span></b>`, x.admin ? '' : act('approve', x.joined ? 'Confirmer' : 'Approuver') + act('refuse', x.joined ? 'Couper l’accès' : 'Refuser', 'danger'))).join('')
      + d.wipes.filter(w => w.done && !others.some(x => x.dev === w.dev)).map(w => row(w.dev, w.dev, `${t('effacement déclaré par la machine le')} ${when(w.done)} · ${t('reste refusée ; perdue ou volée : change aussi de code')}`, act('forget', 'Oublier'))).join('');
    ul.innerHTML = others.length || extra ? extra + others.map(x => {
      const cut = blocks.find(y => y.dev === x.dev);
      const w = d.wipes.find(y => y.dev === x.dev);
      const st = w && !w.done ? `<b class="warn">${t('effacement en attente de sa connexion')}</b>` : w?.done ? `${t('effacée le')} ${when(w.done)}` : `${t('vue le')} ${when(x.seen)}`;
      return `<li data-dev="${esc(x.dev)}"><div><b>${esc(x.name || x.dev)}</b><small>${cut ? `<b class="warn">${t('accès coupé')}</b> · ` : ''}${st}</small></div><span class="acts">${cut && cut.origin !== 'admin' ? act('restore', 'Rétablir l’accès') : ''}${w && !w.done ? `<button data-a="cancel">${t('Annuler')}</button>` : `<button data-a="wipe" class="danger">${t('Effacer à distance')}</button>`}</span></li>`;
    }).join('') : `<li class="empty"><small>${t('Aucune autre machine vue par le serveur de synchro.')}</small></li>`;
    ul.querySelectorAll('li[data-dev]').forEach(li => {
      const dev = li.dataset.dev, name = li.querySelector('b').textContent;
      li.querySelectorAll('[data-do]').forEach(b => b.addEventListener('click', async () => {
        await api('POST', '/api/wipe/device', { dev, action: b.dataset.do, code: pending.find(x => x.dev === dev)?.code }).catch(e => alert(t(e.message)));
        renderMachines().catch(() => { });
      }));
      li.querySelector('[data-a=wipe]')?.addEventListener('click', async () => {
        const c = prompt(`${t('Effacer')} « ${name} » ${t('à sa prochaine connexion (données de Kalyxo et conversations de ses sessions) ? Tape EFFACER pour confirmer.')}`);
        if (c !== 'EFFACER') return;
        try { await api('POST', '/api/wipe/remote', { dev, confirm: c }); } catch (e) { alert(e.message); }
        renderMachines().catch(() => { });
      });
      li.querySelector('[data-a=cancel]')?.addEventListener('click', async () => { await api('DELETE', `/api/wipe/remote/${dev}`).catch(e => alert(e.message)); renderMachines().catch(() => { }); });
    });
  }

  const box = $('#wipeConfirm'), go = $('#wipeGo');
  box.addEventListener('input', () => { go.disabled = box.value !== 'EFFACER'; });
  go.onclick = async () => {
    const online = $('#wipeOnline').checked;
    if (!confirm(t('Dernière confirmation : tout effacer sur cette machine') + (online ? t(', et tes données en ligne') : '') + ' ? ' + t('C\'est irréversible.'))) return;
    go.disabled = true;
    try { await api('POST', '/api/wipe', { confirm: 'EFFACER', online }); } catch (e) { alert(e.message); go.disabled = false; }
  };
  dlg.querySelector('.setNav [data-st=security]').addEventListener('click', renderMachines);

  // nouvelle machine dans l'espace de synchro (3.95) : notification, même en « ne pas déranger » (sécurité), et liste
  // des machines rafraîchie si elle est affichée
  window.addEventListener('csm:ws', e => {
    const m = e.detail; if (m?.t !== 'newdev') return;
    const title = t('Nouvelle machine dans ta synchronisation'), body = `« ${m.name || m.dev} » ${t('vient de rejoindre ton espace. Si ce n’est pas toi : Réglages › Sécurité, ou la page Mon compte.')}`;
    if (!sec.hidden) renderMachines().catch(() => { });
    if (window.csmNative?.notify) { window.csmNative.notify(title, body, ''); return; }
    if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body, tag: 'csm-newdev-' + m.dev, icon: 'icon.svg' });
  });

  // effacement (demandé ici ou à distance) : écran d'attente, stockage local vidé, serveur vierge relancé
  window.addEventListener('csm:ws', e => {
    const m = e.detail; if (m?.t !== 'wipe') return;
    let o = document.getElementById('wipeOverlay');
    if (!o) { o = document.createElement('div'); o.id = 'wipeOverlay'; o.className = 'wipeOverlay'; document.body.append(o); }
    o.textContent = m.phase === 'start' ? t('Effacement en cours…') : t('Effacé. Redémarrage…');
    if (m.phase !== 'done') return;
    try { localStorage.clear(); sessionStorage.clear(); } catch { }
    setTimeout(async () => { try { await window.csmNative?.restartServer?.(); } catch { } location.reload(); }, 1500);
  });
})();

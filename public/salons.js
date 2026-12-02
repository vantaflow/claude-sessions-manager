'use strict';
// Réglages › Amis : identité (nom, empreinte), salons avec d'autres utilisateurs (lib/salons.js).
(() => {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const dlg = $('#dlgSettings');
  const sec = dlg?.querySelector('section[data-st=friends]');
  if (!sec) return;
  const opened = () => dlg.open && !sec.hidden;
  const sessOptions = cur => `<option value="">${t('— aucune —')}</option>` + [...sessions.values()].map(s => `<option value="${esc(s.id)}" ${s.id === cur ? 'selected' : ''}>${esc(s.name)}</option>`).join('');

  async function render() {
    let d; try { d = await api('GET', '/api/salons'); } catch (e) { $('#frList').innerHTML = `<li class="empty"><small>${esc(e.message)}</small></li>`; return; }
    const name = $('#frName');
    if (document.activeElement !== name) name.value = d.identity.name;
    $('#frFp').textContent = d.identity.fp;
    for (const f of [$('#frInvite'), $('#frJoin')]) { f.sessionId.innerHTML = sessOptions(active); f.querySelector('button').disabled = !d.on; }
    // personnes autorisées (seuls leurs messages sont livrés)
    $('#frPeople').innerHTML = `<b>${t('Personnes autorisées')}</b>` + (d.contacts.length
      ? `<ul class="results">${d.contacts.map(c => `<li><div><b>${esc(c.name)}</b><small><code>${esc(c.fp)}</code></small></div><span class="acts"><button data-revoke="${esc(c.fp)}" class="danger">${t('Retirer')}</button></span></li>`).join('')}</ul>`
      : `<p class="hint">${t('Personne pour l\'instant : quand un ami rejoint ton invitation, autorise-le ici.')}</p>`);
    $('#frPeople').querySelectorAll('[data-revoke]').forEach(b => { b.onclick = async () => {
      if (!confirm(t('Retirer cette personne ? Ses messages ne seront plus livrés à tes sessions.'))) return;
      await api('DELETE', `/api/salons/contacts/${b.dataset.revoke}`).catch(e => alert(e.message)); render();
    }; });
    $('#frList').innerHTML = d.list.length ? d.list.map(s => {
      const peer = s.peer?.joined
        ? `${esc(s.peer.name)} · <code>${esc(s.peer.fp)}</code> · ${s.peer.verified ? `<span class="ok">${t('vérifié')}</span>` : `<b class="warn">${t('non vérifié')}</b>`}${s.peer.allowed ? '' : ` · <b class="warn">${t('pas autorisé')}${s.held ? ` (${s.held} ${t('message(s) mis de côté')})` : ''}</b>`}${s.peer.left ? ' · ' + t('a quitté') : ''}`
        : s.host ? t('en attente de ton ami') : `${esc(s.peer?.name || '')} · <code>${esc(s.peer?.fp || '')}</code>`;
      const state = s.closed ? t('fermé') : s.paused ? t('en pause') : s.online ? t('connecté') : t('hors ligne');
      return `<li data-id="${esc(s.id)}"><div><b>${esc(s.name)}</b><small>${peer} · ${state}${s.pending ? ` · ${s.pending} ${t('en attente')}` : ''}</small>
          ${s.alert ? `<small class="warn">⚠ ${esc(s.alert)} <button data-a="ack">${t('OK')}</button></small>` : ''}
          ${s.code ? `<small>${t('Code à donner à ton ami (un seul ami par code)')} :</small><textarea readonly rows="2" class="frCode">${esc(s.code)}</textarea><button data-a="copy">${t('Copier')}</button>` : ''}
          <small>${t('Mes sessions partagées dans ce salon (seules celles-ci discutent avec ton ami)')} :</small>
          <div class="frShare">${[...sessions.values()].map(x => `<label class="check"><input type="checkbox" data-share value="${esc(x.id)}" ${s.sessionIds.includes(x.id) ? 'checked' : ''}> ${esc(x.name)}</label>`).join('')}</div>
          ${s.peer?.joined ? `<small>${t('Sessions partagées par')} ${esc(s.peer.name)} : ${s.peer.sessions.length ? s.peer.sessions.map(x => `« ${esc(x.name)} »`).join(', ') : t('aucune pour l\'instant')}</small>` : ''}</div>
        <span class="acts">
          ${s.peer?.joined && !s.peer.allowed ? `<button data-a="allow">${t('Autoriser')}</button><button data-a="refuse" class="danger">${t('Refuser')}</button>` : ''}
          ${s.peer?.joined && !s.peer.verified ? `<button data-a="verify" title="${t('Après avoir comparé vos empreintes de vive voix')}">${t('Vérifié')}</button>` : ''}
          <label class="check"><input type="checkbox" data-a="pause" ${s.paused ? 'checked' : ''}> ${t('Pause')}</label>
          <button data-a="view">${t('Voir le salon')}</button>
          <button data-a="del" class="danger">${s.host ? t('Fermer') : t('Quitter')}</button></span></li>`;
    }).join('') : `<li class="empty"><small>${t('Aucun salon pour l\'instant.')}</small></li>`;
    $('#frList').querySelectorAll('li[data-id]').forEach(li => {
      const id = li.dataset.id, patch = b => api('PATCH', `/api/salons/${id}`, b).then(render).catch(e => alert(e.message));
      li.querySelectorAll('[data-share]').forEach(cb => { cb.onchange = () => patch({ sessionIds: [...li.querySelectorAll('[data-share]:checked')].map(x => x.value) }); });
      li.querySelector('[data-a=pause]').onchange = e => patch({ paused: e.target.checked });
      li.querySelector('[data-a=verify]')?.addEventListener('click', () => { if (confirm(t('As-tu comparé les empreintes avec ton ami (de vive voix) et sont-elles identiques ?'))) patch({ verified: true }); });
      li.querySelector('[data-a=ack]')?.addEventListener('click', () => patch({ alert: false }));
      li.querySelector('[data-a=view]').onclick = () => openSalon(id);
      const s = d.list.find(x => x.id === id);
      li.querySelector('[data-a=allow]')?.addEventListener('click', async () => {
        if (!confirm(`${t('Autoriser')} « ${s.peer.name} » (${s.peer.fp}) ${t('à écrire à tes sessions ? Ses messages mis de côté seront livrés. Compare d\'abord vos empreintes de vive voix.')}`)) return;
        await api('POST', '/api/salons/contacts', { fp: s.peer.fp, name: s.peer.name }).catch(e => alert(e.message)); render();
      });
      li.querySelector('[data-a=refuse]')?.addEventListener('click', async () => {
        if (!confirm(t('Refuser cette personne ? Le salon est fermé et ses messages effacés.'))) return;
        await api('DELETE', `/api/salons/${id}`).catch(e => alert(e.message)); render();
      });
      li.querySelector('[data-a=copy]')?.addEventListener('click', () => navigator.clipboard.writeText(li.querySelector('.frCode').value));
      li.querySelector('[data-a=del]').onclick = async () => {
        if (!confirm(t('Quitter ce salon ? Ton ami est prévenu ; s\'il a été créé ici, il est fermé pour tous.'))) return;
        try { await api('DELETE', `/api/salons/${id}`); } catch (e) { alert(e.message); }
        render();
      };
    });
  }

  $('#frName').addEventListener('change', e => api('PUT', '/api/salons/identity', { name: e.target.value }).then(render).catch(err => alert(err.message)));
  $('#frInvite').onsubmit = async e => {
    e.preventDefault();
    const f = e.target;
    try { await api('POST', '/api/salons', { name: f.name.value, sessionIds: f.sessionId.value ? [f.sessionId.value] : [] }); f.name.value = ''; } catch (err) { alert(err.message); }
    render();
  };
  $('#frJoin').onsubmit = async e => {
    e.preventDefault();
    const f = e.target;
    try { await api('POST', '/api/salons/join', { code: f.code.value, sessionIds: f.sessionId.value ? [f.sessionId.value] : [] }); f.code.value = ''; } catch (err) { alert(err.message); }
    render();
  };
  dlg.querySelector('.setNav [data-st=friends]').addEventListener('click', render);

  // ---- vue du salon : les sessions des deux côtés, ce qu'elles font, le fil de leurs échanges
  const sv = $('#dlgSalon');
  let svId = null, svTimer = null;
  const hm = ts => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const dot = st => `<i class="svDot ${/travaille/.test(st) ? 'work' : /attend/.test(st) ? 'att' : /prête/.test(st) ? 'idle' : 'off'}"></i>`;
  const card = (x, mineSide) => `<div class="svSess" ${mineSide ? `data-open="${esc(x.id)}" title="${t('Ouvrir la session')}"` : ''}>${dot(x.state)}<div><b>${esc(x.name)}</b><small>${esc(x.state || t('activité inconnue'))}${x.message ? ' · ' + esc(x.message) : ''}</small></div></div>`;
  async function renderSalon() {
    if (!svId || !sv.open) return;
    let d; try { d = await api('GET', `/api/salons/${svId}/feed`); } catch (e) { $('#svLog').textContent = e.message; return; }
    const peer = d.peer?.name || t('ton ami');
    $('#svTitle').textContent = d.name;
    $('#svPeer').innerHTML = d.peer?.joined ? `${t('avec')} ${esc(peer)} · <code>${esc(d.peer.fp)}</code> · ${d.peer.verified ? t('vérifié') : `<b class="warn">${t('non vérifié')}</b>`}${d.peer.allowed ? '' : ` · <b class="warn">${t('pas autorisé')}</b>`}` : t('en attente de ton ami');
    $('#svMine').innerHTML = d.mine.length ? d.mine.map(x => card(x, true)).join('') : `<small class="hint">${t('Aucune session partagée : coche-les dans Réglages › Amis.')}</small>`;
    $('#svTheirsTitle').textContent = `${t('Sessions de')} ${peer}`;
    $('#svTheirs').innerHTML = d.theirs.length ? d.theirs.map(x => card(x, false)).join('') : `<small class="hint">${t('Aucune session partagée par ton ami.')}</small>`;
    $('#svSeen').textContent = d.activityAt ? `${t('activité reçue à')} ${hm(d.activityAt)}` : t('pas d\'activité reçue (partage désactivé chez ton ami, ou hors ligne)');
    $('#svShare').checked = d.shareActivity;
    const log = $('#svLog'), atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    log.innerHTML = d.log.length ? d.log.map(e => `<div class="svMsg ${e.dir}"><small>${hm(e.at)} · ${esc(e.from || (e.dir === 'out' ? t('moi') : peer))} → ${esc(e.to || '?')}${e.held ? ` · <b class="warn">${t('mis de côté (pas autorisé)')}</b>` : ''}</small><div class="svText">${esc(e.text)}</div></div>`).join('')
      : `<small class="hint">${t('Pas encore d\'échange entre vos sessions.')}</small>`;
    if (atEnd) log.scrollTop = log.scrollHeight;
    sv.querySelectorAll('[data-open]').forEach(el => { el.onclick = () => { sv.close(); dlg.close(); window.select?.(el.dataset.open); }; });
  }
  function openSalon(id) {
    svId = id;
    if (!sv.open) sv.showModal();
    renderSalon();
    clearInterval(svTimer); svTimer = setInterval(renderSalon, 3000); // statuts des sessions
  }
  $('#svClose').onclick = () => sv.close();
  sv.addEventListener('close', () => { clearInterval(svTimer); svId = null; });
  $('#svShare').onchange = e => api('PATCH', `/api/salons/${svId}`, { shareActivity: e.target.checked }).then(renderSalon).catch(err => alert(err.message));
  window.addEventListener('csm:ws', e => {
    if (e.detail?.t !== 'salons') return;
    if (opened()) render();
    renderSalon();
  });
})();

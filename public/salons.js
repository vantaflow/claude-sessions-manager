'use strict';
// Réglages › Collaboration (ex-« Amis ») : identité (nom, empreinte), salons avec d'autres utilisateurs (lib/salons.js).
(() => {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const dlg = $('#dlgSettings');
  const sec = dlg?.querySelector('section[data-st=friends]');
  if (!sec) return;
  const opened = () => dlg.open && !sec.hidden;
  // ---- choix des sessions par recherche (nom, dossier, groupe) au lieu d'une longue liste
  const norm = v => String(v ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  function sessPick(box, { selected = [], onChange, key = '' }) {
    let sel = [...selected];
    box.dataset.key = key;
    box.innerHTML = `<div class="spChips"></div><input type="search" class="spQ" placeholder="${esc(t('Chercher une session (nom, dossier, groupe)…'))}" aria-label="${esc(t('Chercher une session'))}"><ul class="spRes" role="listbox" hidden></ul>`;
    const chips = box.querySelector('.spChips'), q = box.querySelector('.spQ'), res = box.querySelector('.spRes');
    const drawChips = () => {
      chips.innerHTML = sel.length ? sel.map(id => `<span class="spChip">${esc(sessions.get(id)?.name || id)}<button type="button" data-rm="${esc(id)}" aria-label="${esc(t('Retirer'))}">✕</button></span>`).join('')
        : `<small class="hint">${t('Aucune session pour l\'instant.')}</small>`;
      chips.querySelectorAll('[data-rm]').forEach(b => { b.onclick = () => { sel = sel.filter(x => x !== b.dataset.rm); drawChips(); onChange?.(sel); }; });
    };
    const drawRes = () => {
      const words = norm(q.value).split(/\s+/).filter(Boolean);
      if (!words.length) { res.hidden = true; res.innerHTML = ''; return; }
      const found = [...sessions.values()].filter(x => !sel.includes(x.id))
        .filter(x => { const hay = norm([x.name, x.cwd, x.group].join(' ')); return words.every(w => hay.includes(w)); }).slice(0, 8);
      res.hidden = false;
      res.innerHTML = found.length ? found.map(x => `<li role="option" tabindex="-1" data-add="${esc(x.id)}"><b>${esc(x.name)}</b><small>${esc([x.group, x.cwd].filter(Boolean).join(' · '))}</small></li>`).join('')
        : `<li class="empty"><small>${t('Aucune session ne correspond.')}</small></li>`;
      res.querySelectorAll('[data-add]').forEach(li => { li.onmousedown = e => { e.preventDefault(); add(li.dataset.add); }; });
    };
    const add = id => { if (!sel.includes(id)) sel.push(id); q.value = ''; drawRes(); drawChips(); onChange?.(sel); q.focus(); };
    q.oninput = drawRes;
    q.onkeydown = e => {
      const first = res.querySelector('[data-add]');
      if (e.key === 'Enter') { e.preventDefault(); if (first) add(first.dataset.add); }
      if (e.key === 'Escape' && q.value) { e.stopPropagation(); e.preventDefault(); q.value = ''; drawRes(); }
    };
    q.onblur = () => setTimeout(() => { res.hidden = true; }, 150);
    q.onfocus = drawRes;
    drawChips();
    return { get: () => [...sel], reset: () => { sel = []; q.value = ''; drawRes(); drawChips(); } };
  }

  // ---- Collaboration 2 (3.96) : un contact = un salon à deux ; accepté des deux côtés avant tout échange
  let D = null, lastSig = '', reloadT = null; // dernier état (/api/salons), partages déjà affichés dans la liste
  const contactOf = s => s.peer?.name || '';
  const isRequest = s => s.peer?.joined && !s.peer.allowed && !s.closed; // il a saisi mon code : à accepter
  const isWaiting = s => s.host && !s.peer?.joined && !s.closed; // mon code pas encore utilisé
  const isClosed = s => s.closed && s.peer?.joined; // fermé par l'autre : montré jusqu'à ce qu'on le retire
  const isJoining = s => !s.host && !s.peer?.joined && !s.closed; // son code saisi, pas encore de réponse de sa part
  const when = ts => new Date(ts).toLocaleString([], { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  // présence du contact lui-même, pas celle de notre connexion au serveur
  function presence(s) {
    if (s.peer.left) return t('a quitté : il ne reçoit plus rien');
    if (s.paused) return t('en pause');
    if (!s.online) return t('connexion au serveur en cours…');
    if (s.peer.here) return t('en ligne');
    return s.peer.seenAt ? `${t('hors ligne, vu le')} ${when(s.peer.seenAt)}` : t('hors ligne');
  }
  const contacts = () => (D?.list || []).filter(s => s.peer?.joined && s.peer.allowed && !s.closed);
  // sessions partagées par contact (marque 🤝 dans la liste, menus)
  window.csmFeatures = window.csmFeatures || {};
  window.csmFeatures.collabOf = id => contacts().filter(s => s.sessionIds.includes(id)).map(contactOf);
  const patch = (id, b) => api('PATCH', `/api/salons/${id}`, b);

  $('#coAdmin').onclick = async e => {
    e.preventDefault();
    try { const r = await api('POST', '/api/vault/admin-link'); window.open(r.url, '_blank', 'noopener'); } catch (x) { toast(t(x.message), true); }
  };
  async function load() {
    try { D = await api('GET', '/api/salons'); } catch (e) { $('#coList').innerHTML = `<li class="empty"><small>${esc(e.message)}</small></li>`; return null; }
    // liste des sessions redessinée seulement si les partages ont changé (l'activité arrive toutes les quelques secondes)
    const sig = JSON.stringify(contacts().map(x => [x.peer.name, x.sessionIds]));
    if (sig !== lastSig) { lastSig = sig; window.render?.(); }
    return D;
  }
  async function render() {
    if (!(await load())) return;
    const d = D;
    const name = $('#frName');
    if (document.activeElement !== name) name.value = d.identity.name;
    $('#frFp').textContent = d.identity.fp;
    $('#coAccount').hidden = !d.account; if (d.account) $('#coAccount').href = d.account;
    // raccourci vers le back-office (3.99.8) : seulement si son secret TOTP est dans le coffre (type « Code du back-office »)
    if (d.account) api('GET', '/api/vault').then(v => { $('#coAdmin').hidden = !v.items?.some(x => x.name === 'CSM_ADMIN_TOTP' && x.hasValue); }).catch(() => { });
    else $('#coAdmin').hidden = true;
    $('#coAdd').disabled = !d.on;
    $('#coOffHint').hidden = d.on;
    if (!d.on) $('#coAddBox').hidden = true;
    // synchronisée entre les machines (3.118) : identité gardée ici en cas de conflit, salons ouverts ailleurs
    const salonTxt = x => esc(x.peer ? x.name + ' (' + x.peer + ')' : x.name);
    const where = (d.elsewhere || []).map(m => `<b>${esc(m.machine)}</b> : ${m.salons.map(salonTxt).join(', ')}`);
    const syncTxt = [
      d.conflict ? t('Une autre de tes machines collabore avec une autre identité ({fp}) : celle d\'ici est gardée, car elle a déjà des contacts ou des salons.').replace('{fp}', esc(d.conflict)) : '',
      where.length ? `${t('Ouverts sur tes autres machines (les messages y arrivent) :')} ${where.join(' · ')}` : '',
    ].filter(Boolean);
    $('#coSync').hidden = !syncTxt.length;
    $('#coSync').innerHTML = syncTxt.join('<br>');
    // messages retenus (dangereux) : Autoriser / Refuser
    const rev = d.list.flatMap(s => (s.review || []).map(r => ({ ...r, salon: s.id, who: contactOf(s) })));
    $('#coReview').innerHTML = rev.length ? `<div class="coBox warn"><b>${t('À valider')}</b>${rev.map(r => `<div class="coRev" data-s="${esc(r.salon)}" data-r="${esc(r.rid)}">
        <small>${r.dir === 'in' ? `${t('Message de')} ${esc(r.who)}${r.to ? ` → ${esc(r.to)}` : ''}` : `${t('Message pour')} ${esc(r.who)}${r.from ? ` (${t('depuis')} ${esc(r.from)})` : ''}`} · <b>${esc(r.why.join(', '))}</b></small>
        <pre>${esc(r.text)}</pre><span class="acts"><button data-ok="1" class="primary">${r.dir === 'in' ? t('Transmettre') : t('Envoyer')}</button><button data-ok="0" class="danger">${t('Refuser')}</button></span></div>`).join('')}</div>` : '';
    $('#coReview').querySelectorAll('.coRev button').forEach(b => { b.onclick = async () => {
      const box = b.closest('.coRev');
      try { await api('POST', `/api/salons/${box.dataset.s}/review`, { rid: box.dataset.r, ok: b.dataset.ok === '1' }); } catch (e) { alert(e.message); }
      render().catch(() => { });
    }; });
    // fichiers reçus (3.97) : rien n'est enregistré sans accord
    const inc = d.list.flatMap(s => (s.incoming || []).map(x => ({ ...x, salon: s.id, who: contactOf(s) })));
    const ko = b => b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} Ko` : `${(b / 1048576).toFixed(1)} Mo`;
    $('#coFiles').innerHTML = inc.length ? `<div class="coBox"><b>${t('Fichiers reçus')}</b>${inc.map(x => `<div class="coReq" data-s="${esc(x.salon)}" data-f="${esc(x.f)}">
        <div><b>📎 ${esc(x.name)}</b> <small>${ko(x.size)} · ${t('de')} ${esc(x.who)}${x.fromName ? ` (${esc(x.fromName)})` : ''}${x.note ? ` — ${esc(x.note)}` : ''}</small>
        <small>${t('Enregistré dans')} ${esc(x.toCwd || t('Téléchargements'))}</small></div>
        <span class="acts"><button data-a="save" class="primary">${t('Enregistrer')}</button><button data-a="elsewhere">${t('Ailleurs…')}</button><button data-a="no" class="danger">${t('Refuser')}</button></span></div>`).join('')}</div>` : '';
    $('#coFiles').querySelectorAll('.coReq').forEach(el => {
      const go = async (ok, dir) => {
        el.querySelectorAll('button').forEach(b => { b.disabled = true; });
        try { const r = await api('POST', `/api/salons/${el.dataset.s}/files/${el.dataset.f}`, { ok, dir }); if (ok) toast(`${t('Enregistré :')} ${r.path}`); } catch (e) { alert(e.message); }
        render().catch(() => { });
      };
      el.querySelector('[data-a=save]').onclick = () => go(true);
      el.querySelector('[data-a=no]').onclick = () => go(false);
      el.querySelector('[data-a=elsewhere]').onclick = async () => {
        const dir = window.csmNative ? await window.csmNative.pickFolder('') : (await api('POST', '/api/pick-folder', { initial: '' }).catch(() => ({}))).path;
        if (dir) void go(true, dir);
      };
    });
    // demandes de contact reçues
    const req = d.list.filter(isRequest);
    $('#coRequests').innerHTML = req.length ? `<div class="coBox"><b>${t('Demandes de contact')}</b>${req.map(s => `<div class="coReq" data-id="${esc(s.id)}">
        <div><b>${esc(s.peer.name)}</b> ${t('veut collaborer avec toi')}<small>${t('Empreinte')} <code>${esc(s.peer.fp)}</code> — ${t('comparez-la de vive voix si tu as un doute')}</small></div>
        <span class="acts"><button data-a="accept" class="primary">${t('Accepter')}</button><button data-a="refuse" class="danger">${t('Refuser')}</button></span></div>`).join('')}</div>` : '';
    $('#coRequests').querySelectorAll('.coReq').forEach(el => {
      const s = d.list.find(x => x.id === el.dataset.id);
      el.querySelector('[data-a=accept]').onclick = async () => { try { await api('POST', '/api/salons/contacts', { fp: s.peer.fp, name: s.peer.name }); toast(`${s.peer.name} ${t('ajouté à tes contacts')}`); } catch (e) { alert(e.message); } render().catch(() => { }); };
      el.querySelector('[data-a=refuse]').onclick = async () => { if (!confirm(t('Refuser cette personne ? Le salon est fermé et ses messages effacés.'))) return; await api('DELETE', `/api/salons/${s.id}`).catch(e => alert(e.message)); render().catch(() => { }); };
    });
    // contacts, puis codes en attente
    const sessName = id => sessions.get(id)?.name || id;
    const cards = contacts().map(s => {
      const state = presence(s);
      const theirs = (s.peer.sessions || []).map(x => `<span class="coChip">${esc(x.name)}</span>`).join('') || `<small class="hint">${t('aucune pour l\'instant')}</small>`;
      const mine = s.sessionIds.map(id => `<span class="coChip">${esc(sessName(id))}<button type="button" data-unshare="${esc(id)}" aria-label="${esc(t('Ne plus partager'))}">✕</button></span>`).join('') || `<small class="hint">${t('aucune : clic droit sur une session › Partager avec…')}</small>`;
      return `<li class="coCard" data-id="${esc(s.id)}">
        <div class="coTop"><span class="svDot ${s.online && s.peer.here && !s.paused && !s.peer.left ? 'idle' : 'off'}"></span><b>${esc(s.peer.name)}</b>
          ${s.peer.verified ? `<span class="coBadge ok">${t('vérifié')}</span>` : `<button type="button" class="coBadge" data-a="verify" title="${esc(t('Après avoir comparé vos empreintes de vive voix'))}">${t('non vérifié')}</button>`}
          <small>${state}</small><span class="grow"></span>
          <button type="button" data-a="send" ${s.peer.left ? 'disabled' : ''} title="${esc(t('Envoyer un fichier (100 Mo au plus) ; tu peux aussi le glisser sur cette fiche'))}">📎 ${t('Envoyer un fichier…')}</button>
          <button type="button" data-a="view">${t('Échanges')}</button>
          <button type="button" data-a="more" aria-label="${esc(t('Plus'))}">⋯</button></div>
        ${s.alert ? `<small class="warn">⚠ ${esc(s.alert)} <button type="button" data-a="ack">${t('OK')}</button></small>` : ''}
        ${s.blocked ? `<small class="warn">⚠ ${esc(t(s.blocked))}</small>` : ''}
        ${s.pending ? `<small class="warn">${s.pending} ${t('message(s) reçu(s) en attente : session verrouillée, occupée ou arrêtée. Ils lui seront remis dès que possible.')}</small>` : ''}
        <div class="coRow"><small>${t('Tu partages')}</small><div class="coChips">${mine}</div></div>
        <div class="coRow"><small>${t('Partagé avec toi')}</small><div class="coChips">${theirs}</div></div>
      </li>`;
    });
    const waiting = d.list.filter(isWaiting).map(s => `<li class="coCard wait" data-id="${esc(s.id)}"><div class="coTop"><b>${t('Code en attente')}</b>
        ${s.short ? `<span class="coCode">${esc(s.short)}</span><button type="button" data-copy="${esc(s.short)}">${t('Copier')}</button>` : `<button type="button" data-copy="${esc(s.code)}">${t('Copier le code long')}</button>`}
        <span class="grow"></span><button type="button" data-a="del" class="danger">${t('Annuler')}</button></div><small class="hint">${t('Ton contact le saisit dans « J\'ai reçu un code ».')}</small></li>`);
    const viewBtn = `<button type="button" data-a="view">${t('Échanges')}</button>`;
    const card2 = (s, title, hint, label, view) => `<li class="coCard wait" data-id="${esc(s.id)}"><div class="coTop"><b>${title}</b><span class="grow"></span>
        ${view}<button type="button" data-a="del" class="danger">${label}</button></div><small class="hint">${hint}</small></li>`;
    const others = [
      ...d.list.filter(isJoining).map(s => card2(s, `${t('En attente de')} ${esc(s.peer?.name || '')}`, t('Ton contact te verra dès qu\'il ouvrira Kalyxo, et devra accepter ta demande.'), t('Annuler'), '')),
      ...d.list.filter(isClosed).map(s => card2(s, `${esc(s.peer.name)} — ${t('contact fermé')}`, t('Ton contact l\'a fermé : vos sessions ne s\'écrivent plus. Pour recommencer, échangez un nouveau code.'), t('Retirer'), viewBtn)),
    ];
    const none = d.on ? t('Aucun contact pour l\'instant : « + Ajouter un contact ».') : t('Coche « Collaborer avec d\'autres utilisateurs de Kalyxo » pour commencer.');
    $('#coList').innerHTML = [...cards, ...waiting, ...others].join('') || `<li class="empty"><small>${none}</small></li>`;
    $('#coList').querySelectorAll('[data-copy]').forEach(b => { b.onclick = () => { void navigator.clipboard.writeText(b.dataset.copy); toast(t('Code copié')); }; });
    $('#coList').querySelectorAll('.coCard').forEach(li => {
      const id = li.dataset.id, s = d.list.find(x => x.id === id);
      const act = (sel, fn) => li.querySelector(sel)?.addEventListener('click', fn);
      act('[data-a=view]', () => openSalon(id));
      act('[data-a=send]', () => { pickFor = id; $('#coFilePick').value = ''; $('#coFilePick').click(); });
      li.addEventListener('dragover', e => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); li.classList.add('drop'); } });
      li.addEventListener('dragleave', () => li.classList.remove('drop'));
      li.addEventListener('drop', e => { li.classList.remove('drop'); const fl = [...(e.dataTransfer?.files || [])]; if (!fl.length) return; e.preventDefault(); void sendFiles(id, fl); });
      act('[data-a=ack]', () => patch(id, { alert: false }).then(render));
      act('[data-a=verify]', () => { if (confirm(t('As-tu comparé les empreintes avec ton ami (de vive voix) et sont-elles identiques ?'))) patch(id, { verified: true }).then(render).catch(() => { }); });
      act('[data-a=del]', async () => { await api('DELETE', `/api/salons/${id}`).catch(e => alert(e.message)); render().catch(() => { }); });
      li.querySelectorAll('[data-unshare]').forEach(b => { b.onclick = () => patch(id, { sessionIds: s.sessionIds.filter(x => x !== b.dataset.unshare) }).then(render).catch(e => alert(e.message)); });
      act('[data-a=more]', e => {
        const r = e.target.getBoundingClientRect();
        showMenu([
          [s.reviewAll ? t('Me demander seulement le dangereux') : t('Me demander avant chaque message'), () => patch(id, { reviewAll: !s.reviewAll }).then(render)],
          [s.paused ? t('Reprendre') : t('Mettre en pause'), () => patch(id, { paused: !s.paused }).then(render)],
          '-',
          [t('Retirer ce contact'), async () => {
            if (!confirm(`${t('Retirer')} « ${s.peer.name} » ? ${t('Vos sessions ne pourront plus s’écrire.')}`)) return;
            await api('DELETE', `/api/salons/contacts/${s.peer.fp}`).catch(() => { });
            await api('DELETE', `/api/salons/${id}`).catch(err => alert(err.message)); render().catch(() => { });
          }, { danger: true }],
        ], r.left, r.bottom);
      });
    });
  }

  let pickFor = null;
  async function sendFiles(salon, files) {
    const s = D?.list.find(x => x.id === salon);
    for (const f of files) {
      if (f.size > 100 * 1048576) { alert(`${f.name} : ${t('fichier trop gros (100 Mo au plus)')}`); continue; }
      toast(`${t('Envoi de')} ${f.name}…`);
      try {
        const r = await fetch(`/api/salons/${salon}/file?name=${encodeURIComponent(f.name)}`, { method: 'POST', headers: { 'X-CSM-Token': TOKEN, 'X-CSM-Master': window.csmMaster?.ticket || '', 'X-CSM-Unlock': window.csmUnlockHeader?.() || '' }, body: f });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || r.statusText);
        toast(`📎 ${f.name} ${t('envoyé à')} ${s?.peer?.name || ''}`);
      } catch (e) { alert(`${f.name} : ${e.message}`); }
    }
    render().catch(() => { });
  }
  $('#coFilePick').onchange = e => { if (pickFor) void sendFiles(pickFor, [...e.target.files]); };
  $('#frName').addEventListener('change', e => api('PUT', '/api/salons/identity', { name: e.target.value }).then(render).catch(err => alert(err.message)));
  $('#coAdd').onclick = () => { $('#coAddBox').hidden = !$('#coAddBox').hidden; };
  $('#coMakeCode').onclick = async () => {
    try {
      const r = await api('POST', '/api/salons', { name: 'Contact' });
      const code = r.short || r.code;
      $('#coMyCode').hidden = false; $('#coMyCode .coCode').textContent = code; $('#coCopyCode').onclick = () => { void navigator.clipboard.writeText(code); toast(t('Code copié')); };
    } catch (e) { alert(e.message); }
    render().catch(() => { });
  };
  $('#coJoin').onsubmit = async e => {
    e.preventDefault();
    const f = e.target;
    try { const r = await api('POST', '/api/salons/join', { code: f.code.value }); f.code.value = ''; $('#coAddBox').hidden = true; toast(`${t('Demande envoyée à')} ${r.peer?.name || t('Contact')} : ${t('ton contact doit maintenant l’accepter')}`); } catch (err) { alert(err.message); }
    render().catch(() => { });
  };
  window.addEventListener('csm:settings-page', e => { if (e.detail === 'friends') render().catch(() => { }); }); // aussi ouvert depuis un menu
  sec.querySelector('[data-set=friendMessages]').addEventListener('change', () => setTimeout(() => render().catch(() => { }), 400));

  // ---- menu d'une session : Partager avec… / Demander de l'aide…
  function openShare(sid) {
    const d = $('#dlgCoShare');
    $('#coShareTitle').textContent = `${t('Partager')} « ${sessions.get(sid)?.name || sid} » ${t('avec…')}`;
    const list = contacts();
    $('#coShareList').innerHTML = list.length ? list.map(s => `<li><label class="check"><input type="checkbox" data-id="${esc(s.id)}" ${s.sessionIds.includes(sid) ? 'checked' : ''}> <span><b>${esc(s.peer.name)}</b></span></label></li>`).join('')
      : `<li class="empty"><small>${t('Aucun contact pour l\'instant : Réglages › Collaboration › Ajouter un contact.')}</small></li>`;
    $('#coShareList').querySelectorAll('input').forEach(c => { c.onchange = async () => {
      const s = contacts().find(x => x.id === c.dataset.id); if (!s) return;
      const ids = c.checked ? [...new Set([...s.sessionIds, sid])] : s.sessionIds.filter(x => x !== sid);
      try { await patch(s.id, { sessionIds: ids }); await load(); toast(c.checked ? `${t('Partagée avec')} ${s.peer.name}` : `${t('Plus partagée avec')} ${s.peer.name}`); } catch (e) { alert(e.message); c.checked = !c.checked; }
    }; });
    d.showModal();
  }
  function openAsk(sid) {
    const d = $('#dlgCoAsk');
    $('#coAskFrom').textContent = `${t('Depuis ta session')} « ${sessions.get(sid)?.name || sid} »`;
    const opts = contacts().flatMap(s => (s.peer.sessions || []).map(x => ({ salon: s.id, who: s.peer.name, id: x.id, name: x.name, shared: s.sessionIds.includes(sid) })));
    $('#coAskList').innerHTML = opts.length ? opts.map((o, k) => `<li><label class="check"><input type="radio" name="coTo" value="${k}" ${k === 0 ? 'checked' : ''}> <span><b>${esc(o.who)}</b> — ${esc(o.name)}${o.shared ? '' : ` <small class="hint">(${t('ta session lui sera partagée')})</small>`}</span></label></li>`).join('')
      : `<li class="empty"><small>${t('Aucune session partagée par tes contacts pour l\'instant.')}</small></li>`;
    $('#coAskSend').disabled = !opts.length;
    $('#coAskText').value = '';
    d.returnValue = '';
    d.showModal(); $('#coAskText').focus();
    d.onclose = async () => {
      if (d.returnValue !== 'ok') return;
      const o = opts[Number(d.querySelector('input[name=coTo]:checked')?.value)], text = $('#coAskText').value.trim();
      if (!o || !text) return;
      try { await api('POST', `/api/salons/${o.salon}/ask`, { sessionId: sid, to: o.id, text }); toast(`${t('Demande envoyée à')} ${o.who} (${o.name})`); } catch (e) { alert(e.message); }
      load().catch(() => { });
    };
  }
  // éléments ajoutés au menu clic droit d'une session (public/app.js sessionItems)
  window.csmFeatures.collabItems = sid => {
    // pas encore de contact (ou collaboration désactivée) : un seul élément, qui mène à Réglages › Collaboration
    if (!D?.on || !contacts().length) return [[t('Collaborer avec quelqu\'un…'), () => { window.csmFeatures.openSettings?.('friends'); }]];
    const co = window.csmFeatures.collabOf(sid);
    return [
      [t('Demander de l\'aide…'), () => openAsk(sid)],
      [co.length ? `${t('Partager avec…')} (${co.join(', ')})` : t('Partager avec…'), () => openShare(sid)],
    ];
  };
  window.addEventListener('csm:ws', e => {
    const m = e.detail;
    if (m?.t === 'collabFile') {
      const title = `${m.who} ${t('t’envoie un fichier')}`, body = `📎 ${m.name} — ${t('Réglages › Collaboration pour l’enregistrer')}`;
      if (window.csmNative?.notify) window.csmNative.notify(title, body, ''); else if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body, icon: 'icon.svg' });
      toast(title); return;
    }
    if (m?.t !== 'collabAsk') return;
    // message retenu : notification système, Réglages › Collaboration pour décider
    const title = m.dir === 'in' ? `${t('Message de')} ${m.who} ${t('à valider')}` : `${t('Message pour')} ${m.who} ${t('à valider')}`;
    const body = `${m.why.join(', ')} — ${t('Réglages › Collaboration')}`;
    if (window.csmNative?.notify) window.csmNative.notify(title, body, '');
    else if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body, icon: 'icon.svg' });
    toast(title);
  });
  load().catch(() => { });

  // ---- vue du salon : les sessions des deux côtés, ce qu'elles font, le fil de leurs échanges
  const sv = $('#dlgSalon');
  let svId = null, svTimer = null;
  const dot = st => `<i class="svDot ${/travaille/.test(st) ? 'work' : /attend/.test(st) ? 'att' : /prête/.test(st) ? 'idle' : 'off'}"></i>`;
  const card = (x, mineSide) => `<div class="svSess" ${mineSide ? `data-open="${esc(x.id)}" title="${t('Ouvrir la session')}"` : ''}>${dot(x.state)}<div><b>${esc(x.name)}</b><small>${esc(x.state || t('activité inconnue'))}${x.message ? ' · ' + esc(x.message) : ''}</small></div></div>`;
  // suite donnée au message par l'autre côté (accusé), ou message mis de côté ici
  function logState(e) {
    if (e.held) return ` · <b class="warn">${t('mis de côté (pas autorisé)')}</b>`;
    if (!e.stateText) return '';
    return e.state === 'delivered' ? ` · ✓ ${t(e.stateText)}` : ` · <b class="warn">${t(e.stateText)}</b>`;
  }
  function logLine(e, peer) {
    const from = e.from || (e.dir === 'out' ? t('moi') : peer);
    return `<div class="svMsg ${e.dir}"><small>${when(e.at)} · ${esc(from)} → ${esc(e.to || '?')}${logState(e)}</small><div class="svText">${esc(e.text)}</div></div>`;
  }
  async function renderSalon() {
    if (!svId || !sv.open) return;
    let d; try { d = await api('GET', `/api/salons/${svId}/feed`); } catch (e) { $('#svLog').textContent = e.message; return; }
    const peer = d.peer?.name || t('ton ami');
    $('#svTitle').textContent = d.name;
    $('#svPeer').innerHTML = d.peer?.joined ? `${t('avec')} ${esc(peer)} · <code>${esc(d.peer.fp)}</code> · ${d.peer.verified ? t('vérifié') : `<b class="warn">${t('non vérifié')}</b>`}${d.peer.allowed ? '' : ` · <b class="warn">${t('pas autorisé')}</b>`}` : t('en attente de ton ami');
    $('#svMine').innerHTML = d.mine.length ? d.mine.map(x => card(x, true)).join('') : `<small class="hint">${t('Aucune session partagée : ajoute-les dans Réglages › Collaboration.')}</small>`;
    $('#svTheirsTitle').textContent = `${t('Sessions de')} ${peer}`;
    $('#svTheirs').innerHTML = d.theirs.length ? d.theirs.map(x => card(x, false)).join('') : `<small class="hint">${t('Aucune session partagée par ton ami.')}</small>`;
    $('#svSeen').textContent = d.activityAt ? `${t('activité reçue le')} ${when(d.activityAt)}` : t('pas d\'activité reçue (partage désactivé chez ton ami, ou hors ligne)');
    $('#svShare').checked = d.shareActivity;
    const log = $('#svLog'), atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    log.innerHTML = d.log.map(e => logLine(e, peer)).join('') || `<small class="hint">${t('Pas encore d\'échange entre vos sessions.')}</small>`;
    if (atEnd) log.scrollTop = log.scrollHeight;
    sv.querySelectorAll('[data-open]').forEach(el => { el.onclick = () => { sv.close(); dlg.close(); window.select?.(el.dataset.open); }; });
  }
  function openSalon(id) {
    svId = id;
    if (!sv.open) sv.showModal();
    renderSalon().catch(() => { });
    clearInterval(svTimer); svTimer = setInterval(renderSalon, 3000); // statuts des sessions
  }
  $('#svClose').onclick = () => sv.close();
  sv.addEventListener('close', () => { clearInterval(svTimer); svId = null; });
  $('#svShare').onchange = e => api('PATCH', `/api/salons/${svId}`, { shareActivity: e.target.checked }).then(renderSalon).catch(err => alert(err.message));
  // ---- 3.93 : demander son nom une fois (utilisateurs de la synchro), pour les salons et le backoffice du serveur
  async function askName() {
    if (!SETTINGS.onboarded || !SETTINGS.syncCode) return;
    let d; try { d = await api('GET', '/api/salons'); } catch { return; }
    if (d.identity.chosen) return;
    for (let i = 0; i < 30 && document.querySelector('dialog[open]'); i++) await new Promise(r => setTimeout(r, 2000)); // après les autres fenêtres
    if (document.querySelector('dialog[open]')) return;
    const nd = $('#dlgName'), inp = $('#nameAskIn');
    inp.value = d.identity.name || '';
    nd.returnValue = '';
    nd.showModal(); inp.select();
    const v = await new Promise(r => nd.addEventListener('close', () => r(nd.returnValue), { once: true }));
    if (v !== 'ok') return; // « Plus tard » : redemandé au prochain lancement
    try { await api('PUT', '/api/salons/identity', { name: inp.value }); toast(t('Nom enregistré')); } catch (e) { alert(e.message); }
  }
  window.addEventListener('csm:ready', () => setTimeout(askName, 4000));

  window.addEventListener('csm:ws', e => {
    if (e.detail?.t !== 'salons') return;
    // au plus une relecture par seconde (activité des contacts)
    clearTimeout(reloadT); reloadT = setTimeout(() => { (opened() ? render() : load()).catch(() => { }); }, opened() ? 150 : 1000);
    renderSalon().catch(() => { });
  });
})();

// « Mon compte » : la page s'ouvre directement sur ton espace (code de synchro passé dans le fragment #code=…, jamais
// envoyé au serveur, effacé aussitôt par la page). À distance ou sans synchro : page de connexion habituelle.
document.addEventListener('click', e => {
  const a = e.target.closest?.('#coAccount, #accountLink');
  if (!a || !a.href) return;
  e.preventDefault();
  api('GET', '/api/sync/account-link').then(r => window.open(r.url, '_blank', 'noopener')).catch(() => window.open(a.href, '_blank', 'noopener'));
});

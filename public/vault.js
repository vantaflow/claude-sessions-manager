'use strict';
// Menu « Coffre » : PAT Azure DevOps et secrets (lib/vault). Valeurs masquées par défaut : « Afficher » et « Copier » les
// demande une à une, après confirmation.
(() => {
  const $ = s => document.querySelector(s);
  // boutons des secrets : icônes seules (libellé en infobulle et pour les lecteurs d'écran), pour tenir sur une ligne
  const svg = d => `<svg class="ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d.split('|').map(x => `<path d="${x}"/>`).join('')}</svg>`;
  const IC = {
    check: svg('M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z|M9 12l2 2 4-4'),
    star: svg('M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z'),
    eye: svg('M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z|M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z'),
    eyeOff: svg('M3 3l18 18|M10.6 5.1A10.5 10.5 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.1|M6.6 6.6C3.9 8.4 2 12 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6|M9.9 9.9a3 3 0 0 0 4.2 4.2'),
    copy: svg('M9 9h11v11H9z|M5 15H4V4h11v1'),
    edit: svg('M12 20h9|M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z'),
    del: svg('M3 6h18|M8 6V4h8v2|M19 6l-1 14H6L5 6|M10 11v6|M14 11v6'),
  };
  const ib = (a, label, icon, cls = '') => `<button type="button" data-a="${a}" class="icBtn ${cls}" title="${t(label)}" aria-label="${t(label)}">${icon}</button>`;
  const dlg = $('#dlgVault');
  if (!dlg) return;
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const when = x => (x ? new Date(x).toLocaleString() : '');
  const KIND = { 'azure-pat': 'PAT Azure DevOps', secret: 'Secret' };
  const err = e => toast(t(e.message || String(e)), true);
  let D = null, importSel = new Set();

  async function load() {
    try { D = await api('GET', '/api/vault'); } catch (e) { return err(e); }
    fillServices(D.services);
    const box = $('#vaultBody'), parts = [];
    $('#vaultSync').textContent = D.sync ? t('Partagé chiffré entre tes machines (synchro).') : t('Sur cette machine seulement (sans synchro, ou partage du coffre coupé).');
    for (const w of D.warnings) parts.push(`<div class="vaultWarn">⚠ ${esc(t(w.message))}${w.cwd ? ` <small>(${esc(w.cwd)})</small>` : ''} <a href="${esc(w.url)}" target="_blank" rel="noopener">${t('Créer un PAT')}</a></div>`);
    for (const c of D.conflicts) parts.push(`<div class="vaultWarn" data-c="${esc(c.id)}">⚠ <b>${esc(c.name)}</b> : ${t('valeur différente sur')} ${esc(c.from || t('une autre machine'))} (${esc(when(c.at))}). ${t('Rien n’a été écrasé.')}
      <button type="button" data-k="local">${t('Garder celle d’ici')}</button><button type="button" data-k="remote">${t('Prendre celle de')} ${esc(c.from || '?')}</button></div>`);
    if (!D.importOffered) {
      const imp = await api('GET', '/api/vault/import').catch(() => ({ candidates: [] }));
      if (imp.candidates.length) {
        importSel = new Set(imp.candidates.map(c => c.key));
        parts.push(`<div class="vaultImport"><b>${t('PAT et secrets déjà présents sur cette machine')}</b><small>${t('Les ranger dans le coffre (les valeurs restent où elles sont, et sont partagées avec tes autres machines) ?')}</small>
          ${imp.candidates.map(c => `<label class="check"><input type="checkbox" data-imp="${esc(c.key)}" checked> <span>${esc(c.name)} · ${esc(t(KIND[c.kind]))}</span></label>`).join('')}
          <div class="acts"><button type="button" data-a="impNo">${t('Non merci')}</button><button type="button" class="primary" data-a="impOk">${t('Importer')}</button></div></div>`);
      }
    }
    parts.push(D.items.length ? `<ul class="results vaultList">${D.items.map(it => {
      const orgs = Object.entries(it.orgs).map(([o, r]) => `<span class="vOrg ${r.ok ? 'ok' : 'bad'}" title="${esc(when(r.at))}">${r.ok ? '✓' : '✗'} ${esc(o)}</span>`).join(' ');
      const tg = [it.targets.keychain && `${t('trousseau')} « ${esc(it.targets.keychain)} »`, it.targets.env && `${t('variable')} ${esc(it.targets.env)}`].filter(Boolean).join(' · ');
      const pend = it.pendingTargets ? `<small class="vPend">${t('Reçu avec une cible à poser sur cette machine')} (${tg}) : ${t('pas posée sans ton accord.')} <button type="button" data-a="apply">${t('Utiliser ici aussi')}</button></small>` : '';
      return `<li data-id="${esc(it.id)}"><span class="vGrip" title="${t('Glisser pour déplacer')}" aria-hidden="true">⋮⋮</span><div><b>${it.isDefault ? '★ ' : ''}${esc(it.name)}</b><small>${esc(t(KIND[it.pat ? "azure-pat" : it.kind]))}${tg ? ' · ' + tg : ''}${it.folders.length ? ' · ' + t('dossiers') + ' : ' + it.folders.map(esc).join(', ') : ''} · ${esc(it.origin || '')} · ${esc(when(it.updated))}</small>${orgs ? `<small>${orgs}</small>` : ''}${pend}<code class="vVal" hidden></code><span class="vEdit" hidden><input type="password" autocomplete="off" spellcheck="false" placeholder="${t('Nouvelle valeur')}"><button type="button" class="pwEye" data-a="editEye" aria-pressed="false" title="${t('Afficher la valeur')}" aria-label="${t('Afficher la valeur')}">👁</button><button type="button" data-a="editOk" class="primary">${t('Remplacer')}</button><button type="button" data-a="editNo">${t('Annuler')}</button></span></div>
        <span class="acts vIcons">${it.pat ? `${ib('check', 'Vérifier', IC.check)}${it.isDefault ? '' : ib('def', 'Par défaut', IC.star)}` : ''}${ib('show', 'Afficher', IC.eye)}${ib('copy', 'Copier', IC.copy)}${ib('edit', 'Remplacer', IC.edit)}${ib('del', 'Supprimer', IC.del, 'danger')}</span></li>`;
    }).join('')}</ul>` : `<p class="hint">${t('Le coffre est vide.')}</p>`);
    if (D.declared.length) parts.push(`<b>${t('Demandés par les extensions')}</b><ul class="results">${D.declared.map((x, i) => `<li><div><b>${esc(x.name)}</b><small>${esc(x.extName)}${x.description ? ' · ' + esc(x.description) : ''}</small></div><span class="acts"><button type="button" data-decl="${i}">${t('Ajouter au coffre')}</button></span></li>`).join('')}</ul>`);
    box.innerHTML = parts.join('');
    wire(box);
  }

  // déplacer une ligne : glisser par la poignée ⋮⋮ ; ordre gardé par le serveur
  function dragOrder(ul) {
    if (!ul) return;
    let drag = null;
    ul.querySelectorAll('.vGrip').forEach(g => { g.onmousedown = () => { g.parentElement.draggable = true; }; g.onmouseup = () => { if (!drag) g.parentElement.draggable = false; }; });
    ul.addEventListener('dragstart', e => { drag = e.target.closest('li[data-id]'); if (!drag) return; drag.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; });
    ul.addEventListener('dragover', e => {
      if (!drag) return;
      e.preventDefault();
      const over = e.target.closest('li[data-id]');
      if (!over || over === drag) return;
      const r = over.getBoundingClientRect();
      ul.insertBefore(drag, e.clientY > r.top + r.height / 2 ? over.nextSibling : over);
    });
    ul.addEventListener('dragend', async () => {
      if (!drag) return;
      drag.classList.remove('dragging'); drag.draggable = false; drag = null;
      const ids = [...ul.querySelectorAll('li[data-id]')].map(li => li.dataset.id);
      if (ids.join() === D.items.map(x => x.id).join()) return;
      try { await api('POST', '/api/vault/order', { ids }); D.items = ids.map(id => D.items.find(x => x.id === id)); } catch (e) { err(e); load().catch(() => { }); }
    });
  }

  function wire(box) {
    box.querySelectorAll('[data-c] button').forEach(b => { b.onclick = async () => { try { await api('POST', `/api/vault/conflict/${b.closest('[data-c]').dataset.c}`, { keep: b.dataset.k }); } catch (e) { err(e); } load().catch(() => { }); }; });
    box.querySelectorAll('[data-imp]').forEach(c => { c.onchange = () => { c.checked ? importSel.add(c.dataset.imp) : importSel.delete(c.dataset.imp); }; });
    box.querySelector('[data-a=impOk]')?.addEventListener('click', async () => { try { const r = await api('POST', '/api/vault/import', { keys: [...importSel] }); toast(`${r.imported} ${t('importé(s)')}`); } catch (e) { err(e); } load().catch(() => { }); });
    box.querySelector('[data-a=impNo]')?.addEventListener('click', async () => { await api('POST', '/api/vault/import', { keys: [] }).catch(err); load().catch(() => { }); });
    box.querySelectorAll('[data-decl]').forEach(b => { b.onclick = () => { const x = D.declared[+b.dataset.decl]; fillForm({ name: x.name, kind: 'secret', keychain: x.targets.keychain, env: x.targets.env }); }; });
    dragOrder(box.querySelector('.vaultList'));
    box.querySelectorAll('.vaultList li[data-id]').forEach(li => li.querySelectorAll('button[data-a]').forEach(b => {
      const id = li.dataset.id, it = D.items.find(x => x.id === id);
      b.onclick = async () => {
        try {
          if (b.dataset.a === 'copy') {
            if (!confirm(`${t('Copier la valeur de')} « ${it.name} » ${t('dans le presse-papiers ?')}`)) return;
            clip.copy((await api('POST', `/api/vault/${id}/reveal`)).value).catch(() => { }); toast(t('Copié'));
          } else if (b.dataset.a === 'show') { // affichée à la demande, masquée par défaut (et à chaque rechargement de la liste)
            const c = li.querySelector('.vVal');
            const lab = on => { b.innerHTML = on ? IC.eyeOff : IC.eye; b.title = t(on ? 'Masquer' : 'Afficher'); b.setAttribute('aria-label', b.title); };
            if (c.hidden) { c.textContent = (await api('POST', `/api/vault/${id}/reveal`)).value; c.hidden = false; lab(true); }
            else { c.textContent = ''; c.hidden = true; lab(false); }
            return;
          } else if (b.dataset.a === 'editEye') {
            const i = li.querySelector('.vEdit input'), on = i.type === 'password';
            i.type = on ? 'text' : 'password'; b.setAttribute('aria-pressed', String(on)); i.focus();
            return;
          } else if (b.dataset.a === 'check') {
            b.disabled = true; b.title = t('Vérification…');
            const r = await api('POST', `/api/vault/${id}/check`, {});
            const n = Object.keys(r.results).length;
            toast(n ? Object.entries(r.results).map(([o, v]) => `${o} : ${t(v === 'ok' ? 'accepté' : v === 'refused' ? 'refusé' : 'injoignable')}`).join(' · ') : t('Aucune organisation connue : ouvre une session dans un dépôt Azure DevOps.'));
          } else if (b.dataset.a === 'def') await api('PATCH', `/api/vault/${id}`, { isDefault: true });
          else if (b.dataset.a === 'edit') { // champ prérempli avec la valeur actuelle (masquée ; 👁 pour la voir)
            const e = li.querySelector('.vEdit'), i = e.querySelector('input');
            i.value = (await api('POST', `/api/vault/${id}/reveal`)).value || ''; e.hidden = false; i.focus(); i.select(); return;
          }
          else if (b.dataset.a === 'editNo') { const e = li.querySelector('.vEdit'); e.querySelector('input').value = ''; e.hidden = true; return; }
          else if (b.dataset.a === 'editOk') {
            const v = li.querySelector('.vEdit input').value;
            if (!v || v === it.value) return;
            await withOverwrite(o => api('PATCH', `/api/vault/${id}`, { value: v, ...o })); toast(t('Remplacé'));
          } else if (b.dataset.a === 'apply') { await withOverwrite(o => api('PATCH', `/api/vault/${id}`, { applyTargets: true, ...o })); toast(t('Cible posée sur cette machine')); }
          else if (b.dataset.a === 'del') {
            if (!confirm(`${t('Supprimer')} « ${it.name} » ${t('du coffre, ici et sur tes autres machines ?')}`)) return;
            await api('DELETE', `/api/vault/${id}`);
          }
        } catch (e) { err(e); }
        load().catch(() => { });
      };
    }));
  }

  // cible qui contient déjà une autre valeur (posée par un autre outil) : remplacée seulement après confirmation
  async function withOverwrite(call) {
    try { return await call({}); } catch (e) {
      if (!/déjà une autre valeur/.test(e.message) || !confirm(t('Cette cible (trousseau ou variable) contient déjà une autre valeur, posée par un autre outil. La remplacer ?'))) throw e;
      return call({ overwrite: true });
    }
  }
  // Types (3.99.8) : une seule liste avec recherche (PAT Azure DevOps, tokens des services courants, autre secret).
  // Tokens de services (liste du serveur, lib/vault) : le nom prend la variable que lisent leur CLI et leurs SDK ;
  // partagés, ils sont posés sur les autres machines sans demander.
  let SERVICES = [];
  const PAT_T = 'PAT Azure DevOps', OTHER_T = 'Autre secret';
  // secret TOTP du back-office : jamais donné aux sessions, sert au raccourci « Back-office ↗ » (Contacts)
  const ADMIN_T = 'Back-office Kalyxo (secret TOTP)';
  const types = () => [{ label: t(PAT_T), kind: 'azure-pat' }, ...SERVICES.map(([n, v]) => ({ label: `${n} · ${v}`, kind: 'secret', env: v })), { label: t(ADMIN_T), kind: 'secret', env: 'CSM_ADMIN_TOTP', noEnv: true }, { label: t(OTHER_T), kind: 'secret' }];
  const typeOf = v => types().find(x => x.label.toLowerCase() === String(v).trim().toLowerCase());
  const fillServices = list => {
    if (!Array.isArray(list) || SERVICES.length) return;
    SERVICES = list;
    if (!typeOf($('#vaultType').value)) $('#vaultType').value = t(PAT_T); // valeur de départ dans la langue de l'app
  };
  // Nom = variable d'environnement : sans espace, en majuscules (lettres, chiffres, _)
  const trimUnderscores = v => { let e = v.length; while (e > 0 && v[e - 1] === '_') e--; return v.slice(0, e); };
  const varName = v => trimUnderscores(String(v).trim().toUpperCase().replace(/[^A-Z0-9_]+/g, '_').replace(/^[^A-Z]+/, '')).slice(0, 64);
  let lastAuto = '';
  function syncType() {
    const ty = typeOf($('#vaultType').value);
    if (!ty) return;
    $('#vaultName').placeholder = ty.kind === 'azure-pat' ? 'PAT_MON_ORGANISATION' : 'MON_SECRET';
    // nom rempli par un type précédent : remplacé ; nom tapé à la main : gardé
    if (!$('#vaultName').value || $('#vaultName').value === lastAuto) { $('#vaultName').value = ty.env || ''; lastAuto = ty.env || ''; }
  }
  const fillForm = o => {
    const svc = types().find(x => x.env && x.env === o.env);
    $('#vaultType').value = svc ? svc.label : o.kind === 'azure-pat' ? t(PAT_T) : t(OTHER_T);
    $('#vaultName').value = varName(o.env || o.name || ''); lastAuto = ''; $('#vaultValue').focus();
  };
  // liste des types : la nôtre, filtrée par ce qui est tapé (le datalist de Chromium ne défile pas dans un dialog)
  const tyIn = $('#vaultType'), tyList = $('#vaultTypes');
  let tyAll = false; // à l'ouverture : toute la liste ; dès qu'on tape : filtrée
  const tyOpen = on => { tyList.hidden = !on; tyIn.setAttribute('aria-expanded', String(on)); };
  function tyRender() {
    const q = tyAll ? '' : tyIn.value.trim().toLowerCase();
    const items = types().filter(x => !q || x.label.toLowerCase().includes(q));
    tyList.innerHTML = items.map(x => `<div role="option">${esc(x.label)}</div>`).join('');
    tyOpen(items.length > 0);
  }
  const tyPick = el => { tyIn.value = el.textContent; tyOpen(false); syncType(); };
  tyList.addEventListener('mousedown', e => { const el = e.target.closest('[role=option]'); if (el) { e.preventDefault(); tyPick(el); } });
  tyIn.addEventListener('input', () => { tyAll = false; tyRender(); syncType(); });
  tyIn.addEventListener('focus', e => { e.target.select(); tyAll = true; tyRender(); });
  tyIn.addEventListener('blur', () => tyOpen(false));
  tyIn.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !tyList.hidden) { tyOpen(false); e.preventDefault(); e.stopPropagation(); return; }
    if (e.key === 'ArrowDown' && tyList.hidden) { tyAll = true; tyRender(); }
    const opts = [...tyList.children], cur = opts.findIndex(o => o.classList.contains('on'));
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = opts[(cur + (e.key === 'ArrowDown' ? 1 : opts.length - 1)) % opts.length];
      opts.forEach(o => o.classList.toggle('on', o === n)); n?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && cur >= 0 && !tyList.hidden) { e.preventDefault(); tyPick(opts[cur]); }
  });
  $('#vaultName').oninput = e => { const el = e.target, v = el.value.toUpperCase().replace(/[^A-Z0-9_]/g, '_'); if (v !== el.value) el.value = v; };
  $('#vaultAdd').onclick = async () => {
    const ty = typeOf($('#vaultType').value) || { kind: 'secret' }, kind = ty.kind; // token de service = secret avec sa variable
    const name = varName($('#vaultName').value);
    if (!name) { $('#vaultName').focus(); return err(new Error(t('Nom manquant : lettres, chiffres et _, sans espace'))); }
    const body = { name, kind, value: $('#vaultValue').value, targets: kind === 'azure-pat' || ty.noEnv ? {} : { env: name } };
    // Windows : chiffrement et variable passent par PowerShell (quelques secondes) : le bouton le montre
    const btn = $('#vaultAdd'), label = btn.textContent;
    btn.disabled = true; btn.textContent = t('Ajout en cours…');
    let added;
    try { added = await withOverwrite(o => api('POST', '/api/vault', { ...body, ...o })); $('#vaultValue').value = ''; $('#vaultValue').type = 'password'; $('#vaultEye')?.setAttribute('aria-pressed', 'false'); $('#vaultName').value = ''; toast(t('Ajouté au coffre')); } catch (e) { return err(e); } finally { btn.disabled = false; btn.textContent = label; }
    await load().catch(() => { });
    // le nouveau secret, mis en évidence dans la liste
    const li = added?.id && dlg.querySelector(`.vaultList li[data-id="${CSS.escape(added.id)}"]`);
    if (li) { li.classList.add('justAdded'); li.scrollIntoView({ block: 'center', behavior: 'smooth' }); setTimeout(() => li.classList.remove('justAdded'), 2500); }
  };
  $('#vaultLoad').onclick = async () => {
    try { const r = await api('POST', '/api/vault/load-sessions'); toast(r.sessions ? t('Coffre chargé dans {n} session(s) ouverte(s)').replace('{n}', r.sessions) : t('Aucune session ouverte à charger')); } catch (e) { err(e); }
  };
  const F = window.csmFeatures || (window.csmFeatures = {});
  F.openVault = () => { if (!dlg.open) dlg.showModal(); load().catch(() => { }); };
  $('#btnVault')?.addEventListener('click', () => F.openVault());
})();

// Coffre › Ajouter : 👁 affiche ou masque la valeur tapée (masquée de nouveau après l'ajout)
document.addEventListener('click', e => {
  const b = e.target.closest?.('#vaultEye'); if (!b) return;
  e.preventDefault();
  const i = document.querySelector('#vaultValue'), show = i.type === 'password';
  i.type = show ? 'text' : 'password'; b.setAttribute('aria-pressed', String(show));
  const lb = show ? 'Masquer la valeur' : 'Afficher la valeur', tl = typeof t === 'function' ? t(lb) : lb;
  b.title = tl; b.setAttribute('aria-label', tl); i.focus();
});

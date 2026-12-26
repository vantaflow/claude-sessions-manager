'use strict';
// Réglages (#6), modèles de session (#14), diagnostic (#7), journaux (#23), mises à jour (#3), assistant (#25).
(() => {
  const F = window.csmFeatures;
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const dlg = $('#dlgSettings');

  // Pages regroupées (3.98) : Bibliothèque (modèles, prompts, extensions, tâches programmées) et Maintenance (export,
  // diagnostic, journaux) : une entrée dans la barre latérale, des sous-onglets en tête de page
  const GROUPS = {
    library: { title: 'Bibliothèque', lead: 'Modèles de session, prompts, extensions et tâches programmées.', pages: [['templates', 'Modèles de session'], ['prompts', 'Prompts'], ['extensions', 'Extensions'], ['schedules', 'Tâches programmées']] },
    maint: { title: 'Maintenance', lead: 'Changer d’ordinateur sans synchronisation, diagnostiquer un problème.', pages: [['transfer', 'Export / import'], ['diag', 'Diagnostic'], ['logs', 'Journaux']] },
  };
  // Kalyxo d'un serveur : pas d'export ni d'import (lib/serverlink.js envoie et ramène une session) ; Maintenance s'ouvre sur le diagnostic
  if (HOSTED) Object.assign(GROUPS.maint, { lead: 'Diagnostiquer un problème.', pages: GROUPS.maint.pages.filter(([st]) => st !== 'transfer') });
  // titre de chaque page (et sous-onglets des pages regroupées), posés une fois
  dlg.querySelectorAll('.setPages > section').forEach(sec => {
    const g = GROUPS[sec.dataset.grp];
    const navB = dlg.querySelector(`.setNav [data-st="${sec.dataset.st}"]`);
    const h = document.createElement('h2'); h.className = 'setTitle';
    h.textContent = g ? t(g.title) : (navB?.lastChild?.textContent || '').trim();
    const head = [h];
    if (g) {
      const lead = document.createElement('p'); lead.className = 'setLead'; lead.textContent = t(g.lead);
      const tabs = document.createElement('div'); tabs.className = 'setSubTabs'; tabs.setAttribute('role', 'tablist');
      for (const [st, label] of g.pages) {
        const b = document.createElement('button'); b.type = 'button'; b.textContent = t(label); b.dataset.sub = st;
        b.classList.toggle('on', st === sec.dataset.st); b.onclick = () => page(st);
        tabs.append(b);
      }
      head.push(lead, tabs);
    }
    sec.prepend(...head);
  });
  // libellés longs (« Titre : explication » ou « Titre (précision) ») : titre en gras, le reste en aide grise dessous,
  // après la traduction de la page ; seulement les libellés faits de texte simple
  function shortLabels() {
    dlg.querySelectorAll('.setCard label.check > span').forEach(sp => {
      if (sp.dataset.split || sp.children.length || sp.textContent.length < 55) return;
      const txt = sp.textContent.trim(), m = txt.match(/^(.{8,70}?)(?:\s?:\s|\s\()(.+)$/);
      if (!m) return;
      const rest = txt.slice(m[1].length).replace(/^\s?:\s/, '').replace(/^\s\((.*)\)$/, '$1').replace(/^\s\(/, '');
      sp.dataset.split = '1';
      sp.textContent = '';
      const b = document.createElement('b'); b.textContent = m[1];
      const sm = document.createElement('small'); sm.className = 'setHint'; sm.textContent = rest.charAt(0).toUpperCase() + rest.slice(1);
      sp.append(b, sm);
    });
  }
  let current = 'general';
  function page(asked) {
    const name = HOSTED && asked === 'transfer' ? 'diag' : asked;
    current = name;
    const sec = dlg.querySelector(`.setPages > section[data-st="${name}"]`), grp = sec?.dataset.grp;
    dlg.querySelectorAll('.setNav [data-st]').forEach(b => b.classList.toggle('on', b.dataset.st === name || (!!grp && b.dataset.grp === grp)));
    dlg.querySelector('.setNav [data-st].on')?.scrollIntoView({ block: 'nearest', inline: 'center' }); // téléphone : onglets sur une ligne qui défile
    dlg.querySelectorAll('.setPages > section').forEach(s => { s.hidden = s.dataset.st !== name; });
    if (name === 'diag') loadDiag().catch(() => { });
    if (name === 'logs') loadLogs().catch(() => { });
    if (name === 'templates') renderTemplates().catch(() => { });
    if (name === 'schedules') renderSchedules().catch(() => { });
    if (name === 'memory') { renderMemory().catch(() => { }); api('GET', '/api/sync').then(renderEngine).catch(() => { }); }
    if (name === 'about') renderAbout();
    if (name === 'sync') loadSync().catch(() => { });
    window.dispatchEvent(new CustomEvent('csm:settings-page', { detail: name })); // modules (collaboration…)
  }
  dlg.querySelectorAll('.setNav [data-st]').forEach(b => { b.onclick = () => { clearSearch(); page(b.dataset.st); }; });

  // Recherche (3.98) : n'affiche que les réglages dont le libellé ou l'aide contient les mots tapés, toutes pages
  // confondues ; chaque réglage = son libellé et les lignes d'aide qui le suivent
  const fold = v => String(v || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  let rows = null;
  function indexRows() {
    rows = [...dlg.querySelectorAll('.setPages [data-set]')].map(el => {
      const row = el.closest('label') || el, hints = [];
      for (let n = row.nextElementSibling; n && n.matches('p.hint'); n = n.nextElementSibling) hints.push(n);
      return { row, hints, text: fold([row.textContent, ...hints.map(h => h.textContent)].join(' ')) };
    });
  }
  function search(v) {
    const words = fold(v).split(/\s+/).filter(Boolean);
    const on = fold(v).trim().length >= 2;
    dlg.classList.toggle('searching', on);
    dlg.querySelectorAll('.srOn, .srKeep').forEach(el => el.classList.remove('srOn', 'srKeep'));
    if (!on) { page(current); return; }
    if (!rows) indexRows();
    const hit = new Set();
    for (const r of rows) if (words.every(w => r.text.includes(w))) {
      for (const el of [r.row, ...r.hints]) el.classList.add('srOn');
      hit.add(r.row.closest('section'));
      // conteneurs à garder visibles : jusqu'à la section
      for (let p = r.row; p && !p.matches('section'); p = p.parentElement) { p.classList.add('srKeep'); if (p.matches('details')) p.open = true; }
    }
    dlg.querySelectorAll('.setPages > section').forEach(sec => { sec.hidden = !hit.has(sec); });
    $('#setNoHit').hidden = hit.size > 0;
  }
  function clearSearch() { if ($('#setSearch').value) { $('#setSearch').value = ''; search(''); } }
  $('#setSearch').addEventListener('input', e => search(e.target.value));
  $('#setSearch').addEventListener('keydown', e => { if (e.key === 'Escape' && e.target.value) { e.preventDefault(); e.stopPropagation(); clearSearch(); } });
  { const p = document.createElement('p'); p.id = 'setNoHit'; p.className = 'setEmpty'; p.hidden = true; p.textContent = t('Aucun réglage ne correspond.'); dlg.querySelector('.setPages').append(p); }
  $('#setClose').onclick = () => dlg.close();
  dlg.addEventListener('close', () => terms.get(active)?.term.focus());

  // Champs data-set="clé" liés aux réglages du serveur, enregistrés à chaque changement.
  function fill() {
    dlg.querySelectorAll('[data-set]').forEach(el => {
      const v = SETTINGS[el.dataset.set];
      if (el.type === 'checkbox') el.checked = !!v; else if (el.type === 'radio') el.checked = el.value === v; else el.value = v ?? '';
    });
    $('#editorCmdRow').hidden = SETTINGS.editor !== 'custom';
    $('#memServerChk').checked = SETTINGS.memoryServer === true;
  }
  // mémoire lisible par le serveur (chantier « mémoire IA centralisée », S-03) : accord de cette machine, confirmé
  // en nommant le serveur ; l'option du compte (Mon compte) est le second accord
  let syncServerHost = '';
  const memRefresh = () => api('GET', '/api/sync').then(renderMemServer).catch(() => { });
  $('#memServerChk').addEventListener('change', async e => {
    const el = e.currentTarget, on = el.checked;
    // serveur lu avant la boîte : elle le nomme (pas « ton serveur de synchro » faute d'avoir encore lu /api/sync)
    if (on && !syncServerHost) await memRefresh();
    const ask = on ? t('Activer la mémoire commune ? Tes autres IA pourront y chercher si tu les connectes. L’administrateur de {host} pourra lire la mémoire de ce compte (secrets masqués, sessions verrouillées exclues). Tes autres machines demanderont ton accord avant d’envoyer la leur.')
      : t('Désactiver la mémoire commune pour ton compte ? Les fiches et leur index sont effacés de {host}, et les accès de tes autres IA sont coupés. Tes machines gardent leur mémoire.');
    if (!confirm(ask.replace('{host}', syncServerHost || t('ton serveur de synchro')))) { el.checked = !on; return; }
    el.disabled = true;
    try {
      // hôte nommé par la boîte envoyé avec la confirmation : le consentement ne vaut que pour lui (revue sécurité S-04)
      if (on) await saveSettings({ memoryServer: true, memoryServerHost: syncServerHost });
      await api('POST', '/api/sync/memory-account', { on });
    } catch (err) { toast(t(err.message), true); }
    el.disabled = false;
    void memRefresh();
  });
  function renderMemServer(st) {
    const el = $('#memServerState'), ms = st?.memoryServer;
    // la case dit l'état du compte : coupée dans Mon compte, elle se décoche ; réactivée là-bas, elle revient
    $('#memServerChk').checked = SETTINGS.memoryServer === true && ms?.state !== 'off';
    window.renderMemPanel?.(!!st?.enabled && SETTINGS.memoryServer === true && ['on', 'full', 'waiting', 'vault'].includes(ms?.state));
    try { syncServerHost = st?.server ? new URL(st.server).host : ''; } catch { syncServerHost = ''; }
    if (!el) return;
    // serveur de synchro changé depuis la confirmation (revue sécurité S-04) : case décochée, rien ne part vers le nouvel
    // hôte tant qu'elle n'est pas recochée (la boîte le nomme)
    if (st?.enabled && ms?.state === 'à confirmer' && SETTINGS.memoryServer === true) {
      $('#memServerChk').checked = false;
      el.textContent = t('Le serveur de synchro a changé ({host}) : la mémoire n’y part pas tant que tu ne recoches pas la case.').replace('{host}', ms.host || syncServerHost || t('ton serveur de synchro'));
      return;
    }
    // option activée dans Mon compte (S-05) : jamais appliquée toute seule, confirmée ici avec la case (même boîte)
    if (st?.enabled && ms?.state === 'à confirmer' && ms.why === 'compte') { el.textContent = t('Option activée dans Mon compte : l’administrateur de {host} pourra lire la mémoire de ce compte. Rien ne part d’ici tant que tu ne coches pas la case.').replace('{host}', ms.host || syncServerHost || t('ton serveur de synchro')); return; }
    // « oui » reçu d'une autre machine : jamais appliqué tout seul, confirmé ici avec la case (même boîte, serveur nommé)
    if (st?.enabled && ms?.state === 'à confirmer' && SETTINGS.memoryServer !== true) { el.textContent = t('Une autre machine a activé l’envoi de la mémoire lisible par {host} : rien ne part d’ici tant que tu ne coches pas la case.').replace('{host}', ms.host || syncServerHost || t('ton serveur de synchro')); return; }
    // décochée ici (ou coupée par une autre machine) : ce qui est déjà parti reste sur le serveur, à dire clairement
    if (st?.enabled && ms && SETTINGS.memoryServer !== true && SETTINGS.memoryServerChosenAt > 0) { el.textContent = t('Les fiches déjà envoyées restent sur le serveur tant que l’option n’est pas coupée dans Mon compte.'); return; }
    if (!st?.enabled || !ms || SETTINGS.memoryServer !== true) { el.textContent = ''; return; }
    const line = { 'local-off': t('Partage de la mémoire des sessions coupé : rien n’est envoyé.'), absent: t('Ce serveur de synchro n’a pas de mémoire centrale.'),
      unavailable: t('Service mémoire du serveur indisponible : nouvel essai au prochain tour.'), off: t('Coupée pour ton compte : rien n’est envoyé.'),
      full: t('Mémoire du serveur pleine pour ce compte : les nouvelles fiches restent sur tes machines.'),
      vault: t('En attente du coffre (lecture des secrets à masquer).'), waiting: t('En attente : trop d’envois, reprise dans une minute.'),
      on: `${t('Active')} : ${ms.sent} ${t('fiches sur le serveur')}` }[ms.state] || '';
    el.textContent = line + (ms.big ? ` · ${ms.big} ${t('fiches trop grosses (2 Mo au plus), non envoyées')}` : '');
  }
  dlg.querySelectorAll('[data-set]').forEach(el => {
    el.addEventListener('change', () => {
      const k = el.dataset.set;
      const num = el.type === 'number' || typeof SETTINGS[k] === 'number';
      const v = el.type === 'checkbox' ? el.checked : num ? Math.round(Number(el.value)) : el.value;
      // champ numérique vidé ou hors bornes : rien d'envoyé (pas de 0 implicite), valeur précédente remise
      if (num && (el.value.trim() === '' || !Number.isFinite(v) || (el.min !== '' && v < +el.min) || (el.max !== '' && v > +el.max))) { el.value = SETTINGS[k] ?? ''; return; }
      saveSettings({ [k]: v }).catch(() => { });
      if (k === 'memoryEngine') api('GET', '/api/sync').then(renderEngine).catch(() => { });
      if (k === 'memoryAI' || k === 'memorySemantic') renderAiState().catch(() => { });
      if (k === 'sonar') { if (v) api('POST', '/api/sonar/install').then(renderSonar).catch(() => { }); else renderSonar().catch(() => { }); }
      if (k === 'remoteControl') setTimeout(() => window.csmFeatures.renderRemote?.(), 1500);
      // réglages lus par Claude Code au démarrage : proposer de relancer les sessions ouvertes
      if (['replyLanguage', 'memoryEngine', 'memoryAI', 'autoCompactWindow', 'statusLine', 'commitSignature', 'classicTerminal', 'rtk'].includes(k)) setTimeout(offerApply, 400);
      if (k === 'rtk') setTimeout(renderRtk, v ? 4000 : 300);
      if (k === 'editor') $('#editorCmdRow').hidden = v !== 'custom';
      if (k === 'fontSize') { LS.set('csm.font', v); for (const tt of terms.values()) tt.term.options.fontSize = v; fitAll(); }
      if (k === 'notifications' && v && 'Notification' in window) Notification.requestPermission().catch(() => { });
      if (k === 'lang') setTimeout(() => location.reload(), 300);
      if (k.startsWith('sync')) setTimeout(() => syncNow(), 300);
    });
  });
  // RTK (lib/rtk.js) : état du programme installé par l'app
  async function renderRtk() {
    const el = $('#rtkState'); if (!el) return;
    let r; try { r = await api('GET', '/api/rtk'); } catch { el.textContent = ''; return; }
    el.className = 'hint' + (r.error ? ' err' : '');
    el.textContent = !r.on ? '' : r.error ? `${t('RTK : erreur')} : ${r.error}` : r.busy || (!r.installed && !r.at) ? t('RTK : installation en cours…')
      : r.installed ? `${t('RTK actif')} · ${r.version}${r.userHook ? ` · ${t('ton hook RTK est déjà dans ~/.claude/settings.json : celui de l’app n’est pas ajouté')}` : ''}` : '';
  }
  window.csmFeatures.renderRtk = renderRtk;
  dlg.addEventListener('focusin', () => { if (!renderRtk.at || Date.now() - renderRtk.at > 5000) { renderRtk.at = Date.now(); renderRtk().catch(() => { }); } });
  // Plugins Claude Code reçus d'une autre machine : à installer (ou désinstaller) après validation
  async function renderPlugins() {
    let v; try { v = await api('GET', '/api/sync/plugins'); } catch { return; }
    $('#plugPending').hidden = !v.pending.length;
    // plugins disparus d'un coup ici (lecture ratée, réinstallation) : leur désinstallation n'est pas propagée
    const w = $('#plugWarning'); if (w) { w.hidden = !v.warning; w.textContent = v.warning ? t('{n} plugins ont disparu d’un coup sur cette machine : leur désinstallation n’est pas envoyée aux autres machines.').replace('{n}', v.warning) : ''; }
    const ul = $('#plugList'); ul.replaceChildren();
    for (const p of v.pending) {
      const li = document.createElement('li');
      const txt = document.createElement('div');
      const b = document.createElement('b'); b.textContent = `${p.action === 'uninstall' ? t('Désinstaller') : t('Installer')} ${p.plugin}`;
      const sm = document.createElement('small'); sm.textContent = ` ${p.repo} · ${t('depuis')} ${p.from || '?'}${p.error ? ` · ${t('Échec')} : ${p.error}` : ''}`;
      txt.append(b, sm);
      const ok = document.createElement('button'); ok.type = 'button'; ok.className = 'primary'; ok.textContent = p.action === 'uninstall' ? t('Désinstaller') : t('Installer');
      const no = document.createElement('button'); no.type = 'button'; no.textContent = t('Ignorer');
      const go = apply => async () => {
        ok.disabled = no.disabled = true; ok.textContent = apply ? t('En cours…') : ok.textContent;
        try { await api('POST', '/api/sync/plugins/decide', { uid: p.uid, apply }); toast(apply ? t('Fait : redémarre les sessions pour charger le plugin') : t('Ignoré')); }
        catch (e) { toast(e.message, true); }
        renderPlugins().catch(() => { });
      };
      ok.onclick = go(true); no.onclick = go(false);
      li.append(txt, ok, no); ul.append(li);
    }
  }
  window.addEventListener('csm:sync', () => renderPlugins());
  document.querySelector('.setNav [data-st=sync]')?.addEventListener('click', renderPlugins);
  // pas encore de code : curseur dans le champ « J'ai déjà un code », prêt à coller
  document.querySelector('.setNav [data-st=sync]')?.addEventListener('click', () => setTimeout(() => { if (!$('#syncSetup').hidden) $('#syncJoinCode').focus(); }, 60));
  $('#soundTest').onclick = () => playSound($('[data-set=sound]').value);
  // Notification de test : par l'app (natif) ou, dans un navigateur, par l'API Notification
  $('#notifTest').onclick = async () => {
    const out = $('#notifTestResult');
    if (window.csmNative?.notifyTest) {
      const r = await window.csmNative.notifyTest();
      out.textContent = !r ? '' : r.how === 'native'
        ? t('Envoyée. Rien ne s’affiche ? Vérifie les notifications de Kalyxo Sessions dans les réglages du système (et le mode Ne pas déranger / Concentration).')
        : r.how === 'applescript'
          ? t('Envoyée par macOS (via « Éditeur de script ») : l’app n’est pas signée par Apple, macOS refuse ses propres notifications. Autorise « Éditeur de script » dans Réglages Système › Notifications.')
          : t('Notifications non prises en charge par ce système.');
      return;
    }
    if (!('Notification' in window)) { out.textContent = t('Notifications non prises en charge par ce système.'); return; }
    if (Notification.permission !== 'granted') await Notification.requestPermission();
    if (Notification.permission === 'granted') { new Notification('Kalyxo Sessions', { body: t('Notification de test : si tu la vois, tout fonctionne.') }); out.textContent = t('Envoyée.'); }
    else out.textContent = t('Refusée par le navigateur : autorise les notifications pour ce site.');
  };

  F.openSettings = async (which = 'general') => {
    fill();
    dlg.querySelectorAll('.app-only').forEach(el => { el.hidden = !window.csmNative; });
    try {
      const eds = await api('GET', '/api/editors');
      const sel = $('#setEditor');
      sel.innerHTML = `<option value="auto">${t('Automatique')}</option>` + eds.map(e => `<option value="${e.id}">${esc(e.label)}</option>`).join('') + `<option value="custom">${t('Commande personnalisée…')}</option>`;
      sel.value = SETTINGS.editor || 'auto';
    } catch { }
    if (!dlg.open) dlg.showModal();
    clearSearch();
    shortLabels();
    page(which);
  };
  $('#btnSettings').onclick = () => F.openSettings();
  $('#openPrompts').onclick = () => { dlg.close(); F.openPrompts(active); };

  // ---------------------------------------------------------------- modèles
  async function renderTemplates() {
    const list = await loadTemplates();
    const ul = $('#tplList');
    if (!list.length) {
      ul.innerHTML = `<li class="empty"><div><b>${t('Aucun modèle pour l’instant.')}</b><small>${t('Un modèle relance en un clic une session type : même dossier, groupe, modèle Claude, mode, worktree et premier prompt.')}</small></div>
        <span class="acts">${active ? `<button data-a="from" class="primary">${t('Créer depuis la session active')}</button>` : ''}<button data-a="new">${t('Nouvelle session…')}</button></span></li>`;
      ul.querySelector('[data-a=from]')?.addEventListener('click', async () => { await saveSessionAsTemplate(active); renderTemplates().catch(() => { }); });
      ul.querySelector('[data-a=new]').onclick = () => { dlg.close(); openNew(); };
      return;
    }
    ul.innerHTML = list.map((x, i) => `<li data-i="${i}"><div><b>${esc(x.name)}</b><small>${esc(x.cwd)}${x.worktree ? ' · ⎇ worktree' : ''}${x.model ? ' · ' + esc(x.model) : ''}${x.group ? ' · ' + esc(x.group) : ''}</small></div>
      <span class="acts"><button data-a="run">${t('Lancer')}</button><button data-a="ren">${t('Renommer')}</button><button data-a="del" class="danger">${t('Supprimer')}</button></span></li>`).join('');
    ul.querySelectorAll('li[data-i]').forEach(li => {
      const x = list[+li.dataset.i];
      li.querySelector('[data-a=run]').onclick = () => { dlg.close(); openNew(x); };
      li.querySelector('[data-a=ren]').onclick = async () => { const n = await askName(t('Renommer le modèle'), x.name, ' '); if (n) { x.name = n; await api('PUT', '/api/templates', list); renderTemplates().catch(() => { }); } };
      li.querySelector('[data-a=del]').onclick = async () => { if (!confirm(`${t('Supprimer le modèle')} « ${x.name} » ?`)) return; list.splice(+li.dataset.i, 1); await api('PUT', '/api/templates', list); renderTemplates().catch(() => { }); };
    });
  }

  // ---------------------------------------------------------------- synchronisation (#27)
  // Pas de code : « Créer un code » (le serveur le génère et l'enregistre) ou « J'ai déjà un code ».
  // Avec un code : affiché en clair, copiable, pour le saisir sur les autres machines.
  const count = (n, label) => n ? ` · ${t(label)} : ${n}` : '';
  const memInfo = st => (!st.memory ? ''
    : st.memAvailable === false ? ` · ${t('claude-mem introuvable sur cette machine')}`
    : count(st.memReceived, 'mémoire reçue') + count(st.memSent, 'mémoire envoyée'))
    + count(st.nmReceived, 'résumés reçus') + count(st.nmSent, 'résumés envoyés')
    + count(st.cfReceived, 'fichiers de Claude reçus') + count(st.cfSent, 'fichiers de Claude envoyés');
  const ENGINE_HINT = "Seulement pour les sessions lancées par l'app. Avec la synchro, la mémoire est partagée chiffrée entre tes machines.";
  // état des analyses de la mémoire IA (lib/memai) et proposition de couper claude-mem s'il est encore activé
  async function renderAiState() {
    let st; try { st = await api('GET', '/api/memory/ai/status'); } catch { return; }
    const el = $('#memAiState');
    // recherche par le sens (lib/memai/semantic.js) : état de l'index
    const sm = st.semantic || {}, semEl = $('#memSemState');
    // mémoire centrale active sans index ici (S-04) : la recherche par le sens se fait sur le serveur
    if (semEl && st.enabled && sm.paused) semEl.textContent = t('En pause : le serveur de synchro cherche par le sens pour cette machine (aucun index ni modèle ici).');
    else if (semEl) semEl.textContent = !st.enabled || !sm.on ? '' : ({ downloading: t('Téléchargement du modèle (512 Mo, une seule fois)…'), converting: t('Préparation du modèle…'), indexing: t('Indexation des fiches…'),
      ready: `${t('Prête')} : ${sm.docs} ${t('fiches et observations indexées')}`, error: `⚠ ${sm.error || ''}`, off: t('En attente du premier passage (une minute après le démarrage)') }[sm.state] || '');
    $('#memClaudeMem').hidden = !st.enabled || !st.claudeMemOn;
    if (!st.enabled) { el.textContent = t('Mémoire IA coupée : la mémoire intégrée garde un simple relevé des sessions.'); return; }
    el.innerHTML = st.suspended
      ? `⚠ ${t('Analyses suspendues après plusieurs échecs')} : ${esc(st.lastError || '')} <button type="button" id="memAiResume">${t('Reprendre')}</button>`
      : `${t('Analyses faites depuis le démarrage')} : ${st.done}${st.pending ? ` · ${t('en attente')} : ${st.pending}` : ''}${st.running ? ` · ${t('analyse en cours')}${st.runningTitle ? ` : « ${esc(st.runningTitle)} »` : '…'}` : ''}${st.lastError ? ` · ${t('dernier échec')} : ${esc(st.lastError)}` : ''}`;
    $('#memAiResume')?.addEventListener('click', async () => { await api('POST', '/api/memory/ai/resume'); renderAiState().catch(() => { }); });
    // anciennes sessions (mémoire intégrée d'avant) : analyse progressive par Haiku, sur demande
    const why = st.backlogWait === 'quota' ? ` (${t('en pause : quota 5 h au-dessus de 70 %')})` : st.backlogWait === 'busy' ? ` (${t('après l’analyse en cours')})` : '';
    if (st.backlog) el.insertAdjacentHTML('beforeend', `<br>${t('Anciennes sessions à analyser')} : ${st.backlog}${why} <button type="button" id="memAiBackStop">${t('Arrêter')}</button>`);
    // suivi en direct tant que la page est affichée
    clearTimeout(renderAiState.timer);
    if (st.running || st.pending || st.backlog || ['downloading', 'converting', 'indexing'].includes(st.semantic?.state)) renderAiState.timer = setTimeout(() => { if (el.offsetParent) renderAiState().catch(() => { }); }, 5000);
    else if (st.backlogAvailable) el.insertAdjacentHTML('beforeend', `<br><button type="button" id="memAiBack">${t('Analyser les anciennes sessions')} (${st.backlogAvailable})</button>`);
    $('#memAiBack')?.addEventListener('click', async () => {
      if (!confirm(`${t('Faire analyser par Haiku')} ${st.backlogAvailable} ${t('anciennes sessions ? Une à la fois, la suivante 15 s après la fin de la précédente, en pause dès que le quota 5 h dépasse 70 %. Chaque analyse prend une petite part du quota.')}`)) return;
      await api('POST', '/api/memory/ai/backfill'); renderAiState().catch(() => { });
    });
    $('#memAiBackStop')?.addEventListener('click', async () => { await api('DELETE', '/api/memory/ai/backfill'); renderAiState().catch(() => { }); });
  }
  // Analyse Sonar (lib/sonar.js) : état de l'installation du moteur (une fois, au premier usage)
  async function renderSonar(st) {
    const el = $('#sonarState'); if (!el) return;
    if (!st || !('installed' in st)) { try { st = await api('GET', '/api/sonar'); } catch { return; } }
    if (!st.supported) { el.textContent = t('Pas disponible sur ce système.'); return; }
    const csharp = st.dotnet ? '' : ` ${t('C# : SDK .NET introuvable (dotnet), les fichiers C# ne sont pas analysés.')}`;
    el.innerHTML = st.installing ? `${t('Installation du moteur')}… ${st.progress} %`
      : st.error ? `⚠ ${esc(st.error)} <button type="button" id="sonarRetry">${t('Réessayer')}</button>`
      : st.installed ? `${t('Moteur installé')} (SonarQube for IDE ${esc(st.version)}, ${t('règles C#')} ${esc(st.csharp)}). ${t('Langages : C#, JavaScript, TypeScript, Python, Java, Go, PHP, HTML, XML. Kotlin n’est pas couvert.')}${csharp}`
      : `${t('Le moteur s’installe à la première activation (environ 250 Mo, une seule fois).')}`;
    $('#sonarRetry')?.addEventListener('click', () => api('POST', '/api/sonar/install').then(renderSonar));
  }
  window.csmFeatures.renderSonar = renderSonar;
  function renderEngine(st) {
    const el = $('#memEngineInfo');
    if (!el || !st) return;
    renderMemServer(st);
    renderAiState().catch(() => { });
    renderSonar().catch(() => { });
    $('#memSuggest').hidden = st.memSuggest !== 'claude-mem' || SETTINGS.memoryEngine === 'claude-mem';
    if (SETTINGS.memoryEngine === 'off') { el.textContent = t('Mémoire désactivée : choisis-en une pour l’activer.'); return; }
    const mi = st.memInstall || '';
    el.textContent = t(ENGINE_HINT) + (st.memEngine !== 'claude-mem' ? ''
      : mi === 'installing' ? ' · ' + t('installation de claude-mem…')
      : mi.startsWith('error') ? ' · ' + t('installation de claude-mem impossible') + mi.slice(5)
      : st.memInstalled ? ' · ' + t('claude-mem installé') : '');
  }
  // ce qui ne se synchronise pas, et pourquoi : dit au lieu d'être sauté en silence
  let goneSaid = false;
  function renderSyncNotes(st) {
    const list = l => l.map(x => `« ${x} »`).join(', ');
    const clock = st.clock > 0 ? 'L’horloge de cet ordinateur avance de {n} min : remets-la à l’heure.' : 'L’horloge de cet ordinateur retarde de {n} min : remets-la à l’heure.';
    const notes = [
      st.shareBig?.length ? `${t('Trop gros pour le dossier partagé (30 Mo au plus par fichier), gardé seulement ici :')} ${list(st.shareBig)}.` : '',
      st.shareStuck?.length ? `${t('Reçu, mais impossible à écrire pour l’instant (fichier ouvert dans un autre programme ?) :')} ${list(st.shareStuck)}. ${t('Nouvel essai automatique.')}` : '',
      st.tooBig ? `${st.tooBig} ${t('élément(s) trop longs pour la synchro (extension très longue ?), gardés seulement ici.')}` : '',
      st.clock ? t(clock).replace('{n}', Math.abs(st.clock)) : '',
    ].filter(Boolean);
    $('#syncNotes').hidden = !notes.length; $('#syncNotes').textContent = notes.join(' ');
    const box = $('#shareGone'); box.hidden = !st.shareGone;
    if (st.shareGone && !goneSaid) toast(t('Des fichiers du dossier partagé ont disparu : décide quoi en faire dans Réglages › Synchronisation.'), true);
    goneSaid = !!st.shareGone;
    box.querySelector('p').textContent = st.shareGone ? t('{n} fichiers du dossier partagé ont disparu d’un coup de cet ordinateur. Rien n’est encore supprimé sur les autres.').replace('{n}', st.shareGone) : '';
  }
  $('#shareGone').querySelectorAll('button').forEach(b => { b.onclick = async () => {
    const ok = b.dataset.ok === '1';
    if (ok && !confirm(t('Supprimer ces fichiers sur toutes tes machines ?'))) return;
    try { await api('POST', '/api/share/gone', { ok }); $('#shareGone').hidden = true; toast(t(ok ? 'Suppression envoyée' : 'Les fichiers reviennent')); } catch (e) { toast(e.message, true); }
  }; });
  function renderSync(st) {
    if (!st) return;
    renderEngine(st);
    renderAccess(st);
    if (dlg.open) loadSignup(st.server).catch(() => { signupFor = null; }); // nouvel essai au prochain état
    $('#machinesBox').hidden = !st.enabled;
    if (st.enabled && !dlg.querySelector('section[data-st=sync]').hidden) { renderMachines().catch(() => { }); renderDrive().catch(() => { }); }
    if (!st.enabled) { $('#driveBox').hidden = true; driveAt = 0; }
    renderSyncNotes(st);
    $('#cfWarning').hidden = !st.cfWarning;
    $('#cfWarning').textContent = st.cfWarning ? t('{n} fichiers de Claude ont disparu d’un coup : leur suppression n’est pas envoyée aux autres machines. Vérifie ~/.claude.').replace('{n}', st.cfWarning) : '';
    $('#cfPendingCount').textContent = st.cfPending ? `(${st.cfPending} ${t('à valider')})` : '';
    if (st.cfPending && !$('#cfReview').open) $('#cfReview').open = true;
    if ($('#cfReview').open) renderClaudeSync().catch(() => { });
    F.syncMachine = st.machine;
    $('#syncMachine').placeholder = st.machine;
    $('#syncServer').placeholder = st.server;
    // code refusé (changé sur une autre machine) : le champ de saisie revient, sans devoir d'abord tout désactiver
    const refused = st.enabled && /code de synchro refusé|a été remplacé/.test(st.lastError || '');
    $('#syncSetup').hidden = st.enabled && !refused; $('#syncRefused').hidden = !refused;
    $('#syncOn').hidden = !st.enabled;
    // les états diffusés n'ont jamais le code (codeTag dit seulement qu'il a changé) : relu par cette fenêtre, une fois
    const shown = $('#syncCodeShow');
    if (st.code !== undefined || !st.enabled) { shown.textContent = st.code || ''; shown.dataset.tag = st.codeTag || ''; }
    else if (shown.dataset.tag !== st.codeTag) { shown.dataset.tag = st.codeTag; api('GET', '/api/sync').then(v => { if (v.codeTag === shown.dataset.tag) shown.textContent = v.code || ''; }).catch(() => { shown.dataset.tag = ''; }); }
    if (!st.enabled) setCodeShown(false);
    const got = (st.received || 0) + (st.memReceived || 0) + (st.nmReceived || 0) + (st.cfReceived || 0);
    $('#syncRecv').textContent = st.enabled && got ? `${got} ${t('éléments reçus')}` : '';
    const when = st.lastOk ? new Date(st.lastOk).toLocaleTimeString() : '';
    $('#syncStatus').textContent = st.invalid ? t('Code de synchro invalide : vérifie qu’il a bien 20 caractères (XXXX-XXXX-XXXX-XXXX-XXXX).')
      : !st.enabled ? t('Synchronisation désactivée.')
      : st.lastError ? `✗ ${st.lastError}`
      : st.lastOk ? `✓ ${t('Synchronisé')} · ${when}${st.catchingUp ? ` · ${t('rattrapage en cours…')}` : ''}${st.pending ? ` · ${st.pending} ${t('en attente')}` : ''}${memInfo(st)}`
      : t('Synchronisation…');
    $('#syncStatus').classList.toggle('bad', !!(st.invalid || st.lastError));
  }
  // serveur privé (3.129) : code d'invitation à saisir avant « Créer un code », identifiant de cette machine
  let signupFor = null;
  async function loadSignup(srv) {
    if (signupFor === srv) return;
    signupFor = srv;
    let s; try { s = await api('GET', '/api/sync/signup'); } catch { signupFor = null; return; }
    if (s.known === false) signupFor = null; // serveur injoignable : redemandé au prochain état
    const priv = s.mode !== 'open';
    for (const el of [$('#syncInvite'), dlg.querySelector('label[for=syncInvite]')]) el.hidden = s.mode !== 'invite';
    $('#syncNew').disabled = s.mode === 'closed';
    $('#syncPrivate').hidden = !priv;
    $('#syncPrivate').textContent = priv ? t(s.mode === 'invite' ? 'Ce serveur est privé : demande un code à son propriétaire' : 'Ce serveur n’accepte pas de nouveau compte') + (s.contact ? ` : ${s.contact}` : '') + '.' : '';
    // synchro hébergée par Kalyxo : le code vient avec l'abonnement
    if (priv && s.mode === 'invite' && /^https:\/\/sync\.kalyxo\.cc\/?$/.test(srv)) {
      const a = document.createElement('a'); a.href = 'https://kalyxo.cc/sessions/tarifs.html'; a.target = '_blank'; a.rel = 'noopener'; a.textContent = t('Voir les offres');
      $('#syncPrivate').replaceChildren(t('Le code d’accès arrive dès l’abonnement, par e-mail et à l’écran.'), ' ', a, s.contact ? ` · ${s.contact}` : '');
    }
    $('#syncHardware').hidden = !s.machineId;
    $('#syncMachineId').textContent = s.machineId;
  }
  $('#syncMachineCopy').onclick = () => clip.copy($('#syncMachineId').textContent).then(() => toast(t('Identifiant copié')));
  // compte à durée : rappel 14 jours avant la fin, 3 jours avant, le jour même, puis en lecture seule ; une fois chacun
  function renderAccess(st) {
    const a = st.access, left = a ? Math.ceil((a.until - Date.now()) / 864e5) : Infinity, date = x => new Date(x).toLocaleDateString();
    const next = a?.plan ? 'Ton abonnement ne se renouvelle plus. Pour continuer : kalyxo.cc/sessions/tarifs.html' : 'Pour continuer, demande une prolongation au propriétaire du serveur.';
    const text = !a || left > 14 ? '' : a.readonly || left <= 0 ? `${t('Accès au serveur terminé : lecture seule jusqu’au')} ${date(a.closes)}. ${t('Tes données restent sur tes machines. Pour continuer, demande une prolongation au propriétaire du serveur.')}`
      : `${t('Ton accès au serveur se termine le')} ${date(a.until)}. ${t(next)}`;
    $('#syncAccess').hidden = !text; $('#syncAccess').textContent = text;
    if (!text) return;
    const step = `${a.until}:${left <= 0 ? 'fin' : left <= 1 ? 'jour' : left <= 3 ? '3' : '14'}`;
    try { if (localStorage.getItem('csm-acces') === step) return; localStorage.setItem('csm-acces', step); } catch { return; }
    toast(text, true);
    window.csmNative?.notify?.(t('Accès au serveur de synchro'), text, '');
  }
  async function loadSync() { try { renderSync(await api('GET', '/api/sync')); } catch (e) { $('#syncStatus').textContent = e.message; } }
  async function syncNow() {
    $('#syncStatus').textContent = t('Synchronisation…');
    try { renderSync(await api('POST', '/api/sync/now')); } catch (e) { $('#syncStatus').textContent = e.message; }
  }
  async function useCode(code) { await saveSettings({ syncCode: code }); await syncNow(); }
  $('#syncNow').onclick = syncNow;
  // code masqué par défaut (le texte reste dans l'élément, c'est le CSS qui le cache)
  function setCodeShown(on) {
    $('#syncCodeShow').classList.toggle('masked', !on);
    const b = $('#syncReveal'); b.textContent = t(on ? 'Masquer' : 'Afficher'); b.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  $('#syncReveal').onclick = () => setCodeShown($('#syncCodeShow').classList.contains('masked'));
  $('#machAdd').onclick = () => { setCodeShown(true); $('#syncOn').scrollIntoView({ block: 'center' }); $('#syncReveal').focus(); };
  $('#syncCopy').onclick = () => clip.copy($('#syncCodeShow').textContent).then(() => toast(t('Code copié : saisis-le dans Réglages › Synchronisation sur ton autre machine. Ne le partage avec personne d’autre.')));
  $('#syncOff').onclick = async () => {
    if (!confirm(t('Désactiver la synchronisation sur cette machine ? Les sessions restent ici. Garde ton code si tu veux la réactiver.'))) return;
    await useCode('');
  };
  $('#syncNew').onclick = async () => {
    const b = $('#syncNew'), inv = $('#syncInvite');
    if (!inv.hidden && !inv.value.trim()) return inv.focus();
    b.disabled = true;
    $('#syncStatus').textContent = t('Création du code…');
    try { const r = await api('POST', '/api/sync/code', { invite: inv.hidden ? '' : inv.value.trim() }); inv.value = ''; await useCode(r.code); }
    catch (e) { $('#syncStatus').textContent = `✗ ${e.message}`; $('#syncStatus').classList.add('bad'); }
    finally { b.disabled = false; }
  };
  $('#syncJoin').onclick = async () => {
    const code = $('#syncJoinCode').value.trim();
    if (!code) return $('#syncJoinCode').focus();
    if (code.replace(/[^0-9a-z]/gi, '').length === 16) return toast(t('C’est un code d’accès (16 caractères) : colle-le au-dessus, dans « Code d’accès », puis « Créer un code ». Le code de synchro, lui, en a 20.'), true);
    await useCode(code);
    if (!$('#syncOn').hidden) $('#syncJoinCode').value = '';
  };
  $('#syncInvite').addEventListener('keydown', e => { if (e.key === 'Enter') $('#syncNew').click(); });
  $('#syncJoinCode').addEventListener('keydown', e => { if (e.key === 'Enter') $('#syncJoin').click(); });
  window.addEventListener('csm:sync', e => { if (dlg.open) renderSync(e.detail); else renderAccess(e.detail); memAsk(e.detail?.memoryServer); });
  // mémoire commune activée dans Mon compte : cette machine demande l'accord une fois, sans rien envoyer avant
  let memAsked = false;
  function memAsk(ms) {
    if (ms?.state !== 'à confirmer' || ms.why !== 'compte') { if (ms) memAsked = false; return; }
    if (memAsked || dlg.open) return;
    memAsked = true;
    const body = t('Mémoire commune activée dans Mon compte : pour l’activer aussi ici, coche la case dans Réglages › Mémoire.');
    if (window.csmNative?.notify) window.csmNative.notify('Kalyxo', body, ''); else toast(body);
  }
  window.addEventListener('csm:ready', () => api('GET', '/api/sync').then(st => { F.syncMachine = st.machine; render(); }).catch(() => { }));

  // ---------------------------------------------------------------- diagnostic et journaux
  let diagText = '';
  async function loadDiag() {
    const out = $('#diagOut'); out.textContent = t('Chargement…');
    try {
      const d = await api('GET', '/api/diag');
      const app = window.csmNative?.appVersion?.();
      diagText = [
        `Kalyxo Sessions ${app || d.app} (${t('serveur')} ${d.app}, ${d.runtime})`,
        `${t('Système')} : ${d.platform}`,
        `claude : ${d.claude.ok ? '✓ ' + d.claude.version : '✗ ' + t('introuvable ou en erreur')} — ${d.claude.path}`,
        `git : ${d.git.ok ? '✓ ' + d.git.version : '✗ ' + t('introuvable (worktrees et panneau Modifications indisponibles)')}`,
        `hooks : ${d.hooks.ok ? '✓' : '✗'} ${d.hooks.file}`,
        `${t('Données')} : ${d.data}`,
        `${t('Code')} : ${d.code}`,
        `${t('Sessions')} : ${d.sessions.alive}/${d.sessions.total} ${t('actives')} · ${t('mémoire')} ${d.memory} Mo · ${t('en service depuis')} ${Math.round(d.uptime / 60)} min`,
        '', `— ${t('dernières lignes du journal')} —`, d.logTail,
      ].join('\n');
      out.textContent = diagText;
      out.classList.toggle('bad', !d.claude.ok);
    } catch (e) { out.textContent = e.message; }
  }
  $('#diagRefresh').onclick = loadDiag;
  $('#diagCopy').onclick = () => clip.copy('```\n' + diagText + '\n```').then(() => toast(t('Rapport copié — à coller dans une issue GitHub')));

  let logText = '';
  async function loadLogs() {
    try { logText = (await api('GET', '/api/logs?lines=2000')).text; } catch (e) { logText = e.message; }
    renderLogs();
  }
  function renderLogs() {
    const q = $('#logFilter').value.toLowerCase();
    const lines = logText.split('\n').filter(l => !q || l.toLowerCase().includes(q));
    const out = $('#logOut');
    out.innerHTML = lines.map(l => `<span class="${/erreur|error|uncaught|échec|✗/i.test(l) ? 'lerr' : /\[maj\]/.test(l) ? 'lupd' : ''}">${esc(l)}</span>`).join('\n');
    out.scrollTop = out.scrollHeight;
  }
  $('#logFilter').oninput = renderLogs;
  $('#logRefresh').onclick = loadLogs;

  // ---------------------------------------------------------------- réglages de lancement changés
  async function offerApply() {
    let st; try { st = await api('GET', '/api/apply-settings'); } catch { return; }
    if (!st.count) return;
    const msg = t('{n} session(s) ouverte(s) utilisent encore l’ancien réglage (Claude Code ne le lit qu’au démarrage). Les relancer maintenant ? La conversation reprend là où elle en était ; une session en plein travail sera relancée dès qu’elle aura fini.').replace('{n}', st.count);
    if (!confirm(msg)) return;
    try { const r = await api('POST', '/api/apply-settings'); toastMsg(t('{a} relancée(s), {b} à la fin de leur tour').replace('{a}', r.now).replace('{b}', r.later)); } catch (e) { alert(e.message); }
  }
  const toastMsg = m => (typeof toast === 'function' ? toast(m) : null);

  // ---------------------------------------------------------------- demandes programmées (lib/schedule.js)
  const DAYS = ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'];
  const schF = $('#schForm');
  schF.querySelector('.schDays').insertAdjacentHTML('beforeend', [1, 2, 3, 4, 5, 6, 0].map(d => `<label class="check"><input type="checkbox" name="day" value="${d}"> <span>${t(DAYS[d])}</span></label>`).join(''));
  const schToggle = () => {
    const tpl = schF.target.value === 'template';
    schF.querySelector('[data-for=session]').hidden = tpl;
    schF.querySelector('[data-for=template]').hidden = !tpl;
    schF.querySelector('[data-for=once]').hidden = [...schF.querySelectorAll('[name=day]:checked')].length > 0;
  };
  schF.target.onchange = schToggle;
  schF.addEventListener('change', e => { if (e.target.name === 'day') schToggle(); });
  let schedules = [];
  async function renderSchedules() {
    schedules = await api('GET', '/api/schedules');
    const tpls = await loadTemplates();
    schF.session.innerHTML = [...sessions.values()].map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('');
    schF.template.innerHTML = tpls.map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
    const d = new Date(); // date locale (pas UTC)
    if (!schF.date.value) schF.date.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    schToggle();
    const what = x => x.target === 'template' ? `▶ ${esc(tpls.find(y => y.id === x.template)?.name || t('modèle supprimé'))}` : `→ ${esc(sessions.get(x.session)?.name || t('session supprimée'))}`;
    const when = x => `${x.time} · ${x.days.length ? x.days.map(d => t(DAYS[d])).join(' ') : x.date}`;
    $('#schList').innerHTML = schedules.length ? schedules.map((x, i) => `<li data-i="${i}"><div><b>${esc(x.name || x.text.slice(0, 60) || t('Sans nom'))}</b><small>${when(x)} · ${what(x)}${x.next ? ' · ' + t('prochaine') + ' ' + esc(new Date(x.next).toLocaleString()) : ''}${x.lastResult ? ' · ' + esc(t(x.lastResult)) : ''}</small></div>
      <span class="acts"><label class="check"><input type="checkbox" data-a="on" ${x.enabled ? 'checked' : ''}></label><button data-a="run">${t('Lancer')}</button><button data-a="del" class="danger">${t('Supprimer')}</button></span></li>`).join('')
      : `<li class="empty"><small>${t('Aucune demande programmée.')}</small></li>`;
    $('#schList').querySelectorAll('li[data-i]').forEach(li => {
      const i = +li.dataset.i;
      li.querySelector('[data-a=on]').onchange = e => saveSchedules(schedules.map((x, j) => j === i ? { ...x, enabled: e.target.checked } : x));
      li.querySelector('[data-a=run]').onclick = async () => { await api('POST', `/api/schedules/${schedules[i].id}/run`); renderSchedules().catch(() => { }); };
      li.querySelector('[data-a=del]').onclick = () => saveSchedules(schedules.filter((_, j) => j !== i));
    });
  }
  async function saveSchedules(list) { schedules = await api('PUT', '/api/schedules', list); renderSchedules().catch(() => { }); }
  schF.onsubmit = e => {
    e.preventDefault();
    const days = [...schF.querySelectorAll('[name=day]:checked')].map(c => +c.value);
    const x = { name: schF.name.value.trim(), target: schF.target.value, session: schF.session.value, template: schF.template.value, text: schF.text.value, time: schF.time.value, days, date: schF.date.value, enabled: true };
    if (x.target === 'session' && !x.text.trim()) return alert(t('Écris le prompt à envoyer.'));
    saveSchedules([...schedules, x]).catch(() => { });
    schF.name.value = ''; schF.text.value = '';
  };
  window.addEventListener('csm:schedules', () => { if (dlg.open && !dlg.querySelector('section[data-st=schedules]').hidden) renderSchedules().catch(() => { }); });

  // ---------------------------------------------------------------- copie dans le Google Drive de l'utilisateur
  let driveAt = 0;
  function askDriveStop(on) { // arrêt en deux temps : la question de la corbeille n'apparaît qu'au premier clic
    $('#driveTrashRow').hidden = $('#driveKeep').hidden = !on;
    $('#driveStop').textContent = t(on ? 'Confirmer l’arrêt' : 'Arrêter la copie');
    if (!on) $('#driveTrash').checked = false;
  }
  function driveText(d) {
    if (!d.on) return t('Pas de copie pour le moment.');
    if (d.state === 'broken') return '✗ ' + t('Google Drive déconnecté : la copie n’avance plus. Rebranche-le.');
    const since = d.since ? ` · ${t('depuis le')} ${new Date(d.since).toLocaleDateString()}` : '';
    return (d.state === 'late' ? `${t('Copie en cours')} · ${d.late} ${t('en attente')}` : '✓ ' + t('Copie à jour')) + since;
  }
  async function renderDrive(force) {
    if (!force && Date.now() - driveAt < 30000) return;
    driveAt = Date.now();
    let d; try { d = await api('GET', '/api/sync/drive'); } catch { return; } // hors ligne : dernier état gardé
    $('#driveBox').hidden = !d.available;
    if (!d.available) return;
    const broken = d.on && d.state === 'broken';
    $('#driveState').textContent = driveText(d);
    $('#driveState').classList.toggle('bad', broken);
    $('#driveOff').hidden = d.on && !broken;
    $('#driveOn').hidden = !d.on;
    $('#driveStart').textContent = t(broken ? 'Rebrancher Google Drive' : 'Copier aussi dans mon Google Drive');
    if (!d.on) askDriveStop(false);
  }
  $('#driveStart').onclick = () => api('GET', '/api/sync/account-link?drive=1').then(r => window.open(r.url, '_blank', 'noopener')).catch(e => toast(t(e.message), true));
  $('#driveKeep').onclick = () => askDriveStop(false);
  $('#driveStop').onclick = async () => {
    if ($('#driveTrashRow').hidden) return askDriveStop(true);
    const b = $('#driveStop'); b.disabled = true;
    try { await api('POST', '/api/sync/drive/stop', { trash: $('#driveTrash').checked }); toast(t('Copie Google Drive arrêtée')); askDriveStop(false); }
    catch (e) { toast(t(e.message), true); }
    b.disabled = false; renderDrive(true).catch(() => { });
  };
  // retour du navigateur après l'accord de Google : état relu
  window.addEventListener('focus', () => { if (dlg.open && !dlg.querySelector('section[data-st=sync]').hidden) renderDrive(true).catch(() => { }); });
  // copie déconnectée : dite au lancement, personne n'irait la chercher dans les réglages
  window.addEventListener('csm:ready', () => api('GET', '/api/sync/drive').then(d => { if (d.on && d.state === 'broken') toast(t('Copie Google Drive déconnectée : Réglages › Synchronisation'), true); }).catch(() => { }));

  // ---------------------------------------------------------------- machines de l'espace de synchro
  const OS = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' };
  // unités binaires, comme la limite du serveur (1 Go = 1024 Mo) : « 94 Mo sur 1 Go »
  const fmtMB = b => { const m = b / 1048576; return m >= 1024 ? (m / 1024).toLocaleString(undefined, { maximumFractionDigits: 1 }) + ' Go' : Math.max(0.1, m).toLocaleString(undefined, { maximumFractionDigits: m >= 100 ? 0 : 1 }) + ' Mo'; };
  const PART_LABEL = { conversations: 'Conversations', config: 'Configuration de Claude', claudemem: 'claude-mem', memory: 'Mémoire des sessions', vault: 'Coffre' };
  let machinesAt = 0;
  async function renderMachines(force) {
    if (!force && Date.now() - machinesAt < 5000) return;
    machinesAt = Date.now();
    let d; try { d = await api('GET', '/api/sync/machines'); } catch { return; }
    const u = d.usage;
    $('#usageBar').hidden = !u;
    if (u) {
      $('#usageBar span').style.width = Math.min(100, u.bytes / u.max * 100).toFixed(1) + '%';
      const detail = Object.entries(u.parts || {}).sort((a, b) => b[1].bytes - a[1].bytes).map(([k, p]) => `${t(PART_LABEL[k] || k)} ${fmtMB(p.bytes)} (${p.n})`).join(' · ');
      $('#usageBar small').textContent = `${t('Place sur le serveur de synchro')} : ${fmtMB(u.bytes)} ${t('sur')} ${fmtMB(u.max)} · ${u.sessions} ${t('sessions')}${detail ? '\n' + detail : ''}`;
    }
    const nm = d.machines.length;
    $('#syncMachCount').textContent = `${nm} ${t(nm > 1 ? 'machines' : 'machine')}`;
    const mine = { win32: 'ce PC', darwin: 'ce Mac' };
    $('#machineList').textContent = '';
    for (const m of d.machines) {
      const li = document.createElement('li'); li.dataset.id = m.id; if (m.me) li.classList.add('me');
      const box = document.createElement('div');
      const b = document.createElement('b'); b.textContent = m.name;
      if (m.me) { const tag = document.createElement('span'); tag.className = 'meTag'; tag.textContent = t(mine[m.platform] || 'cette machine'); b.append(' ', tag); }
      const sm = document.createElement('small');
      sm.textContent = `${OS[m.platform] || m.platform || '?'} · v${m.version || '?'} · ${t('mémoire')} ${m.engine === 'claude-mem' ? 'claude-mem' : m.engine === 'off' ? t('désactivée') : t('intégrée')}${m.seen ? ' · ' + t('vue') + ' ' + new Date(m.seen).toLocaleString() : ''}`;
      box.append(b, sm); li.append(box);
      if (!m.me) { const acts = document.createElement('span'); acts.className = 'acts'; const x = document.createElement('button'); x.dataset.a = 'del'; x.textContent = t('Retirer'); acts.append(x); li.append(acts); }
      $('#machineList').append(li);
    }
    $('#machineList').querySelectorAll('[data-a=del]').forEach(b => {
      b.onclick = async () => { await api('DELETE', `/api/sync/machines/${b.closest('li').dataset.id}`); renderMachines(true).catch(() => { }); };
    });
  }
  $('#syncRotate').onclick = async () => {
    if (!confirm(t('Changer de code ? Rien n’est perdu : tout part de cette machine vers un nouvel espace, puis l’ancien est effacé du serveur. Tes autres machines arrêtent de se synchroniser jusqu’à ce que tu y saisisses le nouveau code ; elles retrouvent alors tout comme avant. Annulable tant que l’ancien espace n’est pas effacé.'))) return;
    const b = $('#syncRotate'), c = $('#syncRotateCancel'); b.disabled = true; b.textContent = t('Changement en cours…'); c.hidden = false; c.disabled = false;
    try {
      const r = await api('POST', '/api/sync/rotate', {});
      SETTINGS.syncCode = r.code;
      alert(t('Nouveau code (à saisir sur tes autres machines, Réglages › Synchronisation › J’ai déjà un code) :') + '\n\n' + r.code
        + (r.kept ? '\n\n' + t(r.partial ? 'Tout n’a pas pu être synchronisé avant le changement : l’ancien espace est gardé, rien n’est perdu. Quand tout est bien arrivé, supprime-le dans la page Mon compte (Supprimer mon espace), avec l’ancien code :' : 'L’ancien espace n’a pas pu être effacé, car il ne reconnaît pas cette machine : ses données y restent, et une machine volée peut encore les lire. Supprime-le dans la page Mon compte (Supprimer mon espace), avec l’ancien code :') + '\n\n' + r.old + '\n' + r.account : ''));
      loadSync().catch(() => { });
    } catch (e) { (/annulé/.test(e.message) ? toast : alert)(e.message); }
    finally { b.disabled = false; b.textContent = t('Changer de code…'); c.hidden = true; renderMachines(true).catch(() => { }); }
  };
  $('#syncRotateCancel').onclick = async () => {
    const c = $('#syncRotateCancel'); c.disabled = true;
    try { await api('POST', '/api/sync/rotate/cancel', {}); toast(t('Annulation demandée : elle prend effet à la fin de l’étape en cours.')); } catch (e) { toast(e.message, true); c.disabled = false; }
  };

  // ---------------------------------------------------------------- mémoire (fiches, notes de Claude Code, claude-mem)
  let memTimer = null;
  ['#memQ', '#memProject', '#memMachine', '#memSrc'].forEach(sel => $(sel).addEventListener(sel === '#memQ' ? 'input' : 'change', () => { clearTimeout(memTimer); memTimer = setTimeout(renderMemory, 250); }));
  const when = x => x ? new Date(x).toLocaleString() : '';
  async function renderMemory() {
    const src = $('#memSrc').value, q = encodeURIComponent($('#memQ').value.trim());
    $('#memProject').hidden = src !== 'cards' && src !== 'ai';
    $('#memMachine').hidden = src !== 'cards';
    $('#memEdit').hidden = true;
    const ul = $('#memList');
    const keep = (sel, list, all) => { const v = $(sel).value; $(sel).innerHTML = `<option value="">${t(all)}</option>` + list.map(x => `<option value="${esc(x)}">${esc(x)}</option>`).join(''); $(sel).value = list.includes(v) ? v : ''; };
    try {
      if (src === 'ai') {
        const d = await api('GET', `/api/memory/ai/cards?q=${q}&project=${encodeURIComponent($('#memProject').value)}`);
        keep('#memProject', d.projects, 'Tous les dossiers');
        ul.innerHTML = d.items.length ? d.items.map(e => `<li data-id="${esc(e.id)}"><div><b>${esc(e.title)}</b><small>${esc(e.state.slice(0, 160))}</small><small>${esc(e.project || '?')} · ${esc(e.machine || '?')} · ${esc(when(e.updated))} · ${e.obs} ${t('observations')}</small></div></li>`).join('')
          : `<li class="empty"><small>${d.enabled ? t('Aucune session analysée pour l’instant : la fiche est écrite 3 minutes après une réponse de Claude (20 minutes au plus si la session travaille sans arrêt).') : t('Mémoire IA coupée (Réglages › Mémoire).')}</small></li>`;
        ul.querySelectorAll('li[data-id]').forEach(li => { li.onclick = () => editAi(li.dataset.id); });
      } else if (src === 'cards') {
        const d = await api('GET', `/api/memory/cards?q=${q}&project=${encodeURIComponent($('#memProject').value)}&machine=${encodeURIComponent($('#memMachine').value)}`);
        keep('#memProject', d.projects, 'Tous les dossiers'); keep('#memMachine', d.machines, 'Toutes les machines');
        ul.innerHTML = d.items.length ? d.items.map(e => `<li data-id="${esc(e.id)}"><div><b>${esc(e.title)}</b><small>${e.note ? '📌 ' + esc(e.note.slice(0, 80)) + ' · ' : ''}${esc(e.project || '?')} · ${esc(e.machine || '?')} · ${esc(when(e.updated))} · ${e.prompts} ${t('demandes')}</small></div></li>`).join('')
          : `<li class="empty"><small>${d.enabled ? t('Aucune fiche.') : t('La mémoire intégrée n’est pas la mémoire choisie (Réglages › Mémoire).')}</small></li>`;
        ul.querySelectorAll('li[data-id]').forEach(li => { li.onclick = () => editCard(li.dataset.id); });
      } else if (src === 'notes') {
        const d = await api('GET', `/api/memory/notes?q=${q}`);
        ul.innerHTML = d.length ? d.map((n, i) => `<li data-i="${i}"><div><b>${esc(n.p.split('/').slice(3).join('/'))}</b><small>${esc(n.project)} · ${esc(when(n.mtime))} · ${esc(n.text.slice(0, 100))}</small></div></li>`).join('')
          : `<li class="empty"><small>${t('Aucune note de Claude Code.')}</small></li>`;
        ul.querySelectorAll('li[data-i]').forEach(li => { li.onclick = () => editNote(d[+li.dataset.i]); });
      } else {
        const d = await api('GET', `/api/memory/claude-mem?q=${q}`);
        ul.innerHTML = d.items.length ? d.items.map(o => `<li><div><b>${esc(o.title || o.type || '')}</b><small>${esc(o.project || '')} · ${esc(when(o.at))} · ${esc(o.text)}</small></div></li>`).join('')
          : `<li class="empty"><small>${d.available ? t('Rien trouvé.') : t('claude-mem n’est pas utilisé par l’app sur cette machine.')}</small></li>`;
      }
    } catch (e) { ul.innerHTML = `<li class="empty"><small>${esc(e.message)}</small></li>`; }
  }
  async function editCard(id) {
    const e = await api('GET', `/api/memory/cards/${id}`), box = $('#memEdit');
    box.hidden = false;
    box.innerHTML = `<label>${t('Titre')} <input name="title" maxlength="120" value="${esc(e.title)}"></label>
      <label>${t('À retenir (donné à Claude en premier dans ce dossier)')} <textarea name="note" rows="3" maxlength="4000">${esc(e.note)}</textarea></label>
      <div class="acts"><button data-a="save" class="primary">${t('Enregistrer')}</button><button data-a="forget" class="danger">${t('Oublier cette fiche')}</button><button data-a="close">${t('Fermer')}</button></div>
      <small>${esc(e.project || '')} · ${esc(e.machine || '')}${e.branch ? ' · ' + esc(e.branch) : ''} · ${esc(when(e.updated))}</small>
      <b>${t('Demandes')}</b><ul data-k="p">${e.prompts.map((p, i) => `<li><span>${esc(p.text)}</span><button data-i="${i}" title="${t('Retirer')}">✕</button></li>`).join('')}</ul>
      <b>${t('Réponses de Claude')}</b><ul data-k="a">${e.answers.map((a, i) => `<li><span>${esc(a)}</span><button data-i="${i}" title="${t('Retirer')}">✕</button></li>`).join('')}</ul>
      ${e.files.length ? `<b>${t('Fichiers modifiés')}</b><small>${e.files.map(esc).join(', ')}</small>` : ''}`;
    box.querySelector('[data-a=save]').onclick = async () => { await api('PATCH', `/api/memory/cards/${id}`, { title: box.querySelector('[name=title]').value, note: box.querySelector('[name=note]').value }); renderMemory().catch(() => { }); };
    box.querySelector('[data-a=forget]').onclick = async () => { if (!confirm(t('Oublier cette fiche ? Elle ne sera plus donnée à Claude, ici ni sur tes autres machines.'))) return; await api('PATCH', `/api/memory/cards/${id}`, { forget: true }); renderMemory().catch(() => { }); };
    box.querySelector('[data-a=close]').onclick = () => { box.hidden = true; };
    box.querySelectorAll('ul[data-k] button').forEach(b => {
      b.onclick = async () => {
        const k = b.closest('ul').dataset.k, i = +b.dataset.i;
        await api('PATCH', `/api/memory/cards/${id}`, k === 'p' ? { dropPrompt: e.prompts[i].text } : { dropAnswer: e.answers[i] });
        editCard(id).catch(() => { });
      };
    });
    box.scrollIntoView({ block: 'nearest' });
  }
  const OBS_TYPE = { decision: 'décision', fix: 'correction', discovery: 'découverte', change: 'changement', todo: 'à faire', preference: 'préférence' };
  async function editAi(id) {
    const e = await api('GET', `/api/memory/ai/cards/${id}`), box = $('#memEdit');
    box.hidden = false;
    box.innerHTML = `<label>${t('Titre')} <input name="title" maxlength="120" value="${esc(e.title)}"></label>
      <div class="acts"><button data-a="save" class="primary">${t('Enregistrer')}</button><button data-a="again" title="${t('Analyse tout de suite la partie de la conversation pas encore analysée')}">${t('Analyser maintenant')}</button><button data-a="redo" title="${t('Reprend la conversation depuis le début et en fait une fiche par sujet')}">${t('Réanalyser par sujets')}</button><button data-a="forget" class="danger">${t('Oublier cette session')}</button><button data-a="close">${t('Fermer')}</button></div>
      <small>${esc(e.project || '')} · ${esc(e.machine || '')}${e.branch ? ' · ' + esc(e.branch) : ''} · ${esc(when(e.updated))}</small>
      <b>${t('Demande')}</b><small>${esc(e.request)}</small>
      <b>${t('Où on en est')}</b><small>${esc(e.state)}</small>
      <b>${t('Ensuite')}</b><small>${esc(e.next)}</small>
      <b>${t('Observations')}</b><ul data-k="o">${e.obs.map((o, i) => `<li><span><b>[${esc(t(OBS_TYPE[o.type] || o.type))}] ${esc(o.title)}</b> — ${esc(o.body)}</span><button data-i="${i}" title="${t('Retirer')}">✕</button></li>`).join('')}</ul>`;
    box.querySelector('[data-a=save]').onclick = async () => { await api('PATCH', `/api/memory/ai/cards/${id}`, { title: box.querySelector('[name=title]').value }); renderMemory().catch(() => { }); };
    box.querySelector('[data-a=redo]').onclick = async () => {
      if (!confirm(t('Réanalyser toute la conversation depuis le début, avec une fiche par sujet ? Cela reprend tout le texte (une part du quota proportionnelle à sa longueur) ; la fiche actuelle est remplacée.'))) return;
      try { await api('POST', `/api/memory/ai/reanalyze/${id}`); toast(t('Réanalyse lancée')); box.hidden = true; } catch (err) { alert(err.message); }
      renderAiState().catch(() => { }); setTimeout(renderMemory, 4000);
    };
    box.querySelector('[data-a=again]').onclick = async () => { try { await api('POST', `/api/memory/ai/analyze/${id}`); toast(t('Analyse demandée')); } catch (err) { alert(err.message); } renderAiState().catch(() => { }); };
    box.querySelector('[data-a=forget]').onclick = async () => { if (!confirm(t('Oublier cette session ? Elle ne sera plus donnée à Claude, ici ni sur tes autres machines.'))) return; await api('PATCH', `/api/memory/ai/cards/${id}`, { forget: true }); renderMemory().catch(() => { }); };
    box.querySelector('[data-a=close]').onclick = () => { box.hidden = true; };
    box.querySelectorAll('ul[data-k=o] button').forEach(b => { b.onclick = async () => { await api('PATCH', `/api/memory/ai/cards/${id}`, { dropObs: e.obs[+b.dataset.i].id }); editAi(id).catch(() => { }); }; });
    box.scrollIntoView({ block: 'nearest' });
  }
  function editNote(n) {
    const box = $('#memEdit');
    box.hidden = false;
    box.innerHTML = `<b>${esc(n.p)}</b><textarea name="text" rows="12">${esc(n.text)}</textarea>
      <div class="acts"><button data-a="save" class="primary">${t('Enregistrer')}</button><button data-a="del" class="danger">${t('Supprimer')}</button><button data-a="close">${t('Fermer')}</button></div>
      <small>${t('Une copie de la version actuelle est gardée 30 jours (claude-sync-backup). Le changement suit la synchro de ~/.claude.')}</small>`;
    box.querySelector('[data-a=save]').onclick = async () => { await api('PUT', '/api/memory/notes', { p: n.p, text: box.querySelector('[name=text]').value }); renderMemory().catch(() => { }); };
    box.querySelector('[data-a=del]').onclick = async () => { if (!confirm(t('Supprimer cette note ?'))) return; await api('PUT', '/api/memory/notes', { p: n.p, delete: true }); renderMemory().catch(() => { }); };
    box.querySelector('[data-a=close]').onclick = () => { box.hidden = true; };
  }

  // ---------------------------------------------------------------- configuration de Claude reçue
  // À valider (appliquer / refuser) et journal des changements reçus (restaurer la version remplacée).
  const ACTION = { created: 'créé', replaced: 'remplacé', deleted: 'supprimé', pending: 'en attente', rejected: 'refusé', restored: 'restauré', refused: 'refusé (chemin interdit)', linked: 'ignoré (lien)' };
  async function renderClaudeSync() {
    let d; try { d = await api('GET', '/api/claude-sync'); } catch { return; }
    const when = x => new Date(x).toLocaleString();
    $('#cfApplyAll').hidden = $('#cfRejectAll').hidden = !d.pending.length;
    $('#cfPendingList').innerHTML = d.pending.length ? d.pending.map(x => `<li data-uid="${esc(x.uid)}"><div><b>${esc(x.p)}</b><small>${x.del ? t('suppression') : `${Math.ceil(x.size / 1024)} Ko`} · ${esc(x.from || '?')} · ${esc(when(x.at))}</small></div>
      <span class="acts"><button data-a="ok" class="primary">${t('Appliquer')}</button><button data-a="no">${t('Refuser')}</button></span></li>`).join('')
      : `<li class="empty"><small>${t('Rien à valider.')}</small></li>`;
    $('#cfPendingList').querySelectorAll('li[data-uid]').forEach(li => li.querySelectorAll('button').forEach(b => {
      b.onclick = async () => { try { await api('POST', '/api/claude-sync/decide', { uids: [li.dataset.uid], apply: b.dataset.a === 'ok' }); } catch (e) { alert(t(e.message)); } renderClaudeSync().catch(() => { }); };
    }));
    $('#cfLogList').innerHTML = d.log.slice(0, 50).map(x => `<li data-id="${esc(x.id)}"><div><b>${esc(x.p)}</b><small>${t(ACTION[x.action] || x.action)}${x.from ? ' · ' + esc(x.from) : ''} · ${esc(when(x.at))}</small></div>
      ${x.backup ? `<span class="acts"><button data-a="restore">${t('Restaurer')}</button></span>` : ''}</li>`).join('') || `<li class="empty"><small>${t('Aucun changement reçu pour l’instant.')}</small></li>`;
    $('#cfLogList').querySelectorAll('button[data-a=restore]').forEach(b => {
      b.onclick = async () => {
        const li = b.closest('li');
        if (!confirm(t('Remettre la version d’avant ce changement ? (la version actuelle est copiée d’abord)'))) return;
        try { await api('POST', '/api/claude-sync/restore', { id: li.dataset.id }); } catch (e) { alert(e.message); }
        renderClaudeSync().catch(() => { });
      };
    });
  }
  $('#cfReview').addEventListener('toggle', () => { if ($('#cfReview').open) renderClaudeSync().catch(() => { }); });
  $('#cfApplyAll').onclick = async () => { try { await api('POST', '/api/claude-sync/decide', { apply: true }); } catch (e) { alert(t(e.message)); } renderClaudeSync().catch(() => { }); };
  $('#cfRejectAll').onclick = async () => { if (confirm(t('Refuser tous les fichiers reçus ? Les versions de cette machine restent.'))) { await api('POST', '/api/claude-sync/decide', { apply: false }); renderClaudeSync().catch(() => { }); } };
  $('#memSuggestBtn').onclick = () => { saveSettings({ memoryEngine: 'claude-mem' }).catch(() => { }); SETTINGS.memoryEngine = 'claude-mem'; fill(); };
  // réglages changés ailleurs (autre machine, autre fenêtre) pendant que la boîte est ouverte
  window.addEventListener('csm:settings', () => { if (dlg.open) { fill(); api('GET', '/api/sync').then(renderEngine).catch(() => { }); } });

  // ---------------------------------------------------------------- à propos / mises à jour
  let upd = null;
  const UPD_LABEL = {
    dev: 'Version de développement : mises à jour automatiques désactivées.', store: 'Version Microsoft Store : les mises à jour sont installées par le Store.', idle: '', checking: 'Recherche de mises à jour…',
    uptodate: 'Kalyxo Sessions est à jour.', disabled: 'Mises à jour automatiques désactivées dans les réglages.',
    downloading: 'Téléchargement de la version {v}… {p}', ready: 'Version {v} prête : elle s’installe en quittant l’app, ou toute seule dès que la fenêtre est en arrière-plan.',
    available: 'Version {v} disponible au téléchargement.', error: 'Échec de la vérification : {e}',
  };
  const updText = st => t(st.status === 'ready' && st.later === st.version ? 'Version {v} prête, reportée : installe-la quand tu veux avec « Redémarrer pour mettre à jour ».' : UPD_LABEL[st.status] || '').replace('{v}', st.version || '').replace('{p}', st.progress ? st.progress + ' %' : '').replace('{e}', st.error || '');
  function renderAbout() {
    $('#aboutVersion').textContent = window.csmNative?.appVersion?.() || document.querySelector('meta[name="csm-version"]').content;
    const manual = window.csmNative ? '' : t('Dans le navigateur : mettre à jour avec git pull puis kalyxo restart.');
    $('#updateStatus').textContent = upd ? updText(upd) : manual;
    $('#updateCheck').hidden = !window.csmNative?.update;
    // version téléchargée : redémarrer tout de suite (sessions relancées avec leur conversation)
    const rs = $('#updateRestart');
    rs.hidden = !window.csmNative?.update || !upd || !['ready', 'available'].includes(upd.status);
    if (!rs.hidden) rs.textContent = upd.status === 'ready' ? t('Redémarrer pour mettre à jour') : t('Télécharger');
  }
  function onUpdate(st) {
    upd = st;
    const bar = $('#updateBar');
    // « Plus tard » : bulle fermée pour cette version (reproposée par une version plus récente ou au prochain lancement)
    bar.hidden = !(st.status === 'ready' || st.status === 'available') || (!!st.version && st.later === st.version) || laterHere === st.version;
    $('#btnUpdateLater').hidden = !window.csmNative?.update;
    $('#updateMsg').textContent = updText(st);
    $('#btnUpdate').textContent = st.status === 'ready' ? t('Redémarrer pour mettre à jour') : t('Télécharger');
    if (dlg.open) renderAbout();
  }
  $('#btnUpdate').onclick = $('#updateRestart').onclick = () => window.csmNative?.update('install');
  let laterHere = null; // version « Disponible » (pas encore téléchargée) écartée dans cette fenêtre
  $('#btnUpdateLater').onclick = async () => {
    $('#updateBar').hidden = true;
    laterHere = upd?.version || null;
    const st = await window.csmNative?.update('later');
    if (st) onUpdate(st);
  };
  $('#updateCheck').onclick = async () => { $('#updateStatus').textContent = t('Recherche de mises à jour…'); onUpdate(await window.csmNative.update('check')); };
  if (window.csmNative?.onUpdate) { window.csmNative.onUpdate(onUpdate); window.csmNative.update('state').then(st => st && onUpdate(st)); }

  // ---------------------------------------------------------------- assistant de premier lancement
  // Machine neuve : Claude Code absent (commande d'installation à copier) ou pas connecté à un compte
  // (connexion depuis l'app) ; « Vérifier de nouveau » relit l'état sans redémarrer quoi que ce soit.
  async function checkInstall() {
    const box = $('#welcomeCheck');
    box.innerHTML = `<p class="hint">${t('Vérification de l’installation…')}</p>`;
    let r;
    try { r = await api('GET', '/api/diag'); } catch (e) { box.textContent = e.message; return; }
    const c = r.claude, rows = [], todo = !c.ok || c.auth?.loggedIn === false;
    if (c.ok) rows.push(`<div class="ok">✓ Claude Code ${esc(c.version)}</div>`);
    else rows.push(`<div class="bad">✗ ${t('Claude Code n’est pas installé sur cette machine.')}</div>`,
      `<div class="fix"><span>${t('Pour l’installer, colle cette commande dans')} ${IS_MAC ? 'Terminal' : 'PowerShell'} :</span><code>${esc(c.install || '')}</code><button type="button" data-a="copy">${t('Copier')}</button></div>`);
    if (c.auth?.loggedIn === false) rows.push(`<div class="bad">✗ ${t('Claude Code n’est pas connecté à ton compte Claude.')}</div>`,
      `<div class="fix"><button type="button" class="primary" data-a="login">${t('Se connecter à Claude')}</button></div>`);
    else if (c.auth?.loggedIn) rows.push(`<div class="ok">✓ ${t('Connecté à Claude')}</div>`);
    rows.push(`<div class="${r.git.ok ? 'ok' : 'bad'}">${r.git.ok ? '✓ ' + esc(r.git.version) : '✗ ' + t('git introuvable : worktrees et panneau Modifications indisponibles (facultatif).')}</div>`);
    if (todo) rows.push(`<div class="fix"><button type="button" data-a="recheck">${t('Vérifier de nouveau')}</button></div>`);
    box.innerHTML = rows.join('');
    box.dataset.todo = todo ? '1' : '';
    box.querySelector('[data-a=copy]')?.addEventListener('click', () => { clip.copy(c.install).catch(() => { }); toast(t('Commande copiée')); });
    box.querySelector('[data-a=recheck]')?.addEventListener('click', checkInstall);
    box.querySelector('[data-a=login]')?.addEventListener('click', () => {
      window.csmFeatures.renewLogin?.();
      $('#dlgAuth').addEventListener('close', () => { if ($('#dlgWelcome').open) checkInstall().catch(() => { }); }, { once: true });
    });
  }
  async function welcome() {
    if (SETTINGS.onboarded) return;
    if (sessions.size) { saveSettings({ onboarded: true }).catch(() => { }); return; } // déjà utilisé : pas d'assistant
    const d = $('#dlgWelcome');
    d.returnValue = '';
    d.showModal();
    await checkInstall();
    const choice = await new Promise(res => d.addEventListener('close', () => res(d.returnValue), { once: true }));
    saveSettings({ onboarded: true }).catch(() => { });
    if (choice === 'ok') {
      const cwd = $('#welcomeCwd').value.trim();
      if (cwd) { try { const s = await api('POST', '/api/sessions', { cwd, args: SETTINGS.defaultModel ? `--model ${SETTINGS.defaultModel}` : '' }); sessions.set(s.id, s); ensureTerm(s.id); select(s.id); } catch (e) { alert(e.message); } }
      else openNew();
    }
  }
  $('#welcomeBrowse').onclick = async () => {
    const p = window.csmNative ? await window.csmNative.pickFolder('') : (await api('POST', '/api/pick-folder', { initial: '' }).catch(() => ({}))).path;
    if (p) $('#welcomeCwd').value = p;
  };
  window.addEventListener('csm:ready', () => setTimeout(welcome, 800));

  // ---------------------------------------------------------------- mémoire IA : message d'accueil (une fois)
  async function aiWelcome() {
    let st; try { st = await api('GET', '/api/memory/ai/status'); } catch { return; }
    if (!st.welcome || $('#dlgWelcome').open) return;
    const b = document.createElement('div');
    b.className = 'memAiBanner'; b.setAttribute('role', 'status');
    b.innerHTML = `<p><b>${t('Nouveau : mémoire IA des sessions')}</b> ${t('À la fin de chaque session, Haiku écrit un résumé fiable (sujet, état réel, prochaine étape) et retient les décisions et les choses à faire. La session suivante du même dossier le reçoit, et Claude peut chercher dans toute la mémoire, sur toutes tes machines. Coût : une petite part de ton quota, une fois par session.')}</p>
      <div class="acts"><button type="button" data-a="off">${t('Couper')}</button><button type="button" class="primary" data-a="ok">${t('Compris')}</button></div>`;
    const close = patch => { saveSettings({ memoryAIWelcomed: true, ...patch }).catch(() => { }); b.remove(); };
    b.querySelector('[data-a=ok]').onclick = () => close({});
    b.querySelector('[data-a=off]').onclick = () => { close({ memoryAI: false }); toast(t('Mémoire IA coupée : Réglages › Mémoire pour la remettre')); };
    document.body.appendChild(b);
  }
  window.addEventListener('csm:ready', () => setTimeout(aiWelcome, 2500));
})();

// Windows : exclusions Defender (lib/windefender.js), proposées dans Réglages › Général
(() => {
  const box = document.querySelector('#winPerf'), btn = document.querySelector('#winDefBtn'), st = document.querySelector('#winDefState');
  if (!box || !btn) return;
  const show = d => {
    box.hidden = !d.supported;
    st.textContent = d.doneAt ? `${t('Exclusions ajoutées le')} ${new Date(d.doneAt).toLocaleString()}.` : '';
    btn.title = [...(d.paths || []), ...(d.procs || [])].join('\n');
  };
  const load = () => api('GET', '/api/win/defender').then(show).catch(() => { });
  document.querySelector('#dlgSettings')?.addEventListener('focusin', () => { if (!load.at || Date.now() - load.at > 10000) { load.at = Date.now(); load().catch(() => { }); } });
  load().catch(() => { });
  btn.onclick = async () => {
    btn.disabled = true; st.textContent = t('Autorise la demande de Windows (fenêtre administrateur)…');
    try {
      const r = await api('POST', '/api/win/defender');
      if (r.ok) { toast(t('Exclusions ajoutées : Kalyxo et Claude Code ne sont plus ralentis par l’antivirus')); load().catch(() => { }); }
      else st.textContent = `${t('Non fait')} : ${t(r.error || '')}`;
    } catch (e) { st.textContent = e.message; }
    finally { btn.disabled = false; }
  };
})();

// Réglages › Veille : sessions à garder toujours actives (jamais mises en veille ; endormie → réveillée)
(() => {
  const box = document.querySelector('#noSleepList');
  if (!box) return;
  let last = '';
  const render = () => {
    const list = [...sessions.values()].filter(s => !s.remote).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    const key = list.map(s => `${s.id}:${s.name}:${!!s.noSleep}`).join('|');
    if (key === last) return; last = key;
    box.innerHTML = list.length ? '' : `<p class="hint">${t('Aucune session.')}</p>`;
    for (const s of list) {
      const l = document.createElement('label'); l.className = 'check';
      const c = document.createElement('input'); c.type = 'checkbox'; c.checked = !!s.noSleep;
      c.onchange = () => api('POST', `/api/sessions/${s.id}/meta`, { noSleep: c.checked }).catch(e => { toast(e.message, true); c.checked = !c.checked; });
      const sp = document.createElement('span'); sp.textContent = (s.group ? `${s.group} › ` : '') + s.name;
      l.append(c, ' ', sp); box.append(l);
    }
  };
  window.addEventListener('csm:ws', e => { if (e.detail.t === 'sessions' || e.detail.t === 'session' || e.detail.t === 'removed') setTimeout(render, 0); });
  render();
})();

// Réglages › Synchronisation : ouvrir le dossier partagé (lib/sync.js, syncShare)
document.querySelector('#shareOpen')?.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); api('POST', '/api/share/open').catch(err => toast(err.message, true)); });

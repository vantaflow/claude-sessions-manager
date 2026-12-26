'use strict';
// Panneau latéral : Modifications (#12), Chronologie (#21), Consommation (#20) ; export (#24) et groupes (#13).
(() => {
  const F = window.csmFeatures;
  let tab = LS.get('csm.panelTab', 'changes');
  if (!['changes', 'timeline', 'usage', 'prompts', 'memory', 'party', 'preview'].includes(tab)) tab = 'changes'; // ex. onglet Skills (3.70), devenu une fenêtre
  let open = LS.get('csm.panelOpen', false);
  let gitState = null, selFile = null, busy = false;
  let gitView = LS.get('csm.gitView', 'files'); // Modifications : files | log | branches (3.106)
  let logState = null, selCommit = null, branchState = null, hostState = null, prForm = false;
  const retried = new Set(); // sessions dont le « pas un dépôt » a déjà été redemandé
  let renderedFor = null; // session dont la vue git est à l'écran
  let review = null; // relecture avant commit (3.112) : { id, summary, findings, at }

  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const fmtN = n => n >= 1e6 ? (n / 1e6).toFixed(1) + ' M' : n >= 1e3 ? (n / 1e3).toFixed(1) + ' k' : String(n || 0);
  const fmt$ = n => (n || 0) < 0.01 ? '< 0,01 $' : (n || 0).toFixed(2).replace('.', ',') + ' $';

  function setOpen(v, which) {
    open = v; if (which) tab = which;
    LS.set('csm.panelOpen', open); LS.set('csm.panelTab', tab);
    $('#panel').hidden = !open;
    document.querySelectorAll('.ptabs [data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    for (const n of ['changes', 'timeline', 'usage', 'prompts', 'memory', 'party', 'preview']) $(`#tab-${n}`).hidden = n !== tab;
    $('#btnChanges').classList.toggle('on', open && tab === 'changes');
    requestAnimationFrame(() => fitAll(true));
    if (open) refresh();
  }
  F.showPanel = which => setOpen(true, which);
  F.togglePanel = which => setOpen(!(open && tab === which), which);
  $('#btnChanges').onclick = () => F.togglePanel('changes');
  $('#panelClose').onclick = () => setOpen(false);
  document.querySelectorAll('.ptabs [data-tab]').forEach(b => { b.onclick = () => setOpen(true, b.dataset.tab); });

  function refresh() {
    if (F.isLockedHere?.(active)) {
      $('#changesCount').textContent = t('Modifications'); $('#btnChanges').classList.remove('has'); $('#btnChanges').dataset.n = '';
      for (const n of ['changes', 'timeline', 'usage', 'prompts', 'memory', 'party', 'preview']) $(`#tab-${n}`).innerHTML = `<p class="hint">🔒 ${t('Session verrouillée')}</p>`;
      return;
    }
    if (tab === 'changes' || !open) loadChanges().catch(() => { }); // compteur de la barre toujours à jour
    if (!open) return;
    if (tab === 'timeline') loadTimeline().catch(() => { });
    if (tab === 'usage') loadUsage().catch(() => { });
    if (tab === 'prompts') loadPrompts().catch(() => { });
    if (tab === 'memory') loadMemory().catch(() => { });
    if (tab === 'party') F.renderPartyTab?.();
    if (tab === 'preview') loadPreview().catch(() => { }); // débat rattaché à la session (public/party.js)
  }

  // ---------------------------------------------------------------- Modifications
  async function loadChanges() {
    const id = active; if (!id) return;
    try { gitState = await api('GET', `/api/sessions/${id}/git`); } catch (e) { gitState = { error: e.message }; }
    if (id !== active) return;
    // « pas un dépôt » : redemandé une fois 2 s plus tard (git un instant indisponible juste après l'ouverture d'une session)
    if (gitState && gitState.repo === false && !retried.has(id)) { retried.add(id); setTimeout(() => { if (active === id) loadChanges().catch(() => { }); }, 2000); }
    else if (gitState?.repo) retried.delete(id);
    const n = gitState?.files?.length || 0;
    $('#changesCount').textContent = gitState?.repo ? (n ? `${n} ${t(n > 1 ? 'modifications' : 'modification')}` : t('Aucune modification')) : t('Modifications');
    $('#btnChanges').dataset.n = gitState?.repo && n ? (n > 99 ? '99+' : String(n)) : ''; // pastille sur l'icône (3.99.3)
    $('#btnChanges').title = $('#changesCount').textContent + ' (Ctrl+Alt+G)';
    $('#btnChanges').classList.toggle('has', n > 0);
    // historique et branches : pas redessinés par l'actualisation périodique (sélection et défilement gardés)
    // formulaire de pull request ouvert : rien n'est redessiné (saisie gardée)
    // l'en-tête seul suffit si la vue git de CETTE session est déjà affichée ; sinon (autre session, message « pas un
    // dépôt » encore à l'écran) tout est redessiné
    const shownHere = renderedFor === id && document.querySelector('#tab-changes .gitTop');
    if (open && tab === 'changes' && !prForm) { if (gitView === 'files' || !gitState?.repo || !shownHere) renderChanges(); else renderGitHead(); }
  }

  // en-tête : branche (clic : liste des branches), avance / retard, récupérer / tirer / pousser, onglets
  function gitHeadHtml(st) {
    const s = sessions.get(active);
    const tabs = [['files', t('Fichiers') + (st.files.length ? ` (${st.files.length})` : '')], ['log', t('Historique')], ['branches', t('Branches')], ['tests', t('Tests')]];
    return `<div class="gitHead">
        <button class="branch" data-act="branches" title="${t('Changer de branche')}">⎇ ${esc(st.branch)}</button>
        ${st.ahead != null ? `<span class="hint" title="${t('commits à pousser / à tirer')}">↑${st.ahead} ↓${st.behind}</span>` : ''}
        <span class="spacer"></span>
        <button class="icon" data-act="fetch" title="${t('Récupérer (fetch)')}">⇣</button>
        <button class="icon" data-act="pull" title="${t('Tirer (pull, avance rapide)')}"${st.behind ? '' : ' disabled'}>⤓</button>
        <button class="icon" data-act="push" title="${t('Pousser (push)')}"${st.ahead === 0 && st.behind != null ? ' disabled' : ''}>⤒</button>
        <button class="icon" data-act="refresh" title="${t('Actualiser')}">⟳</button>
      </div>
      <div class="gitTabs">${tabs.map(([k, l]) => `<button data-view="${k}" class="${gitView === k ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>
      <div class="hostBar">${hostHtml()}</div>
      ${s?.worktree ? `<div class="wtInfo">${t('Worktree dédié')} · ${t('base')} <b>${esc(s.worktree.base)}</b>
        <button data-act="merge">${t('Fusionner dans')} ${esc(s.worktree.base)}</button></div>` : ''}`;
  }
  // ---------------------------------------------------------------- hébergeur (GitHub / Azure DevOps, lib/githost.js)
  const CI = { success: ['ok', 'CI réussie'], failure: ['bad', 'CI en échec'], pending: ['run', 'CI en cours'], warning: ['warn', 'CI partiellement réussie'], cancelled: ['off', 'CI annulée'] };
  const PRS = { open: 'ouverte', merged: 'fusionnée', closed: 'fermée' };
  // work items Azure Boards liés à la branche ou à sa pull request (lecture seule, lib/githost.js)
  function workItemsHtml(list) {
    if (!list?.length) return '';
    const chip = w => '<a class="wiLink" href="' + esc(w.url) + '" target="_blank" rel="noopener" title="' + esc(w.type + ' · ' + w.state + (w.assigned ? ' · ' + w.assigned : '') + '\n' + w.title) + '">'
      + esc(w.type ? w.type + ' ' : '') + '#' + w.id + ' <small>' + esc(w.state) + '</small> ' + esc(w.title.length > 50 ? w.title.slice(0, 50) + '…' : w.title) + '</a>';
    return '<div class="wiList">' + list.map(chip).join('') + '</div>';
  }
  // GitHub : pourquoi les tests échouent, et les propositions du dépôt qui attendent une décision
  const whyItem = r => `<li><b>${esc(r.title)}</b><span>${esc(r.text)}</span></li>`;
  const whyHtml = list => (list?.length ? `<details class="ciWhy" open><summary>${t('Pourquoi')} (${list.length})</summary><ul>${list.map(whyItem).join('')}</ul></details>` : '');
  function openItem(p) {
    const c = CI[p.ci], draft = p.draft ? ` <small>${t('brouillon')}</small>` : '', badge = c ? ` <span class="ciBadge ${c[0]}">● ${t(c[1])}</span>` : '';
    const account = p.branch.startsWith('vps/') && document.documentElement.dataset.compte; // Kalyxo hébergé : s'approuve dans Mon compte
    return `<a href="${esc(account || p.url)}" target="_blank" rel="noopener" title="${esc(p.branch)}"><b>#${p.id}</b> <span class="ttl">${esc(p.title)}</span>${draft}${badge} ↗</a>`;
  }
  const openHtml = list => (list?.length ? `<div class="prWait"><h6>${t('À approuver')}</h6>${list.map(openItem).join('')}</div>` : '');
  function hostHtml() {
    const h = hostState;
    if (!h || h.id !== active) return '';
    if (h.error) return `<span class="hint" title="${esc(h.error)}">⚠ ${esc(h.error.length > 90 ? h.error.slice(0, 90) + '…' : h.error)}</span>`;
    if (!h.kind) return '';
    const host = h.kind === 'github' ? 'GitHub' : 'Azure DevOps';
    const pr = h.prs.find(p => p.state === 'open') || h.prs[0];
    const ci = h.ci && CI[h.ci.state];
    return `<a class="hostLink" href="${esc(h.branchUrl || h.web)}" target="_blank" rel="noopener" title="${esc(h.name)}">${host} ↗</a>
      ${ci ? `<a class="ciBadge ${ci[0]}" href="${esc(h.ci.url || h.web)}" target="_blank" rel="noopener" title="${esc(h.ci.name)} ${esc(h.ci.detail || '')}">● ${t(ci[1])}</a>` : ''}
      ${pr ? `<a class="prLink ${pr.state}" href="${esc(pr.url)}" target="_blank" rel="noopener" title="${esc(pr.title)} · ${esc(pr.author)} → ${esc(pr.target)}">PR #${pr.id} ${pr.draft ? t('brouillon') : t(PRS[pr.state] || pr.state)}</a>` : ''}
      ${workItemsHtml(h.workItems)}
      ${whyHtml(h.ci?.reasons)}${openHtml(h.open)}
      ${!pr || pr.state !== 'open' ? (h.branch === h.defaultBranch ? '' : h.pushed ? `<button data-act="newpr">${t('Créer une pull request')}</button>` : `<span class="hint">${t('Pousse la branche pour ouvrir une pull request')}</span>`) : ''}
      ${prForm ? `<div class="prForm">
        <label>${t('Vers')} <input id="prTarget" value="${esc(h.defaultBranch || '')}" spellcheck="false"></label>
        <input id="prTitle" placeholder="${t('Titre')}" spellcheck="false">
        <textarea id="prBody" rows="5" placeholder="${t('Description (Markdown)')}"></textarea>
        <div class="row"><button data-act="prtext">✨ ${t('Proposer')}</button><label class="check"><input type="checkbox" id="prDraft"> ${t('Brouillon')}</label><span class="spacer"></span>
          <button data-act="prcancel">${t('Annuler')}</button><button class="primary" data-act="prcreate">${t('Créer')}</button></div></div>` : ''}`;
  }
  async function loadHost(fresh) {
    const id = active;
    try { hostState = { id, ...(await api('GET', `/api/sessions/${id}/git/host${fresh ? '?fresh=1' : ''}`)) }; } catch (e) { hostState = { id, error: e.message }; }
    if (id === active) renderHostBar();
  }
  function renderHostBar() {
    const bar = $('#tab-changes .hostBar'); if (!bar) return;
    bar.innerHTML = hostHtml();
    bar.querySelector('[data-act=newpr]')?.addEventListener('click', () => { prForm = true; renderHostBar(); $('#prTitle')?.focus(); });
    bar.querySelector('[data-act=prcancel]')?.addEventListener('click', () => { prForm = false; renderHostBar(); });
    bar.querySelector('[data-act=prtext]')?.addEventListener('click', async e => {
      const b = e.currentTarget; b.disabled = true; b.textContent = t('Claude écrit…');
      try { const r = await api('POST', `/api/sessions/${active}/git/pr-text`, { target: $('#prTarget').value.trim(), lang: LANG }); $('#prTitle').value = r.title; $('#prBody').value = r.body; }
      catch (err) { toast(err.message, true); } finally { if (b.isConnected) { b.disabled = false; b.textContent = '✨ ' + t('Proposer'); } }
    });
    bar.querySelector('[data-act=prcreate]')?.addEventListener('click', async () => {
      try {
        const r = await api('POST', `/api/sessions/${active}/git/pr`, { title: $('#prTitle').value, body: $('#prBody').value, target: $('#prTarget').value.trim(), draft: $('#prDraft').checked });
        prForm = false; toast(`${t('Pull request créée')} : #${r.id}`); loadHost(true).catch(() => { });
      } catch (err) { toast(err.message, true); }
    });
  }

  function bindGitHead(el) {
    if (!hostState || hostState.id !== active) loadHost().catch(() => { }); else renderHostBar();
    el.querySelector('[data-act=refresh]').onclick = () => { logState = null; branchState = null; loadHost(true).catch(() => { }); loadChanges().then(() => gitView !== 'files' && renderChanges()).catch(() => { }); };
    el.querySelector('[data-act=branches]').onclick = () => setGitView('branches');
    for (const a of ['fetch', 'pull', 'push']) el.querySelector(`[data-act=${a}]`).onclick = () => gitSync(a);
    el.querySelectorAll('.gitTabs [data-view]').forEach(b => { b.onclick = () => setGitView(b.dataset.view); });
    el.querySelector('[data-act=merge]')?.addEventListener('click', merge);
  }
  function renderGitHead() {
    const head = $('#tab-changes .gitTop'); if (!head || !gitState?.repo) return;
    head.innerHTML = gitHeadHtml(gitState); bindGitHead(head);
  }
  function setGitView(v) { gitView = v; LS.set('csm.gitView', v); renderChanges(); }
  async function gitSync(act) {
    if (act === 'push' && !confirm(`${t('Pousser la branche')} ${gitState.branch} ?`)) return;
    toast(t({ fetch: 'Récupération…', pull: 'Tirage…', push: 'Envoi…' }[act]));
    try { const r = await api('POST', `/api/sessions/${active}/git/${act}`); toast(r.out || t('Fait')); logState = null; branchState = null; hostState = null; await loadChanges(); if (gitView !== 'files') renderChanges(); }
    catch (e) { toast(e.message, true); }
  }

  function renderChanges() {
    const el = $('#tab-changes');
    renderedFor = active;
    const st = gitState;
    if (!st) { el.innerHTML = `<p class="hint">${t('Chargement…')}</p>`; return; }
    if (st.error) { el.innerHTML = `<p class="err">${esc(st.error)}</p>`; return; }
    if (!st.repo) { el.innerHTML = '<p class="hint">' + t('Le dossier de cette session n’est pas un dépôt git.') + (st.why ? '<br><small>' + esc(st.why) + '</small>' : '') + '</p>'; return; }
    // vues chargées à part : erreurs affichées dans la vue elle-même
    if (gitView === 'log') { renderLog(el).catch(() => { }); return; }
    if (gitView === 'branches') { renderBranches(el).catch(() => { }); return; }
    if (gitView === 'tests') { renderTests(el).catch(() => { }); return; }
    const files = st.files;
    el.innerHTML = `<div class="gitTop">${gitHeadHtml(st)}</div>
      ${files.length ? `<ul class="files">${files.map((f, i) => `
        <li data-i="${i}" class="${f.path === selFile ? 'sel' : ''}">
          <span class="fst st-${f.index === '?' ? 'new' : f.state === 'supprimé' ? 'del' : 'mod'}" title="${esc(f.state)}${f.staged ? ' · ' + t('indexé') : ''}">${f.index === '?' ? 'N' : f.state === 'supprimé' ? 'S' : f.state === 'renommé' ? 'R' : 'M'}</span>
          <span class="fp" title="${esc(f.path)}">${esc(f.path.split('/').pop())}<small>${esc(f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '')}</small></span>
          <button class="icon" data-act="discard" title="${t('Annuler les modifications de ce fichier')}">↺</button>
        </li>`).join('')}</ul>
        <div class="commit">
          <textarea id="commitMsg" rows="2" placeholder="${t('Message du commit')}" spellcheck="false"></textarea>
          <div class="row"><button data-act="review" title="${t('Claude relit le diff avant le commit : bugs, cas oubliés, sécurité (rien n’est modifié)')}">🔍 ${t('Relire')}</button><button data-act="suggest" title="${t('Message écrit par Claude (Haiku) d’après le diff')}">✨ ${t('Proposer un message')}</button><span class="spacer"></span><button class="primary" data-act="commit">${t('Committer tout')} (${files.length})</button></div>
        </div>
        <div id="reviewBox" class="review">${reviewHtml()}</div>
        <div id="diffView" class="diff">${selFile ? '' : `<p class="hint">${t('Cliquer un fichier pour voir le diff.')}</p>`}</div>`
        : `<p class="hint">${t('Aucune modification dans ce dossier.')}</p>`}`;
    bindGitHead(el);
    el.querySelectorAll('.files li').forEach(li => {
      li.onclick = e => { if (e.target.closest('button')) return; showDiff(files[+li.dataset.i].path).catch(() => { }); };
      li.querySelector('[data-act=discard]').onclick = () => discard(files[+li.dataset.i]);
    });
    el.querySelector('[data-act=commit]')?.addEventListener('click', commit);
    el.querySelector('[data-act=suggest]')?.addEventListener('click', () => suggest());
    el.querySelector('[data-act=review]')?.addEventListener('click', runReview);
    bindReview();
    if (selFile && files.some(f => f.path === selFile)) showDiff(selFile, true).catch(() => { });
    autoMessage(files);
  }

  // message proposé tout seul dès qu'il y a des fichiers : une fois par état des fichiers, gardé entre deux rendus
  const autoMsgs = new Map();
  function autoMessage(files) {
    const box = $('#commitMsg'); if (!box || !files.length) return;
    const key = active + '|' + files.map(f => f.index + f.state + f.path).join(',');
    const known = autoMsgs.get(key);
    if (typeof known === 'string') { if (!box.value) box.value = known; return; }
    if (known) return; // déjà demandé
    autoMsgs.set(key, true);
    suggest(true).then(m => { if (m) autoMsgs.set(key, m); }).catch(() => { });
  }

  // ---------------------------------------------------------------- historique (graphe)
  // Colonnes du graphe : chaque colonne attend un commit (le parent du commit placé au-dessus). Un commit prend la
  // colonne qui l'attend (ou une libre) ; son premier parent la garde, les autres parents prennent une colonne libre
  // (ou rejoignent celle qui les attend déjà). Une ligne SVG par commit : traits du haut vers le point, du point
  // vers le bas, et traits verticaux des colonnes qui passent.
  const LANE = 12, ROW = 26, COLORS = ['#d97757', '#5a8cff', '#3fb37f', '#c678dd', '#e5c07b', '#56b6c2', '#e06c75', '#98c379'];
  function graphRows(commits) {
    const lanes = [], rows = [];
    for (const c of commits) {
      let col = lanes.indexOf(c.h), fresh = false;
      if (col < 0) { col = lanes.indexOf(null); if (col < 0) col = lanes.length; lanes[col] = c.h; fresh = true; }
      const before = lanes.slice();
      const joins = []; before.forEach((h, j) => { if (h === c.h && j !== col) { joins.push(j); lanes[j] = null; } });
      lanes[col] = c.p[0] || null;
      const outs = c.p[0] ? [col] : [];
      for (const p of c.p.slice(1)) {
        let k = lanes.indexOf(p);
        if (k < 0) { k = lanes.indexOf(null); if (k < 0) k = lanes.length; lanes[k] = p; }
        outs.push(k);
      }
      while (lanes.length && lanes[lanes.length - 1] === null) lanes.pop();
      const pass = []; before.forEach((h, j) => { if (h && h !== c.h && lanes[j] === h) pass.push(j); });
      rows.push({ col, fresh, joins, outs, pass, width: Math.max(before.length, lanes.length, col + 1) });
    }
    return rows;
  }
  function graphSvg(r, w) {
    const x = j => j * LANE + LANE / 2, mid = ROW / 2, col = j => COLORS[j % COLORS.length];
    const parts = [];
    for (const j of r.pass) parts.push(`<line x1="${x(j)}" y1="0" x2="${x(j)}" y2="${ROW}" stroke="${col(j)}"/>`);
    if (!r.fresh) parts.push(`<line x1="${x(r.col)}" y1="0" x2="${x(r.col)}" y2="${mid}" stroke="${col(r.col)}"/>`);
    for (const j of r.joins) parts.push(`<path d="M${x(j)} 0 C${x(j)} ${mid} ${x(r.col)} ${mid / 2} ${x(r.col)} ${mid}" stroke="${col(j)}" fill="none"/>`);
    for (const k of r.outs) parts.push(k === r.col ? `<line x1="${x(k)}" y1="${mid}" x2="${x(k)}" y2="${ROW}" stroke="${col(k)}"/>` : `<path d="M${x(r.col)} ${mid} C${x(r.col)} ${ROW} ${x(k)} ${mid} ${x(k)} ${ROW}" stroke="${col(k)}" fill="none"/>`);
    parts.push(`<circle cx="${x(r.col)}" cy="${mid}" r="4" fill="${col(r.col)}" stroke="var(--bg)" stroke-width="1.5"/>`);
    return `<svg class="gGraph" width="${w}" height="${ROW}" viewBox="0 0 ${w} ${ROW}" aria-hidden="true">${parts.join('')}</svg>`;
  }
  const ago = ts => {
    const m = Math.round((Date.now() - ts) / 60000);
    return m < 60 ? `${Math.max(1, m)} min` : m < 1440 ? `${Math.round(m / 60)} h` : m < 43200 ? `${Math.round(m / 1440)} ${t('j')}` : new Date(ts).toLocaleDateString(LANG === 'en' ? 'en-GB' : 'fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit' });
  };
  const refChip = r => {
    const head = r.startsWith('HEAD -> '), name = head ? r.slice(8) : r.replace(/^tag: /, '🏷 ');
    return `<span class="gRef${head ? ' head' : ''}${r.startsWith('tag: ') ? ' tag' : name.includes('/') ? ' remote' : ''}">${esc(name)}</span>`;
  };
  async function renderLog(el) {
    el.innerHTML = `<div class="gitTop">${gitHeadHtml(gitState)}</div><div class="gLog"><p class="hint">${t('Chargement…')}</p></div><div id="commitView" class="gCommit"></div>`;
    bindGitHead(el);
    const id = active;
    if (!logState || logState.id !== id) { try { logState = { id, ...(await api('GET', `/api/sessions/${id}/git/log?n=300`)) }; } catch (e) { el.querySelector('.gLog').innerHTML = `<p class="err">${esc(e.message)}</p>`; return; } }
    if (id !== active || gitView !== 'log') return;
    const rows = graphRows(logState.commits);
    const w = Math.min(12, Math.max(1, ...rows.map(r => r.width))) * LANE;
    el.querySelector('.gLog').innerHTML = logState.commits.length ? `<ul class="gList">${logState.commits.map((c, i) => `
      <li data-h="${c.h}" class="${c.h === selCommit ? 'sel' : ''}" title="${esc(c.s)}
${esc(c.a)} · ${new Date(c.t).toLocaleString()}
${c.h.slice(0, 10)}">
        ${graphSvg(rows[i], w)}<span class="gSub">${c.refs.map(refChip).join('')}${esc(c.s)}</span><span class="gMeta">${esc(c.a.split(' ')[0])} · ${ago(c.t)}</span>
      </li>`).join('')}</ul>${logState.more ? `<p class="hint">${t('300 derniers commits affichés.')}</p>` : ''}` : `<p class="hint">${t('Aucun commit.')}</p>`;
    el.querySelectorAll('.gList li').forEach(li => { li.onclick = () => showCommit(li.dataset.h).catch(() => { }); });
    if (selCommit) showCommit(selCommit, true).catch(() => { });
  }
  async function showCommit(h, keep) {
    selCommit = h;
    if (!keep) $('#tab-changes').querySelectorAll('.gList li').forEach(li => li.classList.toggle('sel', li.dataset.h === h));
    const box = $('#commitView'); if (!box) return;
    try {
      const c = await api('GET', `/api/sessions/${active}/git/commit/${h}`);
      const ST = { A: 'N', D: 'S', M: 'M', R: 'R', C: 'C', T: 'M' };
      box.innerHTML = `<div class="gcHead"><b>${esc(c.message.split('\n')[0])}</b><small>${esc(c.a)} · ${new Date(c.t).toLocaleString(LANG === 'en' ? 'en-GB' : 'fr-FR')} · <code>${c.h.slice(0, 10)}</code>
          <button class="icon" data-act="copysha" title="${t('Copier l’identifiant')}">⧉</button></small>
        ${c.message.includes('\n') ? `<pre class="gcBody">${esc(c.message.split('\n').slice(1).join('\n').trim())}</pre>` : ''}</div>
        <ul class="files">${c.files.map((f, i) => `<li data-i="${i}"><span class="fst st-${f.st === 'A' ? 'new' : f.st === 'D' ? 'del' : 'mod'}">${ST[f.st] || f.st}</span>
          <span class="fp" title="${esc(f.path)}">${esc(f.path.split('/').pop())}<small>${esc(f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '')}</small></span></li>`).join('')}</ul>
        <div id="commitDiff" class="diff"><p class="hint">${t('Cliquer un fichier pour voir le diff.')}</p></div>`;
      box.querySelector('[data-act=copysha]').onclick = () => { navigator.clipboard.writeText(c.h).then(() => toast(t('Copié'))).catch(() => { }); };
      box.querySelectorAll('.files li').forEach(li => { li.onclick = async () => {
        box.querySelectorAll('.files li').forEach(x => x.classList.toggle('sel', x === li));
        const f = c.files[+li.dataset.i];
        try { const { diff } = await api('GET', `/api/sessions/${active}/git/commit/${h}?path=${encodeURIComponent(f.path)}`); $('#commitDiff').innerHTML = diffHtml(f.path, diff); }
        catch (e) { $('#commitDiff').innerHTML = `<p class="err">${esc(e.message)}</p>`; }
      }; });
    } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  }

  // ---------------------------------------------------------------- tests du projet (lib/tests.js, 3.113)
  let testsTimer = null;
  const secs = ms => (ms / 1000).toFixed(ms < 10000 ? 1 : 0) + ' s';
  function testsVerdict(l) {
    if (!l.done) return '<span class="tsRun">⏳ ' + t('En cours') + ' · ' + secs(l.ms) + '</span>';
    if (l.code === 0) return '<span class="tsOk">✓ ' + t('Réussis') + ' · ' + secs(l.ms) + '</span>';
    const why = l.timedOut ? t('Arrêtés (30 min)') : t('Échec') + ' (code ' + l.code + ')';
    return '<span class="tsKo">✗ ' + why + ' · ' + secs(l.ms) + '</span>';
  }
  function testsOrigin(st) {
    if (st.custom) return t('Commande choisie pour ce dossier.') + ' <a href="#" data-ts="reset">' + t('Revenir à la commande reconnue') + '</a>';
    if (st.detected) return t('Reconnue') + ' : ' + esc(st.detected.why);
    return t('Aucune commande reconnue : écris la tienne.');
  }
  function testsHtml(st, l) {
    const action = st.running ? '<button data-ts="stop">■ ' + t('Arrêter') + '</button>' : '<button class="primary" data-ts="run">▶ ' + t('Lancer') + '</button>';
    let h = '<div class="tsCmd"><input id="tsCommand" spellcheck="false" value="' + esc(st.command) + '" placeholder="' + t('Commande de test (ex. npm test)') + '">' + action + '</div>'
      + '<p class="hint">' + testsOrigin(st) + '</p>';
    if (l) {
      const fix = l.done && l.code !== 0 ? '<button data-ts="send" title="' + t('Envoie l’échec à la session pour qu’elle le corrige') + '">' + t('Corriger') + '</button>' : '';
      h += '<div class="tsHead">' + testsVerdict(l) + '<span class="spacer"></span>' + fix + '</div><pre class="tsOut">' + esc(l.tail || '') + '</pre>';
    }
    return h;
  }
  async function renderTests(el) {
    clearTimeout(testsTimer);
    const id = active;
    let st; try { st = await api('GET', `/api/sessions/${id}/tests`); } catch (e) { el.innerHTML = `<div class="gitTop">${gitHeadHtml(gitState)}</div><p class="err">${esc(e.message)}</p>`; bindGitHead(el); return; }
    if (id !== active || gitView !== 'tests') return;
    const l = st.last;
    el.innerHTML = '<div class="gitTop">' + gitHeadHtml(gitState) + '</div>' + testsHtml(st, l);
    bindGitHead(el);
    const out = el.querySelector('.tsOut'); if (out) out.scrollTop = out.scrollHeight;
    const cmd = () => el.querySelector('#tsCommand').value.trim();
    const saveCmd = async () => { if (cmd() !== st.command) await api('PUT', `/api/sessions/${id}/tests`, { command: cmd() === (st.detected?.command || '') ? '' : cmd() }); };
    el.querySelector('[data-ts=run]')?.addEventListener('click', async () => { try { await saveCmd(); await api('POST', `/api/sessions/${id}/tests/run`); } catch (e) { toast(e.message, true); } renderTests(el).catch(() => { }); });
    el.querySelector('[data-ts=stop]')?.addEventListener('click', async () => { await api('POST', `/api/sessions/${id}/tests/stop`).catch(() => { }); renderTests(el).catch(() => { }); });
    el.querySelector('[data-ts=reset]')?.addEventListener('click', async e => { e.preventDefault(); await api('PUT', `/api/sessions/${id}/tests`, { command: '' }); renderTests(el).catch(() => { }); });
    el.querySelector('[data-ts=send]')?.addEventListener('click', async () => {
      const s = sessions.get(id); if (!s) return;
      const text = `${t('Les tests du projet échouent')} (\`${l.command}\`, code ${l.code}). ${t('Corrige la cause (pas les tests eux-mêmes, sauf s’ils sont faux) puis relance-les.')}\n\n\`\`\`\n${(l.tail || '').split('\n').slice(-120).join('\n')}\n\`\`\``;
      try {
        if (s.status !== 'idle') await api('PUT', `/api/sessions/${id}/queue`, [...(s.queue || []), { text }]); else await api('POST', `/api/sessions/${id}/prompt`, { text });
        toast(t('Échec envoyé à la session'));
      } catch (e) { toast(e.message, true); }
    });
    if (st.running) testsTimer = setTimeout(() => { if (gitView === 'tests' && active === id && open && tab === 'changes') renderTests(el).catch(() => { }); }, 1500);
  }
  window.addEventListener('csm:tests', e => { if (e.detail?.id === active && gitView === 'tests' && open && tab === 'changes') renderTests($('#tab-changes')).catch(() => { }); });

  // ---------------------------------------------------------------- branches
  async function renderBranches(el) {
    el.innerHTML = `<div class="gitTop">${gitHeadHtml(gitState)}</div><div class="gBranches"><p class="hint">${t('Chargement…')}</p></div>`;
    bindGitHead(el);
    const id = active;
    if (!branchState || branchState.id !== id) { try { branchState = { id, ...(await api('GET', `/api/sessions/${id}/git/branches`)) }; } catch (e) { el.querySelector('.gBranches').innerHTML = `<p class="err">${esc(e.message)}</p>`; return; } }
    if (id !== active || gitView !== 'branches') return;
    const b = branchState, box = el.querySelector('.gBranches');
    const q = (LS.get('csm.branchFilter', '') || '').toLowerCase();
    const hit = x => !q || x.name.toLowerCase().includes(q);
    box.innerHTML = `
      <div class="gbNew"><input id="branchFilter" placeholder="${t('Chercher ou nommer une branche')}" spellcheck="false" value="${esc(q)}">
        <button data-act="newbranch" title="${t('Créer cette branche depuis')} ${esc(b.current)}">+ ${t('Créer')}</button></div>
      ${gitState.files.length ? `<p class="hint">⚠ ${gitState.files.length} ${t('modification(s) non committée(s) : git refuse de changer de branche si elles gênent (rien n’est perdu).')}</p>` : ''}
      <h4>${t('Locales')}</h4>
      <ul class="gbList">${b.local.filter(hit).map(x => `<li class="${x.current ? 'cur' : ''}" data-b="${esc(x.name)}">
        <span class="gbName">${x.current ? '● ' : ''}${esc(x.name)}</span>
        <span class="gbMeta">${x.upstream ? (x.gone ? t('distante supprimée') : `${x.ahead ? '↑' + x.ahead + ' ' : ''}${x.behind ? '↓' + x.behind + ' ' : ''}${esc(x.upstream)}`) : t('locale')} · ${ago(x.t)}</span>
        ${x.current ? '' : `<button data-act="switch">${t('Basculer')}</button>`}</li>`).join('') || `<li class="hint">${t('Aucune')}</li>`}</ul>
      ${b.remote.length ? `<h4>${t('Distantes')}</h4><ul class="gbList">${b.remote.filter(hit).slice(0, 200).map(x => `<li data-b="${esc(x.name)}" data-remote="1">
        <span class="gbName">${esc(x.name)}</span><span class="gbMeta">${ago(x.t)}</span><button data-act="switch">${t('Suivre')}</button></li>`).join('')}</ul>` : ''}`;
    const f = box.querySelector('#branchFilter');
    f.oninput = () => { LS.set('csm.branchFilter', f.value); renderBranches(el).then(() => { const n = $('#branchFilter'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }).catch(() => { }); };
    box.querySelector('[data-act=newbranch]').onclick = () => checkout({ branch: f.value.trim(), create: true });
    box.querySelectorAll('.gbList [data-act=switch]').forEach(btn => { const li = btn.closest('li'); btn.onclick = () => checkout({ branch: li.dataset.b, remote: !!li.dataset.remote }); });
  }
  async function checkout(o) {
    if (!o.branch) { toast(t('Nom de branche vide'), true); $('#branchFilter')?.focus(); return; }
    try {
      const r = await api('POST', `/api/sessions/${active}/git/checkout`, o);
      toast(`${t('Branche')} ${r.branch || o.branch}`);
      LS.set('csm.branchFilter', ''); branchState = null; logState = null; hostState = null; prForm = false;
      await loadChanges(); renderChanges();
    } catch (e) { toast(e.message, true); }
  }

  // remarques de la relecture : marquées sur la ligne du diff (numéro dans la nouvelle version du fichier)
  function diffClass(l, head, hunk) {
    if (head) return 'dh';
    if (hunk) return 'dat';
    if (l.startsWith('+')) return 'dadd';
    return l.startsWith('-') ? 'ddel' : '';
  }
  const noteHtml = n => '\n<span class="dnote ' + n.severity + '">▲ ' + esc(n.severity) + ' : ' + esc(n.message) + '</span>';
  const notesFor = p => (review && review.id === active ? review.findings.filter(f => f.file === p && f.line) : []);
  const diffHtml = (p, diff) => {
    const notes = notesFor(p);
    let ln = 0;
    return `<div class="dfile">${esc(p)}</div><pre>${diff.split('\n').map(l => {
      const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(l);
      if (hunk) ln = Number(hunk[1]) - 1;
      const head = l.startsWith('+++') || l.startsWith('---') || l.startsWith('diff ') || l.startsWith('index ');
      const c = diffClass(l, head, hunk);
      if (!head && !hunk && !l.startsWith('-')) ln++;
      const here = !head && !hunk && !l.startsWith('-') ? notes.filter(n => n.line === ln) : [];
      return '<span class="' + c + '">' + esc(l) + '</span>' + here.map(noteHtml).join('');
    }).join('\n') || t('(fichier binaire ou vide)')}</pre>`;
  };
  async function showDiff(p, keep) {
    selFile = p;
    if (!keep) $('#tab-changes').querySelectorAll('.files li').forEach(li => li.classList.toggle('sel', gitState.files[+li.dataset.i].path === p));
    const box = $('#diffView'); if (!box) return;
    try {
      const { diff } = await api('GET', `/api/sessions/${active}/git/diff?path=${encodeURIComponent(p)}`);
      box.innerHTML = diffHtml(p, diff);
    } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  }

  // ---------------------------------------------------------------- relecture avant commit (lib/git.js, 3.112)
  const SEV = { bloquant: '⛔', important: '⚠', mineur: '•' };
  function reviewHtml() {
    if (!review || review.id !== active) return '';
    if (review.running) return `<p class="hint">⏳ ${t('Claude relit le diff…')}</p>`;
    if (review.error) return `<p class="err">${esc(review.error)}</p>`;
    const list = review.findings;
    let count = t('rien à signaler');
    if (list.length) count = list.length + ' ' + t(list.length > 1 ? 'remarques' : 'remarque');
    if (review.truncated) count += ' · ' + t('diff tronqué');
    const send = list.length ? '<button data-rv="send" title="' + t('Envoie les remarques à la session pour qu’elle les corrige') + '">' + t('Corriger') + '</button>' : '';
    return '<div class="rvHead"><b>🔍 ' + t('Relecture') + '</b> <small>' + count + '</small><span class="spacer"></span>' + send
      + '<button class="icon" data-rv="close" title="' + t('Fermer') + '">✕</button></div>'
      + (review.summary ? '<p class="rvSum">' + esc(review.summary) + '</p>' : '')
      + '<ul class="rvList">' + list.map(findingHtml).join('') + '</ul>';
  }
  function findingHtml(f, i) {
    const where = esc(f.file) + (f.line ? ':' + f.line : '');
    const fix = f.fix ? '<small>' + t('Correction') + ' : ' + esc(f.fix) + '</small>' : '';
    return '<li class="' + f.severity + '" data-i="' + i + '"><span class="rvSev">' + (SEV[f.severity] || '•') + '</span><span class="rvMsg"><b>' + where + '</b> ' + esc(f.message) + fix + '</span></li>';
  }
  function bindReview() {
    const box = $('#reviewBox'); if (!box) return;
    box.querySelector('[data-rv=close]')?.addEventListener('click', () => { review = null; box.innerHTML = ''; if (selFile) showDiff(selFile, true).catch(() => { }); });
    box.querySelector('[data-rv=send]')?.addEventListener('click', sendReview);
    box.querySelectorAll('.rvList li').forEach(li => { li.onclick = () => { const f = review.findings[+li.dataset.i]; if (gitState.files.some(x => x.path === f.file)) showDiff(f.file).catch(() => { }); }; });
  }
  async function runReview() {
    const id = active;
    review = { id, running: true, findings: [] };
    const box = $('#reviewBox'); if (box) box.innerHTML = reviewHtml();
    try { const r = await api('POST', `/api/sessions/${id}/git/review`, { lang: LANG }); review = { id, ...r }; }
    catch (e) { review = { id, error: e.message, findings: [] }; }
    if (id !== active) return;
    const b = $('#reviewBox'); if (b) { b.innerHTML = reviewHtml(); bindReview(); }
    if (selFile) showDiff(selFile, true).catch(() => { });
  }
  async function sendReview() {
    const s = sessions.get(active); if (!s || !review?.findings.length) return;
    const line = f => '- [' + f.severity + '] ' + f.file + (f.line ? ':' + f.line : '') + ' — ' + f.message + (f.fix ? ' (' + t('correction proposée') + ' : ' + f.fix + ')' : '');
    const text = t('Relecture avant commit : corrige ces points (ou explique pourquoi ce n’en est pas un), sans rien changer d’autre.') + '\n' + review.findings.map(line).join('\n');
    try {
      if (s.status !== 'idle') await api('PUT', `/api/sessions/${active}/queue`, [...(s.queue || []), { text }]);
      else await api('POST', `/api/sessions/${active}/prompt`, { text });
      toast(s.status !== 'idle' ? t('Remarques mises dans la file de la session') : t('Remarques envoyées à la session'));
    } catch (e) { toast(e.message, true); }
  }

  async function discard(f) {
    if (!confirm(`${t('Annuler toutes les modifications de')} ${f.path} ?${f.index === '?' ? '\n' + t('Le fichier (non suivi) sera supprimé.') : ''}`)) return;
    try { await api('POST', `/api/sessions/${active}/git/discard`, { paths: [f.path] }); if (selFile === f.path) selFile = null; loadChanges().catch(() => { }); }
    catch (e) { toast(e.message, true); }
  }

  // message écrit par Claude (Haiku) d'après le diff ; repli : résumé des fichiers touchés
  // auto : proposé à l'ouverture, sans voler le focus ni écraser un message déjà tapé
  async function suggest(auto = false) {
    const btn = $('#tab-changes [data-act=suggest]'), box = $('#commitMsg');
    if (btn) { btn.disabled = true; btn.textContent = t('Claude écrit…'); }
    try {
      const { message } = await api('POST', `/api/sessions/${active}/git/message`, { lang: LANG });
      const cur = $('#commitMsg');
      if (message && cur && (cur === box || auto)) {
        if (!auto || !cur.value.trim()) { cur.value = message; if (!auto) cur.focus(); }
        return message;
      }
    } catch (e) { if (!auto) toast(e.message, true); }
    finally { const b = $('#tab-changes [data-act=suggest]'); if (b) { b.disabled = false; b.textContent = '✨ ' + t('Proposer un message'); } }
    if (!auto) suggestLocal();
    return null;
  }
  function suggestLocal() {
    const files = gitState.files;
    const add = files.filter(f => f.index === '?' || f.state === 'ajouté').map(f => f.path.split('/').pop());
    const del = files.filter(f => f.state === 'supprimé').map(f => f.path.split('/').pop());
    const mod = files.filter(f => !add.includes(f.path.split('/').pop()) && f.state !== 'supprimé').map(f => f.path.split('/').pop());
    const parts = [];
    if (mod.length) parts.push(`${t('Modifie')} ${mod.slice(0, 3).join(', ')}${mod.length > 3 ? '…' : ''}`);
    if (add.length) parts.push(`${t('ajoute')} ${add.slice(0, 3).join(', ')}${add.length > 3 ? '…' : ''}`);
    if (del.length) parts.push(`${t('supprime')} ${del.slice(0, 3).join(', ')}${del.length > 3 ? '…' : ''}`);
    const s = sessions.get(active);
    $('#commitMsg').value = (parts.join(', ') || t('Mise à jour')).replace(/^./, c => c.toUpperCase()) + (s ? `\n\n${t('Session')} : ${s.name}` : '');
    $('#commitMsg').focus();
  }

  async function commit() {
    const msg = $('#commitMsg').value.trim();
    if (!msg) { suggest().catch(() => { }); return; }
    busy = true;
    try { await api('POST', `/api/sessions/${active}/git/commit`, { message: msg, all: true }); toast(t('Commit créé')); selFile = null; loadChanges().catch(() => { }); }
    catch (e) { toast(e.message, true); } finally { busy = false; }
  }

  async function merge() {
    const s = sessions.get(active); if (!s?.worktree) return;
    if (!confirm(`${t('Fusionner la branche')} ${s.worktree.branch} ${t('dans')} ${s.worktree.base} ?`)) return;
    try { await api('POST', `/api/sessions/${active}/worktree/merge`); toast(`${t('Fusionné dans')} ${s.worktree.base}`); loadChanges().catch(() => { }); }
    catch (e) { alert(e.message); }
  }

  // ---------------------------------------------------------------- Aperçu de l'application (lib/preview.js, 3.113)
  // adresses locales affichées par la session ; cadre isolé (sandbox : scripts et formulaires du site, sans accès à CSM)
  let previewUrl = null, previewFor = null;
  async function loadPreview(force) {
    const el = $('#tab-preview'), id = active;
    let list = [];
    try { list = await api('GET', `/api/sessions/${id}/preview`); } catch (e) { el.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
    if (id !== active) return;
    if (previewFor !== id) { previewFor = id; previewUrl = null; }
    if (!previewUrl || !list.some(x => x.url === previewUrl)) previewUrl = (list.find(x => x.alive) || list[0])?.url || previewUrl;
    const frame = el.querySelector('iframe.pvFrame');
    if (frame && !force && frame.dataset.url === previewUrl) { renderPreviewBar(el, list); return; } // pas de rechargement inutile
    const frameHtml = '<iframe class="pvFrame" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals" referrerpolicy="no-referrer" data-url="' + esc(previewUrl) + '" src="' + esc(previewUrl) + '"></iframe>';
    const none = '<p class="hint">' + t('Aucun serveur local vu dans cette session. Quand Claude lance l’application (npm run dev, dotnet run…), son adresse (http://localhost:…) apparaît ici. Tu peux aussi en saisir une.') + '</p>';
    el.innerHTML = '<div class="pvBar"></div>' + (previewUrl ? frameHtml : none);
    renderPreviewBar(el, list);
  }
  function renderPreviewBar(el, list) {
    const bar = el.querySelector('.pvBar'); if (!bar) return;
    const opt = x => '<option value="' + esc(x.url) + '"' + (x.url === previewUrl ? ' selected' : '') + '>' + (x.alive ? '●' : '○') + ' ' + esc(x.url) + '</option>';
    bar.innerHTML = '<select id="pvSel" title="' + t('Serveurs locaux vus dans la session') + '">' + list.map(opt).join('') + '<option value="">' + t('Autre adresse…') + '</option></select>'
      + '<input id="pvUrl" placeholder="' + t('Adresse locale à afficher (ex. http://localhost:5173)') + '" spellcheck="false" hidden>'
      + '<button class="icon" data-pv="reload" title="' + t('Recharger') + '">⟳</button><button class="icon" data-pv="open" title="' + t('Ouvrir dans le navigateur') + '">↗</button>';
    const sel = bar.querySelector('#pvSel'), inp = bar.querySelector('#pvUrl');
    const go = v => {
      if (!/^https?:\/\/(localhost|127\.0\.0\.1):\d{2,5}(\/|$)/.test(v)) { toast(t('Seulement une adresse locale (http(s)://localhost:port)'), true); return; }
      previewUrl = v; loadPreview(true).catch(() => { });
    };
    const manual = () => { sel.hidden = !list.length; inp.hidden = false; inp.value = previewUrl || 'http://localhost:'; inp.focus(); };
    if (!list.length) manual();
    sel.onchange = () => { if (sel.value) go(sel.value); else manual(); };
    inp.onkeydown = e => {
      if (e.key === 'Enter') go(inp.value.trim());
      if (e.key !== 'Escape' || !list.length) return;
      inp.hidden = true; sel.hidden = false; sel.value = previewUrl || '';
    };
    bar.querySelector('[data-pv=reload]').onclick = () => { const f = el.querySelector('iframe.pvFrame'); if (f) f.src = f.dataset.url; else loadPreview(true).catch(() => { }); };
    bar.querySelector('[data-pv=open]').onclick = () => { if (previewUrl) window.open(previewUrl, '_blank'); };
  }
  window.addEventListener('csm:preview', e => { if (e.detail?.id === active && open && tab === 'preview') loadPreview().catch(() => { }); });

  // ---------------------------------------------------------------- Chronologie
  const ICON = { Read: '📖', Edit: '✏️', MultiEdit: '✏️', Write: '📝', Bash: '▶', Grep: '🔎', Glob: '🗂', WebFetch: '🌐', WebSearch: '🌐', Task: '🤖', Agent: '🤖', TodoWrite: '☑', NotebookEdit: '📓' };
  async function loadTimeline() {
    const el = $('#tab-timeline');
    let list = [];
    try { list = await api('GET', `/api/sessions/${active}/timeline`); } catch (e) { el.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
    if (!list.length) { el.innerHTML = `<p class="hint">${t('Aucune action pour l’instant.')}</p>`; return; }
    const s = sessions.get(active);
    el.innerHTML = `<ul class="timeline">${list.slice().reverse().map(x => `
      <li title="${esc(x.target)}"><span class="ti">${ICON[x.name] || '•'}</span>
        <span class="tn">${esc(x.name)}</span>
        <span class="tt">${esc(x.target.replace(s?.cwd || '\u0000', '.'))}</span>
        <span class="tw">${x.ts ? new Date(x.ts).toLocaleTimeString(LANG === 'en' ? 'en-GB' : 'fr-FR', { hour: '2-digit', minute: '2-digit' }) : ''}</span></li>`).join('')}</ul>`;
  }

  // ---------------------------------------------------------------- Mes prompts
  // Toutes les demandes tapées dans la session, pour se rappeler de quoi elle parle : recherche, copier, réutiliser.
  let promptQ = '';
  async function loadPrompts() {
    const el = $('#tab-prompts'), id = active;
    let list = [];
    try { list = await api('GET', `/api/sessions/${id}/prompts`); } catch (e) { el.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
    // copies des fichiers prises avant chaque demande (lib/checkpoints.js) : la plus proche dans le temps (2 min)
    let cps = []; try { cps = await api('GET', `/api/sessions/${id}/checkpoints`); } catch { /* dossier sans git : pas de retour */ }
    if (id !== active) return;
    const cpOf = p => { let best = null; for (const c of cps) { const d = Math.abs(c.at - p.t); if (d < 120000 && (!best || d < Math.abs(best.at - p.t))) best = c; } return best; };
    const fmt = ts => ts ? new Date(ts).toLocaleString(LANG === 'en' ? 'en-GB' : 'fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
    const render = () => {
      const words = promptQ.toLowerCase().split(/\s+/).filter(Boolean);
      const shown = list.map((p, i) => ({ ...p, i })).filter(p => words.every(w => p.text.toLowerCase().includes(w))).reverse();
      $('#promptList').innerHTML = shown.length ? shown.map(p => `<li data-i="${p.i}"><div class="pmeta"><span>#${p.i + 1} · ${esc(fmt(p.t))}</span>
          <span class="acts">${cpOf(p) ? `<button data-a="back" title="${t('Remettre les fichiers comme juste avant cette demande (copie faite par Kalyxo ; le retour se défait de la même façon)')}">↶ ${t('Revenir avant')}</button>` : ''}<button data-a="copy" title="${t('Copier')}">${t('Copier')}</button><button data-a="use" title="${t('Insérer dans la saisie')}">${t('Réutiliser')}</button></span></div>
          <div class="ptext">${esc(p.text)}</div></li>`).join('')
        : `<li class="hint">${list.length ? t('Aucun prompt ne correspond.') : t('Aucun prompt dans cette session pour l’instant.')}</li>`;
      $('#promptList').querySelectorAll('li[data-i]').forEach(li => {
        const p = list[+li.dataset.i];
        li.querySelector('.ptext').onclick = () => li.classList.toggle('open');
        li.querySelector('[data-a=copy]').onclick = () => clip.copy(p.text).then(() => toast(t('Copié')));
        li.querySelector('[data-a=use]').onclick = () => { const tt = terms.get(active); if (tt) { tt.term.paste(p.text); tt.term.focus(); } };
        li.querySelector('[data-a=back]')?.addEventListener('click', () => { goBack(id, cpOf(p)).catch(e => toast(e.message, true)); });
      });
    };
    // reconstruction (rafraîchissement du panneau) pendant une recherche : focus et curseur gardés
    const had = document.activeElement?.id === 'promptQ' ? document.activeElement : null;
    const sel = had ? [had.selectionStart, had.selectionEnd] : null;
    // dernière copie = celle prise juste avant un retour : bouton pour défaire ce retour
    const undo = cps[0] && cps[0].label.startsWith('retour avant') ? cps[0] : null;
    el.innerHTML = `<div class="promptsHead"><input id="promptQ" type="search" placeholder="${t('Chercher dans mes prompts…')}" spellcheck="false" value="${esc(promptQ)}"><small class="hint">${list.length} ${t('prompt(s)')}</small></div>${undo ? `<div class="cpUndo"><button data-a="undo">↷ ${t('Annuler le dernier retour')}</button></div>` : ''}<ul id="promptList" class="prompts"></ul>`;
    el.querySelector('[data-a=undo]')?.addEventListener('click', () => { goBack(id, undo).catch(e => toast(e.message, true)); });
    $('#promptQ').oninput = e => { promptQ = e.target.value; render(); };
    if (sel) { const i = $('#promptQ'); i.focus(); try { i.setSelectionRange(...sel); } catch { } }
    render();
  }
  // « Revenir avant cette demande » : fichiers qui changeraient, confirmation, retour (l'état actuel est copié avant)
  async function goBack(id, cp) {
    const d = await api('GET', `/api/sessions/${id}/checkpoints/${cp.at}`);
    if (!d.files.length) { toast(t('Rien à remettre : les fichiers sont déjà comme avant cette demande.')); return; }
    const ST = { A: t('retiré (créé depuis)'), M: t('remis'), D: t('remis (supprimé depuis)') };
    const lines = d.files.slice(0, 15).map(f => `• ${f.path} — ${ST[f.st] || f.st}`).join('\n') + (d.files.length > 15 ? `\n… ${t('et')} ${d.files.length - 15} ${t('autres')}` : '');
    if (!confirm(`${t('Remettre les fichiers comme juste avant cette demande ?')}\n\n${lines}\n\n${t('L’état actuel est copié avant : « Annuler le dernier retour » le remet. Git (index, branches, commits) n’est pas touché.')}`)) return;
    const r = await api('POST', `/api/sessions/${id}/checkpoints/${cp.at}/restore`);
    toast(`${t('Fichiers remis comme avant la demande')} (${r.files})`);
    loadChanges().catch(() => { }); if (tab === 'prompts') loadPrompts().catch(() => { });
  }
  F.showPrompts = () => setOpen(true, 'prompts');

  // ---------------------------------------------------------------- Mémoire (mémoire IA de la session)
  // La fiche écrite par Haiku pour cette session, rangée : le sujet en cours puis les sujets terminés, chacun avec
  // demande / où on en est / ensuite et ses observations groupées par type ; puis les autres sessions du dossier.
  const OBS = [['todo', '☐', 'À faire'], ['decision', '◆', 'Décisions'], ['fix', '✔', 'Corrections'], ['change', '✎', 'Changements'], ['discovery', '🔎', 'Découvertes'], ['preference', '★', 'Préférences']];
  const topicOpen = new Map(); // sujet ouvert / replié à la main (par défaut : seul le premier est ouvert)
  // Fiche du projet (lib/projectcard.js) : CLAUDE.md du projet (lu, modifiable) ; décisions et choses à faire du dossier
  let cardOpen = LS.get('csm.cardOpen', true);
  function renderCard(box, c, id) {
    if (!box) return;
    box.dataset.sid = id;
    const item = o => `<li><span class="mt">${esc(o.title)}</span>${o.body ? ` — ${esc(o.body)}` : ''}${o.session ? `<small>« ${esc(o.session)} »</small>` : ''}</li>`;
    box.classList.toggle('open', cardOpen);
    box.innerHTML = `<header><b>📋 ${t('Fiche du projet')}</b><small title="${esc(c.file)}">CLAUDE.md</small><span class="spacer"></span>
        <button type="button" data-a="edit">${c.exists ? t('Modifier') : t('Créer le CLAUDE.md')}</button></header>
      <div class="pbody">
        <div class="pmd">${c.exists ? '' : `<p class="hint">${t('Pas encore de CLAUDE.md : les consignes du projet que Claude lit au début de chaque session (conventions, commandes de test, pièges).')}</p>`}</div>
        ${c.decisions.length ? `<div class="mobs"><b>✅ ${t('Décisions du dossier')}</b><ul>${c.decisions.map(item).join('')}</ul></div>` : ''}
        ${c.todos.length ? `<div class="mobs"><b>☐ ${t('À faire dans ce dossier')}</b><ul>${c.todos.map(item).join('')}</ul></div>` : ''}
      </div>`;
    if (c.exists) box.querySelector('.pmd').append(window.renderMarkdown ? window.renderMarkdown(c.content) : Object.assign(document.createElement('pre'), { textContent: c.content }));
    box.querySelector('header b').onclick = () => { cardOpen = !cardOpen; LS.set('csm.cardOpen', cardOpen); box.classList.toggle('open', cardOpen); };
    box.querySelector('[data-a=edit]').onclick = () => {
      cardOpen = true; box.classList.add('open');
      const md = box.querySelector('.pmd');
      md.innerHTML = `<textarea class="pedit" spellcheck="false" rows="14"></textarea><div class="row"><span class="spacer"></span><button type="button" data-a="cancel">${t('Annuler')}</button><button type="button" class="primary" data-a="save">${t('Enregistrer')}</button></div>`;
      const ta = md.querySelector('textarea'); ta.value = c.content || '# ' + t('Projet') + '\n\n'; ta.focus();
      md.querySelector('[data-a=cancel]').onclick = () => renderCard(box, c, id);
      md.querySelector('[data-a=save]').onclick = async () => {
        try { await api('PUT', `/api/sessions/${id}/project`, { content: ta.value }); toast(t('CLAUDE.md enregistré')); renderCard(box, { ...c, exists: true, content: ta.value }, id); }
        catch (e) { toast(e.message, true); }
      };
    };
  }
  async function loadMemory() {
    const el = $('#tab-memory'), id = active, s = sessions.get(id);
    if (!s) { el.innerHTML = ''; return; }
    const cid = s.claudeSessionId;
    let d, card = null;
    try {
      [d, card] = await Promise.all([cid ? api('GET', `/api/memory/ai/session/${cid}?cwd=${encodeURIComponent(s.cwd || '')}`) : null,
        api('GET', `/api/sessions/${id}/project`).catch(() => null)]);
    } catch (e) { el.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
    if (id !== active) return;
    const fmt = ts => ts ? new Date(ts).toLocaleString(LANG === 'en' ? 'en-GB' : 'fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
    if (d && !d.enabled) { el.innerHTML = `<p class="hint">${t('Mémoire IA coupée (Réglages › Mémoire).')}</p>`; return; }
    const a = d?.analysis || {};
    const state = !d ? t('Pas encore de conversation dans cette session.')
      : a.running ? '⏳ ' + t('Analyse en cours…')
        : a.suspended ? '⚠ ' + t('Analyses suspendues après plusieurs échecs') + (a.lastError ? ` : ${a.lastError}` : '')
          : a.waiting ? '⏳ ' + t('Analyse prévue : 3 minutes après la dernière réponse de Claude (20 minutes au plus).')
            : d.topics.length ? '' : t('Aucune fiche pour l’instant : elle est écrite 3 minutes après une réponse de Claude (20 minutes au plus si la session travaille sans arrêt).');
    const obsHtml = obs => OBS.map(([k, ic, label]) => {
      const list = obs.filter(o => o.type === k);
      return list.length ? `<div class="mobs"><b>${ic} ${t(label)}</b><ul>${list.map(o => `<li><span class="mt">${esc(o.title)}</span>${o.body ? ` — ${esc(o.body)}` : ''}${o.files?.length ? `<small>${o.files.map(esc).join(', ')}</small>` : ''}</li>`).join('')}</ul></div>` : '';
    }).join('');
    const topic = (e, i) => {
      const opened = topicOpen.get(e.id) ?? i === 0;
      return `<section class="mtopic${opened ? ' open' : ''}" data-id="${esc(e.id)}">
        <header><b>${esc(e.title)}</b><small>${e.current ? t('sujet en cours') : t('sujet terminé')} · ${esc(fmt(e.updated))}${e.machine ? ' · ' + esc(e.machine) : ''}${e.branch ? ' · ' + esc(e.branch) : ''}</small></header>
        <div class="mbody">
          ${e.request ? `<h4>${t('Demande')}</h4><p>${esc(e.request)}</p>` : ''}
          <h4>${t('Où on en est')}</h4><p>${esc(e.state)}</p>
          ${e.next && e.next !== 'rien' ? `<h4>${t('Ensuite')}</h4><p class="mnext">${esc(e.next)}</p>` : ''}
          ${obsHtml(e.obs)}
        </div></section>`;
    };
    // fiche du projet en cours de modification : gardée telle quelle (sinon l'actualisation efface la saisie)
    const editing = $('#pcard')?.querySelector('textarea.pedit') && $('#pcard').dataset.sid === id ? $('#pcard') : null;
    el.innerHTML = `<section class="pcard" id="pcard"></section><div class="memHead"><small class="hint">${esc(state)}</small>${cid ? `<button type="button" data-a="now" title="${t('Analyse tout de suite la partie de la conversation pas encore analysée')}">${t('Analyser maintenant')}</button>` : ''}</div>
      ${d?.topics.length ? (d.topics.length > 1 ? `<h3>${d.topics.length} ${t('sujets dans cette session')}</h3>` : '') + d.topics.map(topic).join('') : ''}
      ${d?.others.length ? `<h3>${t('Dans ce dossier')}</h3><ul class="mothers">${d.others.map(o => `<li><b>${esc(o.title)}</b><small>${esc(fmt(o.updated))}${o.machine ? ' · ' + esc(o.machine) : ''}</small><p>${esc(o.state)}</p>${o.next && o.next !== 'rien' ? `<p class="mnext">${t('Ensuite')} : ${esc(o.next)}</p>` : ''}</li>`).join('')}</ul>` : ''}
      <p class="hint">${t('Corriger ou oublier une fiche : Réglages › Mémoire.')}</p>`;
    if (editing) $('#pcard').replaceWith(editing);
    else if (card) renderCard($('#pcard'), card, id); else $('#pcard')?.remove();
    el.querySelectorAll('.mtopic header').forEach(h => { h.onclick = () => { const sec = h.parentElement; topicOpen.set(sec.dataset.id, sec.classList.toggle('open')); }; });
    el.querySelector('[data-a=now]')?.addEventListener('click', async () => {
      try { await api('POST', `/api/memory/ai/analyze/${cid}`); toast(t('Analyse demandée')); } catch (err) { toast(err.message, true); }
      loadMemory().catch(() => { });
    });
  }
  F.showMemory = () => setOpen(true, 'memory');
  F.showPartyTab = () => setOpen(true, 'party');
  // party mode coupé : l'onglet « Débat » disparaît, Modifications le remplace
  F.panelTabFallback = () => { if (tab === 'party') setOpen(open, 'changes'); };

  window.addEventListener('csm:memai', e => { if (open && tab === 'memory' && e.detail === sessions.get(active)?.claudeSessionId) debounce1(loadMemory); });
  let memT; const debounce1 = fn => { clearTimeout(memT); memT = setTimeout(fn, 300); };


  async function loadUsage() {
    const el = $('#tab-usage');
    el.innerHTML = `<p class="hint">${t('Calcul…')}</p>`;
    try {
      const [mine, all] = await Promise.all([active ? api('GET', `/api/sessions/${active}/usage`) : null, api('GET', '/api/usage')]);
      const row = (label, u) => `<tr><td>${label}</td><td>${fmtN(u.in + u.cr + u.cw)}</td><td>${fmtN(u.out)}</td><td>${fmt$(u.cost)}</td></tr>`;
      const days = Object.entries(all.perDay).sort((a, b) => { const x = String(a), y = String(b); return x < y ? -1 : x > y ? 1 : 0; });
      const max = Math.max(1, ...days.map(([, v]) => v));
      el.innerHTML = `
        <h3>${t('Cette session')}</h3>
        ${mine ? `<table class="usage"><tr><th></th><th>${t('Entrée')}</th><th>${t('Sortie')}</th><th>${t('Équivalent API')}</th></tr>
          ${row(t('Total'), mine.total)}
          ${Object.entries(mine.models).map(([m, u]) => row(`<small>${esc(m)}</small>`, u)).join('')}</table>` : ''}
        <h3>${t('Toutes les sessions')}</h3>
        <table class="usage"><tr><th></th><th>${t('Entrée')}</th><th>${t('Sortie')}</th><th>${t('Équivalent API')}</th></tr>
          ${row(t('5 dernières heures'), all.h5)}${row(t('Aujourd’hui'), all.today)}${row(t('7 derniers jours'), all.d7)}</table>
        <div class="bars">${days.map(([d, v]) => `<div class="bar" title="${d} : ${fmtN(v)} tokens"><i style="height:${Math.round(v / max * 100)}%"></i><span>${d.slice(8)}</span></div>`).join('')}</div>
        <h3>${t('Sessions les plus gourmandes (7 jours)')}</h3>
        <ul class="topUse">${all.top.map(x => `<li><span>${esc(x.name)}</span><b>${fmt$(x.cost)}</b></li>`).join('')}</ul>
        <p class="hint">${t('Ce que ces tokens coûteraient via l’API payante, à titre indicatif : non facturé, inclus dans un abonnement Claude. Entrée = tokens lus, cache compris.')}</p>`;
    } catch (e) { el.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  }

  // ---------------------------------------------------------------- export de conversation
  F.exportConversation = async (s) => {
    const id = s.claudeSessionId || s.id;
    let r;
    try { r = await api('GET', `/api/history/${id}/export`); } catch (e) { return toast(e.message, true); }
    const name = (s.name || r.title || 'conversation').replace(/[^\w\- ]+/g, '').trim().slice(0, 60) || 'conversation';
    showMenu([
      [t('Enregistrer en Markdown (.md)'), () => download(`${name}.md`, r.markdown, 'text/markdown')],
      [t('Copier le Markdown'), () => clip.copy(r.markdown).then(() => toast(t('Copié')))],
      [t('Imprimer / PDF…'), () => printMarkdown(r.title, r.markdown)],
    ], ...lastMenuPos);
  };
  // Electron bloque les téléchargements : boîte native puis écriture par l'app ; navigateur : lien <a download>.
  async function download(name, text, type) {
    const n = window.csmNative;
    if (n?.pickSave && n.saveText) {
      const file = await n.pickSave(name).catch(() => null);
      if (!file) return;
      if (await n.saveText(file, text).catch(() => false)) toast(t('Enregistré'));
      else toast(t('Échec de l’enregistrement'), true);
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  // Rendu Markdown minimal (titres, code, listes, gras) pour l'impression — iframe sans script.
  function printMarkdown(title, md) {
    const blocks = md.split(/\n```/);
    const html = md.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])
      .replace(/```[\w-]*\n([\s\S]*?)```/g, (_, c) => `<pre>${c}</pre>`)
      .replace(/^### (.*)$/gm, '<h3>$1</h3>').replace(/^## (.*)$/gm, '<h2>$1</h2>').replace(/^# (.*)$/gm, '<h1>$1</h1>')
      .replace(/^&gt; (.*)$/gm, '<blockquote>$1</blockquote>').replace(/^- (.*)$/gm, '<li>$1</li>')
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\n{2,}/g, '<br><br>');
    void blocks;
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
    f.sandbox = 'allow-modals allow-same-origin';
    document.body.appendChild(f);
    f.srcdoc = `<!doctype html><meta charset="utf-8"><title>${esc(title)}</title><style>body{font:13px/1.55 -apple-system,Segoe UI,sans-serif;max-width:780px;margin:24px auto;color:#111}h1{font-size:22px}h2{font-size:15px;margin-top:22px;border-bottom:1px solid #ddd}pre,code{font-family:Consolas,Menlo,monospace;font-size:12px}pre{background:#f5f5f5;padding:8px;white-space:pre-wrap}blockquote{color:#666;margin:0}li{margin-left:18px}</style>${html}`;
    // pilotage web : cadre isolé, le navigateur y refuse l'impression
    f.onload = () => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch { f.remove(); toast(t('Impression indisponible depuis le navigateur : exporte la conversation, ou imprime depuis la machine.'), true); return; } setTimeout(() => f.remove(), 60000); };
  }

  // ---------------------------------------------------------------- groupe
  F.setGroup = async id => {
    const s = sessions.get(id); if (!s) return;
    const existing = groupNames();
    const g = await askName(t('Groupe de la session'), s.group || '', (existing.length ? `${t('Groupes existants')} : ${existing.join(', ')}. ` : '') + t('« Parent/Enfant » pour un sous-groupe.') + ' ' + t('« - » pour retirer la session de son groupe.'), true);
    if (g === null) return;
    api('POST', `/api/sessions/${id}/meta`, { group: g.trim() === '-' ? '' : gClean(g) }).catch(e => toast(e.message, true));
  };

  // ---------------------------------------------------------------- rafraîchissements
  window.addEventListener('csm:active', debounce(refresh, 150));
  window.addEventListener('csm:session', e => {
    const { prev, s } = e.detail;
    // fin d'un tour de Claude : les fichiers ont pu changer
    if (s.id === active && prev && prev.status !== s.status && (s.status === 'idle' || s.status === 'attention') && !busy) refresh();
  });
  setInterval(() => { if (document.visibilityState === 'visible') loadChanges().catch(() => { }); }, 20000);
  function debounce(fn, ms) { let h; return () => { clearTimeout(h); h = setTimeout(fn, ms); }; }
  window.addEventListener('csm:ready', () => setOpen(open));
})();

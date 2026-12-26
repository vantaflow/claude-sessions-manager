'use strict';
// Tableau des sessions en colonnes (3.113, Ctrl+Alt+J ou bouton de la barre latérale) : à la place du terminal, comme
// le party mode. Colonnes : attend ta réponse, travaille, à relire (au repos avec des modifications non committées),
// terminée (au repos, rien à committer), au repos (veille, pause, arrêtée). Carte : nom, groupe, message, branche,
// fichiers et lignes modifiés, dernier résultat des tests. Clic : ouvre la session.
(() => {
  const F = window.csmFeatures || (window.csmFeatures = {});
  const view = $('#boardView'), cols = $('#boardCols');
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  let data = [], timer = null;
  const shown = () => !view.hidden;

  const COLS = [
    ['attention', 'Attend ta réponse', '⏸'], ['working', 'Travaille', '⏳'], ['review', 'À relire', '🔍'], ['done', 'Terminée', '✓'], ['rest', 'Au repos', '☾'],
  ];
  function column(x) {
    const s = sessions.get(x.id) || x;
    if (s.status === 'attention') return 'attention';
    if (s.status === 'working' || s.status === 'starting') return 'working';
    if (!x.alive || x.sleeping || x.paused || s.status === 'exited') return 'rest';
    return x.git?.files ? 'review' : 'done';
  }
  function ago(ts) {
    if (!ts) return '';
    const m = Math.round((Date.now() - ts) / 60000);
    if (m < 1) return t('à l’instant');
    if (m < 60) return m + ' min';
    if (m < 1440) return Math.round(m / 60) + ' h';
    return Math.round(m / 1440) + ' ' + t('j');
  }
  function testsBadge(ts) {
    if (!ts) return '';
    if (!ts.done) return '<span class="bdRun">⏳ ' + t('tests') + '</span>';
    return ts.code === 0 ? '<span class="bdOk">✓ ' + t('tests') + '</span>' : '<span class="bdKo">✗ ' + t('tests') + '</span>';
  }
  function gitBadges(g) {
    if (!g) return '';
    let h = '<span title="' + esc(g.repo) + '">⎇ ' + esc(g.branch) + '</span>';
    if (g.files) h += '<span>' + g.files + ' ' + t(g.files > 1 ? 'fichiers' : 'fichier') + '</span><span class="bdAdd">+' + g.add + '</span><span class="bdDel">−' + g.del + '</span>';
    return h;
  }
  function card(x) {
    const s = sessions.get(x.id) || x;
    const msg = s.status === 'attention' ? s.message || x.message : '';
    return '<li class="bdCard" data-id="' + esc(x.id) + '" tabindex="0"><b>' + esc(s.name || x.name) + '</b>'
      + (x.group ? '<small class="bdGroup">' + esc(x.group) + '</small>' : '')
      + (msg ? '<p class="bdMsg">' + esc(msg) + '</p>' : '')
      + '<div class="bdMeta">' + gitBadges(x.git) + testsBadge(x.tests) + (x.queue ? '<span>' + x.queue + ' ' + t('en file') + '</span>' : '')
      + '<span class="bdAgo">' + ago(s.lastActivity || x.lastActivity) + '</span></div></li>';
  }
  function columnHtml([k, label, ic], items) {
    const sorted = [...items];
    sorted.sort((a, b) => (b.lastActivity || 0) - (a.lastActivity || 0));
    const body = sorted.map(card).join('') || '<li class="bdEmpty">' + t('Aucune') + '</li>';
    return '<section class="bdCol bd-' + k + '"><h3>' + ic + ' ' + t(label) + ' <small>' + items.length + '</small></h3><ul>' + body + '</ul></section>';
  }
  function render() {
    if (!shown()) return;
    const by = Object.fromEntries(COLS.map(c => [c[0], []]));
    for (const x of data) by[column(x)].push(x);
    cols.innerHTML = COLS.map(c => columnHtml(c, by[c[0]])).join('');
    cols.querySelectorAll('.bdCard').forEach(li => {
      const go = () => { hide(); select(li.dataset.id); };
      li.onclick = go; li.onkeydown = e => { if (e.key === 'Enter') go(); };
    });
  }
  // « Où en est-on » (lib/topics.js) : chaque sujet et son étape ; sur le serveur, une proposition s'approuve dans Mon compte
  const STEP = { fix: ['bad', 'À corriger'], approve: ['ask', 'À approuver'], testing: ['run', 'En test'], work: ['off', 'En cours'], merged: ['off', 'Fusionné'], live: ['ok', 'En ligne'] };
  const account = document.documentElement.dataset.compte;
  function topicHtml(x, here) {
    const [cls, label] = STEP[x.state], step = x.state === 'merged' && here ? 'Bientôt en ligne' : label;
    const url = x.state === 'approve' && here && account && x.branch.startsWith('vps/') ? account : x.url, title = esc(x.title) + (x.n ? ' <small>#' + x.n + '</small>' : '');
    const why = x.reasons.slice(0, 3).map(r => '<p>' + esc(r.title) + ' : ' + esc(r.text) + '</p>').join('');
    return '<li><span class="tpStep ' + cls + '">' + t(step) + '</span><div>' + (url ? '<a href="' + esc(url) + '" target="_blank" rel="noopener">' + title + '</a>' : '<b>' + title + '</b>') + why + '</div><small class="tpAgo">' + ago(x.at) + '</small></li>';
  }
  function repoHtml(r) {
    const list = r.error ? '<p class="err">' + esc(t(r.error)) + '</p>' : '<ul>' + r.topics.map(x => topicHtml(x, r.here)).join('') + '</ul>';
    return '<details open><summary>' + t('Où en est-on') + ' <small>' + esc(r.repo.split('/')[1]) + ' · ' + t('vu') + ' ' + ago(r.at) + '</small></summary>' + list + '</details>';
  }
  async function loadTopics(fresh) {
    const el = $('#boardTopics'); let list; try { list = await api('GET', '/api/topics' + (fresh ? '?fresh=1' : '')); } catch { return; } // garde ce qui est affiché
    const shut = !!el.querySelector('details:not([open])');
    el.innerHTML = list.map(repoHtml).join('');
    if (shut) el.querySelectorAll('details').forEach(d => { d.open = false; });
  }
  async function load() {
    try { data = await api('GET', '/api/board'); } catch (e) { cols.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
    render();
  }
  function show() {
    window.csmFeatures.partyHide?.(); window.csmFeatures.chantierHide?.(); window.csmFeatures.hubHide?.();
    view.hidden = false; document.body.classList.add('boardOn');
    load().catch(() => { }); loadTopics().catch(() => { });
    clearInterval(timer); timer = setInterval(() => { if (shown() && !document.hidden) { load().catch(() => { }); loadTopics().catch(() => { }); } }, 15000);
  }
  function hide() {
    if (!shown()) return;
    view.hidden = true; document.body.classList.remove('boardOn'); clearInterval(timer);
    requestAnimationFrame(() => { try { fitAll(true); } catch { /* aucun terminal */ } });
  }
  F.toggleBoard = () => (shown() ? hide() : show());
  F.boardHide = hide;
  F.boardRender = () => render(); // état d'une session changé (public/app.js) : carte déplacée sans attendre
  $('#btnBoard').onclick = () => F.toggleBoard();
  $('#boardClose').onclick = hide;
  $('#boardRefresh').onclick = () => { load().catch(() => { }); loadTopics(true).catch(() => { }); };
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && shown() && !document.querySelector('dialog[open]')) { e.preventDefault(); hide(); } });
})();

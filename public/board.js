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
  const ago = ts => { if (!ts) return ''; const m = Math.round((Date.now() - ts) / 60000); return m < 1 ? t('à l’instant') : m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} ${t('j')}`; };
  function card(x) {
    const s = sessions.get(x.id) || x, g = x.git, ts = x.tests;
    const tests = ts && ts.done ? (ts.code === 0 ? `<span class="bdOk">✓ ${t('tests')}</span>` : `<span class="bdKo">✗ ${t('tests')}</span>`) : ts ? `<span class="bdRun">⏳ ${t('tests')}</span>` : '';
    return `<li class="bdCard" data-id="${esc(x.id)}" tabindex="0">
      <b>${esc(s.name || x.name)}</b>${x.group ? `<small class="bdGroup">${esc(x.group)}</small>` : ''}
      ${s.status === 'attention' && (s.message || x.message) ? `<p class="bdMsg">${esc(s.message || x.message)}</p>` : ''}
      <div class="bdMeta">${g ? `<span title="${esc(g.repo)}">⎇ ${esc(g.branch)}</span>${g.files ? `<span>${g.files} ${t(g.files > 1 ? 'fichiers' : 'fichier')}</span><span class="bdAdd">+${g.add}</span><span class="bdDel">−${g.del}</span>` : ''}` : ''}
        ${tests}${x.queue ? `<span>${x.queue} ${t('en file')}</span>` : ''}<span class="bdAgo">${ago(s.lastActivity || x.lastActivity)}</span></div></li>`;
  }
  function render() {
    if (!shown()) return;
    const by = Object.fromEntries(COLS.map(c => [c[0], []]));
    for (const x of data) by[column(x)].push(x);
    cols.innerHTML = COLS.map(([k, label, ic]) => `<section class="bdCol bd-${k}"><h3>${ic} ${t(label)} <small>${by[k].length}</small></h3>
      <ul>${by[k].sort((a, b) => (b.lastActivity || 0) - (a.lastActivity || 0)).map(card).join('') || `<li class="bdEmpty">${t('Aucune')}</li>`}</ul></section>`).join('');
    cols.querySelectorAll('.bdCard').forEach(li => {
      const go = () => { hide(); select(li.dataset.id); };
      li.onclick = go; li.onkeydown = e => { if (e.key === 'Enter') go(); };
    });
  }
  async function load() {
    try { data = await api('GET', '/api/board'); } catch (e) { cols.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
    render();
  }
  function show() {
    window.csmFeatures.partyHide?.();
    view.hidden = false; document.body.classList.add('boardOn');
    load().catch(() => { });
    clearInterval(timer); timer = setInterval(() => { if (shown() && !document.hidden) load().catch(() => { }); }, 15000);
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
  $('#boardRefresh').onclick = () => load().catch(() => { });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && shown() && !document.querySelector('dialog[open]')) { e.preventDefault(); hide(); } });
})();

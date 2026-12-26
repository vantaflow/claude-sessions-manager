'use strict';
// Écran « Savoir » (lib/hub) : ajouter ses dossiers (avec aperçu de ce qui sera lu), chercher, poser une question. Tout ce
// qui vient des documents est inséré en texte, jamais en HTML.
(() => {
  const F = window.csmFeatures || (window.csmFeatures = {});
  const view = $('#hubView'), body = $('#hubBody');
  let state = null, src = '', timer = null, seq = 0;
  const shown = () => !view.hidden;
  function el(tag, props = {}, kids = []) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'text') e.textContent = v;
      else if (k === 'class') e.className = v;
      else if (k.startsWith('on')) e[k] = v;
      else if (v !== false && v !== null && v !== undefined) e.setAttribute(k, v === true ? '' : v);
    }
    e.append(...kids.filter(Boolean));
    return e;
  }
  const button = (text, onclick, props = {}) => el('button', { type: 'button', text, onclick, ...props });
  const size = n => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} ${t('Ko')}` : `${(n / 1e6).toFixed(1)} ${t('Mo')}`);
  const LOCALE = LANG === 'en' ? 'en-GB' : 'fr-FR';
  const day = ms => (ms ? new Date(ms).toLocaleDateString(LOCALE) : '');
  const failed = e => toast(t(e.message), true);

  // ---------------------------------------------------------------- dossiers
  const WHY = { secret: 'avec un mot de passe ou une clé dans leur nom', big: 'trop gros', type: 'd’un type non lu (images, vidéos…)', link: 'qui sont des liens', cloud: 'restés dans iCloud', git: 'projet que git n’a pas pu lire', over: 'au-delà de la limite' };
  const skippedText = s => Object.entries(WHY).filter(([k]) => s?.[k]).map(([k, l]) => `${s[k]} ${t(l)}`).join(' · ');
  async function pick(after) {
    const from = state?.folders[0]?.path || '';
    const dir = window.csmNative ? await window.csmNative.pickFolder(from) : (await api('POST', '/api/pick-folder', { initial: from }).catch(() => ({}))).path;
    if (dir) await preview(dir, after);
  }
  // after : écran suivant (assistant, public/hubstart.js) au lieu de l'accueil
  async function preview(dir, after = render) {
    let r; try { r = await api('POST', '/api/hub/folders/check', { path: dir }); } catch (e) { failed(e); return; }
    const box = el('section', { class: 'chCard', id: 'hubPreview' }, [
      el('h3', { text: `${t('Ajouter')} « ${r.name} » ?` }),
      el('p', { text: r.files ? `${r.files} ${t('documents seront lus')} (${size(r.size)}).` : t('Aucun document lisible dans ce dossier.') }),
      r.samples.length ? el('ul', { class: 'hubSamples' }, r.samples.map(s => el('li', { text: s }))) : null,
      skippedText(r.skipped) ? el('p', { class: 'hint', text: `${t('Pas lus')} : ${skippedText(r.skipped)}.` }) : null,
      el('p', { class: 'hint', text: t('Tout reste sur cet ordinateur. Des extraits partent chez Claude seulement quand tu lui poses une question, ou quand une session cherche dans ton Savoir.') }),
      el('div', { class: 'row' }, [
        r.files && !r.already ? button(t('Ajouter ce dossier'), async e => {
          e.currentTarget.disabled = true;
          try { state = await api('POST', '/api/hub/folders/add', { path: r.path }); toast(t('Dossier ajouté : lecture en cours')); } catch (error_) { failed(error_); }
          after();
        }, { class: 'primary', id: 'hubAdd' }) : null,
        r.already ? el('span', { class: 'hint', text: t('Déjà dans ton Savoir.') }) : null,
        button(t('Annuler'), () => after())]),
    ]);
    body.replaceChildren(box);
  }
  function folderState(f) {
    if (f.error) return t(f.error);
    return f.files === undefined ? t('lecture en cours…') : `${f.files} ${t('documents')}`;
  }
  // ---------------------------------------------------------------- en ligne
  const ONLINE = { sending: 'envoi en cours', ok: 'à jour', full: 'place pleine sur le serveur', waiting: 'le serveur est occupé, nouvel essai automatique', off: 'serveur injoignable ou mémoire en ligne coupée', error: 'erreur d’envoi, nouvel essai automatique', idle: 'en attente' };
  const anyOnline = () => state.folders.some(f => f.online);
  function onlineText() {
    const o = state.online, left = o.left ? ` (${o.left} ${t('restants')})` : '';
    return `${t('Sur ton serveur')} : ${o.docs} ${t('documents')}, ${t(ONLINE[o.state] || ONLINE.idle)}${left}.` + (o.kept ? ` ${o.kept} ${t('gardés ici : projet Azure DevOps ou mot interdit.')}` : '');
  }
  const WARN = () => `${t('Ton serveur pourra lire ces documents')} (${state.online.host}). ${t('Tu pourras les chercher depuis tes autres ordinateurs et depuis tes autres IA. Les mots de passe reconnus sont masqués, et les projets Azure DevOps ne partent jamais.')}`;
  async function setOnline(p, on) { state = await api('POST', '/api/hub/folders/online', { path: p, on }); }
  function onlineBox(f) {
    if (!state.online?.offered && !f.online) return null;
    const c = el('input', { type: 'checkbox', checked: f.online });
    c.onchange = async () => {
      if (c.checked && !confirm(`${t('Mettre aussi sur ton serveur')} « ${f.name} » ?\n\n${WARN()}`)) { c.checked = false; return; }
      try { await setOnline(f.path, c.checked); } catch (e) { failed(e); }
      showFolders();
    };
    return el('label', { class: 'hubNet' }, [c, el('span', { text: t('Aussi sur mon serveur') })]);
  }
  // mots interdits : un document qui en contient un reste sur l'ordinateur
  function neverBox() {
    const i = el('input', { type: 'text', id: 'hubNever', value: state.online.never.join(', '), placeholder: t('ex. nom d’un client, confidentiel'), autocomplete: 'off', spellcheck: 'false' });
    i.onchange = async () => { try { state = await api('POST', '/api/hub/folders/never', { words: i.value.split(',') }); toast(t('Mots enregistrés')); } catch (e) { failed(e); } };
    return el('label', { class: 'hubNever' }, [el('span', { text: t('Ne jamais envoyer un document qui contient (mots séparés par des virgules)') }), i]);
  }
  function folderRow(f) {
    return el('li', {}, [el('div', {}, [el('b', { text: f.name }), el('small', { class: 'hint', text: folderState(f) }), el('small', { class: 'hint hubPath', text: f.path }), onlineBox(f)]),
      button(t('Retirer'), async () => {
        if (!confirm(`${t('Retirer de ton Savoir')} « ${f.name} » ? ${t('Tes fichiers ne sont pas touchés.')}`)) return;
        try { state = await api('POST', '/api/hub/folders/remove', { path: f.path }); } catch (e) { failed(e); }
        render();
      })]);
  }
  const folders = open => el('details', { class: 'hubFolders', open }, [el('summary', { text: `${t('Mes dossiers')} (${state.folders.length})` }), el('ul', { id: 'hubFolderList' }, state.folders.map(folderRow)),
    state.online?.offered || anyOnline() ? el('div', { class: 'hubNetBox' }, [el('p', { class: 'hint', id: 'hubNetState', text: onlineText(), hidden: !anyOnline() }), neverBox()]) : null,
    el('div', { class: 'row' }, [button(t('Ajouter un dossier…'), () => { pick().catch(failed); }), button(t('Assistant'), () => { F.hubStart(tools).catch(failed); }), state.folders.length ? button(t('Relire maintenant'), async () => { try { state = await api('POST', '/api/hub/refresh'); render(); } catch (e) { failed(e); } }) : null])]);

  // ---------------------------------------------------------------- recherche et question
  const KIND = { file: 'document', memory: 'mémoire', conv: 'conversation', page: 'page' };
  async function openItem(h, li) {
    if (h.source === 'page') { await pages(h.id.slice(2)); return; }
    const old = li.querySelector('.hubFull');
    if (old) { old.remove(); return; }
    let r; try { r = await api('GET', '/api/hub/item/' + h.id); } catch (e) { failed(e); return; }
    li.append(el('div', { class: 'hubFull' }, [el('pre', { text: r.text }), r.path ? button(t('Copier le chemin'), () => navigator.clipboard.writeText(r.path).then(() => toast(t('Chemin copié'))).catch(failed)) : null]));
  }
  function hit(h) {
    const li = el('li', { class: 'hubHit', 'data-id': h.id });
    li.append(el('button', { type: 'button', class: 'hubOpen', onclick: () => { openItem(h, li).catch(failed); } }, [
      el('b', { text: (h.n ? `[${h.n}] ` : '') + h.title }), el('small', { class: 'hint', text: [t(KIND[h.source] || 'document'), h.project, h.online ? h.machine || t('serveur') : '', day(h.date)].filter(Boolean).join(' · ') }), el('span', { text: h.excerpt })]));
    return li;
  }
  const results = () => $('#hubResults');
  const nothing = () => el('p', { class: 'hint', text: t('Rien trouvé. Essaie d’autres mots, ou ajoute un dossier.') });
  const wrong = e => el('p', { class: 'err', text: t(e.message) });
  const hitList = list => el('ul', { class: 'hubHits' }, list.map(hit));
  // réponse d'une recherche dépassée, ou écran changé : ignorée
  function answerTo(my, nodes) { if (my === seq) results()?.replaceChildren(...nodes); }
  function answerNodes(r) {
    if (!r.answer) return [nothing()];
    const text = el('p', { text: r.answer });
    if (!r.sources.length) return [el('section', { class: 'chCard', id: 'hubAnswer' }, [text, el('small', { class: 'hint', text: t('Réponse sans source : à vérifier.') })])];
    return [el('section', { class: 'chCard', id: 'hubAnswer' }, [text]), el('h4', { text: t('Sources') }), hitList(r.sources)];
  }
  async function find(q) {
    const my = ++seq;
    if (!q.trim()) { results().replaceChildren(); return; }
    let shownNow;
    try {
      const list = await api('GET', `/api/hub/search?q=${encodeURIComponent(q)}&src=${src}`);
      shownNow = [list.length ? hitList(list) : nothing()];
    } catch (e) { shownNow = [wrong(e)]; }
    answerTo(my, shownNow);
  }
  async function ask(q, btn) {
    if (!q.trim()) { $('#hubQ').focus(); return; }
    const my = ++seq;
    btn.disabled = true;
    results().replaceChildren(el('p', { class: 'hint', text: t('Claude lit les passages trouvés…') }));
    try { answerTo(my, answerNodes(await api('POST', '/api/hub/ask', { q }))); } catch (e) { answerTo(my, [wrong(e)]); }
    btn.disabled = false;
  }
  function searchBox() {
    let wait = null;
    const q = el('input', { id: 'hubQ', type: 'search', placeholder: t('Chercher, ou poser une question'), autocomplete: 'off', spellcheck: 'false', 'aria-label': t('Chercher, ou poser une question') });
    q.oninput = () => { clearTimeout(wait); wait = setTimeout(() => { find(q.value).catch(failed); }, 250); };
    const go = button(t('Demander à Claude'), () => { clearTimeout(wait); ask(q.value, go).catch(failed); }, { class: 'primary', id: 'hubAsk', title: t('Répond avec tes documents et ta mémoire, en citant ses sources. Compte dans ton quota Claude.') });
    q.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); go.click(); } };
    const only = el('select', { 'aria-label': t('Où chercher') }, [['', 'Partout'], ['file', 'Mes documents'], ['memory', 'Mémoire des sessions'], ['conv', 'Conversations'], ['page', 'Pages']].map(([v, l]) => el('option', { value: v, text: t(l), selected: v === src })));
    only.onchange = () => { src = only.value; find(q.value).catch(failed); };
    return el('div', { class: 'row hubSearch' }, [q, only, go]);
  }
  // onglets : chercher, ou lire les pages (public/hubwiki.js)
  function tabs(on) {
    const tab = (id, text, go) => button(t(text), go, { role: 'tab', id, 'aria-selected': String(id === on), class: id === on ? 'on' : '' });
    return el('div', { class: 'row hubTabs', role: 'tablist' }, [tab('hubTabFind', 'Chercher', () => render()), tab('hubTabPages', 'Pages', () => pages().catch(failed))]);
  }
  async function pages(slug) {
    seq++;
    body.replaceChildren(tabs('hubTabPages'), el('div', { id: 'hubPages' }));
    await (slug ? F.hubPageOpen(tools, slug) : F.hubPages(tools));
  }
  function render() {
    const none = !state.folders.length, cloud = state.cloud?.on; // cloud : Kalyxo hébergé, documents déjà en ligne
    if (none && !cloud && src === 'file') src = '';
    body.replaceChildren(...[
      tabs('hubTabFind'), cloud ? el('p', { class: state.cloud.error ? 'err' : 'hint', id: 'hubCloud', text: state.cloud.error ? t(state.cloud.error) : t('Cherche dans les documents et la mémoire que tes ordinateurs ont mis en ligne.') }) : null, none && !cloud ? el('section', { class: 'chCard', id: 'hubWelcome' }, [el('h3', { text: t('Retrouve tout ce que tu sais') }), el('p', { text: t('Ajoute tes dossiers de notes, de documentation ou de projets. Tu pourras y chercher, et poser tes questions à Claude, qui répond en citant tes documents.') }),
        el('div', { class: 'row' }, [button(t('Créer mon Savoir, étape par étape'), () => { F.hubStart(tools).catch(failed); }, { class: 'primary', id: 'hubStart' }), button(t('Choisir un dossier…'), () => { pick().catch(failed); }, { id: 'hubPick' })])]) : null,
      searchBox(), el('div', { id: 'hubResults', 'aria-live': 'polite' }), none && !cloud ? null : folders(false),
    ].filter(Boolean));
    $('#hubQ')?.focus();
  }
  function showFolders() {
    $('#hubFolderList')?.replaceChildren(...state.folders.map(folderRow));
    const net = $('#hubNetState'); if (net) { net.textContent = onlineText(); net.hidden = !anyOnline(); }
  }
  async function load() { state = await api('GET', '/api/hub'); }
  // nombre de documents tenu à jour, sans toucher à la recherche en cours
  async function tick() {
    if (!shown() || document.hidden || !$('#hubFolderList')) return;
    await load();
    showFolders();
  }
  // outils donnés à l'assistant de création (public/hubstart.js)
  const tools = { body, el, button, failed, pick, preview, answerNodes, neverBox, setOnline, warn: WARN, home: () => render(), load, state: () => state };
  function show() {
    F.partyHide?.(); F.boardHide?.(); F.chantierHide?.();
    view.hidden = false; document.body.classList.add('hubOn');
    if ($('#hubQ')?.value) $('#hubQ').focus(); // recherche en cours gardée
    else load().then(render).catch(e => { body.replaceChildren(el('p', { class: 'err', text: t(e.message) })); });
    clearInterval(timer); timer = setInterval(() => { tick().catch(() => { }); }, 3000);
  }
  function hide() {
    if (!shown()) return;
    view.hidden = true; document.body.classList.remove('hubOn'); clearInterval(timer);
    requestAnimationFrame(() => { try { fitAll(true); } catch { /* aucun terminal */ } });
  }
  F.openHub = show; F.hubHide = hide; F.hubPreview = preview;
  $('#hubClose').onclick = hide;
  $('#memHub').onclick = () => { $('#dlgSettings').close(); show(); };
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && shown() && !document.querySelector('dialog[open]')) { e.preventDefault(); hide(); } });
})();

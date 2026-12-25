'use strict';
// Menu d'une session : « Continuer sur le serveur… », « Reprendre ici », « Voir sur le serveur » (lib/serverlink.js).
(() => {
  if ('serveur' in document.documentElement.dataset) return; // déjà sur le serveur
  const F = window.csmFeatures = window.csmFeatures || {};
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const fail = e => toast(t(e.message), true);
  let link = { app: '', login: '' };
  const refresh = () => api('GET', '/api/serverlink').then(l => { link = l; }).catch(() => { });
  window.addEventListener('csm:ready', refresh);
  window.addEventListener('csm:online', refresh);
  setInterval(refresh, 10 * 60e3);

  const pickDir = async () => (window.csmNative ? window.csmNative.pickFolder('') : (await api('POST', '/api/pick-folder', { initial: '' }).catch(() => ({}))).path);
  const noteOf = r => {
    if (r.company) return `· ${t('dépôt d’entreprise')}`;
    return r.plain ? `· ${t('dossier')} · ${r.dir}` : r.dir;
  };
  // un avertissement en une ligne : projet, raison, fichiers (les premiers, puis le nombre total)
  function warningText(w) {
    const more = w.count > w.files.length ? `… ${w.count}` : '', passages = w.lines ? `, ${w.lines} ${t('passages')}` : '';
    return (w.repo ? w.repo + ' : ' : '') + t(w.what) + (w.files.length ? ` (${w.files.join(', ')}${more}${passages})` : '');
  }
  // réponse avec ses détails (fichiers en cause, confirmation possible)
  async function post(url, body) {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSM-Token': TOKEN, 'X-CSM-Unlock': window.csmUnlockHeader?.() || '', 'X-CSM-Master': window.csmMaster?.ticket || '' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || r.statusText), j);
    return j;
  }
  async function open(id) {
    let plan; try { plan = await api('GET', `/api/serverlink/${id}/plan`); } catch (e) { fail(e); return; }
    const boxes = [], rows = el('div', { className: 'slRepos' });
    const addRepo = (r, checked) => {
      const box = el('input', { type: 'checkbox', checked });
      boxes.push({ r, box }); rows.append(el('label', { className: 'check', title: r.dir }, box, el('span', {}, r.name, ' ', el('small', { textContent: noteOf(r) }))));
    };
    for (const r of plan.repos) addRepo(r, r.first && !r.company);
    if (!boxes.length) rows.append(el('p', { className: 'hint', textContent: t('Aucun dossier trouvé dans cette session : seule la discussion part. Ajoute ceux dont Claude a besoin.') }));
    const more = el('button', { type: 'button', textContent: t('Ajouter un dossier…') });
    more.onclick = async () => {
      const dir = await pickDir();
      const old = boxes.find(b => b.r.dir === dir);
      if (old) old.box.checked = true; else if (dir) addRepo({ dir, name: dir.split(/[\\/]/).filter(Boolean).pop(), company: false }, true);
      if (dir) again();
    };
    const radio = (value, text, checked) => { const i = el('input', { type: 'radio', name: 'slTalk', value, checked }); return { i, row: el('label', { className: 'check' }, i, el('span', { textContent: text })) }; };
    const full = radio('full', t('Conversation complète (conseillé) : le même historique des deux côtés, tenu à jour ici. Tout part, y compris ce que Claude a lu (mémoire, fichiers, résultats de commandes)'), true);
    const clean = radio('clean', t('Copie nettoyée : tes demandes et les réponses, sans les mots ci-dessous ni les secrets. L’historique n’est pas commun'), false);
    const words = el('input', { value: plan.words.join(', '), spellcheck: false, autocomplete: 'off' }), msg = el('p', { className: 'hint warn', role: 'alert' });
    const no = el('button', { type: 'button', textContent: t('Annuler') }), ok = el('button', { type: 'button', className: 'primary', textContent: t('Envoyer') });
    const dlg = el('dialog', { className: 'slDlg' }, el('h2', { textContent: `${t('Continuer sur le serveur')} : ${plan.name}` }),
      el('p', { className: 'hint', textContent: t('Elle continue même ordinateur éteint, avec le compte Claude connecté sur le serveur. Ici, elle est mise en pause, intacte.') }),
      el('fieldset', {}, el('legend', { textContent: t('Projets et dossiers à envoyer') }), rows, more),
      el('fieldset', {}, el('legend', { textContent: t('Discussion') }), full.row, clean.row),
      el('label', {}, t('Mots à garder sur l’ordinateur (séparés par des virgules)'), words), msg, el('menu', {}, no, ok));
    let accept = '';
    const again = () => { accept = ''; ok.textContent = t('Envoyer'); msg.textContent = ''; };
    dlg.addEventListener('change', again);
    no.onclick = () => dlg.close();
    ok.onclick = async () => {
      ok.disabled = no.disabled = true; msg.textContent = t('Envoi en cours…');
      try {
        const r = await post(`/api/serverlink/${id}/send`, { repos: boxes.filter(b => b.box.checked).map(b => b.r.dir), full: full.i.checked, words: words.value.split(','), accept });
        dlg.close(); toast(t('Session envoyée : elle continue sur le serveur') + (r.removed ? ` (${r.removed} ${t('passage(s) retiré(s)')})` : '') + (r.skipped.length ? ` — ${t('non envoyés :')} ${r.skipped.slice(0, 5).join(', ')}${r.skipped.length > 5 ? '…' : ''}` : '') + (r.late ? ` — ${t('elle termine ici la demande en cours')}` : ''));
      } catch (e) {
        const lines = (e.warnings || []).map(warningText);
        msg.replaceChildren(t(e.message), ...lines.flatMap(l => [el('br'), '• ' + l]), ...(e.confirm ? [el('br'), t('Tu choisis : envoyer quand même, ou décocher ce dossier.')] : []));
        if (e.confirm) { accept = e.confirm; ok.textContent = t('Envoyer quand même'); }
      } finally { ok.disabled = no.disabled = false; }
    };
    dlg.addEventListener('close', () => dlg.remove());
    document.body.append(dlg); dlg.showModal();
  }
  const broughtBack = r => toast([r.branches.length ? `${t('Session revenue. Code du serveur dans une branche à part :')} ${r.branches.map(b => b.branch).join(', ')}` : t('Session revenue.'), ...(r.files || []).filter(f => f.added.length).map(f => `${f.added.length} ${t('fichier(s) dans')} ${f.dir}.`), t('Appuie sur Entrée pour donner la suite à Claude.'), ...r.failed.map(f => `${t('non intégré :')} ${f.name}`), r.rest.length ? `${t('resté sur le serveur :')} ${r.rest.join(', ')}` : ''].filter(Boolean).join(' '));
  async function bring(id) {
    toast(t('Retour en cours…'));
    try { const r = await post(`/api/serverlink/${id}/bring`, {}); broughtBack(r); } catch (e) { fail(e); }
  }
  // Historique : partie « Sur le serveur », chargée à l'ouverture ; un appui ouvre la conversation en lecture seule
  const box = document.querySelector('#histServer'), find = document.querySelector('#histSearch');
  let talks = [], opened = 0;
  async function readTalk(h) {
    let r; try { r = await api('GET', `/api/serverlink/talks/${h.id}`); } catch (e) { fail(e); return; }
    const text = el('pre', { textContent: r.text || t('Conversation vide.'), tabIndex: 0 }), close = el('button', { type: 'button', textContent: t('Fermer') });
    const take = el('button', { type: 'button', className: 'primary', textContent: t('Reprendre ici…'), title: t('Choisis le dossier d’ici où elle continue. Rien n’y est remplacé, et le dossier du serveur ne change pas.') }), msg = el('p', { className: 'hint warn', role: 'alert' });
    const dlg = el('dialog', { className: 'talkDlg' }, el('h2', { textContent: r.title || h.title }), el('p', { className: 'hint', textContent: t('Conversation du serveur, en lecture seule.') }), text, msg, el('menu', {}, close, take));
    close.onclick = () => dlg.close();
    take.onclick = async () => {
      take.disabled = true; msg.textContent = '';
      try {
        const dir = await pickDir();
        if (!dir) return;
        msg.textContent = t('Retour en cours…');
        const r = await post(`/api/serverlink/talks/${h.id}/take`, { dir });
        dlg.close(); document.querySelector('#dlgHistory').close(); broughtBack(r); select(r.id);
      } catch (e) { msg.textContent = t(e.message); } finally { take.disabled = false; }
    };
    dlg.addEventListener('close', () => dlg.remove());
    document.body.append(dlg); dlg.showModal(); text.scrollTop = text.scrollHeight;
  }
  const say = text => box.replaceChildren(el('h3', { textContent: t('Sur le serveur') }), el('p', { className: 'hint', textContent: text }));
  function drawTalks() {
    const q = find.value.toLowerCase().trim(), some = talks.filter(h => `${h.title} ${h.cwd} ${h.lastPrompt} ${h.branch}`.toLowerCase().includes(q)).slice(0, 200);
    if (!some.length) { say(t(q ? 'Aucune conversation de ce nom sur le serveur.' : 'Aucune autre conversation sur le serveur.')); return; }
    box.replaceChildren(el('h3', { textContent: t('Sur le serveur') }), ...some.map(h => el('button', { type: 'button', onclick: () => readTalk(h) }, el('b', { textContent: h.title }),
      el('small', { textContent: [new Date(h.mtime).toLocaleString(LANG === 'en' ? 'en-GB' : 'fr-FR', { dateStyle: 'short', timeStyle: 'short' }), h.cwd].filter(Boolean).join(' · ') }))));
  }
  F.serverHistory = async () => {
    const turn = ++opened;
    talks = []; box.hidden = !link.app; say(t('Chargement…'));
    try {
      const r = await api('GET', '/api/serverlink/talks');
      if (turn !== opened) return;
      box.hidden = !!r.off; talks = r.talks; drawTalks();
    } catch (e) { if (turn === opened) { box.hidden = false; talks = []; say(`${t('Le serveur ne répond pas : ses conversations ne sont pas affichées.')} (${t(e.message)})`); } }
  };
  find.addEventListener('input', () => { if (talks.length) drawTalks(); });
  F.serverBring = bring;
  F.serverItems = id => {
    const s = sessions.get(id);
    if (!s || (!link.app && !s.onServer)) return [];
    if (!s.onServer) return ['-', [t('Continuer sur le serveur…'), () => open(id), { disabled: !!s.locked || s.status === 'working' || s.status === 'attention' }]];
    return ['-', [t('Reprendre ici (depuis le serveur)'), () => bring(id)], [t('Voir sur le serveur'), () => window.open(link.login || '', '_blank', 'noopener'), { disabled: !link.login }],
      [t('Abandonner la copie du serveur…'), () => { if (confirm(t('Abandonner le travail fait sur le serveur ? La session y est retirée de la liste, et tu continues ici sans lui. Pour le ramener, choisis plutôt « Reprendre ici ».'))) api('POST', `/api/serverlink/${id}/forget`).catch(fail); }]];
  };
})();

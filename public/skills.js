'use strict';
// Skills disponibles dans CSM (fenêtre « Skills », Ctrl+Alt+K) : tous les skills et commandes que Claude Code peut lancer —
// personnels, plugins activés, et ceux du dossier de la session active — avec ce que fait chacun. « Lancer » écrit
// /nom dans la saisie de la session active (on ajoute sa demande puis Entrée) ; ⌨ range un skill sur Ctrl+Maj+1…9.
(() => {
  const F = window.csmFeatures;
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const SKEYS = 'csm.skillKeys';
  // raccourcis rangés avant la 3.130.3 : « /csm:… » s'appelle maintenant « /kalyxo:… »
  const skillKeys = () => Object.fromEntries(Object.entries(LS.get(SKEYS, {})).map(([k, c]) => [k, String(c).replace(/^([/@])csm:/, '$1kalyxo:')]));
  const cache = new Map(); // dossier → liste
  let list = [], q = '';

  async function skillsFor(id) {
    const key = sessions.get(id)?.cwd || '';
    try { cache.set(key, await api('GET', `/api/skills?session=${encodeURIComponent(id || '')}&cwd=${encodeURIComponent(key)}`)); }
    catch (e) { if (!cache.has(key)) throw e; }
    return cache.get(key);
  }
  // Écrit la commande dans la saisie de la session active, sans valider.
  function useSkill(cmd) {
    const tt = terms.get(active);
    if (cmd.startsWith('@')) cmd = `${t('Utilise l’agent')} ${cmd.slice(1)} ${t('pour :')}`; // agent : demande en clair
    if (!tt) { toast(t('Ouvre ou sélectionne une session pour y lancer un skill'), true); return; }
    if ($('#dlgSkills').open) $('#dlgSkills').close();
    tt.term.paste(cmd + ' ');
    tt.term.focus();
  }
  F.useSkill = useSkill;
  F.skillsFor = skillsFor;
  F.runSkillSlot = n => {
    const cmd = skillKeys()[n];
    if (!cmd) { toast(`${t('Aucun skill sur')} Ctrl+Maj+${n} : ${t('fenêtre Skills')} (Ctrl+Alt+K)`, true); return; }
    useSkill(cmd);
  };
  function setSlot(cmd) {
    const keys = skillKeys(), cur = Object.keys(keys).find(k => keys[k] === cmd);
    if (cur) { delete keys[cur]; LS.set(SKEYS, keys); toast(t('Raccourci retiré')); return; }
    const free = [1, 2, 3, 4, 5, 6, 7, 8, 9].find(n => !keys[n]);
    if (!free) { toast(t('Les 9 raccourcis sont pris : retirez-en un'), true); return; }
    keys[free] = cmd; LS.set(SKEYS, keys);
    toast(`${cmd} → Ctrl+Maj+${free}`);
  }

  function render() {
    const keys = skillKeys(), slotOf = c => Object.keys(keys).find(k => keys[k] === c);
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const shown = list.filter(x => words.every(w => `${x.command} ${x.description} ${x.plugin}`.toLowerCase().includes(w)));
    const s = sessions.get(active);
    // ordre : fournis par Kalyxo, ajoutés par une extension, personnels, autres plugins (par nom), dossier de la session active
    const groups = new Map();
    const add = (g, x) => { if (!groups.has(g)) groups.set(g, []); groups.get(g).push(x); };
    const notes = new Map(); // titre de groupe → explication
    const from = (origin, title, note) => {
      for (const x of shown.filter(x => x.source === 'plugin' && (x.origin || 'plugin') === origin).sort((a, b) => a.plugin.localeCompare(b.plugin))) { const g = title(x); add(g, x); notes.set(g, note); }
    };
    from('kalyxo', x => `${t('Fournis par Kalyxo')} · ${x.plugin}`, '');
    from('extension', x => `${t('Ajoutés par l’extension')} ${x.plugin}`, t('Installés avec cette extension. Ils disparaissent si tu retires son plugin dans Claude Code (/plugin).'));
    for (const x of shown.filter(x => x.source === 'user')) add(t('Personnels'), x);
    from('plugin', x => `${t('Ajoutés par le plugin Claude Code')} ${x.plugin}`, '');
    for (const x of shown.filter(x => x.source === 'project')) add(`${t('Dossier de la session active')}${s ? ' · ' + s.name : ''}`, x);
    const item = x => {
      const k = slotOf(x.command);
      return `<li data-c="${esc(x.command)}"><div class="pmeta"><span class="skName">${esc(x.command)}${x.kind === 'command' || x.kind === 'agent' ? ` <span class="skKind">${t(x.kind === 'agent' ? 'agent' : 'commande')}</span>` : ''}${x.args ? ` <small>${esc(x.args)}</small>` : ''}</span>
        <span class="acts"><button data-a="key" class="${k ? 'on' : ''}" title="${k ? t('Retirer le raccourci') : t('Donner un raccourci Ctrl+Maj+1…9')}">${k ? `⌨ ${k}` : '⌨'}</button><button data-a="use" title="${t('Écrire la commande dans la saisie de la session active')}">${t('Lancer')}</button></span></div>
        <div class="ptext">${esc(x.description || t('(sans description)'))}</div></li>`;
    };
    const fav = Object.keys(keys).sort((a, b) => a.localeCompare(b)).map(k => ({ k, cmd: keys[k] }));
    const favHtml = fav.length && !words.length
      ? `<li class="skHead">${t('Raccourcis')}</li><li class="skFav">${fav.map(f => `<button data-f="${esc(f.cmd)}" title="Ctrl+Maj+${f.k}"><kbd>${f.k}</kbd> ${esc(f.cmd)}</button>`).join('')}</li>` : '';
    const noteHtml = g => (notes.get(g) ? `<span class="skNote">${esc(notes.get(g))}</span>` : '');
    const body = [...groups].map(([g, l]) => `<li class="skHead">${esc(g)} <small>${l.length}</small>${noteHtml(g)}</li>${l.map(item).join('')}`).join('');
    const ul = $('#skillList');
    ul.innerHTML = favHtml + (body || `<li class="hint">${list.length ? t('Aucun skill ne correspond.') : t('Aucun skill installé.')}</li>`);
    ul.querySelectorAll('li[data-c]').forEach(li => {
      const c = li.dataset.c;
      li.querySelector('.ptext').onclick = () => li.classList.toggle('open');
      li.querySelector('[data-a=use]').onclick = () => useSkill(c);
      li.querySelector('[data-a=key]').onclick = () => { setSlot(c); render(); };
    });
    ul.querySelectorAll('[data-f]').forEach(b => { b.onclick = () => useSkill(b.dataset.f); });
    const nCmd = list.filter(x => x.kind === 'command').length, nAg = list.filter(x => x.kind === 'agent').length;
    $('#skillCount').textContent = `${list.length - nCmd - nAg} ${t('skill(s)')}${nCmd ? ` · ${nCmd} ${t('commande(s)')}` : ''}${nAg ? ` · ${nAg} ${t('agent(s)')}` : ''}`;
  }

  F.openSkills = async () => {
    const d = $('#dlgSkills');
    if (d.open) { d.close(); return; }
    q = ''; $('#skillQ').value = ''; showForm(false);
    $('#skillList').innerHTML = `<li class="hint">${t('Chargement…')}</li>`;
    d.showModal(); $('#skillQ').focus();
    try { list = await skillsFor(active); } catch (e) { $('#skillList').innerHTML = `<li class="err">${esc(e.message)}</li>`; return; }
    render();
  };
  // création d'un skill ou d'un agent (POST /api/skills, lib/skills.js) : formulaire dans la fenêtre
  function showForm(on) {
    $('#skillForm').hidden = !on; $('#skErr').textContent = '';
    if (!on) return;
    for (const id of ['#skName', '#skDesc', '#skBody']) $(id).value = '';
    const noSession = !sessions.get(active);
    $('#skScope').querySelector('[value=project]').disabled = noSession;
    if (noSession) $('#skScope').value = 'user';
    $('#skName').focus();
  }
  async function saveForm() {
    const b = { kind: $('#skKind').value, scope: $('#skScope').value, session: active, name: $('#skName').value.trim().toLowerCase(), description: $('#skDesc').value, body: $('#skBody').value };
    $('#skSave').disabled = true; $('#skErr').textContent = '';
    try {
      const r = await api('POST', '/api/skills', b);
      showForm(false); toast(`${r.command} ${t('créé')}`);
      list = await skillsFor(active); render();
    } catch (e) { $('#skErr').textContent = t(String(e.message || e)); }
    finally { $('#skSave').disabled = false; }
  }
  $('#skillNew').onclick = () => showForm($('#skillForm').hidden);
  $('#skCancel').onclick = () => showForm(false);
  $('#skSave').onclick = () => saveForm();
  $('#skillQ').oninput = e => { q = e.target.value; render(); };
  $('#skillClose').onclick = () => $('#dlgSkills').close();
  $('#btnSkills').onclick = () => F.openSkills();
})();

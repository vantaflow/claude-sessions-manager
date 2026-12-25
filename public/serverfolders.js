'use strict';
// Kalyxo hébergé : choix d'un dossier du serveur dans la page (lib/serverfolders.js). Appelé par api() à la place de la fenêtre
// système, pour tous les boutons « Parcourir… ». Rend le chemin choisi, ou rien si l'on annule.
(() => {
  if (!('serveur' in document.documentElement.dataset)) return;
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  // « Redémarrer » : confirmé, avec le nombre de sessions qui travaillent (leur tour en cours est coupé, la conversation reste)
  const restart = document.querySelector('#btnHostRestart');
  restart.hidden = false; document.querySelector('#btnHostFiles').hidden = false;
  restart.onclick = async () => {
    const busy = [...sessions.values()].filter(s => s.status === 'working').length;
    const dlg = el('dialog', { className: 'sfDlg' }), no = el('button', { type: 'button', textContent: t('Annuler') }), ok = el('button', { type: 'button', className: 'primary', textContent: t('Redémarrer') });
    const text = busy ? `${t('Sessions qui travaillent en ce moment :')} ${busy}. ${t('Leur travail en cours sera coupé ; il faudra leur demander de continuer.')}` : t('Tes sessions reviennent toutes seules, avec leur conversation. Quelques secondes suffisent.');
    dlg.append(el('h2', { textContent: t('Redémarrer Kalyxo sur le serveur ?') }), el('p', { textContent: text }), el('menu', {}, no, ok));
    no.onclick = () => dlg.close();
    ok.onclick = async () => {
      ok.disabled = true;
      try { await api('POST', '/api/server/restart'); toast(t('Redémarrage…')); } catch (e) { toast(t(e.message), true); }
      dlg.close();
    };
    dlg.addEventListener('close', () => dlg.remove());
    document.body.append(dlg); dlg.showModal();
  };
  window.csmServerFolder = async initial => {
    const at = el('p', { className: 'hint mono' }), list = el('div', { className: 'sfList' }), msg = el('p', { className: 'hint warn', role: 'alert' });
    const name = el('input', { placeholder: t('Nouveau dossier'), ariaLabel: t('Nouveau dossier'), maxLength: 80, spellcheck: false });
    const add = el('button', { type: 'button', textContent: t('Créer') }), no = el('button', { type: 'button', textContent: t('Annuler') }), ok = el('button', { type: 'button', className: 'primary', textContent: t('Choisir ce dossier') });
    const dlg = el('dialog', { className: 'sfDlg' }, el('h2', { textContent: t('Dossier sur le serveur') }), at, list, el('div', { className: 'pick' }, name, add), msg, el('menu', {}, no, ok));
    let cur = '';
    const row = (label, dir) => el('button', { type: 'button', textContent: label, onclick: () => go(dir) });
    const show = v => {
      cur = v.dir; at.textContent = v.dir; msg.textContent = '';
      list.replaceChildren(...(v.up ? [row('↑ ' + t('Dossier précédent'), v.up)] : []), ...v.folders.map(f => row('📁 ' + f, `${v.dir}/${f}`)));
      if (!v.folders.length) list.append(el('p', { className: 'hint', textContent: t('Aucun dossier ici. Crée-en un, ou choisis celui-ci.') }));
    };
    const run = async p => { try { show(await p); return true; } catch (e) { msg.textContent = t(e.message); return false; } };
    const go = dir => run(api('GET', `/api/server/folders?dir=${encodeURIComponent(dir)}`));
    const create = async () => { if (name.value.trim() && await run(api('POST', '/api/server/folders', { dir: cur, name: name.value }))) name.value = ''; };
    add.onclick = create;
    name.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); void create(); } };
    document.body.append(dlg);
    const picked = new Promise(done => {
      let path = '';
      no.onclick = () => dlg.close();
      ok.onclick = () => { path = cur; dlg.close(); };
      dlg.addEventListener('close', () => { dlg.remove(); done(path); });
    });
    dlg.showModal();
    await go(initial || '');
    return picked;
  };
})();

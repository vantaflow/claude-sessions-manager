'use strict';
// Réglages simples : une nouvelle installation ne montre que l'essentiel ; « Afficher les réglages avancés » montre tout. Rien n'est
// éteint ni supprimé : un réglage caché garde sa valeur, la recherche le trouve, et celui qu'on a modifié reste visible.
(() => {
  const dlg = document.querySelector('#dlgSettings'), F = window.csmFeatures;
  // pages et sous-onglets avancés
  const PAGES = new Set(['quality', 'party', 'transfer', 'diag', 'logs', 'templates', 'schedules']);
  // l'essentiel ; tout autre réglage lié (data-set) est avancé
  const SIMPLE = new Set(['lang', 'replyLanguage', 'theme', 'autoUpdate', 'defaultModel', 'defaultMode', 'sleepMinutes', 'remoteAll', 'fontSize', 'notifications', 'sound', 'dnd',
    'queueQuotaPause', 'queueResumeAfterLimit', 'authReminder', 'lockOnHide', 'autoLockMinutes', 'friendMessages', 'memoryAI', 'syncShare']);
  let changed = new Set();
  const adv = (el, on) => el.classList.toggle('adv', on);
  function mark() {
    dlg.querySelectorAll('.setPages [data-set]').forEach(el => {
      const k = el.dataset.set, row = el.closest('label') || el, off = !SIMPLE.has(k) && !changed.has(k);
      adv(row, off);
      for (let n = row.nextElementSibling; n?.matches('p.hint'); n = n.nextElementSibling) adv(n, off);
    });
    // un bloc sans rien d'essentiel est caché en entier ; un bloc sans réglage lié (codes, contacts, coffre…) reste
    dlg.querySelectorAll('.setPages .setCard, .setPages details.setAdv, .setPages fieldset').forEach(box => {
      const sets = [...box.querySelectorAll('[data-set]')];
      if (sets.length) adv(box, sets.every(el => (el.closest('label') || el).classList.contains('adv')));
    });
    dlg.querySelectorAll('.setNav [data-st]').forEach(b => adv(b, PAGES.has(b.dataset.st) && b.dataset.grp !== 'library'));
    dlg.querySelectorAll('.setSubTabs [data-sub]').forEach(b => adv(b, PAGES.has(b.dataset.sub)));
    dlg.classList.toggle('simple', !SETTINGS.advancedSettings);
    btn.textContent = SETTINGS.advancedSettings ? t('Masquer les réglages avancés') : t('Afficher les réglages avancés');
    btn.setAttribute('aria-pressed', String(!!SETTINGS.advancedSettings));
  }
  const btn = document.createElement('button'); btn.type = 'button'; btn.id = 'setAdvBtn';
  btn.onclick = async () => { await saveSettings({ advancedSettings: !SETTINGS.advancedSettings }); await refresh(); if (!SETTINGS.advancedSettings && onHidden()) await F.openSettings('general'); };
  dlg.querySelector('.setNav').append(btn);
  // Bibliothèque : ses modèles sont avancés, elle s'ouvre alors sur les prompts
  const lib = dlg.querySelector('.setNav [data-grp=library]'), openLib = lib.onclick;
  lib.onclick = e => { openLib.call(lib, e); if (!SETTINGS.advancedSettings) dlg.querySelector('.setSubTabs [data-sub=prompts]').click(); };
  const onHidden = () => { const s = [...dlg.querySelectorAll('.setPages > section')].find(x => !x.hidden); return !!s && PAGES.has(s.dataset.st); };
  async function refresh() { try { changed = new Set(await api('GET', '/api/settings/changed')); } catch { } mark(); }
  const open = F.openSettings;
  F.openSettings = async (...a) => { const r = await open(...a); await refresh(); return r; };
  window.addEventListener('csm:settings', () => { if (dlg.open) void refresh(); });
})();

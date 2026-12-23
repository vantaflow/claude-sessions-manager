// Réglages › Mémoire : carte de la mémoire commune, la même que dans la page Mon compte (fiches sur le serveur, applications
// connectées, jetons de lecture, adresse à donner aux autres IA). Tout texte venu du serveur passe par textContent.
(() => {
  const box = document.getElementById('memServerPanel');
  if (!box) return;
  const el = (tag, props = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) { if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else n[k] = v; }
    n.append(...kids.filter(Boolean)); return n;
  };
  const URL_ = '/api/sync/memory-account';
  const day = ms => (Number(ms) > 0 ? new Date(Number(ms)).toLocaleDateString(document.documentElement.lang || 'fr', { day: 'numeric', month: 'long', year: 'numeric' }) : '');
  const size = n => (n >= 1e6 ? (n / 1e6).toFixed(1) + ' ' + t('Mo') : Math.max(1, Math.round(n / 1e3)) + ' ' + t('Ko'));
  const copy = text => navigator.clipboard.writeText(text).then(() => toast(t('Copié')), () => toast(t('Copie refusée : sélectionne le texte.'), true));
  const button = (text, onclick, cls = '') => el('button', { type: 'button', text, onclick, class: cls });
  let shown = false, fresh = null, at = 0; // fresh : jeton juste créé, montré une seule fois

  async function act(path, body, done) {
    try { const r = await api('POST', URL_ + path, body); done?.(r); } catch (e) { toast(t(e.message), true); }
    await load();
  }
  const used = k => (Number(k.lastUsed) > 0 ? `${t('dernier usage')} ${day(k.lastUsed)}` : t('jamais utilisé'));
  const line = (k, sub) => el('div', { class: 'mcmLine' }, el('div', {}, el('b', { text: k.label }), el('small', { text: sub })),
    button(t('Révoquer'), () => { if (confirm(t('Révoquer cet accès ? L’IA qui s’en sert perd aussitôt l’accès à ta mémoire.'))) void act('/revoke', { id: k.id }); }, 'danger'));
  const list = (items, sub, none) => (items.length ? el('div', {}, ...items.map(k => line(k, sub(k)))) : el('p', { class: 'hint', text: none }));

  function newToken(full, max) {
    if (fresh) {
      return el('div', { class: 'mcmNew' }, el('b', { text: t('Jeton créé : copie-le maintenant, il ne sera plus montré.') }), el('input', { readOnly: true, value: fresh, className: 'mono', ariaLabel: t('Valeur du jeton') }),
        el('div', { class: 'row' }, button(t('Copier'), () => copy(fresh), 'primary'), button(t('C’est noté, masquer'), () => { fresh = null; void load(); })));
    }
    if (full) return el('p', { class: 'hint', text: `${max} ${t('jetons au plus : révoques-en un d’abord.')}` });
    const name = el('input', { placeholder: t('Nom de l’IA ou du script'), maxLength: 80, ariaLabel: t('Nom de l’IA ou du script') });
    const make = () => { const label = name.value.trim(); if (!label) { name.focus(); return; } void act('/tokens', { label }, r => { fresh = r.token; }); };
    name.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); make(); } };
    return el('div', { class: 'row' }, name, button(t('Créer un jeton'), make));
  }

  function draw(m) {
    const tokens = m.tokens || [], apps = m.apps || [], max = Number(m.max) || 10;
    const count = typeof m.items === 'number' ? `${m.items} ${t(m.items > 1 ? 'fiches' : 'fiche')} · ${size(m.bytes || 0)}` : t('Nombre de fiches inconnu pour l’instant');
    box.replaceChildren(
      el('div', { class: 'mcmHead' }, el('span', {}, el('b', { text: count }), el('small', { text: m.since ? `${t('active depuis le')} ${day(m.since)}` : '' })),
        button(t('Ouvrir Mon compte'), () => api('GET', '/api/sync/account-link').then(r => window.open(r.url, '_blank', 'noopener')).catch(e => toast(t(e.message), true)))),
      el('div', { class: 'mcmAddr' }, el('small', { text: t('Adresse à donner à tes autres IA (serveur MCP)') }), el('code', { text: m.mcpUrl }), button(t('Copier'), () => copy(m.mcpUrl))),
      el('div', { class: 'mcmCols' },
        el('section', {}, el('h4', { text: t('ChatGPT et Claude.ai') }), list(apps, k => `${k.host} · ${used(k)}`, t('Aucune application connectée.')),
          el('details', {}, el('summary', { text: t('Comment les brancher') }), el('p', { class: 'hint', text: t('Claude.ai : Paramètres › Connecteurs › Ajouter un connecteur personnalisé. ChatGPT : Plugins › « + » › Add custom MCP server. Colle l’adresse ci-dessus, puis saisis ton code de synchro sur la page qui s’ouvre.') }))),
        el('section', {}, el('h4', { text: t('Vibe, un script, une autre IA') }), list(tokens, used, t('Aucun jeton.')), newToken(tokens.length >= max, max),
          el('details', {}, el('summary', { text: t('Comment s’en servir') }), el('p', { class: 'hint', text: t('Donne l’adresse ci-dessus à ton IA, avec l’en-tête « Authorization: Bearer <jeton> ». Le jeton ne permet que de chercher et lire.') })))),
      el('p', { class: 'hint', text: t('Ce qu’une autre IA trouve ici part chez son fournisseur.') }));
  }
  async function load() {
    at = Date.now();
    try { const { memory } = await api('GET', URL_); if (!shown) return; if (memory?.on) draw(memory); box.hidden = !memory?.on; }
    catch { box.hidden = true; }
  }
  // appelée à chaque état de la synchro : carte relue au plus toutes les 30 s, jamais pendant une saisie
  window.renderMemPanel = on => {
    if (!on) { shown = false; fresh = null; at = 0; box.hidden = true; box.replaceChildren(); return; }
    shown = true;
    if (Date.now() - at > 30e3 && !fresh && !box.contains(document.activeElement)) void load();
  };
})();

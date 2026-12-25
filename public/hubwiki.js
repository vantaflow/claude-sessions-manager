'use strict';
// Écran « Savoir », onglet Pages (lib/hub/wiki.js) : une page par sujet, écrite par Claude d'après la mémoire des sessions.
// Tout texte est inséré en texte, jamais en HTML.
(() => {
  const F = window.csmFeatures || (window.csmFeatures = {});
  let T = null, data = null, timer = null;
  const day = ms => new Date(ms).toLocaleDateString(LANG === 'en' ? 'en-GB' : 'fr-FR');
  const LISTS = [['decisions', 'Décisions'], ['a_faire', 'À faire'], ['a_savoir', 'À savoir']];
  const box = () => T.body.querySelector('#hubPages');
  const stop = () => { clearInterval(timer); timer = null; };

  async function load() { data = await api('GET', '/api/hub/pages'); }
  async function build(slug, btn) {
    btn.disabled = true; btn.textContent = t('Claude écrit la page…');
    try { await api('POST', `/api/hub/pages/${slug}/build`); await open(slug); } catch (e) { T.failed(e); await list(); }
  }
  function row(x) {
    const { el, button } = T, busy = data.running === x.slug;
    const fresh = x.page?.stale ? ' · ' + t('du nouveau depuis') : '', state = x.page ? `${t('page du')} ${day(x.page.at)}${fresh}` : t('pas encore de page');
    const create = () => button(t(busy ? 'Claude écrit la page…' : 'Créer la page'), e => { build(x.slug, e.currentTarget).catch(T.failed); }, { disabled: busy });
    const act = x.page ? button(t('Ouvrir'), () => { open(x.slug).catch(T.failed); }) : create();
    return el('li', { 'data-page': x.slug }, [el('div', {}, [el('b', { text: x.title }), el('small', { class: 'hint', text: `${x.count} ${t('fiches de mémoire')} · ${state}` })]), act]);
  }
  async function list() {
    const { el } = T;
    stop(); await load();
    if (!box()) return;
    const auto = el('input', { type: 'checkbox', id: 'hubAuto', checked: data.auto });
    auto.onchange = async () => { try { data = await api('POST', '/api/hub/pages/auto', { on: auto.checked }); } catch (e) { auto.checked = !auto.checked; T.failed(e); } };
    const made = data.topics.filter(x => x.page), rest = data.topics.filter(x => !x.page);
    box().replaceChildren(...(data.topics.length ? [
      el('p', { class: 'hint', text: t('Une page par sujet, écrite par Claude d’après la mémoire de tes sessions : où tu en es, ce qui est décidé, ce qui reste à faire. Chaque page créée compte dans ton quota Claude.') }),
      el('label', { class: 'hubNet' }, [auto, el('span', { text: t('Tenir mes pages à jour chaque nuit (10 au plus, seulement celles qui ont changé)') })]),
      data.error ? el('p', { class: 'err', text: t(data.error) }) : null,
      made.length ? el('ul', { class: 'hubPageList', id: 'hubMade' }, made.map(row)) : null,
      rest.length ? el('details', { open: !made.length }, [el('summary', { text: `${t('Sujets sans page')} (${rest.length})` }), el('ul', { class: 'hubPageList' }, rest.map(row))]) : null,
    ] : [el('p', { class: 'hint', text: t(data.memory ? 'Pas encore assez de mémoire : il faut au moins trois sessions résumées sur un même sujet.' : 'Active d’abord la mémoire dans Réglages › Mémoire : les pages sont écrites à partir d’elle.') })]).filter(Boolean));
    if (data.running) timer = setInterval(() => { if (box()?.querySelector('#hubAuto')) list().catch(() => { }); else stop(); }, 5000);
  }
  function onlineBox(p) {
    const { el } = T;
    if (!p.offered && !p.online) return null;
    const c = el('input', { type: 'checkbox', checked: p.online });
    c.onchange = async () => {
      if (c.checked && !confirm(`${t('Mettre aussi sur ton serveur')} « ${p.title} » ?\n\n${t('Ton serveur')} (${p.host}) ${t('pourra lire cette page, et tes autres IA aussi. Elle ne part pas si elle contient un mot interdit.')}`)) { c.checked = false; return; }
      try { await api('POST', '/api/hub/folders/page', { slug: p.slug, on: c.checked }); } catch (e) { c.checked = !c.checked; T.failed(e); }
    };
    return el('label', { class: 'hubNet' }, [c, el('span', { text: t('Aussi sur mon serveur') })]);
  }
  async function drop(p) {
    if (!confirm(`${t('Supprimer la page')} « ${p.title} » ?`)) return;
    await api('POST', `/api/hub/pages/${p.slug}/remove`);
    await list();
  }
  async function open(slug) {
    const { el, button } = T;
    stop();
    const p = await api('GET', '/api/hub/pages/' + slug);
    if (!box()) return;
    const src = n => (n ? `[${n}]` : `[${t('ta note')}]`);
    const item = x => el('li', {}, [el('span', { text: x.text + ' ' }), el('small', { class: 'hint', text: x.src.map(src).join(' ') })]);
    const note = el('textarea', { id: 'hubNote', rows: '3', maxlength: '2000', placeholder: t('Une erreur, une précision ? Écris-la ici : Claude en tiendra compte et ne l’effacera jamais.') });
    note.value = p.note;
    note.onchange = async () => { try { await api('POST', `/api/hub/pages/${slug}/note`, { text: note.value }); toast(t('Note enregistrée : clique sur « Refaire la page »')); } catch (e) { T.failed(e); } };
    box().replaceChildren(...[
      el('div', { class: 'row' }, [button(t('← Toutes les pages'), () => { list().catch(T.failed); }), button(t('Refaire la page'), e => { build(slug, e.currentTarget).catch(T.failed); }, { id: 'hubRebuild', class: p.stale ? 'primary' : '' }),
        button(t('Supprimer la page'), () => { drop(p).catch(T.failed); })]),
      el('article', { class: 'chCard hubPage' }, [
        el('h3', { text: p.title }), el('small', { class: 'hint', text: `${t('Écrite par Claude le')} ${day(p.at)}${p.stale ? ' · ' + t('du nouveau depuis') : ''}` }),
        p.whole ? null : el('p', { class: 'hint', text: t('Le résumé est caché : une session qu’il utilisait a été oubliée ou verrouillée. Refais la page.') }),
        p.resume ? el('p', { text: p.resume }) : null, p.etat ? el('h4', { text: t('Où on en est') }) : null, p.etat ? el('p', { text: p.etat }) : null,
        ...LISTS.flatMap(([k, l]) => (p[k].length ? [el('h4', { text: t(l) }), el('ul', {}, p[k].map(item))] : [])),
        el('h4', { text: t('Ta note') }), note,
        p.sources.length ? el('details', {}, [el('summary', { text: `${t('Sources')} (${p.sources.length})` }), el('ol', {}, p.sources.map(s => el('li', { text: `${s.title} · ${day(s.date)}` })))]) : null,
        onlineBox(p)]),
    ].filter(Boolean));
  }
  F.hubPages = async tools => { T = tools; box().replaceChildren(T.el('p', { class: 'hint', text: t('Chargement…') })); await list(); };
  F.hubPageOpen = async (tools, slug) => { T = tools; await open(slug); };
})();

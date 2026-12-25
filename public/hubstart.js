'use strict';
// Savoir : assistant de création (public/hub.js), en quatre étapes : à quoi il servira, quels dossiers, où le garder, un essai.
// Chaque choix est appliqué tout de suite : quitter en route ne perd rien, et chaque étape reste modifiable ensuite.
(() => {
  const F = window.csmFeatures || (window.csmFeatures = {});
  const GOALS = [
    ['projet', 'Suivre mes projets', 'Notes, documentation et décisions de tes projets.', ['Où en est ce projet, et que reste-t-il à faire ?', 'Quelles décisions ont été prises, et pourquoi ?']],
    ['clients', 'Répondre à mes clients', 'Contrats, modes d’emploi, réponses déjà données.', ['Que dit le contrat sur la résiliation ?', 'Quelle réponse a déjà été donnée à cette question ?']],
    ['etudes', 'Apprendre et réviser', 'Cours, articles, notes de lecture.', ['Résume les points importants de mes notes.', 'Quelles notions reviennent le plus souvent ?']],
    ['perso', 'Retrouver mes papiers', 'Démarches, factures, notices, recettes.', ['Quelles dates dois-je retenir ?', 'Quels documents parlent d’argent, et de combien ?']],
  ];
  let T = null, goal = GOALS[0], where = 'ici', before = new Set(); // before : dossiers déjà là, dont le réglage n'est pas touché
  const added = () => T.state().folders.filter(f => !before.has(f.path));
  const NAMES = ['But', 'Dossiers', 'Où', 'Essai'];
  function page(n, title, intro, nodes, { next, nextText = 'Continuer', back } = {}) {
    const { el, button } = T;
    T.body.replaceChildren(el('section', { class: 'chCard hubStart', 'data-step': n }, [
      el('small', { class: 'hint', text: `${t('Étape {n} sur 4').replace('{n}', n)} · ${t(NAMES[n - 1])}` }), el('h3', { text: t(title), tabindex: '-1' }), el('p', { text: t(intro) }), ...nodes,
      el('div', { class: 'row' }, [back ? button(t('Retour'), back) : null, next ? button(t(nextText), next, { class: 'primary', id: 'hubNext' }) : null, button(t('Quitter l’assistant'), () => T.home())]),
    ]));
    T.body.querySelector('h3').focus();
  }
  const choice = (name, value, title, text, checked, pick, disabled = false) => {
    const { el } = T, i = el('input', { type: 'radio', name, value, checked, disabled });
    i.onchange = () => pick(value);
    return el('label', { class: 'hubChoice' }, [i, el('span', {}, [el('b', { text: t(title) }), el('small', { class: 'hint', text: t(text) })])]);
  };

  function step1() {
    page(1, 'À quoi servira ton Savoir ?', 'Ton choix sert à te proposer de bonnes questions. Tu pourras tout y mettre.',
      GOALS.map(g => choice('hubGoal', g[0], g[1], g[2], g === goal, v => { goal = GOALS.find(x => x[0] === v); })), { next: () => { step2().catch(T.failed); } });
  }
  async function step2() {
    const { el, button } = T, again = () => { step2().catch(T.failed); };
    await T.load();
    const mine = T.state().folders, s = await api('GET', '/api/hub/suggest').catch(() => ({ folders: [] }));
    page(2, 'Quels dossiers veux-tu retrouver ?', 'Avant chaque ajout, tu vois ce qui sera lu. Tes fichiers ne sont jamais modifiés.', [
      mine.length ? el('ul', { class: 'hubPicked' }, mine.map(f => el('li', { text: '✓ ' + f.name, title: f.path }))) : null,
      s.folders.length ? el('p', { class: 'hint', text: t('Propositions') }) : null,
      el('div', { class: 'row hubIdeas' }, s.folders.map(f => button('＋ ' + f.name, () => { T.preview(f.path, again).catch(T.failed); }, { title: f.path }))),
      button(t('Choisir un autre dossier…'), () => { T.pick(again).catch(T.failed); }),
    ].filter(Boolean), { back: step1, next: mine.length ? () => { if (added().length) step3(); else step4().catch(T.failed); } : null });
  }
  function step3() {
    const { el } = T, o = T.state().online, extra = el('div', { hidden: where !== 'serveur' }, [el('p', { class: 'hint', text: T.warn() }), T.neverBox()]);
    if (!o.offered) where = 'ici';
    page(3, 'Où garder ton Savoir ?', 'Tu pourras changer d’avis dossier par dossier.', [
      choice('hubWhere', 'ici', 'Sur cet ordinateur seulement', 'Le plus discret. Disponible ici, dans Kalyxo et dans tes sessions.', where === 'ici', v => { where = v; extra.hidden = true; }),
      choice('hubWhere', 'serveur', 'Aussi sur mon serveur', o.offered ? 'Disponible depuis tes autres ordinateurs, et depuis Claude, ChatGPT ou Mistral.' : 'Pas encore proposé pour ton compte.', where === 'serveur', v => { where = v; extra.hidden = false; }, !o.offered),
      extra], { back: () => { step2().catch(T.failed); }, next: () => { apply().catch(T.failed); } });
  }
  async function apply() {
    const btn = $('#hubNext'); btn.disabled = true;
    try { for (const f of added()) if (f.online !== (where === 'serveur')) await T.setOnline(f.path, where === 'serveur'); } finally { btn.disabled = false; }
    await step4();
  }
  async function step4() {
    const { el, button } = T, s = await api('GET', '/api/hub/suggest').catch(() => ({ titles: [] }));
    const out = el('div', { id: 'hubTry', 'aria-live': 'polite' });
    const ask = async (q, b) => {
      b.disabled = true; out.replaceChildren(el('p', { class: 'hint', text: t('Claude lit les passages trouvés…') }));
      try { out.replaceChildren(...T.answerNodes(await api('POST', '/api/hub/ask', { q }))); } catch (e) { out.replaceChildren(el('p', { class: 'err', text: t(e.message) })); }
      b.disabled = false;
    };
    const list = [...(s.titles || []).slice(0, 2).map(x => `${t('Que faut-il retenir de')} « ${x} » ?`), ...goal[3].map(x => t(x))];
    page(4, 'Essaie-le', 'Clique sur une question : Claude répond et cite tes documents. Chaque question compte dans ton quota Claude.',
      [el('div', { class: 'hubAsks' }, list.map(q => button(q, e => { ask(q, e.currentTarget).catch(T.failed); }))), out], { back: () => { if (added().length) step3(); else step2().catch(T.failed); }, next: () => T.home(), nextText: 'Terminer' });
  }
  F.hubStep2 = step2;
  F.hubStart = async tools => { T = tools; await T.load(); before = new Set(T.state().folders.map(f => f.path)); where = 'ici'; step1(); };
})();

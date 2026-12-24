'use strict';
// Party mode (spec 5.6, 5.7, 8.1, 8.2) : activation et installation guidée de Mistral Vibe, création d'un débat, suivi en
// direct (trames { t: 'party' } relayées par app.js), message de l'utilisateur à tout moment, synthèse (copier, .md,
// envoyer à une session au clic). Les débats sont des entrées de la liste des sessions (F.partyItem, rendu par app.js)
// et s'ouvrent dans la zone principale, à la place du terminal (#partyView) ; un débat lancé depuis une session lui est
// rattaché (onglet « Débat » du panneau latéral, synthèse envoyée à la session à la fin). Les textes venus des IA sont posés en textContent ou rendus en Markdown sûr (public/mdview.js,
// éléments construits un à un, jamais innerHTML) : un agent qui écrit « Toi : … »
// reste dans sa bulle ; seule une entrée de type 'user' s'affiche comme un message de l'utilisateur.
(() => {
  const F = window.csmFeatures = window.csmFeatures || {};
  const view = $('#partyView');
  if (!view) return;
  const IS_WIN = /Win/i.test(navigator.platform || navigator.userAgent);
  const AI = { claude: 'Claude', vibe: 'Mistral', codex: 'Codex', agy: 'Antigravity' };
  const aiOf = x => (AI[x] ? x : 'claude'); // couleur et nom d'une intervention
  const ROLES = [
    ['Architecte', 'Structure, maintenabilité, choix techniques et leurs conséquences à long terme.'],
    ['Avocat du diable', 'Cherche les failles, conteste les hypothèses, défends l\'option écartée.'],
    ['Produit/UX', 'Valeur pour l\'utilisateur, simplicité du parcours, ce qui sera vraiment utilisé.'],
    ['Sécurité et coûts', 'Risques de sécurité, données exposées, coûts d\'exploitation et de licence.'],
    ['Pragmatique', 'Le plus simple qui marche, délais, ce qu\'on peut livrer d\'abord.'],
    ['Spécialiste du domaine', 'Règles et contraintes du domaine métier du sujet.'],
  ];
  const STOP = { tours: 'tours prévus faits', budget: 'budget atteint', 'sans apport': 'sans apport', utilisateur: 'arrêté par toi',
    'aucun agent': 'plus aucun agent', preparation: 'préparation impossible', erreur: 'erreur' };
  const PAUSE = { utilisateur: 'par toi', quota: 'quota Claude atteint', redemarrage: 'après un redémarrage', arret: 'arrêt de Kalyxo' };
  const REASON = { absent: 'CLI absente', auth: 'non connectée', timeout: 'délai dépassé', exit: 'erreur de la CLI', guard: 'enfermement non prouvé' };

  // petit constructeur d'éléments : le texte passe toujours par textContent
  function el(tag, attrs = {}, kids = []) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'text') e.textContent = v; else if (k === 'class') e.className = v; else if (k.startsWith('on')) e[k] = v; else e.setAttribute(k, v === true ? '' : v);
    }
    for (const c of [].concat(kids)) if (c != null && c !== false) e.append(c);
    return e;
  }
  const kTok = n => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)} k` : String(n || 0));
  const errMsg = e => t(String(e?.message || e));

  let setup = null; // dernier GET /api/party/setup
  let cur = null; // débat affiché : { id, d (définition + state), log, seen }
  let pane = null;
  let newFor = null; // session à laquelle le débat en création sera rattaché

  // zone principale : le party mode prend la place du terminal (barre de session, panneaux, barre d'envoi masqués)
  const shown = () => !view.hidden;
  function show(name) {
    pane = name;
    const was = shown();
    window.csmFeatures.chantierHide?.(); window.csmFeatures.hubHide?.();
    window.csmFeatures.boardHide?.(); // un seul affichage à la place du terminal
    view.hidden = false;
    document.body.classList.add('partyOn');
    for (const p of ['setup', 'list', 'new', 'debate']) $(`#pt-${p}`).hidden = p !== name;
    $('#ptHeadTopic').textContent = name === 'debate' && cur ? `« ${nameOf(cur.d)} »` : '';
    $('#ptBtnList').classList.toggle('on', name === 'list');
    $('#ptBtnSetup').classList.toggle('on', name === 'setup');
    for (const b of [$('#ptBtnList'), $('#ptBtnNew')]) b.disabled = !setup?.enabled;
    if (!was || name !== 'debate' || !cur || cur.id !== lastShownId) renderList();
    lastShownId = name === 'debate' && cur ? cur.id : null;
  }
  let lastShownId = null;
  // retour au terminal de la session active
  function closeView() {
    if (!shown()) return;
    view.hidden = true; pane = null;
    document.body.classList.remove('partyOn');
    renderList();
    requestAnimationFrame(() => { try { fitAll(true); } catch { /* aucun terminal */ } });
  }
  F.partyHide = closeView;
  F.partyActiveId = () => (shown() && pane === 'debate' && cur ? cur.id : null);

  // ---------------------------------------------------------------- activation et installation de Vibe (5.7)
  async function loadSetup() { setup = await api('GET', '/api/party/setup'); return setup; }
  // commande de connexion à copier (aucun terminal de commande dans CSM : les sessions lancent toujours Claude Code)
  function setupCommand(p) {
    const bin = p || 'vibe';
    if (IS_WIN) return `$env:PYTHONUTF8='1'; $env:PYTHONIOENCODING='utf-8'; & "${bin}" --setup`;
    return `PYTHONUTF8=1 PYTHONIOENCODING=utf-8 ${/[^\w@%+=:,./-]/.test(bin) ? `"${bin.replace(/(["\\$`])/g, '\\$1')}"` : bin} --setup`;
  }
  function checkMessage(v) {
    if (v.reason === 'auth') return ['warn', t('Connecte-toi à Mistral : lance la commande ci-dessus dans un terminal, puis « Vérifier ».')];
    if (v.reason === 'timeout' || v.reason === 'exit') return ['warn', t('Mistral ne répond pas (réseau ?). Réessaie « Vérifier » dans un instant.')];
    if (v.reason === 'absent') return ['warn', t('Vibe introuvable : réinstalle-le.')];
    return ['', t('Connexion pas encore vérifiée.')];
  }
  function vibeDot(v) {
    if (!v.installed) return 'off';
    return v.connected ? 'ok' : 'att';
  }
  function vibeState(v) {
    if (!v.installed) return t('non installé');
    const version = v.version ? ` (${v.version})` : '', link = v.connected ? ` · ${t('connecté')}` : '';
    return t('installé') + version + link;
  }
  let recheck = false; // boutons « Vérifier » redemandés pour des IA déjà prêtes
  function renderSetup() {
    const box = $('#pt-setup'), st = setup;
    box.replaceChildren();
    if (!st) return;
    const v = st.vibe || {};
    box.append(el('p', { class: 'ptLead', text: t('Fais débattre plusieurs agents (Claude, Mistral Vibe, Codex, Antigravity) sur une question : propositions, critiques croisées, position finale, puis une synthèse rédigée par une IA qui n\'a pas débattu. Tout se fait en lecture seule ; c\'est toi qui tranches.') }));
    const rows = el('div', { class: 'ptAis' });
    rows.append(el('div', { class: 'ptAi' }, [el('span', { class: `ptDot ${st.claude?.ok ? 'ok' : 'off'}` }), el('b', { text: 'Claude' }),
      el('small', { text: st.claude?.ok ? t('disponible') : t('Claude Code introuvable') })]));
    const [cls, msg] = checkMessage(v);
    const vibeRow = el('div', { class: 'ptAi', 'data-ai': 'vibe' }, [el('span', { class: `ptDot ${vibeDot(v)}` }), el('b', { text: 'Mistral Vibe' }), el('small', { text: vibeState(v) })]);
    if (!v.installed) vibeRow.append(el('button', { type: 'button', id: 'ptInstallOpen', text: t('Installer Mistral Vibe…'), onclick: () => openInstall() }));
    // « Vérifier » : sur la ligne de chaque IA, seulement tant qu'elle n'est pas prête (ou à la demande : recheck)
    else if (!v.connected || recheck) vibeRow.append(el('button', { type: 'button', id: 'ptCheck', text: t('Vérifier'), onclick: e => check(e.currentTarget) }));
    rows.append(vibeRow, ...(st.others || []).map(otherRow));
    box.append(rows);
    const ready = v.connected || (st.others || []).some(o => o.installed && o.safe);
    if (ready && !recheck) box.append(el('button', { type: 'button', class: 'link', id: 'ptRecheck', text: t('Une IA ne répond plus ? La revérifier'), onclick: () => { recheck = true; renderSetup(); } }));
    if (v.installed && !v.connected) {
      const cmd = setupCommand(v.path);
      box.append(el('div', { class: 'ptConnect' }, [
        el('h4', { text: t('Se connecter à Mistral') }),
        el('p', { class: 'hint', text: t('Ouvre un terminal, colle cette commande et suis les étapes (clé d\'API Mistral), puis clique « Vérifier ». Kalyxo vérifie par un vrai appel gratuit (--max-price 0).') }),
        el('div', { class: 'ptCmd' }, [el('code', { id: 'ptSetupCmd', text: cmd }), el('button', { type: 'button', text: t('Copier'), onclick: () => { void clip.copy(cmd); toast(t('Commande copiée')); } })]),
        el('small', { id: 'ptCheckMsg', class: cls, text: msg }),
      ]));
    }
    const act = el('div', { class: 'ptActRow' });
    if (!st.enabled) {
      act.append(el('button', { type: 'button', class: 'primary', id: 'ptEnable', text: t('Activer le party mode'), onclick: () => activate() }));
      act.append(el('small', { class: 'hint', text: t('Rien n\'est installé ni lancé sans ton accord. Désactivable dans Réglages › Party mode.') }));
    } else act.append(el('button', { type: 'button', class: 'primary', text: t('Nouveau débat'), onclick: () => openNew() }));
    box.append(act);
  }
  // Codex et Antigravity : déjà installés par l'utilisateur, avec son compte ; utilisables une fois leur enfermement prouvé ici
  const GET = { codex: 'https://developers.openai.com/codex/cli', agy: 'https://antigravity.google/docs/cli/overview' };
  const WHY = { auth: 'pas connectée : connecte-toi dans un terminal, puis « Vérifier »', fuite: 'refusée : elle peut sortir du dossier du débat', sandbox: 'refusée : son bac à sable ne marche pas sur cet ordinateur',
    reglages: 'refusée : tes réglages d’Antigravity autorisent déjà la lecture d’autres dossiers', incertain: 'essai de sécurité non concluant : réessaie « Vérifier »', appel: 'pas de réponse (réseau, quota ?) : réessaie « Vérifier »', absent: 'non installé' };
  // → [couleur du point, texte]
  function otherState(o) {
    if (!o.installed) return ['off', t('non installé')];
    if (o.safe) return ['ok', t('vérifiée : prête à débattre')];
    return ['att', o.reason ? t(WHY[o.reason] || o.reason) : t('à vérifier avant de débattre')];
  }
  function otherShort(o) {
    if (o.safe) return t('prête');
    return o.installed ? t('à vérifier') : t('non installé');
  }
  function otherOption(o) {
    if (o.safe) return o.label;
    return `${o.label} — ${o.installed ? t('à vérifier (bouton « IA »)') : t('non installé')}`;
  }
  function otherRow(o) {
    const [dot, text] = otherState(o), version = o.version && o.installed ? `${o.version} · ` : '';
    const row = el('div', { class: 'ptAi', 'data-ai': o.ai }, [el('span', { class: `ptDot ${dot}` }), el('b', { text: o.label }), el('span', { class: 'ptExp', text: IS_WIN ? t('expérimental, pas encore essayé sous Windows') : t('expérimental') }),
      el('small', { text: version + text })]);
    if (!o.installed) row.append(el('a', { href: GET[o.ai], target: '_blank', rel: 'noopener', text: t('Installer…') }));
    else if (!o.safe || recheck) row.append(el('button', { type: 'button', text: t('Vérifier'), title: o.ai === 'agy' ? t('Deux courts appels avec ton compte : lire ce qui est permis, se faire refuser le reste') : t('Essaie son bac à sable, avec un court appel la première fois'), onclick: e => checkOther(o.ai, e.currentTarget) }));
    return row;
  }
  async function checkOther(ai, btn) {
    btn.disabled = true; btn.textContent = t('Vérification…');
    try { setup = await api('POST', '/api/party/setup/check', { ai }); recheck = false; } catch (e) { toast(errMsg(e), true); }
    renderSetup();
  }
  const usable = () => ['claude', ...(setup?.vibe?.installed ? ['vibe'] : []), ...(setup?.others || []).filter(o => o.safe).map(o => o.ai)];
  async function check(btn) {
    btn.disabled = true; btn.textContent = t('Vérification…');
    try { setup = await api('POST', '/api/party/setup/check'); recheck = false; } catch (e) { toast(/installation/.test(e.message) ? t('Installation en cours : réessaie après.') : errMsg(e), true); }
    renderSetup();
  }
  // activer ne lance rien ; Vibe absent : la fenêtre d'installation est proposée (rien sans clic sur « Installer »)
  // inDialog : appelé depuis la fenêtre du party mode (sinon depuis Réglages : seule l'installation est proposée)
  async function activate(inDialog = true) {
    try { await api('POST', '/api/party/setup/enable', { on: true }); SETTINGS.partyMode = true; await loadSetup(); } catch (e) { toast(errMsg(e), true); return false; }
    renderSettingsCard(); renderSetup(); void loadDebates();
    if (!setup.vibe?.installed) { if (inDialog) show('setup'); openInstall(); } else if (inDialog) openNew();
    return true;
  }

  const inst = $('#dlgPartyInstall');
  let installing = false;
  function openInstall() {
    if (installing) { if (!inst.open) inst.showModal(); return; } // installation en cours : progression gardée
    $('#ptInstLog').replaceChildren(); $('#ptInstLog').hidden = true;
    $('#ptInstErr').hidden = true; $('#ptInstStep').textContent = '';
    $('#ptInstGo').textContent = t('Installer'); $('#ptInstGo').disabled = false; $('#ptInstLater').disabled = false;
    if (!inst.open) inst.showModal();
  }
  $('#ptInstGo').onclick = async () => {
    $('#ptInstErr').hidden = true; $('#ptInstLog').replaceChildren(); $('#ptInstLog').hidden = false;
    $('#ptInstGo').disabled = true; $('#ptInstStep').textContent = t('Démarrage de l\'installation…');
    installing = true;
    try { await api('POST', '/api/party/setup/install'); } catch (e) {
      if (!/en cours/.test(e.message)) { installing = false; $('#ptInstGo').disabled = false; $('#ptInstStep').textContent = errMsg(e); }
    }
  };
  $('#ptInstLater').onclick = () => inst.close();
  $('#ptInstCopy').onclick = () => { void clip.copy($('#ptInstCmd').textContent); toast(t('Commande copiée')); };
  window.addEventListener('csm:partySetup', async e => {
    const m = e.detail || {};
    const step = { uv: t('Installation de uv…'), vibe: t('Installation de Mistral Vibe…') }[m.step];
    if (step) $('#ptInstStep').textContent = step;
    if (m.line) {
      const log = $('#ptInstLog'); log.hidden = false;
      log.append(el('div', { text: m.line }));
      while (log.childElementCount > 200) log.firstElementChild.remove();
      log.scrollTop = log.scrollHeight;
    }
    if (m.step === 'error') {
      installing = false;
      $('#ptInstStep').textContent = '';
      $('#ptInstErrText').textContent = `${t('Installation impossible')} : ${m.error || ''}`;
      $('#ptInstCmd').textContent = m.command || '';
      $('#ptInstErr').hidden = false;
      $('#ptInstGo').textContent = t('Réessayer'); $('#ptInstGo').disabled = false;
    }
    if (m.step === 'done') {
      installing = false;
      $('#ptInstStep').textContent = `${t('Mistral Vibe installé')} ✓`;
      try { await loadSetup(); } catch { }
      if (inst.open) inst.close();
      renderSetup(); renderSettingsCard();
      if (shown() && pane !== 'debate') show('setup'); // un débat affiché n'est pas remplacé
      toast(t('Mistral Vibe installé : connecte-toi à Mistral'));
    }
  });
  inst.addEventListener('cancel', e => { if (installing) e.preventDefault(); }); // pas de fermeture par Échap pendant l'installation

  // ---------------------------------------------------------------- création d'un débat
  let agentSeq = 0;
  function agentRow(a = {}) {
    const key = `a${++agentSeq}`;
    const preset = ROLES.find(r => r[0] === a.role);
    const ai = el('select', { name: 'ai', 'aria-label': t('IA') }, [
      el('option', { value: 'claude', text: 'Claude' }),
      el('option', { value: 'vibe', text: setup?.vibe?.installed ? 'Mistral (Vibe)' : `Mistral (Vibe) — ${t('non installé')}`, disabled: !setup?.vibe?.installed }),
      ...(setup?.others || []).map(o => el('option', { value: o.ai, text: otherOption(o), disabled: !o.safe })),
    ]);
    ai.value = usable().includes(a.ai) ? a.ai : 'claude';
    const role = el('select', { name: 'role', 'aria-label': t('Rôle') }, [...ROLES.map(r => el('option', { value: r[0], text: t(r[0]) })), el('option', { value: '', text: t('Personnalisé…') })]);
    role.value = preset ? preset[0] : '';
    const custom = el('input', { name: 'custom', placeholder: t('Nom du rôle'), maxlength: '120', hidden: !!preset, value: preset ? '' : (a.role || '') });
    const brief = el('input', { name: 'brief', placeholder: t('Consignes du rôle (facultatif)'), maxlength: '2000', value: a.brief ?? (preset ? t(preset[1]) : '') });
    role.onchange = () => {
      const p = ROLES.find(r => r[0] === role.value);
      custom.hidden = !!p; if (!p) custom.focus();
      brief.value = p ? t(p[1]) : '';
      estimate();
    };
    ai.onchange = estimate;
    const row = el('li', { class: 'ptAgentRow', 'data-key': key }, [ai, role, custom, brief,
      el('button', { type: 'button', class: 'icon', 'aria-label': t('Retirer'), title: t('Retirer cet agent'), text: '✕', onclick: () => { row.remove(); estimate(); } })]);
    return row;
  }
  function readAgents() {
    return [...$('#ptAgentList').children].map(li => {
      const role = li.querySelector('[name=role]').value || li.querySelector('[name=custom]').value.trim();
      return { key: li.dataset.key, ai: li.querySelector('[name=ai]').value, role, brief: li.querySelector('[name=brief]').value.trim() };
    });
  }
  // estimation avant lancement : appels prévus (agents × tours + synthèse), cas courant et plafond (pire cas). Appel
  // Claude sans état : ≈ 6 000 jetons comptés (prompt système et outils écrits dans le cache à chaque appel), approximatif.
  function estimate() {
    const f = $('#pt-new'), agents = readAgents(), rounds = Math.max(1, Math.min(10, Number(f.rounds.value) || 1));
    const count = {}, ORDER = ['vibe', 'codex', 'agy', 'claude'];
    for (const a of agents) count[a.ai] = (count[a.ai] || 0) + 1;
    // synthèse : famille la moins représentée ; égalité : ordre fixe (lib/party/engine.js, SYNTH_ORDER)
    const synth = Object.keys(count).sort((x, y) => count[x] - count[y] || ORDER.indexOf(x) - ORDER.indexOf(y))[0];
    const callsOf = x => (count[x] || 0) * rounds + (count[x] && synth === x ? 1 : 0), callsC = callsOf('claude'), callsV = callsOf('vibe');
    const cap = Number(f.claudeTokens.value) || 0;
    const parts = [];
    if (callsC) parts.push(`${callsC} ${t('appels Claude')} (≈ ${kTok(Math.min(cap || Infinity, callsC * 6000))} ${t('jetons')}, ${t('approximatif')} ; ${t('au pire')} ${kTok(cap)} : ${t('plafond, aucun appel au-delà')})`);
    if (callsV) parts.push(`${callsV} ${t('appels Mistral')} (0 $ ; ${t('au plus')} ${Number(f.vibeCalls.value) || 0} ${t('appels')})`);
    for (const x of ['codex', 'agy']) if (callsOf(x)) parts.push(`${callsOf(x)} ${t('appels')} ${AI[x]} (${t('avec ton compte')} ; ${t('au plus')} ${Number(f.vibeCalls.value) || 0})`);
    $('#ptEstimate').textContent = agents.length ? `${t('Estimation')} : ${parts.join(' · ')}` : t('Ajoute au moins un agent.');
    $('#ptStart').disabled = !agents.length;
  }
  function openNew(prefill = {}) {
    const f = $('#pt-new');
    f.reset();
    f.topic.value = prefill.topic || '';
    f.cwd.value = prefill.cwd || (sessions.get(active)?.cwd || '');
    // lancé depuis une session (spec 8.2) : débat rattaché, synthèse envoyée à la session à la fin (case cochée)
    const sess = prefill.sessionId && sessions.get(prefill.sessionId);
    newFor = sess ? sess.id : null;
    $('#ptAttach').hidden = !sess;
    $('#ptAttachName').textContent = sess ? sess.name : '';
    f.sendToSession.checked = true;
    f.rounds.value = SETTINGS.partyRounds || 3;
    f.claudeTokens.value = SETTINGS.partyClaudeTokens || 60000;
    f.vibeCalls.value = SETTINGS.partyVibeCalls || 30;
    f.vibeSeconds.value = SETTINGS.partyVibeSeconds || 600;
    agentSeq = 0;
    const vibe = !!setup?.vibe?.installed;
    $('#ptAgentList').replaceChildren(agentRow({ ai: 'claude', role: 'Architecte' }), agentRow({ ai: vibe ? 'vibe' : 'claude', role: 'Avocat du diable' }));
    $('#ptVibeNote').hidden = vibe;
    $('#ptNewErr').textContent = '';
    estimate();
    show('new');
    f.topic.focus();
  }
  $('#ptAddAgent').onclick = () => {
    if ($('#ptAgentList').childElementCount >= 8) return toast(t('8 agents au plus'), true);
    $('#ptAgentList').append(agentRow({ ai: 'claude', role: 'Pragmatique' })); estimate();
  };
  $('#ptPick').onclick = async () => {
    const f = $('#pt-new');
    const dir = window.csmNative ? await window.csmNative.pickFolder(f.cwd.value) : (await api('POST', '/api/pick-folder', { initial: f.cwd.value }).catch(() => ({}))).path;
    if (dir) f.cwd.value = dir;
  };
  $('#pt-new').addEventListener('input', e => { if (e.target.type === 'number' || e.target.name === 'brief') estimate(); });
  $('#pt-new').onsubmit = async e => {
    e.preventDefault();
    const f = e.target, agents = readAgents();
    if (agents.some(a => !a.role)) { $('#ptNewErr').textContent = t('Donne un nom à chaque rôle personnalisé.'); return; }
    $('#ptStart').disabled = true; $('#ptNewErr').textContent = '';
    let d;
    try {
      d = await api('POST', '/api/party', { topic: f.topic.value.trim(), cwd: f.cwd.value.trim(), agents, rounds: Number(f.rounds.value),
        budget: { claudeTokens: Number(f.claudeTokens.value), vibeCalls: Number(f.vibeCalls.value), vibeSeconds: Number(f.vibeSeconds.value) },
        ...(newFor && sessions.has(newFor) ? { sessionId: newFor, sendToSession: f.sendToSession.checked } : {}) });
    } catch (err) { $('#ptNewErr').textContent = errMsg(err); $('#ptStart').disabled = false; return; }
    remember(d);
    // débat créé : jamais de seconde création depuis ce formulaire (bouton laissé désactivé) ; fil illisible → débat
    // affiché quand même avec ce que POST a renvoyé, le fil arrive par la WebSocket
    try { await openDebate(d.id); } catch (err) { showDebate(d, []); toast(errMsg(err), true); }
  };

  // ---------------------------------------------------------------- débats passés
  async function openList() {
    show('list');
    const ul = $('#ptPast');
    let list = [];
    try { list = await api('GET', '/api/party'); } catch (e) { ul.replaceChildren(el('li', { class: 'empty', text: errMsg(e) })); return; }
    ul.replaceChildren(...(list.length ? list.map(x => el('li', { 'data-id': x.id, tabindex: '0', onclick: () => openPast(x.id).catch(() => { }), onkeydown: e => { if (e.key === 'Enter') openPast(x.id).catch(() => { }); } }, [
      el('b', { text: nameOf(x) }),
      el('small', { text: `${new Date(x.createdAt).toLocaleString()} · ${phaseText({ phase: x.phase })} · ${t('tour')} ${x.round || 0}/${x.rounds || '?'} · ${x.cwd || ''}` }),
    ])) : [el('li', { class: 'empty', text: t('Aucun débat pour l\'instant.') })]));
  }

  // ---------------------------------------------------------------- débat en direct
  function phaseText(s) {
    if (s.phase === 'running') return t('en cours');
    if (s.phase === 'paused') return `${t('en pause')}${s.pauseReason && PAUSE[s.pauseReason] ? ` (${t(PAUSE[s.pauseReason])})` : ''}`;
    if (s.phase === 'done') return `${t('terminé')}${s.stopReason && STOP[s.stopReason] ? ` (${t(STOP[s.stopReason])})` : ''}`;
    return s.phase || '';
  }
  const openPast = id => openDebate(id).catch(e => toast(errMsg(e), true));
  // trames reçues pendant la lecture du fil : la WebSocket peut doubler la réponse HTTP (connexions distinctes) ; si
  // une trame est arrivée entre-temps, le fil est relu une fois (entrées manquantes ajoutées, état le plus récent)
  let loading = null; // { id, frames }
  async function openDebate(id) {
    const mine = { id, frames: 0 };
    loading = mine;
    try {
      const r = await api('GET', `/api/party/${id}`);
      showDebate(r.debate, r.log);
      if (mine.frames) {
        const r2 = await api('GET', `/api/party/${id}`);
        remember(r2.debate);
        if (cur?.id === id) { for (const e of r2.log) addEntry(e, false); cur.d = r2.debate; renderState(); renderSynth(); scrollEnd(true); }
      }
    } finally { if (loading === mine) loading = null; }
  }
  function showDebate(debate, log) {
    cur = { id: debate.id, d: debate, log: [], seen: new Set() };
    remember(debate);
    $('#ptLog').replaceChildren();
    for (const e of log) addEntry(e, false);
    renderSynth();
    show('debate');
    renderState();
    scrollEnd(true);
    $('#ptSay').focus();
  }
  // c : débat affiché ({ d, seen }) — zone principale (cur) ou onglet « Débat » du panneau (tab)
  function who(e, c = cur) {
    if (e.type === 'synthesis') return `${t('Synthèse')} (${AI[e.ai] || e.ai || '?'})`;
    const a = c?.d.agents.find(x => x.key === e.agent);
    return `${e.role || a?.role || e.agent || '?'} (${AI[e.ai || a?.ai] || e.ai || '?'})`;
  }
  // durée, puis jetons et coût s'ils sont connus (Mistral : pas de jetons rapportés → rien d'affiché)
  function costText(e) {
    const tok = (e.tokensIn || 0) + (e.tokensOut || 0), parts = [];
    if (e.ms) parts.push(`${Math.round(e.ms / 1000)} s`);
    if (tok) parts.push(`${kTok(tok)} ${t('jetons')}`);
    if (e.cost) parts.push(`${Number(e.cost).toFixed(3)} $`);
    return parts.join(' · ');
  }
  // texte d'agent ou de synthèse : Markdown rendu élément par élément (public/mdview.js), #n lié aux interventions du fil
  const mdBody = (text, c) => el('div', { class: 'ptText md' }, [window.renderMarkdown(text, { refs: c?.seen })]);
  function entryNode(e, c = cur) {
    if (e.type === 'system') return el('div', { class: 'ptSys', 'data-n': e.n, text: `#${e.n} · ${t(e.text)}` }); // texte de l'orchestrateur, jamais d'un agent
    if (e.type === 'user') {
      return el('div', { class: 'ptMsg user', 'data-n': e.n }, [el('small', { class: 'ptEntryHead', text: `#${e.n} · ${t('Toi')}` }), el('div', { class: 'ptText', text: e.text })]);
    }
    // agent ou synthèse : jamais affiché comme l'utilisateur, quel que soit le texte
    const ai = aiOf(e.ai);
    const round = e.type === 'synthesis' ? '' : `${t('Tour')} ${e.round || '?'} · `;
    const head = el('small', { class: 'ptEntryHead' }, [el('span', { class: 'ptNum', text: `#${e.n}` }), ` · ${round}`,
      el('b', { class: `ptWho ai-${ai}`, text: who(e, c) })]);
    if (e.objection) head.append(' ', el('span', { class: 'ptObj', text: t('objection') }));
    if (e.web) head.append(' ', el('span', { class: 'ptObj', text: t('a cherché sur le web') }));
    const cost = costText(e);
    if (cost) head.append(el('span', { class: 'ptCost', text: ` · ${cost}` }));
    return el('div', { class: `ptMsg ${e.type === 'synthesis' ? 'synth' : 'agent'} ai-${ai}${e.objection ? ' obj' : ''}`, 'data-n': e.n }, [head, mdBody(e.text, c)]);
  }
  function addEntry(e, live = true) {
    if (!cur || !e || cur.seen.has(e.n)) return;
    cur.seen.add(e.n); cur.log.push(e);
    const log = $('#ptLog'), atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
    log.append(entryNode(e));
    if (e.type === 'synthesis') renderSynth();
    if (live) scrollEnd(atEnd);
  }
  function scrollEnd(force) { const log = $('#ptLog'); if (force) log.scrollTop = log.scrollHeight; }
  function renderState() {
    if (!cur) return;
    const d = cur.d, s = d.state || {}, b = d.budget || {}, u = s.used || {};
    const fams = new Set(d.agents.map(a => a.ai));
    const meta = [`${t('Tour')} ${s.round || 0}/${(s.turns || []).length || d.rounds}`, phaseText(s)];
    if (fams.has('claude')) meta.push(`${kTok(u.claudeTokens || 0)} ${t('jetons Claude')} / ${kTok(b.claudeTokens || 0)}`);
    if (fams.has('vibe')) meta.push(`${u.vibeCalls || 0}/${b.vibeCalls || 0} ${t('appels Mistral')}`);
    for (const x of ['codex', 'agy']) if (fams.has(x)) meta.push(`${u.others?.[x]?.calls || 0}/${b.vibeCalls || 0} ${t('appels')} ${AI[x]}`);
    $('#ptMeta').textContent = meta.join(' · ');
    const turn = (s.turns || [])[(s.round || 1) - 1];
    const speaking = s.phase !== 'running' || s.step === 'synthesis' ? [] : turn === 'propose' ? (s.queue || []) : (s.queue || []).slice(0, 1);
    $('#ptAgents').replaceChildren(...d.agents.map(a => {
      const removed = (s.removed || []).includes(a.key), out = (s.out || {})[a.key], busy = speaking.includes(a.key);
      const state = removed ? t('retiré') : out ? `${t('indisponible')} : ${t(REASON[out] || out)}` : busy ? t('écrit…') : '';
      const chip = el('span', { class: `ptChip ai-${aiOf(a.ai)}${removed || out ? ' off' : ''}${busy ? ' busy' : ''}`, 'data-key': a.key },
        [el('i', { class: 'ptDot' }), el('span', { text: `${a.role || a.key} (${AI[a.ai] || a.ai})` }), state ? el('small', { text: ` ${state}` }) : null]);
      if (!removed && s.phase !== 'done') chip.append(el('button', { type: 'button', class: 'ptRm', title: t('Retirer cet agent du débat'), 'aria-label': t('Retirer'), text: '✕', onclick: () => removeAgent(a) }));
      return chip;
    }), s.step === 'synthesis' && s.phase === 'running' ? el('small', { class: 'ptChip busy', text: t('synthèse en cours…') }) : '');
    const ctl = name => view.querySelector(`#pt-debate [data-a=${name}]`);
    ctl('pause').hidden = s.phase !== 'running';
    ctl('resume').hidden = s.phase !== 'paused';
    ctl('more').disabled = s.phase !== 'done';
    ctl('stop').disabled = s.phase === 'done';
    $('#ptHeadTopic').textContent = `« ${nameOf(d)} »`;
    // session rattachée : nom, case « envoyer la synthèse » (modifiable pendant le débat), envoi manuel en attente
    const sess = d.sessionId && sessions.get(d.sessionId);
    $('#ptAttachRow').hidden = !d.sessionId;
    $('#ptAttachSess').textContent = sess ? sess.name : t('session introuvable');
    $('#ptSendToSession').checked = !!d.sendToSession;
    $('#ptSendPending').hidden = !(d.sessionId && s.pendingSend);
  }
  async function removeAgent(a) {
    if (!confirm(`${t('Retirer')} « ${a.role} (${AI[a.ai] || a.ai}) » ${t('du débat ?')}`)) return;
    try { cur.d = await api('DELETE', `/api/party/${cur.id}/agents/${a.key}`); renderState(); } catch (e) { toast(errMsg(e), true); }
  }
  // Pause / Reprendre / Un tour de plus / Arrêter (zone principale, onglet « Débat », menu de la liste)
  async function act(id, a) {
    if (a === 'stop' && !confirm(t('Arrêter le débat ? Aucun nouvel appel ne sera fait.'))) return;
    try {
      const d = await api('POST', `/api/party/${id}/${a}`);
      remember(d);
      if (cur?.id === id) { cur.d = d; renderState(); }
    } catch (e) { toast(errMsg(e), true); }
  }
  view.querySelectorAll('#pt-debate [data-a]').forEach(b => { b.onclick = () => { if (cur) void act(cur.id, b.dataset.a); }; });
  $('#ptSendToSession').onchange = async e => {
    if (!cur) return;
    try { const d = await api('PATCH', `/api/party/${cur.id}`, { sendToSession: e.target.checked }); remember(d); cur.d = { ...cur.d, ...d }; } catch (err) { e.target.checked = !e.target.checked; toast(errMsg(err), true); }
  };
  // « Envoyer à la session » : synthèse gardée (session arrêtée ou en veille à la fin du débat)
  async function sendPending(id) {
    try { const d = await api('POST', `/api/party/${id}/send`); remember(d); if (cur?.id === id) { cur.d = d; renderState(); } toast(t('Synthèse envoyée à la session')); } catch (e) { toast(errMsg(e), true); }
  }
  $('#ptSendPending').onclick = () => { if (cur) void sendPending(cur.id); };
  // message de l'utilisateur, à tout moment (même pendant un appel) : lu par chaque agent à son prochain appel
  let saying = false; // un envoi à la fois : deux Entrée rapides ne postent pas deux fois le même message
  async function say() {
    const box = $('#ptSay'), text = box.value.trim();
    if (!cur || !text || saying) return;
    saying = true;
    try { const e = await api('POST', `/api/party/${cur.id}/say`, { text }); if (box.value.trim() === text) box.value = ''; addEntry(e); scrollEnd(true); } catch (e) { toast(errMsg(e), true); } finally { saying = false; }
  }
  $('#ptSend').onclick = () => { void say(); };
  $('#ptSay').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); void say(); } });
  // le champ grandit avec le texte (jusqu'à environ 8 lignes), puis défile ; revient à une ligne une fois envoyé
  const fitSay = () => { const b = $('#ptSay'); b.style.height = 'auto'; b.style.height = `${Math.min(b.scrollHeight + 2, 160)}px`; };
  $('#ptSay').addEventListener('input', fitSay);

  // ---------------------------------------------------------------- synthèse
  const lastSynth = () => cur && [...cur.log].reverse().find(e => e.type === 'synthesis');
  function renderSynth() {
    const e = lastSynth(), box = $('#ptSynth');
    box.hidden = !e;
    if (!e) return;
    $('#ptSynthWarn').replaceChildren(...[
      e.consensusMou ? el('p', { class: 'ptWarn', text: `⚠ ${t('Consensus mou : aucun désaccord trouvé. C\'est un avertissement, pas une réussite : relance un tour ou ajoute un avocat du diable.')}` }) : null,
      e.warning ? el('p', { class: 'ptWarn', text: `⚠ ${t('Synthèse rédigée par une IA de la même famille que les débatteurs.')}` }) : null,
    ].filter(Boolean));
    $('#ptSynthText').replaceChildren(window.renderMarkdown(e.text, { refs: cur.seen }));
    $('#ptSendPending').hidden = !(cur.d.sessionId && cur.d.state?.pendingSend);
  }
  function markdown() {
    const d = cur.d, e = lastSynth();
    const lines = [`# Party · ${d.topic}`, '', `${t('Dossier')} : ${d.cwd}`, `${t('Date')} : ${new Date(d.createdAt || Date.now()).toLocaleString()}`, '', `## ${t('Synthèse')}`, '', e ? e.text : '', '', `## ${t('Fil du débat')}`, ''];
    for (const x of cur.log) {
      if (x.type === 'system') lines.push(`> #${x.n} · ${x.text}`, '');
      else if (x.type === 'user') lines.push(`### #${x.n} · ${t('Toi')}`, '', x.text, '');
      else lines.push(`### #${x.n} · ${x.type === 'synthesis' ? '' : `${t('Tour')} ${x.round} · `}${who(x)}${x.objection ? ` · ${t('objection')}` : ''}`, '', x.text, '');
    }
    return lines.join('\n');
  }
  $('#ptCopy').onclick = () => { const e = lastSynth(); if (e) { void clip.copy(e.text); toast(t('Synthèse copiée')); } };
  $('#ptSave').onclick = async () => {
    const name = `party-${String(cur.d.topic).replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 40) || cur.id}.md`, text = markdown();
    const n = window.csmNative;
    if (n?.pickSave && n.saveText) {
      const file = await n.pickSave(name).catch(() => null);
      if (!file) return;
      if (await n.saveText(file, text).catch(() => false)) toast(t('Enregistré')); else toast(t('Échec de l’enregistrement'), true);
      return;
    }
    const a = el('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' })), download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  // « Envoyer à une session… » : choix de la session et message prérempli ; rien n'est envoyé sans clic sur « Envoyer »
  const sendDlg = $('#dlgPartySend');
  $('#ptSendTo').onclick = () => {
    const e = lastSynth(); if (!e) return;
    const list = sorted();
    $('#ptSendList').replaceChildren(...(list.length ? list.map(s => el('li', {}, [el('label', { class: 'check' }, [
      el('input', { type: 'radio', name: 'ptTo', value: s.id }), ' ', el('span', { class: `dot ${s.status}` }), ' ', el('span', { text: s.name }), ' ', el('small', { class: 'hint', text: s.cwd }),
    ])])) : [el('li', { class: 'empty', text: t('Aucune session.') })]));
    $('#ptSendText').value = `${t('Synthèse d\'un débat du party mode de Kalyxo, sur')} « ${cur.d.topic} ». ${t('Relis-la avec moi avant d\'agir : rien n\'est décidé.')}\n\n${e.text}`;
    $('#ptSendGo').disabled = true;
    sendDlg.returnValue = '';
    sendDlg.showModal();
  };
  $('#ptSendList').addEventListener('change', () => { $('#ptSendGo').disabled = !sendDlg.querySelector('input[name=ptTo]:checked'); });
  sendDlg.addEventListener('close', () => {
    if (sendDlg.returnValue !== 'ok') return;
    const id = sendDlg.querySelector('input[name=ptTo]:checked')?.value, text = $('#ptSendText').value.trim();
    if (id && text) F.sendTo?.([id], text, true).catch(() => { });
  });

  // ---------------------------------------------------------------- trames en direct
  let listT = null;
  window.addEventListener('csm:party', e => {
    const m = e.detail || {};
    if (m.t !== 'party') return;
    track(m);
    if (loading && loading.id === m.id) loading.frames++;
    if (cur && m.id === cur.id) {
      if (m.deleted) { cur = null; if (pane === 'debate') closeView(); return; }
      if (m.entry) addEntry(m.entry);
      if (m.state) { cur.d = { ...cur.d, state: m.state }; renderState(); }
      if (m.meta) { cur.d = { ...cur.d, ...m.meta }; renderState(); }
    }
    tabFrame(m);
    if (shown() && pane === 'list') { clearTimeout(listT); listT = setTimeout(() => { if (shown() && pane === 'list') openList().catch(() => { }); }, 500); } // encore sur la liste à l'échéance
  });

  // ---------------------------------------------------------------- débats dans la liste des sessions (spec 8.1)
  const debates = new Map(); // id -> résumé (GET /api/party, tenu à jour par les trames)
  function nameOf(x) {
    if (x?.name) return x.name;
    const topic = String(x?.topic || '').replace(/\s+/g, ' ').trim();
    return topic.length > 60 ? `${topic.slice(0, 59)}…` : topic || t('Débat');
  }
  // résumé d'un débat complet (réponse de l'API) ou d'une ligne de GET /api/party
  function summary(d) {
    const s = d.state || d;
    return { id: d.id, topic: d.topic, cwd: d.cwd, rounds: d.rounds, createdAt: d.createdAt, name: d.name || '', group: d.group || '', sessionId: d.sessionId || null,
      sendToSession: !!d.sendToSession, phase: s.phase, round: s.round, pendingSend: s.pendingSend || null, stopReason: s.stopReason || null, pauseReason: s.pauseReason || null };
  }
  let listRaf = 0;
  function renderList() {
    if (listRaf) return;
    listRaf = requestAnimationFrame(() => { listRaf = 0; try { render(); } catch { /* liste pas encore prête */ } });
  }
  function remember(d) { if (d?.id) { debates.set(d.id, summary(d)); renderList(); } }
  let loadT = null;
  // bouton « Débattre de… » de la barre de session et onglet « Débat » : party mode activé seulement
  function syncChrome() {
    const on = !!SETTINGS.partyMode, b = $('#btnDebate'), tb = document.querySelector('.ptabs [data-tab=party]');
    if (b && b.hidden === on) { b.hidden = !on; try { fitBar(); } catch { /* barre pas encore prête */ } }
    if (tb) tb.hidden = !on;
    if (!on) F.panelTabFallback?.(); // onglet « Débat » affiché : retour à Modifications
  }
  async function loadDebates() {
    syncChrome();
    if (!SETTINGS.partyMode) { if (debates.size) { debates.clear(); renderList(); } return; }
    let list;
    try { list = await api('GET', '/api/party'); } catch { return; }
    debates.clear();
    for (const x of list) debates.set(x.id, x);
    renderList();
    renderTab();
  }
  // trame { t: 'party', id, entry? | state? | meta? | deleted? } : résumé à jour ; débat inconnu (créé ailleurs) : liste relue
  function track(m) {
    if (m.deleted) { if (debates.delete(m.id)) renderList(); return; }
    const x = debates.get(m.id);
    if (!x) { if (m.state || m.meta) { clearTimeout(loadT); loadT = setTimeout(() => { void loadDebates(); }, 300); } return; }
    if (m.meta) { Object.assign(x, m.meta); renderList(); }
    if (m.state) {
      const before = `${x.phase}|${x.pendingSend}|${x.round}`;
      Object.assign(x, { phase: m.state.phase, round: m.state.round, pendingSend: m.state.pendingSend || null, stopReason: m.state.stopReason || null, pauseReason: m.state.pauseReason || null });
      if (before !== `${x.phase}|${x.pendingSend}|${x.round}`) renderList();
    }
  }
  F.partyDebates = () => (SETTINGS.partyMode ? [...debates.values()] : []);
  // pastille : travaille pendant un appel, attend en pause, terminé, arrêté
  const dotOf = x => (x.phase === 'running' ? 'working' : x.phase === 'paused' ? 'attention' : x.stopReason === 'utilisateur' ? 'exited' : 'idle');
  const PARTY_ICON = 'M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2z|M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1';
  // entrée de la liste (appelée par render() d'app.js) ; sub : débat rattaché, sous sa session
  F.partyItem = (x, { depth = 0, sub = false } = {}) => {
    const dot = dotOf(x);
    // rattaché à une session existante : suit sa session, pas de glisser-déposer vers un groupe
    const attached = !!(x.sessionId && sessions.has(x.sessionId));
    const li = el('li', { class: `party ${dot}${sub ? ' psub' : ''}${F.partyActiveId() === x.id ? ' active' : ''}`, 'data-party': x.id, draggable: attached ? null : 'true',
      title: `${nameOf(x)}\n${x.topic}\n${x.cwd || ''}\n${phaseText(x)}` });
    if (depth) li.style.setProperty('--gd', depth);
    const ic = svgIcon(PARTY_ICON, 12); ic.classList.add('partyIc');
    li.append(
      el('span', { class: `dot ${dot}`, 'data-initial': (nameOf(x).trim().charAt(0) || '?').toUpperCase() }),
      el('span', { class: 'n' }, [ic, ' ', nameOf(x)]),
      el('span', { class: 'acts' }, [el('button', { type: 'button', class: 'ren', title: t('Renommer'), 'aria-label': t('Renommer'), text: '✎', onclick: e => { e.stopPropagation(); void renameDebate(x.id); } })]),
      el('span', { class: 'sub', text: `${t('Débat')} · ${phaseText(x)}${x.pendingSend && x.sessionId ? ` · ${t('synthèse à envoyer')}` : ''}` }),
    );
    li.onclick = () => openPast(x.id).catch(() => { });
    li.ondblclick = () => { void renameDebate(x.id); };
    li.oncontextmenu = e => { e.preventDefault(); e.stopPropagation(); showMenu(debateItems(x.id), e.clientX, e.clientY); };
    if (!attached) li.ondragstart = e => e.dataTransfer.setData('text/csm-party', x.id);
    return li;
  };
  function debateItems(id) {
    const x = debates.get(id); if (!x) return [];
    return [
      [t('Ouvrir'), () => openPast(id).catch(() => { })],
      x.phase === 'paused' ? [t('Reprendre'), () => act(id, 'resume')] : [t('Pause'), () => act(id, 'pause'), { disabled: x.phase !== 'running' }],
      [t('Un tour de plus'), () => act(id, 'more'), { disabled: x.phase !== 'done' }],
      [t('Arrêter'), () => act(id, 'stop'), { disabled: x.phase === 'done' }],
      ...(x.pendingSend && x.sessionId ? [[t('Envoyer à la session'), () => sendPending(id)]] : []),
      '-',
      [t('Renommer'), () => renameDebate(id)],
      [t('Déplacer vers le groupe'), () => showMenu(moveItemsOf(id), ...lastMenuPos), { disabled: !!(x.sessionId && sessions.has(x.sessionId)) }],
      '-',
      [t('Supprimer'), () => deleteDebate(id), { danger: true }],
    ];
  }
  async function patch(id, fields) {
    try { const d = await api('PATCH', `/api/party/${id}`, fields); remember(d); if (cur?.id === id) { cur.d = { ...cur.d, ...d }; renderState(); } return d; } catch (e) { toast(errMsg(e), true); return null; }
  }
  async function renameDebate(id) {
    const x = debates.get(id); if (!x) return;
    const name = await askName(t('Renommer le débat'), nameOf(x), t('Nom affiché dans la liste ; le sujet ne change pas.'));
    if (name) await patch(id, { name });
  }
  F.partyMoveToGroup = (id, g) => patch(id, { group: gClean(g) });
  function moveItemsOf(id) {
    const g = gClean(debates.get(id)?.group);
    return [
      ...groupNames().map(x => [(g === x ? '✓ ' : '') + gIndent(x) + gLeaf(x), () => F.partyMoveToGroup(id, x), { disabled: g === x }]),
      '-',
      [t('Sans groupe'), () => F.partyMoveToGroup(id, ''), { disabled: !g }],
    ];
  }
  async function deleteDebate(id) {
    const x = debates.get(id); if (!x) return;
    if (!confirm(`${t('Supprimer le débat')} « ${nameOf(x)} » ${t('et son fil ? La synthèse déjà envoyée reste dans la session.')}`)) return;
    try { await api('DELETE', `/api/party/${id}`); } catch (e) { toast(errMsg(e), true); return; }
    debates.delete(id); renderList();
    if (cur?.id === id) { cur = null; if (pane === 'debate') closeView(); }
    renderTab();
  }

  // ---------------------------------------------------------------- onglet « Débat » du panneau latéral (spec 8.2)
  let tab = null; // débat rattaché affiché : { id, d, log, seen }
  let tabLoading = null;
  // débat rattaché à la session : celui en cours ou en pause d'abord, sinon le plus récent
  const attachedTo = sid => [...debates.values()].filter(x => x.sessionId === sid)
    .sort((a, b) => ((b.phase !== 'done') - (a.phase !== 'done')) || (b.createdAt || 0) - (a.createdAt || 0))[0];
  const tabBox = () => $('#tab-party');
  const tabOpen = () => { const b = tabBox(); return !!b && !b.hidden && !$('#panel').hidden; };
  function renderTab() {
    if (!tabOpen()) return;
    if (F.isLockedHere?.(active)) { tab = null; tabBox().replaceChildren(el('p', { class: 'hint', text: `🔒 ${t('Session verrouillée')}` })); return; } // rien du débat
    const box = tabBox(), x = active && attachedTo(active);
    if (!SETTINGS.partyMode) { tab = null; box.replaceChildren(el('p', { class: 'hint', text: t('Party mode désactivé (Réglages › Party mode).') })); return; }
    if (!x) {
      tab = null;
      box.replaceChildren(el('p', { class: 'hint', text: t('Aucun débat rattaché à cette session.') }),
        el('button', { type: 'button', class: 'primary', text: t('Débattre de…'), onclick: () => F.partyFromSession(active) }));
      return;
    }
    if (tab?.id === x.id) return paintTab();
    if (tabLoading === x.id) return;
    tabLoading = x.id;
    api('GET', `/api/party/${x.id}`).then(r => {
      tab = { id: x.id, d: r.debate, log: [], seen: new Set() };
      for (const e of r.log) { tab.seen.add(e.n); tab.log.push(e); }
      paintTab(true);
    }).catch(e => { box.replaceChildren(el('p', { class: 'err', text: errMsg(e) })); }).finally(() => { tabLoading = null; });
  }
  // squelette construit une fois par débat (le champ de saisie garde son texte) ; en-tête et fil mis à jour par trame
  function paintTab(scroll) {
    const box = tabBox();
    if (F.isLockedHere?.(active) || tab.d.sessionId !== active) return; // jamais le débat d'une autre session
    if (tab.ui && box.contains(tab.ui.root)) { tabHead(); return; }
    const log = el('div', { class: 'ptLog', 'aria-live': 'polite' }, tab.log.map(e => entryNode(e, tab)));
    const say = el('textarea', { rows: '2', class: 'ptTabSay', placeholder: t('Écrire au débat…'), 'aria-label': t('Écrire au débat') });
    const id = tab.id;
    let saying = false;
    const send = async () => {
      const text = say.value.trim(); if (!text || saying) return;
      saying = true;
      try { await api('POST', `/api/party/${id}/say`, { text }); if (say.value.trim() === text) say.value = ''; } catch (e) { toast(errMsg(e), true); } finally { saying = false; }
    };
    say.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); void send(); } });
    const head = el('div', { class: 'ptTabHead' }), ctl = el('div', { class: 'row ptTabCtl' });
    const root = el('div', { class: 'ptDebate ptTabDebate' }, [head, ctl, log,
      el('div', { class: 'row ptTabSayRow' }, [say, el('button', { type: 'button', class: 'primary', text: t('Envoyer'), onclick: () => { void send(); } })])]);
    tab.ui = { root, head, ctl, log };
    box.replaceChildren(root);
    tabHead();
    if (scroll) log.scrollTop = log.scrollHeight;
  }
  function tabHead() {
    const { head, ctl } = tab.ui, d = tab.d, s = d.state || {}, id = tab.id;
    head.replaceChildren(
      el('span', { class: `dot ${dotOf(summary(d))}` }),
      el('b', { class: 'ptTabName', text: nameOf(d), title: d.topic }),
      el('small', { class: 'ptMeta', text: `${t('Tour')} ${s.round || 0}/${(s.turns || []).length || d.rounds} · ${phaseText(s)}` }));
    const btn = (label, a, o = {}) => el('button', { type: 'button', 'data-a': a, text: t(label), onclick: () => act(id, a), ...o });
    ctl.replaceChildren(
      s.phase === 'paused' ? btn('Reprendre', 'resume') : btn('Pause', 'pause', { disabled: s.phase !== 'running' }),
      btn('Arrêter', 'stop', { class: 'danger', disabled: s.phase === 'done' }),
      d.sessionId && s.pendingSend ? el('button', { type: 'button', class: 'primary', 'data-a': 'send', text: t('Envoyer à la session'), onclick: () => sendPending(id) }) : '',
      el('button', { type: 'button', 'data-a': 'open', text: t('Ouvrir'), title: t('Ouvrir le débat dans la zone principale'), onclick: () => openPast(id) }));
  }
  function tabFrame(m) {
    if (m.deleted && tab?.id === m.id) { tab = null; renderTab(); return; }
    if (!tab || m.id !== tab.id) { if ((m.meta || m.state) && tabOpen()) renderTab(); return; }
    let added = null;
    if (m.entry && !tab.seen.has(m.entry.n)) { tab.seen.add(m.entry.n); tab.log.push(m.entry); added = m.entry; }
    if (m.state) tab.d = { ...tab.d, state: m.state };
    if (m.meta) tab.d = { ...tab.d, ...m.meta };
    if (!tabOpen() || F.isLockedHere?.(active)) return;
    if (tab.d.sessionId !== active) { tab = null; renderTab(); return; } // détaché, ou autre session active : plus affiché ici
    if (!tab.ui || !tabBox().contains(tab.ui.root)) return paintTab(true);
    if (added) {
      const log = tab.ui.log, atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
      log.append(entryNode(added, tab));
      if (atEnd) log.scrollTop = log.scrollHeight;
    }
    if (m.state || m.meta) tabHead();
  }
  F.renderPartyTab = () => { tab = tab && active && attachedTo(active)?.id === tab.id ? tab : null; renderTab(); };

  // ---------------------------------------------------------------- ouverture
  F.openParty = async (prefill = null) => {
    try { await loadSetup(); } catch (e) { $('#pt-setup').replaceChildren(el('p', { class: 'err', text: errMsg(e) })); show('setup'); return; }
    renderSetup();
    if (!setup.enabled) return show('setup');
    if (prefill) return openNew(prefill);
    if (cur && pane === 'debate') return show('debate');
    openNew();
  };
  $('#ptBtnList').onclick = () => { openList().catch(() => { }); };
  $('#ptBtnNew').onclick = () => openNew();
  $('#ptBtnSetup').onclick = async () => { recheck = false; try { await loadSetup(); } catch { } renderSetup(); show('setup'); };
  $('#ptClose').onclick = () => { closeView(); if (active) select(active); };
  $('#btnParty').onclick = () => { void F.openParty(); };
  // Débattre de… depuis une session (spec 8.2) : sujet = sélection du terminal s'il y en a une, dossier de la session,
  // débat rattaché à la session
  F.partyFromSession = sid => {
    const s = sessions.get(sid); if (!s) return;
    let topic = '';
    try { topic = (terms.get(sid)?.term.getSelection() || '').trim().slice(0, 4000); } catch { /* terminal pas encore créé */ }
    void F.openParty({ cwd: s.cwd || '', topic, sessionId: sid });
  };
  F.partyItems = sid => (SETTINGS.partyMode || setup?.enabled ? [[t('Débattre de…'), () => F.partyFromSession(sid)]] : [[t('Party mode : faire débattre des agents ici…'), () => F.partyFromSession(sid)]]);
  $('#btnDebate').onclick = () => { if (active) F.partyFromSession(active); };

  // ---------------------------------------------------------------- Réglages › Party mode
  function renderSettingsCard() {
    const on = $('#partyOn');
    if (on) on.checked = !!SETTINGS.partyMode;
    const st = $('#partyState');
    if (!st || !setup) return;
    const v = setup.vibe || {}, linked = v.connected ? ` · ${t('connecté')}` : '';
    const parts = [`Claude : ${setup.claude?.ok ? t('disponible') : t('introuvable')}`, `Mistral Vibe : ${v.installed ? t('installé') + linked : t('non installé')}`, ...(setup.others || []).map(o => `${o.label} : ${otherShort(o)}`)];
    st.textContent = parts.join(' · ');
  }
  $('#partyOn')?.addEventListener('change', async e => {
    if (e.target.checked) { e.target.checked = await activate(false); return; }
    try { await api('POST', '/api/party/setup/enable', { on: false }); SETTINGS.partyMode = false; if (setup) setup.enabled = false; } catch (err) { toast(errMsg(err), true); e.target.checked = true; }
    renderSettingsCard(); void loadDebates();
  });
  $('#partyOpenBtn')?.addEventListener('click', () => { $('#dlgSettings').close(); void F.openParty(); });
  window.addEventListener('csm:settings-page', e => { if (e.detail === 'party') { renderSettingsCard(); loadSetup().then(renderSettingsCard).catch(() => { }); } });
  window.addEventListener('csm:settings', () => { renderSettingsCard(); void loadDebates(); });
  window.addEventListener('csm:ready', () => { void loadDebates(); });
})();

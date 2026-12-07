'use strict';
// Party mode (spec 5.6, 5.7) : activation et installation guidée de Mistral Vibe, création d'un débat, suivi en direct
// (trames { t: 'party' } relayées par app.js), message de l'utilisateur à tout moment, synthèse (copier, .md, envoyer à
// une session au clic). Les textes venus des IA sont posés en textContent ou rendus en Markdown sûr (public/mdview.js,
// éléments construits un à un, jamais innerHTML) : un agent qui écrit « Toi : … »
// reste dans sa bulle ; seule une entrée de type 'user' s'affiche comme un message de l'utilisateur.
(() => {
  const F = window.csmFeatures = window.csmFeatures || {};
  const dlg = $('#dlgParty');
  if (!dlg) return;
  const IS_WIN = /Win/i.test(navigator.platform || navigator.userAgent);
  const AI = { claude: 'Claude', vibe: 'Mistral' };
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
  const PAUSE = { utilisateur: 'par toi', quota: 'quota Claude atteint', redemarrage: 'après un redémarrage', arret: 'arrêt de CSM' };
  const REASON = { absent: 'CLI absente', auth: 'non connectée', timeout: 'délai dépassé', exit: 'erreur de la CLI' };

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

  function show(name) {
    pane = name;
    for (const p of ['setup', 'list', 'new', 'debate']) $(`#pt-${p}`).hidden = p !== name;
    $('#ptHeadTopic').textContent = name === 'debate' && cur ? `« ${cur.d.topic} »` : '';
    $('#ptBtnList').classList.toggle('on', name === 'list');
    $('#ptBtnSetup').classList.toggle('on', name === 'setup');
    for (const b of [$('#ptBtnList'), $('#ptBtnNew')]) b.disabled = !setup?.enabled;
  }

  // ---------------------------------------------------------------- activation et installation de Vibe (5.7)
  async function loadSetup() { setup = await api('GET', '/api/party/setup'); return setup; }
  // commande de connexion à copier (aucun terminal de commande dans CSM : les sessions lancent toujours Claude Code)
  function setupCommand(p) {
    const bin = p || 'vibe';
    if (IS_WIN) return `$env:PYTHONUTF8='1'; $env:PYTHONIOENCODING='utf-8'; & "${bin}" --setup`;
    return `PYTHONUTF8=1 PYTHONIOENCODING=utf-8 ${/[^\w@%+=:,./-]/.test(bin) ? `"${bin.replace(/(["\\$`])/g, '\\$1')}"` : bin} --setup`;
  }
  function checkMessage(v) {
    if (v.connected) return ['ok', `${t('Connecté à Mistral')} ✓`];
    if (v.reason === 'auth') return ['warn', t('Connecte-toi à Mistral : lance la commande ci-dessus dans un terminal, puis « Vérifier ».')];
    if (v.reason === 'timeout' || v.reason === 'exit') return ['warn', t('Mistral ne répond pas (réseau ?). Réessaie « Vérifier » dans un instant.')];
    if (v.reason === 'absent') return ['warn', t('Vibe introuvable : réinstalle-le.')];
    return ['', t('Connexion pas encore vérifiée.')];
  }
  function renderSetup() {
    const box = $('#pt-setup'), st = setup;
    box.replaceChildren();
    if (!st) return;
    const v = st.vibe || {};
    box.append(el('p', { class: 'ptLead', text: t('Fais débattre plusieurs agents (Claude et Mistral Vibe) sur une question : propositions, critiques croisées, position finale, puis une synthèse rédigée par une IA qui n\'a pas débattu. Tout se fait en lecture seule ; c\'est toi qui tranches.') }));
    const rows = el('div', { class: 'ptAis' });
    rows.append(el('div', { class: 'ptAi' }, [el('span', { class: `ptDot ${st.claude?.ok ? 'ok' : 'off'}` }), el('b', { text: 'Claude' }),
      el('small', { text: st.claude?.ok ? t('disponible') : t('Claude Code introuvable') })]));
    const vibeRow = el('div', { class: 'ptAi' }, [el('span', { class: `ptDot ${v.installed ? (v.connected ? 'ok' : 'att') : 'off'}` }), el('b', { text: 'Mistral Vibe' }),
      el('small', { text: v.installed ? `${t('installé')}${v.version ? ` (${v.version})` : ''}${v.connected ? ` · ${t('connecté')}` : ''}` : t('non installé') })]);
    if (!v.installed) vibeRow.append(el('button', { type: 'button', id: 'ptInstallOpen', text: t('Installer Mistral Vibe…'), onclick: () => openInstall() }));
    rows.append(vibeRow);
    box.append(rows);
    if (v.installed) {
      const cmd = setupCommand(v.path);
      const [cls, msg] = checkMessage(v);
      box.append(el('div', { class: 'ptConnect' }, [
        el('h4', { text: t('Se connecter à Mistral') }),
        el('p', { class: 'hint', text: t('Ouvre un terminal, colle cette commande et suis les étapes (clé d\'API Mistral), puis clique « Vérifier ». CSM vérifie par un vrai appel gratuit (--max-price 0).') }),
        el('div', { class: 'ptCmd' }, [el('code', { id: 'ptSetupCmd', text: cmd }), el('button', { type: 'button', text: t('Copier'), onclick: () => { void clip.copy(cmd); toast(t('Commande copiée')); } })]),
        el('div', { class: 'row' }, [el('button', { type: 'button', id: 'ptCheck', text: t('Vérifier'), onclick: e => check(e.currentTarget) }), el('small', { id: 'ptCheckMsg', class: cls, text: msg })]),
      ]));
    }
    const act = el('div', { class: 'ptActRow' });
    if (!st.enabled) {
      act.append(el('button', { type: 'button', class: 'primary', id: 'ptEnable', text: t('Activer le party mode'), onclick: () => activate() }));
      act.append(el('small', { class: 'hint', text: t('Rien n\'est installé ni lancé sans ton accord. Désactivable dans Réglages › Party mode.') }));
    } else act.append(el('button', { type: 'button', class: 'primary', text: t('Nouveau débat'), onclick: () => openNew() }));
    box.append(act);
  }
  async function check(btn) {
    btn.disabled = true; $('#ptCheckMsg').className = ''; $('#ptCheckMsg').textContent = t('Vérification (appel test à Mistral)…');
    try { setup = await api('POST', '/api/party/setup/check'); renderSetup(); } catch (e) {
      btn.disabled = false; $('#ptCheckMsg').className = 'warn';
      $('#ptCheckMsg').textContent = /installation/.test(e.message) ? t('Installation en cours : réessaie après.') : errMsg(e);
    }
  }
  // activer ne lance rien ; Vibe absent : la fenêtre d'installation est proposée (rien sans clic sur « Installer »)
  // inDialog : appelé depuis la fenêtre du party mode (sinon depuis Réglages : seule l'installation est proposée)
  async function activate(inDialog = true) {
    try { await api('POST', '/api/party/setup/enable', { on: true }); SETTINGS.partyMode = true; await loadSetup(); } catch (e) { toast(errMsg(e), true); return false; }
    renderSettingsCard(); renderSetup();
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
      if (dlg.open && pane !== 'debate') show('setup'); // un débat affiché n'est pas remplacé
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
    ]);
    ai.value = a.ai === 'vibe' && setup?.vibe?.installed ? 'vibe' : 'claude';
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
    const nC = agents.filter(a => a.ai === 'claude').length, nV = agents.length - nC;
    const synthVibe = nV > 0 && nV <= nC; // synthèse : famille la moins représentée (égalité : Mistral)
    const callsC = nC * rounds + (agents.length && !synthVibe ? 1 : 0), callsV = nV * rounds + (synthVibe ? 1 : 0);
    const cap = Number(f.claudeTokens.value) || 0;
    const parts = [];
    if (callsC) parts.push(`${callsC} ${t('appels Claude')} (≈ ${kTok(Math.min(cap || Infinity, callsC * 6000))} ${t('jetons')}, ${t('approximatif')} ; ${t('au pire')} ${kTok(cap)} : ${t('plafond, aucun appel au-delà')})`);
    if (callsV) parts.push(`${callsV} ${t('appels Mistral')} (0 $ ; ${t('au plus')} ${Number(f.vibeCalls.value) || 0} ${t('appels')})`);
    $('#ptEstimate').textContent = agents.length ? `${t('Estimation')} : ${parts.join(' · ')}` : t('Ajoute au moins un agent.');
    $('#ptStart').disabled = !agents.length;
  }
  function openNew(prefill = {}) {
    const f = $('#pt-new');
    f.reset();
    f.topic.value = prefill.topic || '';
    f.cwd.value = prefill.cwd || (sessions.get(active)?.cwd || '');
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
        budget: { claudeTokens: Number(f.claudeTokens.value), vibeCalls: Number(f.vibeCalls.value), vibeSeconds: Number(f.vibeSeconds.value) } });
    } catch (err) { $('#ptNewErr').textContent = errMsg(err); $('#ptStart').disabled = false; return; }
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
    ul.replaceChildren(...(list.length ? list.map(x => el('li', { 'data-id': x.id, tabindex: '0', onclick: () => openPast(x.id), onkeydown: e => { if (e.key === 'Enter') openPast(x.id); } }, [
      el('b', { text: x.topic }),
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
  async function openDebate(id) {
    const r = await api('GET', `/api/party/${id}`);
    showDebate(r.debate, r.log);
  }
  function showDebate(debate, log) {
    cur = { id: debate.id, d: debate, log: [], seen: new Set() };
    $('#ptLog').replaceChildren();
    for (const e of log) addEntry(e, false);
    renderSynth();
    show('debate');
    renderState();
    scrollEnd(true);
    $('#ptSay').focus();
  }
  const agentOf = key => cur.d.agents.find(a => a.key === key);
  function who(e) {
    if (e.type === 'synthesis') return `${t('Synthèse')} (${AI[e.ai] || e.ai || '?'})`;
    const a = agentOf(e.agent);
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
  const mdBody = text => el('div', { class: 'ptText md' }, [window.renderMarkdown(text, { refs: cur?.seen })]);
  function entryNode(e) {
    if (e.type === 'system') return el('div', { class: 'ptSys', 'data-n': e.n, text: `#${e.n} · ${e.text}` });
    if (e.type === 'user') {
      return el('div', { class: 'ptMsg user', 'data-n': e.n }, [el('small', { class: 'ptEntryHead', text: `#${e.n} · ${t('Toi')}` }), el('div', { class: 'ptText', text: e.text })]);
    }
    // agent ou synthèse : jamais affiché comme l'utilisateur, quel que soit le texte
    const ai = e.ai === 'vibe' ? 'vibe' : 'claude';
    const round = e.type === 'synthesis' ? '' : `${t('Tour')} ${e.round || '?'} · `;
    const head = el('small', { class: 'ptEntryHead' }, [el('span', { class: 'ptNum', text: `#${e.n}` }), ` · ${round}`,
      el('b', { class: `ptWho ai-${ai}`, text: who(e) })]);
    if (e.objection) head.append(' ', el('span', { class: 'ptObj', text: t('objection') }));
    const c = costText(e);
    if (c) head.append(el('span', { class: 'ptCost', text: ` · ${c}` }));
    return el('div', { class: `ptMsg ${e.type === 'synthesis' ? 'synth' : 'agent'} ai-${ai}${e.objection ? ' obj' : ''}`, 'data-n': e.n }, [head, mdBody(e.text)]);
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
    $('#ptMeta').textContent = meta.join(' · ');
    const turn = (s.turns || [])[(s.round || 1) - 1];
    const speaking = s.phase !== 'running' || s.step === 'synthesis' ? [] : turn === 'propose' ? (s.queue || []) : (s.queue || []).slice(0, 1);
    $('#ptAgents').replaceChildren(...d.agents.map(a => {
      const removed = (s.removed || []).includes(a.key), out = (s.out || {})[a.key], busy = speaking.includes(a.key);
      const state = removed ? t('retiré') : out ? `${t('indisponible')} : ${t(REASON[out] || out)}` : busy ? t('écrit…') : '';
      const chip = el('span', { class: `ptChip ai-${a.ai === 'vibe' ? 'vibe' : 'claude'}${removed || out ? ' off' : ''}${busy ? ' busy' : ''}`, 'data-key': a.key },
        [el('i', { class: 'ptDot' }), el('span', { text: `${a.role || a.key} (${AI[a.ai] || a.ai})` }), state ? el('small', { text: ` ${state}` }) : null]);
      if (!removed && s.phase !== 'done') chip.append(el('button', { type: 'button', class: 'ptRm', title: t('Retirer cet agent du débat'), 'aria-label': t('Retirer'), text: '✕', onclick: () => removeAgent(a) }));
      return chip;
    }), s.step === 'synthesis' && s.phase === 'running' ? el('small', { class: 'ptChip busy', text: t('synthèse en cours…') }) : '');
    const ctl = name => dlg.querySelector(`#pt-debate [data-a=${name}]`);
    ctl('pause').hidden = s.phase !== 'running';
    ctl('resume').hidden = s.phase !== 'paused';
    ctl('more').disabled = s.phase !== 'done';
    ctl('stop').disabled = s.phase === 'done';
    $('#ptHeadTopic').textContent = `« ${d.topic} »`;
  }
  async function removeAgent(a) {
    if (!confirm(`${t('Retirer')} « ${a.role} (${AI[a.ai] || a.ai}) » ${t('du débat ?')}`)) return;
    try { cur.d = await api('DELETE', `/api/party/${cur.id}/agents/${a.key}`); renderState(); } catch (e) { toast(errMsg(e), true); }
  }
  dlg.querySelectorAll('#pt-debate [data-a]').forEach(b => {
    b.onclick = async () => {
      if (!cur) return;
      if (b.dataset.a === 'stop' && !confirm(t('Arrêter le débat ? Aucun nouvel appel ne sera fait.'))) return;
      try { cur.d = await api('POST', `/api/party/${cur.id}/${b.dataset.a}`); renderState(); } catch (e) { toast(errMsg(e), true); }
    };
  });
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
    $('#ptSendText').value = `${t('Synthèse d\'un débat du party mode de CSM, sur')} « ${cur.d.topic} ». ${t('Relis-la avec moi avant d\'agir : rien n\'est décidé.')}\n\n${e.text}`;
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
    if (cur && m.id === cur.id) {
      if (m.entry) addEntry(m.entry);
      if (m.state) { cur.d = { ...cur.d, state: m.state }; renderState(); }
    }
    if (dlg.open && pane === 'list') { clearTimeout(listT); listT = setTimeout(() => { openList().catch(() => { }); }, 500); }
  });

  // ---------------------------------------------------------------- ouverture
  F.openParty = async (prefill = null) => {
    if (!dlg.open) dlg.showModal();
    try { await loadSetup(); } catch (e) { $('#pt-setup').replaceChildren(el('p', { class: 'err', text: errMsg(e) })); show('setup'); return; }
    renderSetup();
    if (!setup.enabled) return show('setup');
    if (prefill) return openNew(prefill);
    if (cur && pane === 'debate') return;
    await openList();
    if (!$('#ptPast [data-id]')) openNew();
  };
  $('#ptBtnList').onclick = () => { openList().catch(() => { }); };
  $('#ptBtnNew').onclick = () => openNew();
  $('#ptBtnSetup').onclick = async () => { try { await loadSetup(); } catch { } renderSetup(); show('setup'); };
  $('#ptClose').onclick = () => dlg.close();
  $('#btnParty').onclick = () => { void F.openParty(); };
  // menu d'une session : dossier de la session prérempli
  F.partyItems = sid => [[t('Party mode : faire débattre des agents ici…'), () => { void F.openParty({ cwd: sessions.get(sid)?.cwd || '' }); }]];

  // ---------------------------------------------------------------- Réglages › Party mode
  function renderSettingsCard() {
    const on = $('#partyOn');
    if (on) on.checked = !!SETTINGS.partyMode;
    const st = $('#partyState');
    if (st && setup) st.textContent = `Claude : ${setup.claude?.ok ? t('disponible') : t('introuvable')} · Mistral Vibe : ${setup.vibe?.installed ? `${t('installé')}${setup.vibe.connected ? ` · ${t('connecté')}` : ''}` : t('non installé')}`;
  }
  $('#partyOn')?.addEventListener('change', async e => {
    if (e.target.checked) { e.target.checked = await activate(false); return; }
    try { await api('POST', '/api/party/setup/enable', { on: false }); SETTINGS.partyMode = false; if (setup) setup.enabled = false; } catch (err) { toast(errMsg(err), true); e.target.checked = true; }
    renderSettingsCard();
  });
  $('#partyOpenBtn')?.addEventListener('click', () => { $('#dlgSettings').close(); void F.openParty(); });
  window.addEventListener('csm:settings-page', e => { if (e.detail === 'party') { renderSettingsCard(); loadSetup().then(renderSettingsCard).catch(() => { }); } });
  window.addEventListener('csm:settings', renderSettingsCard);
})();

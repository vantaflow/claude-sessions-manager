'use strict';
// Réglages › Sécurité : effacement à distance d'une autre machine, « Tout effacer » sur cette machine (lib/wipe.js).
(() => {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const dlg = $('#dlgSettings');
  const sec = dlg?.querySelector('section[data-st=security]');
  if (!sec) return;
  const when = t => t ? new Date(t).toLocaleString() : '';

  // compte rendu d'une machine effacée : codes du serveur (lib/erase.js), jamais de chemin
  const FAILS = { online: 'données en ligne', processes: 'programmes encore ouverts', vault: 'coffre', keys: 'clés de la machine', 'claude-account': 'compte Claude', 'claude-logout': 'connexion à Claude pas révoquée : déconnecte tous les appareils sur claude.ai', settings: 'code de synchro', share: 'dossier Kalyxo Drive', 'share-link': 'dossier Kalyxo Drive (lien retiré, contenu ailleurs gardé)', 'share-cloud': 'dossier Kalyxo Drive gardé : dans un dossier synchronisé ou sur un autre disque', 'share-git': 'dossier Kalyxo Drive gardé : il contient un dépôt git', 'share-missing': 'dossier Kalyxo Drive introuvable (disque débranché, dossier déplacé)', 'claude-data': 'dossier de Claude Code', 'claude-link': 'dossier de Claude Code (des liens y menaient ailleurs : leur contenu est gardé)', 'claude-cloud': 'dossier de Claude Code gardé : dans un dossier synchronisé ou sur un autre disque', 'claude-kept': 'dossier de Claude Code : éléments non reconnus ou avec un dépôt git, gardés', 'claude-keys': 'une clé d’API ou un jeton est resté dans les réglages de Claude Code : révoque-le', 'claude-app': 'programme Claude Code : pas retiré, ou installation inconnue', conversations: 'conversations', 'csm-data': 'données de Kalyxo', profile: 'données de la fenêtre : effacées au prochain lancement de Kalyxo', 'order-refused': 'ordre complet refusé (signature) : données de Kalyxo seulement', 'scope-reduced': 'effacement interrompu trop longtemps : le reste n’a pas été effacé, à refaire depuis Réglages › Sécurité', damaged: 'informations de l’effacement abîmées : données de Kalyxo seulement, le reste à refaire depuis Réglages › Sécurité', reinstalled: 'Kalyxo a été réinstallé avant la fin : le reste n’a pas été effacé, à refaire depuis Réglages › Sécurité si c’est toujours voulu', uninstall: 'Kalyxo pas désinstallé', 'uninstall-admin': 'Kalyxo pas désinstallé : droits administrateur nécessaires', 'uninstall-store': 'Kalyxo à désinstaller depuis le Microsoft Store' };
  const fails = l => (Array.isArray(l) ? l : String(l || '').split(' ')).filter(Boolean).map(c => t(FAILS[c] || 'autre'));
  const done = w => {
    const f = fails(w.failed), s = w.state === 'started' ? `${t('effacement commencé, sans compte rendu pour l’instant (il ira jusqu’au bout, même après « Oublier ») :')} ${when(w.done)}` : w.state === 'uninstalling' ? `${t('données effacées, désinstallation lancée (non confirmée) le')} ${when(w.reported)}`
      : w.state === 'done' ? `${t('effacement terminé le')} ${when(w.reported)}` : w.state === 'partial' ? `${t('effacement incomplet le')} ${when(w.reported)}` : `${t('effacement déclaré par la machine le')} ${when(w.done)}`;
    // ordre complet, et la machine n'a pas dit tout effacer (version ancienne, signature refusée) : ne pas laisser croire l'inverse
    const less = w.full && w.scope !== 'all' ? ` · <b class="warn">${esc(t('elle n’a pas confirmé tout effacer : considère son dossier partagé, ~/.claude et le compte Claude comme toujours là'))}</b>` : '';
    // le jeton d'une machine déconnectée reste accepté par Claude tant qu'il n'est pas révoqué dans le compte
    const claude = w.full ? ` · ${esc(t('déconnecte-la aussi dans les réglages de ton compte Claude : une connexion copiée avant l’effacement resterait valable'))}` : '';
    return esc(s) + claude + less + (f.length ? ` · <b class="warn">${esc(t('à vérifier :') + ' ' + f.join(', '))}</b>` : '');
  };
  // ticket de l'app : sans elle (navigateur), rien ne s'efface d'ici
  const ticket = async (kind, bio) => {
    if (!window.csmNative?.wipeTicket) throw new Error('à faire dans la fenêtre de l’application Kalyxo Sessions');
    const r = await window.csmNative.wipeTicket(kind, bio); if (!r?.ticket) throw new Error(r?.error || 'réservé à l’application'); return r.ticket;
  };
  const NOT_SHARED = 'sauf s’il est dans iCloud, Dropbox, OneDrive ou un autre dossier synchronisé, sur un autre disque, ou s’il contient un dépôt git';
  const NOT_CLAUDE = 'sauf s’il est dans un dossier synchronisé ou sur un autre disque ; si c’est un lien ou un dossier choisi par CLAUDE_CONFIG_DIR, seulement sa connexion, ses conversations et son historique';
  // confirmation d'un effacement à distance : nom, liste exacte, EFFACER, nom retapé ; ordre complet : aussi le mot de passe maître s'il est posé, sinon Touch ID ou Windows Hello
  const ask = (x, master, bio) => new Promise(resolve => {
    const d = $('#dlgWipe'), word = $('#wipeWord'), again = $('#wipeName'), pass = $('#wipePass'), ok = $('#wipeOk'), proof = !x.full || master || !!bio;
    $('#wipeTitle').textContent = `${t('Effacer')} « ${x.label} » ?`;
    $('#wipeInUse').hidden = !x.inUse; $('#wipeUnknown').hidden = x.known;
    $('#wipePassRow').hidden = !x.full || !master; $('#wipeNoProof').hidden = proof; $('#wipeBio').hidden = !x.full || master || !bio;
    $('#wipeBio').textContent = t(bio === 'hello' ? 'Windows Hello te sera demandé.' : 'Touch ID te sera demandé.');
    const base = ['données de Kalyxo : sessions, coffre, mémoire, salons, code de synchro, journaux', 'ses sessions en cours s’arrêtent : le travail non enregistré est perdu'];
    $('#wipeList').innerHTML = [...base, ...(x.full ? ['son dossier Kalyxo Drive', 'son dossier ~/.claude et ~/.claude.json, avec toutes les conversations', 'la connexion au compte Claude', 'le programme Claude Code', 'Kalyxo lui-même (désinstallé ; sur Mac, pour tous les comptes de l’ordinateur)'] : ['conversations de ses sessions (sa version de Kalyxo ne sait pas effacer plus)'])]
      .map(k => `<li>${esc(t(k))}${/^son dossier/.test(k) ? `<br><small>${esc(t(/~\/\.claude/.test(k) ? NOT_CLAUDE : NOT_SHARED))}</small>` : ''}</li>`).join('');
    word.value = again.value = pass.value = ''; ok.disabled = true;
    const check = () => { ok.disabled = !proof || word.value !== 'EFFACER' || again.value.trim() !== x.label || (x.full && master && !pass.value); };
    word.oninput = again.oninput = pass.oninput = check;
    d.onclose = () => { const r = d.returnValue === 'ok' && !ok.disabled ? { name: again.value, password: pass.value } : null; pass.value = ''; resolve(r); };
    d.returnValue = ''; d.showModal(); again.focus();
  });

  async function renderMachines() {
    const ul = $('#wipeMachines');
    let d; try { d = await api('GET', '/api/wipe/machines'); } catch (e) { ul.innerHTML = `<li class="empty"><small>${esc(e.message)}</small></li>`; return; }
    $('#accountHint').hidden = !d.sync || !/^https?:\/\//.test(d.account || '');
    if (d.account) $('#accountLink').href = d.account;
    if (!d.sync) { ul.innerHTML = `<li class="empty"><small>${t('Synchronisation désactivée : pas d\'effacement à distance.')}</small></li>`; return; }
    renderRescue(d);
    const others = d.devices.filter(x => x.dev !== d.me), blocks = d.blocks || [], pending = d.pending || [];
    // machines hors de la liste : à approuver, ou effacées et gardées à l'écart
    const row = (dev, name, st, acts) => `<li data-dev="${esc(dev)}"><div><b>${esc(name)}</b><small>${st}</small></div><span class="acts">${acts}</span></li>`;
    const act = (a, label, cls = '') => `<button data-do="${a}"${cls ? ` class="${cls}"` : ''}>${t(label)}</button>`;
    const extra = pending.map(x => row(x.dev, x.name || x.dev, x.admin ? `<b class="warn">${t('nombre de machines atteint : attend l’accord du propriétaire du serveur')}</b>` : `<b class="warn">${t(x.joined ? 'ajoutée à ton compte : confirme-la si c’est la tienne. Avant, elle ne peut ni changer le code ni effacer. Code :' : 'nouvelle machine à approuver : seulement si elle affiche ce code')} <span class="code">${esc(x.code || '?')}</span></b>`, x.admin ? '' : act('approve', x.joined ? 'Confirmer' : 'Approuver') + act('refuse', x.joined ? 'Couper l’accès' : 'Refuser', 'danger'))).join('')
      + d.wipes.filter(w => w.done && !others.some(x => x.dev === w.dev)).map(w => row(w.dev, w.dev, `${done(w)} · ${t('reste refusée ; perdue ou volée : change aussi de code')}`, act('forget', 'Oublier'))).join('');
    ul.innerHTML = others.length || extra ? extra + others.map(x => {
      const cut = blocks.find(y => y.dev === x.dev);
      const w = d.wipes.find(y => y.dev === x.dev);
      const st = w && !w.done ? `<b class="warn">${t('effacement en attente de sa connexion')}</b>` : w?.done ? done(w) : `${t('vue le')} ${when(x.seen)}`;
      const waiting = w && !w.done, away = Date.now() - (x.seen || 0) > 5 * 60e3;
      const marks = [x.known ? '' : t('nom donné par le serveur, non vérifié'), cut ? `<b class="warn">${t('accès coupé')}</b>` : '', st].filter(Boolean).join(' · ');
      const wipe = waiting ? `<button data-a="cancel">${t('Annuler')}</button>` : `<button data-a="wipe" class="danger">${t('Effacer à distance')}</button>`;
      const acts = (cut && cut.origin !== 'admin' ? act('restore', 'Rétablir l’accès') : '') + (away && !waiting ? act('forget', 'Retirer') : '') + wipe;
      return `<li data-dev="${esc(x.dev)}"><div><b>${esc(x.label || x.name || x.dev)}</b><small>${marks}</small></div><span class="acts">${acts}</span></li>`;
    }).join('') : `<li class="empty"><small>${t('Aucune autre machine vue par le serveur de synchro.')}</small></li>`;
    ul.querySelectorAll('li[data-dev]').forEach(li => {
      const dev = li.dataset.dev;
      li.querySelectorAll('[data-do]').forEach(b => b.addEventListener('click', async () => {
        if (b.dataset.do === 'forget' && !confirm(t('Retirer cet ordinateur de ton compte ? Sa place se libère ; rien n’y est effacé.'))) return;
        await api('POST', '/api/wipe/device', { dev, action: b.dataset.do, code: pending.find(x => x.dev === dev)?.code }).catch(e => alert(t(e.message)));
        renderMachines().catch(() => { });
      }));
      li.querySelector('[data-a=wipe]')?.addEventListener('click', async () => {
        const x = others.find(y => y.dev === dev), bio = x.full ? await window.csmNative?.presence?.() || '' : '', c = await ask(x, d.master, bio);
        if (!c) return;
        try { await api('POST', '/api/wipe/remote', { dev, confirm: 'EFFACER', name: c.name, ticket: await ticket('remote', x.full && !d.master && !!bio), ...(x.full ? { all: true, password: c.password } : {}) }); } catch (e) { alert(t(e.message)); }
        renderMachines().catch(() => { });
      });
      li.querySelector('[data-a=cancel]')?.addEventListener('click', async () => { await api('DELETE', `/api/wipe/remote/${dev}`).catch(e => alert(e.message)); renderMachines().catch(() => { }); });
    });
  }

  // ---------------------------------------------------------------- code de secours
  let rescueMaster = false;
  function renderRescue(d) {
    const on = Number.isFinite(d.rescue); $('#rescueBox').hidden = !on; if (!on) return; // serveur d'avant la 3.130
    rescueMaster = !!d.master; $('#rescuePass').hidden = !rescueMaster;
    $('#rescueState').textContent = (d.rescue ? `${t('Code créé le')} ${when(d.rescue)}` : t('Aucun code de secours')) + (d.rescueOld ? `. ${t('Le code précédent marche encore jusqu’au')} ${when(d.rescueOld)}.` : '');
    $('#rescueNew').textContent = t(d.rescue ? 'Remplacer le code' : 'Créer un code de secours'); $('#rescueDrop').hidden = !d.rescue;
  }
  async function setRescue(remove) {
    const pass = $('#rescuePass'), bio = rescueMaster ? '' : await window.csmNative?.presence?.() || '';
    if (remove && !confirm(t('Retirer le code de secours ? Il marchera encore 14 jours, puis tu ne pourras plus effacer un ordinateur perdu sans une autre machine.'))) return;
    try {
      const r = await api('POST', '/api/wipe/rescue', { remove, password: pass.value, ticket: await ticket('rescue', !!bio) });
      if (r.code) { $('#rescueCode').textContent = r.code; $('#rescueShown').hidden = false; $('#rescueCopy').textContent = t('Copier'); $('#rescueOk').focus(); }
    } catch (e) { alert(t(e.message)); }
    pass.value = ''; renderMachines().catch(() => { });
  }
  const hideRescue = () => { $('#rescueCode').textContent = ''; $('#rescueShown').hidden = true; };
  $('#rescueNew').onclick = () => setRescue(false); $('#rescueDrop').onclick = () => setRescue(true);
  $('#rescueCopy').onclick = () => navigator.clipboard.writeText($('#rescueCode').textContent).then(() => { $('#rescueCopy').textContent = t('Copié'); }, () => { });
  $('#rescueOk').onclick = hideRescue; dlg.addEventListener('close', hideRescue);

  const box = $('#wipeConfirm'), go = $('#wipeGo');
  box.addEventListener('input', () => { go.disabled = box.value !== 'EFFACER'; });
  // ~/.claude contient la connexion (sauf macOS, trousseau) : l'effacer déconnecte aussi
  $('#wipeClaude').addEventListener('change', e => { const a = $('#wipeAccount'); a.disabled = e.target.checked; if (e.target.checked) a.checked = true; });
  $('#wipeAccount').disabled = true;
  async function renderHere() {
    let p; try { p = await api('GET', '/api/wipe/plan'); } catch { return; }
    $('#wipeHere').textContent = p.machine; $('#wipeClaudeDir').textContent = p.claude + (p.configDir ? ', ' + p.configDir : '');
    // dossier synchronisé ou sur un autre disque : jamais effacé, la case le dit
    const keep = (id, why) => { const c = $('#' + id); c.disabled = !!why; if (why) c.checked = false; };
    keep('wipeShare', p.shareWhy); $('#wipeShareDir').textContent = p.share + ' · ' + t(p.shareWhy ? FAILS[p.shareWhy] : NOT_SHARED);
    $('#wipeClaudeWhy').textContent = '· ' + t(p.claudeWhy ? FAILS[p.claudeWhy] : NOT_CLAUDE); if (p.claudeWhy) { keep('wipeClaude', p.claudeWhy); $('#wipeAccount').disabled = false; }
    $('#wipeUninstall').disabled = !p.app; if (!p.app) $('#wipeUninstall').checked = false;
    $('#wipeAppHint').textContent = p.app ? p.app + (p.everyone ? ' · ' + t('retirée pour tous les comptes de ce Mac') : '') : t(FAILS[p.appWhy] || FAILS.uninstall);
  }
  go.onclick = async () => {
    const on = id => $('#' + id).checked, online = on('wipeOnline'), parts = { share: on('wipeShare'), claude: on('wipeClaude'), account: on('wipeAccount'), uninstall: on('wipeUninstall') };
    const list = ['données de Kalyxo', 'sessions en cours arrêtées : travail non enregistré perdu', ...(parts.share ? ['dossier Kalyxo Drive'] : []), ...(parts.claude ? ['dossier de Claude Code'] : []), ...(parts.account ? ['compte Claude'] : []), ...(parts.uninstall ? ['Kalyxo lui-même (désinstallé)'] : []), ...(online ? ['données en ligne'] : [])].map(k => '- ' + t(k));
    if (!confirm(`${t('Dernière confirmation : tout effacer sur cette machine')} (${$('#wipeHere').textContent}) ?\n\n${list.join('\n')}\n\n${t('C\'est irréversible.')}`)) return;
    go.disabled = true;
    try { await api('POST', '/api/wipe', { confirm: 'EFFACER', online, parts, ticket: await ticket('local') }); } catch (e) { alert(t(e.message)); go.disabled = false; }
  };
  dlg.querySelector('.setNav [data-st=security]').addEventListener('click', () => { void renderMachines(); void renderHere(); });

  // nouvelle machine dans l'espace de synchro (3.95) : notification, même en « ne pas déranger » (sécurité), et liste
  // des machines rafraîchie si elle est affichée
  window.addEventListener('csm:ws', e => {
    const m = e.detail; if (m?.t !== 'newdev') return;
    const title = t('Nouvelle machine dans ta synchronisation'), body = `« ${m.name || m.dev} » ${t('vient de rejoindre ton espace. Si ce n’est pas toi : Réglages › Sécurité, ou la page Mon compte.')}`;
    if (!sec.hidden) renderMachines().catch(() => { });
    if (window.csmNative?.notify) { window.csmNative.notify(title, body, ''); return; }
    if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body, tag: 'csm-newdev-' + m.dev, icon: 'icon.svg' });
  });

  // effacement (demandé ici ou à distance) : écran d'attente, stockage local vidé, serveur vierge relancé
  window.addEventListener('csm:ws', e => {
    const m = e.detail; if (m?.t !== 'wipe') return;
    let o = document.getElementById('wipeOverlay');
    if (!o) { o = document.createElement('div'); o.id = 'wipeOverlay'; o.className = 'wipeOverlay'; document.body.append(o); }
    // sur place, avant de désinstaller : ce qui n'a pas été effacé, à lire (l'application est seule à pouvoir le dire)
    if (m.phase === 'confirm') {
      const p = document.createElement('div'), b = document.createElement('button'); p.textContent = `${t('Données effacées, sauf :')} ${fails(m.failed).join(' ; ')}`; b.textContent = t('J’ai lu, désinstaller Kalyxo');
      b.onclick = async () => { b.disabled = true; await api('POST', '/api/wipe/continue').catch(() => { }); }; o.replaceChildren(p, b); b.focus(); return;
    }
    // serveur jamais joint : proposer de finir seulement les données de Kalyxo
    if (m.phase === 'waiting' && m.offer) {
      const p = document.createElement('div'), b = document.createElement('button'); b.textContent = t('Finir seulement les données de Kalyxo');
      p.textContent = t('Un effacement demandé à distance attend la réponse du serveur, qui ne répond pas. Tu peux continuer à attendre, ou finir seulement les données de Kalyxo : le dossier partagé, ~/.claude et l’application restent.');
      b.onclick = async () => { b.disabled = true; await api('POST', '/api/wipe/continue', { csm: true }).catch(() => { b.disabled = false; }); }; o.replaceChildren(p, b); return;
    }
    if (m.phase !== 'done') { o.textContent = t(m.phase === 'waiting' ? 'Un effacement demandé à distance attend la réponse du serveur : connecte cet ordinateur à internet. D’ici là, rien ne se synchronise.' : m.phase === 'blocked' ? 'Un effacement a été interrompu et ses informations sont illisibles : rien n’est effacé ni synchronisé. Redémarre l’ordinateur.' : 'Effacement en cours…'); return; }
    try { localStorage.clear(); sessionStorage.clear(); } catch { }
    // désinstallation : l'app se ferme d'elle-même (electron/main.js), rien n'est relancé. Échecs : montrés par Kalyxo reparti vierge
    o.textContent = m.uninstall ? t('Données effacées. Kalyxo se ferme et se désinstalle…') : t('Effacé. Redémarrage…');
    if (!m.uninstall) setTimeout(async () => { try { await window.csmNative?.restartServer?.(); } catch { } location.reload(); }, 1500);
  });
  // dernier effacement : ce qui n'a pas pu être fait, montré jusqu'à ce que ce soit lu
  setTimeout(async () => {
    let r; try { r = await api('GET', '/api/wipe/result'); } catch { return; } // verrou maître : au prochain chargement
    if (!r?.failed?.length || document.getElementById('wipeOverlay')) return;
    const o = document.createElement('div'), p = document.createElement('div'), b = document.createElement('button'); o.id = 'wipeOverlay'; o.className = 'wipeOverlay';
    p.textContent = `${t('Dernier effacement de cette machine, à vérifier :')} ${fails(r.failed).join(' ; ')}`; b.textContent = t('J’ai lu');
    b.onclick = async () => { b.disabled = true; try { await api('DELETE', '/api/wipe/result'); } catch { } o.remove(); };
    o.append(p, b); document.body.append(o); b.focus();
  }, 2000);
})();

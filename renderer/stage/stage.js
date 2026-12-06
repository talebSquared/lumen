// Contrôleur de la scène : reçoit les messages de l'interface, affiche les scènes du moteur
// et l'atelier automatique (ce que le moteur fait en direct).
(() => {
  const { codeView, treeView, diffView, esc, h } = window.JarvisKit;
  const post = (msg) => parent.postMessage(msg, '*');

  // ---------------- modes ----------------
  let mode = 'none';
  const layers = { scene: document.getElementById('sceneLayer'), work: document.getElementById('workLayer') };
  const Stage = window.Stage = {
    setMode(m) {
      if (m === mode) return;
      mode = m;
      for (const [k, el] of Object.entries(layers)) el.classList.toggle('on', k === m);
      post({ type: 'mode', mode: m });
    },
  };

  // ---------------- atelier ----------------
  const W = {
    files: [], fresh: new Set(), active: null, panes: new Map(), current: null, log: [],
    stats: { created: 0, edited: 0, runs: 0 },
  };
  const el = {
    what: document.getElementById('wWhat'), where: document.getElementById('wWhere'), dot: document.getElementById('wDot'),
    tree: document.getElementById('wTree'), main: document.getElementById('wMain'), log: document.getElementById('wLog'), stats: document.getElementById('wStats'),
  };
  function head(what, where = '', busy = true) {
    el.what.textContent = what; el.where.textContent = where;
    el.dot.classList.toggle('idle', !busy);
  }
  function renderTree() { treeView(el.tree, W.files, { active: W.active, fresh: [...W.fresh] }); }
  function renderStats() {
    const s = W.stats;
    el.stats.innerHTML = `<div><b>${s.created}</b> fichier${s.created > 1 ? 's' : ''} créé${s.created > 1 ? 's' : ''}</div><div><b>${s.edited}</b> modification${s.edited > 1 ? 's' : ''}</div><div><b>${s.runs}</b> commande${s.runs > 1 ? 's' : ''}</div>`;
  }
  function logChip(label) {
    W.log.unshift(label);
    W.log = W.log.slice(0, 10);
    el.log.innerHTML = W.log.map((l) => `<span>${esc(l)}</span>`).join('');
  }
  function showPane(id) {
    for (const [k, p] of W.panes) p.el.classList.toggle('on', k === id);
    W.current = id;
  }
  function pane(id, kind, build) {
    let p = W.panes.get(id);
    if (!p) {
      const e = h('div', 'pane' + (kind === 'big' ? ' big' : ''));
      el.main.appendChild(e);
      p = { el: e, kind, ...build(e) };
      W.panes.set(id, p);
      // limite la mémoire : on garde les 8 derniers panneaux
      if (W.panes.size > 8) { const [k0, p0] = W.panes.entries().next().value; p0.el.remove(); W.panes.delete(k0); }
    }
    return p;
  }
  function addFile(f, created) {
    if (!f) return;
    if (!W.files.includes(f)) { W.files.push(f); if (created) W.fresh.add(f); }
    W.active = f;
    renderTree();
  }

  function onWork(ev) {
    switch (ev.kind) {
      case 'file': {
        const p = pane(ev.id, 'file', (e) => ({ view: codeView(e, { file: ev.file }), counted: false }));
        if (ev.file && p.named !== ev.file) { p.named = ev.file; p.view.box.querySelector('.f').textContent = ev.file; addFile(ev.file, true); }
        p.view.set(ev.content || '', { done: !!ev.done });
        showPane(ev.id);
        const n = (ev.content || '').split('\n').length;
        head(ev.done ? 'Fichier écrit' : 'J’écris le code', `${ev.file || '…'} · ${n} ligne${n > 1 ? 's' : ''}`);
        if (ev.done && !p.counted) { p.counted = true; W.stats.created++; renderStats(); logChip(`+ ${ev.file}`); }
        break;
      }
      case 'edit': {
        const p = pane(ev.id, 'edit', () => ({}));
        if (!p.t || ev.done || performance.now() - p.t > 120) {
          p.t = performance.now();
          diffView(p.el, ev.file || '', ev.old || '', ev.new || '', !!ev.done);
        }
        addFile(ev.file, false);
        showPane(ev.id);
        head(ev.done ? 'Modification appliquée' : 'Je modifie', ev.file || '');
        if (ev.done && !p.counted) { p.counted = true; W.stats.edited++; renderStats(); logChip(`✎ ${ev.file}`); }
        break;
      }
      case 'run': {
        const p = pane(ev.id, 'run', (e) => { const t = h('div', 'k-term'); e.appendChild(t); return { term: t }; });
        if (!p.cmd) {
          p.cmd = h('div', 'cmd'); p.term.appendChild(p.cmd);
          const txt = ev.command || ev.desc || '';
          let i = 0; const ty = () => { i += 3; p.cmd.textContent = txt.slice(0, i); if (i < txt.length) setTimeout(ty, 14); }; ty();
          W.stats.runs++; renderStats(); logChip(`› ${ev.desc || (ev.command || '').slice(0, 40)}`);
        }
        showPane(ev.id);
        head(ev.desc || 'Commande', (ev.command || '').slice(0, 90));
        break;
      }
      case 'output': {
        const p = W.panes.get(ev.id);
        if (!p || !p.term) break;
        const lines = String(ev.output || '').trim().split('\n').slice(-30).join('\n');
        p.term.appendChild(h('div', 'out' + (ev.isError ? ' err' : ''), esc(lines || (ev.isError ? 'Erreur' : '✓ terminé'))));
        break;
      }
      case 'read': case 'search': case 'web': case 'agent': {
        const icons = { read: '◔', search: '⌕', web: '◍', agent: '◇' };
        const id = 'big-' + ev.kind;
        const p = pane(id, 'big', (e) => { e.innerHTML = '<div><div class="ic"></div><div class="t"></div><div class="s"></div></div>'; return {}; });
        p.el.querySelector('.ic').textContent = icons[ev.kind];
        p.el.querySelector('.t').textContent = ev.label;
        p.el.querySelector('.s').textContent = ev.detail || '';
        if (ev.kind === 'read' && ev.file) addFile(ev.file, false);
        showPane(id);
        head(ev.label, ev.detail || '');
        logChip(ev.label);
        break;
      }
      case 'done':
        head('Terminé', `${W.stats.created + W.stats.edited} fichier(s) touché(s)`, false);
        return; // ne force pas l'affichage
    }
    if (!J.hasScene()) Stage.setMode('work'); // une animation affichée n'est jamais remplacée par l'atelier
  }

  function resetWork() {
    for (const p of W.panes.values()) p.el.remove();
    W.panes.clear(); W.fresh.clear(); W.log = []; W.active = null; W.current = null;
    W.stats = { created: 0, edited: 0, runs: 0 };
    el.log.innerHTML = ''; renderStats(); renderTree();
    head('Prêt', '', false);
  }

  // ---------------- messages ----------------
  window.addEventListener('message', (e) => {
    const m = e.data || {};
    try {
      switch (m.type) {
        case 'init': J.previewBase = m.previewBase; W.files = m.files || []; renderTree(); renderStats(); break;
        case 'files': W.files = m.all || []; renderTree(); break;
        case 'validate':
          try { J.validate(m.code); post({ type: 'validated', id: m.id, ok: true }); }
          catch (err) { post({ type: 'validated', id: m.id, ok: false, error: err.message }); }
          break;
        case 'scene':
          try { new Function('J', m.code)(J); }
          catch (err) { post({ type: 'error', message: 'Scène : ' + err.message }); }
          break;
        case 'work': onWork(m.ev); break;
        case 'view':
          try { const message = J.view(m.req); Stage.setMode('scene'); post({ type: 'validated', id: m.id, ok: true, message }); }
          catch (err) { post({ type: 'validated', id: m.id, ok: false, error: err.message }); }
          break;
        case 'newturn': resetWork(); Stage.setMode(J.hasScene() ? 'scene' : 'none'); break;
        case 'clear': J.clearScene(); Stage.setMode('none'); break;
        case 'reset': J.clearScene(); Stage.setMode('none'); resetWork(); break;
        case 'idle': if (mode === 'work') Stage.setMode('none'); break;
      }
    } catch (err) { post({ type: 'error', message: err.message }); }
  });
  resetWork();
  post({ type: 'ready' });
})();

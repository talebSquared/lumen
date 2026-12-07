// =====================================================================
// Kit de scène Lumen — blocs d'animation modulaires.
//
// Le moteur compose une scène en quelques lignes :
//   J.scene({ layout: 'split' }, [
//     J.title('Ton site prend forme', { kicker: 'Étape 2' }),
//     J.flow(['Maquette', 'HTML', 'Style', 'Animations'], { active: 2 }),
//     J.counter(3, { suffix: ' fichiers', label: 'créés', at: 1.2 }),
//   ]);
//
// Chaque bloc accepte les options communes :
//   at    : instant d'apparition en secondes (sinon : 0.3 s d'écart entre blocs)
//   span  : 2 → occupe 2 colonnes ; 'full' → toute la largeur
//
// Ajouter un bloc : J.module('nom', (el, arg, opts, api) => { … }).
// =====================================================================
(() => {
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const ease = (t) => 1 - Math.pow(1 - t, 3);

  // ---------------- coloration syntaxique légère ----------------
  const KW = /\b(const|let|var|function|return|if|else|for|while|do|switch|case|break|continue|class|extends|import|from|export|default|new|async|await|try|catch|finally|throw|typeof|instanceof|this|def|elif|lambda|in|of|and|or|not|pass|with|as|yield|public|private|static|void|int|float|bool|string|true|false|null|undefined|None|True|False|local|then|end|elseif)\b/;
  const TOKEN = /(\/\/.*$|\/\*.*?\*\/|<!--.*?-->|#(?![0-9a-fA-F]{3,8}\b).*$)|("(?:\\.|[^"\\])*"?|'(?:\\.|[^'\\])*'?|`(?:\\.|[^`\\])*`?)|(<\/?[a-zA-Z][\w-]*|\/?>)|(\b\d+(?:\.\d+)?(?:px|rem|em|%|s|ms|vh|vw|deg)?\b|#[0-9a-fA-F]{3,8}\b)|([A-Za-z_]\w*)/g;
  // sûreté : on échappe d'abord les morceaux non reconnus
  function hl(line, lang) {
    let out = '', last = 0;
    TOKEN.lastIndex = 0;
    const hashComments = /^(py|python|sh|bash|ps1|powershell|yaml|yml|toml|rb)$/i.test(lang || '');
    let m;
    while ((m = TOKEN.exec(line))) {
      out += esc(line.slice(last, m.index));
      const [all, com, str, tag, num, word] = m;
      if (com && (com[0] !== '#' || hashComments)) out += `<span class="t-c">${esc(com)}</span>`;
      else if (com) out += esc(com);
      else if (str) out += `<span class="t-s">${esc(str)}</span>`;
      else if (tag) out += `<span class="t-t">${esc(tag)}</span>`;
      else if (num) out += `<span class="t-n">${esc(num)}</span>`;
      else if (word) out += KW.test(word) ? `<span class="t-k">${word}</span>` : word;
      else out += esc(all);
      last = m.index + all.length;
      if (all.length === 0) TOKEN.lastIndex++;
    }
    return out + esc(line.slice(last));
  }
  const langOf = (file = '') => (file.split('.').pop() || '').toLowerCase();

  // Vue de code incrémentale : on lui donne le texte complet à chaque fois, elle n'anime que ce qui change.
  function codeView(el, { file = '', lang, max = 400 } = {}) {
    const box = h('div', 'k-code');
    box.innerHTML = `<div class="bar"><i></i><i></i><i></i><span class="f">${esc(file)}</span></div>`;
    const pre = h('pre', 'mono');
    box.appendChild(pre);
    el.appendChild(box);
    let lines = [];
    const L = lang || langOf(file);
    const caret = h('span', 'caret');
    return {
      box,
      set(text, { done = false } = {}) {
        const next = String(text).split('\n');
        let i = 0;
        while (i < lines.length && i < next.length && lines[i] === next[i]) i++;
        // retire les lignes modifiées puis ajoute les nouvelles
        const kids = pre.children;
        while (kids.length > i) pre.removeChild(pre.lastChild);
        for (let k = i; k < next.length && k < max; k++) {
          const ln = h('span', 'ln' + (k >= lines.length - 1 ? ' new' : ''), hl(next[k], L) || ' ');
          ln.dataset.n = k + 1;
          pre.appendChild(ln);
        }
        lines = next;
        caret.remove();
        if (!done && pre.lastChild) pre.lastChild.appendChild(caret);
        pre.scrollTop = pre.scrollHeight;
        // garde la dernière ligne visible
        const over = pre.scrollHeight - pre.clientHeight;
        if (over > 0) pre.scrollTop = over;
      },
      async type(text, speed = 1) {
        const total = text.length;
        const step = Math.max(2, Math.round(total / (60 * Math.min(4, 0.6 + total / 900)) * speed));
        for (let n = 0; n <= total; n += step) { this.set(text.slice(0, n)); await wait(16); }
        this.set(text, { done: true });
      },
    };
  }

  // ---------------- registre de blocs ----------------
  const MODS = {};
  const J = {
    module(name, fn) { MODS[name] = fn; J[name] = (arg, opts = {}) => ({ __mod: name, arg, opts }); },
    esc, h, wait, ease, hl, codeView,
  };

  J.module('title', (el, text, o) => {
    el.innerHTML = (o.kicker ? `<div class="k-kicker">${esc(o.kicker)}</div>` : '') +
      `<h1 class="k-title">${String(text).split(/\s+/).map((w, i) => `<span class="word" style="animation-delay:${i * 70}ms">${esc(w)}</span>`).join('')}</h1>` +
      (o.sub ? `<div class="k-sub">${esc(o.sub)}</div>` : '') + (o.rule === false ? '' : '<div class="k-rule"></div>');
  });
  J.module('text', (el, text, o) => { el.innerHTML = `<div class="k-text ${o.size || 'm'} ${o.muted ? 'muted' : ''}">${esc(text)}</div>`; });
  J.module('list', (el, items, o) => {
    const ul = h('ul', 'k-list' + (o.check ? ' check' : ''));
    items.forEach((t, i) => ul.appendChild(h('li', '', `<span class="n">${o.check ? '✓' : o.numbered === false ? '—' : String(i + 1).padStart(2, '0')}</span><span>${esc(t)}</span>`)).style.animationDelay = `${i * (o.stagger ?? 0.16)}s`);
    el.appendChild(ul);
  });
  J.module('flow', (el, nodes, o) => {
    const box = h('div', 'k-flow');
    const active = o.active ?? 0; // 1-based ; 0 = aucun
    nodes.forEach((n, i) => {
      if (i) { const l = h('div', 'link'); l.style.animationDelay = `${i * 0.28 - 0.1}s`; box.appendChild(l); }
      const d = h('div', 'node' + (i + 1 < active || (o.done && i + 1 <= o.done) ? ' done' : i + 1 === active ? ' active' : ''), esc(n));
      d.style.animationDelay = `${i * 0.28}s`;
      box.appendChild(d);
    });
    el.appendChild(box);
  });
  J.module('counter', (el, value, o) => {
    el.innerHTML = `<div class="k-counter"><div class="v"></div>${o.label ? `<div class="l">${esc(o.label)}</div>` : ''}</div>`;
    const v = el.querySelector('.v'), from = o.from ?? 0, dur = (o.dur ?? 1.4) * 1000, dec = o.decimals ?? (String(value).split('.')[1] || '').length;
    const t0 = performance.now();
    const fmt = (x) => (o.prefix || '') + x.toLocaleString('fr-FR', { minimumFractionDigits: dec, maximumFractionDigits: dec }) + (o.suffix || '');
    const tick = (t) => { const p = Math.min(1, (t - t0) / dur); v.textContent = fmt(from + (value - from) * ease(p)); if (p < 1) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  J.module('bars', (el, data, o) => {
    const max = o.max ?? Math.max(...data.map((d) => d.value), 1);
    const box = h('div', 'k-bars');
    data.forEach((d, i) => {
      const r = h('div', 'row' + (d.hl ? ' hl' : ''), `<span>${esc(d.label)}</span><div class="track"><div class="fill"></div></div><span class="num">${esc(d.value)}${esc(o.unit || '')}</span>`);
      box.appendChild(r);
      setTimeout(() => { r.querySelector('.fill').style.width = `${(d.value / max) * 100}%`; }, 120 + i * 150);
    });
    el.appendChild(box);
  });
  J.module('ring', (el, value, o) => {
    const C = 2 * Math.PI * 80;
    el.innerHTML = `<div class="k-ring"><svg viewBox="0 0 180 180"><circle class="bg" cx="90" cy="90" r="80" fill="none" stroke-width="10"/><circle class="fg" cx="90" cy="90" r="80" fill="none" stroke-width="10" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C}"/></svg><div class="pct">${Math.round(value * 100)}%</div>${o.label ? `<div class="l">${esc(o.label)}</div>` : ''}</div>`;
    setTimeout(() => { el.querySelector('.fg').style.strokeDashoffset = C * (1 - Math.max(0, Math.min(1, value))); }, 80);
  });
  J.module('code', (el, src, o) => { const v = codeView(el, { file: o.file || o.lang || '', lang: o.lang }); if (o.typing === false) v.set(src, { done: true }); else v.type(src, o.speed || 1); });
  J.module('diff', (el, arg, o) => {
    const before = String(arg.before ?? arg[0] ?? ''), after = String(arg.after ?? arg[1] ?? '');
    diffView(el, o.file || '', before, after, true);
  });
  J.module('terminal', (el, lines, o) => {
    const t = h('div', 'k-term');
    el.appendChild(t);
    (async () => {
      for (const line of lines) {
        if (line.startsWith('$ ')) {
          const c = h('div', 'cmd'); t.appendChild(c);
          const txt = line.slice(2);
          for (let i = 1; i <= txt.length; i += 2) { c.textContent = txt.slice(0, i); await wait(18); }
          c.textContent = txt; await wait(250);
        } else { t.appendChild(h('div', line.startsWith('✓') ? 'out ok' : 'out', esc(line))); await wait(120); }
      }
    })();
  });
  J.module('tree', (el, paths, o) => { treeView(el, paths, { active: o.active, fresh: o.fresh }); });
  J.module('compare', (el, cols, o) => {
    const box = h('div', 'k-compare');
    cols.forEach((c, i) => { const d = h('div', 'col' + (c.hl ? ' hl' : ''), `<h3>${esc(c.title)}</h3><ul>${(c.items || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`); d.style.animationDelay = `${i * 0.18}s`; box.appendChild(d); });
    el.appendChild(box);
  });
  J.module('timeline', (el, items, o) => {
    const box = h('div', 'k-timeline');
    items.forEach((it, i) => { const d = h('div', 'ev' + (o.active === i + 1 ? ' active' : ''), `<div class="lb">${esc(it.label)}</div><div class="tx">${esc(it.text)}</div>`); d.style.animationDelay = `${i * 0.2}s`; box.appendChild(d); });
    el.appendChild(box);
  });
  J.module('chips', (el, words, o) => {
    const box = h('div', 'k-chips');
    words.forEach((w, i) => { const s = h('span', (o.hl || []).includes(w) ? 'hl' : '', esc(w)); s.style.animationDelay = `${i * 0.09}s`; box.appendChild(s); });
    el.appendChild(box);
  });
  J.module('image', (el, src, o) => {
    const url = /^(https?:|data:)/.test(src) ? src : J.previewBase + encodeURI(String(src).replace(/^\.?\//, '')) + '?t=' + Date.now();
    el.innerHTML = `<div class="k-image"><img src="${esc(url)}" alt="">${o.caption ? `<div class="cap">${esc(o.caption)}</div>` : ''}</div>`;
  });
  J.module('html', (el, markup, o) => {
    if (o.css) { const st = document.createElement('style'); st.textContent = o.css; el.appendChild(st); }
    const d = h('div', '', markup); el.appendChild(d);
    if (o.js) (typeof o.js === 'function' ? o.js : new Function('el', 'J', o.js))(d, J);
  });

  // ---------------- blocs visuels ----------------
  // Palette du thème (fond blanc) à utiliser dans les dessins.
  J.colors = { ink: '#0b0b0c', ink2: '#3a3b40', muted: '#8d9096', faint: '#c9cbd0', line: '#eeeef0', soft: '#f6f6f8', accent: '#2f6bff', warm: '#ff6a3d', green: '#12a150', red: '#e5484d', violet: '#7c3aed', gold: '#f5a524' };
  const report = (what, e) => { console.error(e); parent.postMessage({ type: 'error', message: `${what} : ${e.message}` }, '*'); };

  // Boucle d'animation liée à l'élément : s'arrête toute seule quand la scène disparaît.
  function animate(el, frame) {
    let t0 = performance.now(), last = t0;
    const loop = (now) => {
      if (!el.isConnected) return;
      const t = (now - t0) / 1000, dt = Math.min(0.05, (now - last) / 1000); last = now;
      try { frame(t, dt); } catch (e) { report('animation', e); return; }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
  J.animate = animate;

  // J.canvas(draw, { height, setup }) — draw(ctx, t, { w, h, dt, state }) à chaque image, en pixels CSS.
  J.module('canvas', (el, draw, o) => {
    const H = o.height || 360;
    const cv = h('canvas'); cv.style.cssText = `width:100%;height:${H}px;display:block`;
    el.appendChild(cv);
    const ctx = cv.getContext('2d');
    const size = { w: 0, h: H, dt: 0, state: {} };
    const fit = () => { const dpr = devicePixelRatio || 1; size.w = cv.clientWidth; cv.width = size.w * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
    fit(); new ResizeObserver(fit).observe(cv);
    if (o.setup) size.state = o.setup(ctx, size) || {};
    animate(el, (t, dt) => { size.dt = dt; ctx.clearRect(0, 0, size.w, H); draw(ctx, t, size); });
  });

  // J.three(build, { height, orbit, camera, fov }) — vraie 3D (Three.js).
  // build(THREE, { scene, camera, renderer, el, colors }) ; peut renvoyer update(t, dt).
  let threeLib = null;
  const loadThree = () => (threeLib ||= import(new URL('vendor/three/three.module.js', location.href).href));
  loadThree().catch(() => {});
  // Éclairage réaliste (reflets doux) : environnement « studio » de Three.js, chargé une fois.
  let roomEnv = null;
  const loadRoom = () => (roomEnv ||= import(new URL('vendor/three-addons/environments/RoomEnvironment.js', location.href).href).catch(() => null));

  // Briques 3D prêtes à l'emploi (k) : le dessinateur écrit peu de code, donc dessine vite et sans erreur.
  function bricks(THREE, world, camera, box) {
    const C = J.colors;
    let T = 0, cur = world, owner = null;
    let ticks = [], timers = [];
    const labels = [];
    const col = (c) => new THREE.Color(c == null ? C.accent : C[c] || c);
    const V = (p) => (typeof p === 'number' ? new THREE.Vector3(p, p, p) : Array.isArray(p) ? new THREE.Vector3(p[0] || 0, p[1] || 0, p[2] || 0) : p && p.isVector3 ? p.clone() : new THREE.Vector3());
    const mat = (color, o = {}) => new THREE.MeshPhysicalMaterial({
      color: col(color), roughness: o.rough ?? 0.35, metalness: o.metal ?? 0, clearcoat: o.clearcoat ?? 0.5, clearcoatRoughness: 0.3,
      transparent: o.opacity != null && o.opacity < 1, opacity: o.opacity ?? 1, wireframe: !!o.wire,
      emissive: o.glow ? col(color) : new THREE.Color(0), emissiveIntensity: o.glow ? (o.glow === true ? 0.5 : o.glow) : 0,
    });
    const place = (obj, o = {}) => {
      if (o.at) obj.position.copy(V(o.at));
      if (o.rot) obj.rotation.set(...o.rot);
      if (o.scale != null) obj.scale.setScalar(o.scale);
      if (o.name) obj.name = o.name;
      (o.parent || cur).add(obj);
      if (o.label) label(obj, o.label);
      if (o.pop) pop(obj, 0.5, typeof o.pop === 'number' ? o.pop : 0);
      return obj;
    };
    const mesh = (geo, color, o) => place(new THREE.Mesh(geo, mat(color, o)), o);
    const smoothstep = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
    const back = (p) => 1 + 2.7 * Math.pow(p - 1, 3) + 1.7 * Math.pow(p - 1, 2);
    const dispose = (obj) => obj.traverse((x) => { x.geometry?.dispose?.(); (Array.isArray(x.material) ? x.material : [x.material]).forEach((m) => m?.dispose?.()); });
    const remove = (obj) => { obj.parent?.remove(obj); dispose(obj); };

    // tick(fn(t, dt)) : à chaque image ; renvoyer true pour arrêter.
    const tick = (fn) => { ticks.push({ fn, owner, cur }); return fn; };
    const at = (sec, fn) => { timers.push({ t: T + sec, fn, owner, cur }); };
    const every = (sec, fn, o = {}) => { let next = T + (o.start ?? 0); tick((t) => { while (t >= next) { fn(t); next += sec; } }); };
    const move = (obj, to, dur = 1, o = {}) => { const t0 = T + (o.delay || 0), dest = V(to); let from = null;
      return new Promise((res) => tick((t) => { if (t < t0) return; from ||= obj.position.clone(); const p = Math.min(1, (t - t0) / dur);
        obj.position.lerpVectors(from, dest, o.ease === false ? p : smoothstep(p)); if (p >= 1) { res(); return true; } })); };
    const pop = (obj, dur = 0.5, delay = 0) => { const s = obj.scale.clone(), t0 = T + delay; obj.scale.setScalar(1e-4);
      tick((t) => { if (t < t0) return; const p = Math.min(1, (t - t0) / dur); obj.scale.copy(s).multiplyScalar(Math.max(1e-4, back(p))); return p >= 1; }); return obj; };
    const fade = (obj, to = 0, dur = 0.8, o = {}) => { const t0 = T + (o.delay || 0); const ms = []; obj.traverse((x) => x.material && ms.push(x.material));
      ms.forEach((m) => { m.transparent = true; m._o0 = m.opacity; });
      tick((t) => { if (t < t0) return; const p = Math.min(1, (t - t0) / dur); ms.forEach((m) => { m.opacity = m._o0 + (to - m._o0) * p; });
        if (p >= 1) { if (to === 0 && o.remove !== false) remove(obj); return true; } }); return obj; };
    const spin = (obj, speed = 1, axis = 'y') => { tick((t, dt) => { obj.rotation[axis] += speed * dt; }); return obj; };
    // orbit : center = [x,y,z] ou un objet (la Lune suit la Terre) ; path: true dessine la trajectoire
    const orbit = (obj, r = 2, speed = 1, o = {}) => { const follow = o.center && o.center.isObject3D ? o.center : null, c = follow ? null : V(o.center), tilt = o.tilt || 0, ph = o.phase || 0;
      const trail = o.path ? circle(r, o.pathColor || 'faint', { at: follow ? null : c, rot: [tilt, 0, 0], parent: follow ? follow.parent : undefined }) : null;
      tick((t) => { const a = t * speed + ph; const ctr = follow ? follow.position : c;
        obj.position.set(Math.cos(a) * r, Math.sin(a) * r * Math.sin(tilt), Math.sin(a) * r * Math.cos(tilt)).add(ctr); if (trail && follow) trail.position.copy(ctr); }); return obj; };
    const pulse = (obj, amount = 0.08, speed = 3) => { const s = obj.scale.clone(); tick((t) => { obj.scale.copy(s).multiplyScalar(1 + amount * Math.sin(t * speed)); }); return obj; };

    // formes
    const ball = (r = 0.3, color, o = {}) => mesh(new THREE.SphereGeometry(r, 48, 32), color, o);
    const cube = (w = 1, h = w, d = w, color, o = {}) => mesh(new THREE.BoxGeometry(w, h, d), color, o);
    const cyl = (r = 0.3, h = 1, color, o = {}) => mesh(new THREE.CylinderGeometry(o.top ?? r, r, h, 48), color, o);
    const cone = (r = 0.3, h = 1, color, o = {}) => mesh(new THREE.ConeGeometry(r, h, 48), color, o);
    const ring = (r = 1, tube = 0.02, color, o = {}) => mesh(new THREE.TorusGeometry(r, tube, 16, 160), color, { rot: [Math.PI / 2, 0, 0], ...o });
    const plane = (w = 4, h = 4, color = 'soft', o = {}) => mesh(new THREE.PlaneGeometry(w, h, 1, 1), color, { rot: [-Math.PI / 2, 0, 0], ...o });
    const group = (o = {}) => place(new THREE.Group(), o);
    // amas de billes serrées (noyau d'atome, molécule, foule…) ; colors alterne
    const cluster = (n = 12, r = 0.16, colors = ['red', 'muted'], o = {}) => {
      const g = group(o), R = r * Math.cbrt(n) * 0.85;
      for (let i = 0; i < n; i++) {
        const y = 1 - (2 * (i + 0.5)) / n, rad = Math.sqrt(1 - y * y), th = i * 2.399963;
        const d = R * Math.cbrt((i + 1) / n);
        const b = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 24), mat(colors[i % colors.length], o));
        b.position.set(Math.cos(th) * rad * d, y * d, Math.sin(th) * rad * d); g.add(b);
      }
      return g;
    };
    const line = (a, b, color = 'faint', o = {}) => {
      const g = new THREE.BufferGeometry().setFromPoints([V(a), V(b)]);
      const m = o.dashed ? new THREE.LineDashedMaterial({ color: col(color), dashSize: 0.12, gapSize: 0.08 }) : new THREE.LineBasicMaterial({ color: col(color), transparent: true, opacity: o.opacity ?? 1 });
      const l = new THREE.Line(g, m); if (o.dashed) l.computeLineDistances(); return place(l, { ...o, at: null });
    };
    const arrow = (from, to, color = 'ink', o = {}) => {
      const a = V(from), d = V(to).sub(a), len = d.length();
      return place(new THREE.ArrowHelper(d.normalize(), a, len, col(color), Math.min(0.3, len * 0.25), Math.min(0.15, len * 0.12)), { ...o, at: null });
    };
    const circle = (r = 1, color = 'faint', o = {}) => {
      const pts = Array.from({ length: 129 }, (_, i) => { const a = (i / 128) * Math.PI * 2; return new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r); });
      return place(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: col(color), transparent: true, opacity: o.opacity ?? 1 })), o);
    };
    const curve = (points, color = 'accent', o = {}) => mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(V), !!o.closed), 200, Math.min(0.12, o.width ?? 0.025), 10, !!o.closed), color, { ...o, at: o.at });
    const particles = (n = 300, o = {}) => {
      const s = V(o.spread || [6, 4, 6]), pos = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { pos[i * 3] = (Math.random() - 0.5) * s.x; pos[i * 3 + 1] = (Math.random() - 0.5) * s.y; pos[i * 3 + 2] = (Math.random() - 0.5) * s.z; }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      return place(new THREE.Points(g, new THREE.PointsMaterial({ color: col(o.color || 'accent'), size: o.size ?? 0.05, transparent: true, opacity: o.opacity ?? 0.8 })), o);
    };
    // gerbe d'éclats qui partent d'un point et s'éteignent (explosion, impact, énergie libérée)
    const burst = (at, o = {}) => {
      const n = o.n ?? 30, life = o.life ?? 1.2, speed = o.speed ?? 2.5, g = group({ at }); g.traverse((x) => { x.userData.noFit = true; });
      const parts = Array.from({ length: n }, () => {
        const b = new THREE.Mesh(new THREE.SphereGeometry(o.size ?? 0.04, 8, 6), new THREE.MeshBasicMaterial({ color: col(o.color || 'gold'), transparent: true }));
        const v = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.4 + Math.random() * 0.6));
        b.userData.noFit = true; g.add(b); return { b, v };
      });
      const t0 = T;
      tick((t, dt) => { const p = (t - t0) / life; parts.forEach(({ b, v }) => { b.position.addScaledVector(v, dt); b.material.opacity = Math.max(0, 1 - p); });
        if (p >= 1) { remove(g); return true; } });
      return g;
    };
    // onde lumineuse qui s'étend et s'efface
    const flash = (at, o = {}) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), new THREE.MeshBasicMaterial({ color: col(o.color || 'gold'), transparent: true, opacity: 0.55, depthWrite: false }));
      m.userData.noFit = true; place(m, { at }); m.scale.setScalar(0.01); const t0 = T, life = o.life ?? 0.8, size = o.size ?? 1.2;
      tick((t) => { const p = (t - t0) / life; m.scale.setScalar(0.01 + size * smoothstep(Math.min(1, p))); m.material.opacity = 0.55 * Math.max(0, 1 - p); if (p >= 1) { remove(m); return true; } });
      return m;
    };
    // ombre douce au sol, pour ancrer la scène
    const ground = (o = {}) => {
      const cv = document.createElement('canvas'); cv.width = cv.height = 128; const x = cv.getContext('2d');
      const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(20,22,30,.09)'); gr.addColorStop(1, 'rgba(20,22,30,0)');
      x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(o.size ?? 5, o.size ?? 5), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false }));
      m.rotation.x = -Math.PI / 2; m.position.y = o.y ?? -1.6; m.userData.noFit = true; return place(m, { parent: o.parent });
    };
    // étiquette HTML qui suit un objet
    const label = (obj, text, o = {}) => {
      const d = document.createElement('div'); d.className = 'k3-label' + (o.hl ? ' hl' : ''); d.textContent = text; box.appendChild(d);
      labels.push({ obj, d, off: o.offset ? V(o.offset) : null, side: o.side || null });
      if (!obj.name) obj.name = text;
      return d;
    };
    // repeat(période, (g) => {…}) : rejoue une histoire en boucle ; tout ce qui est créé dedans (objets, timers) est effacé à chaque tour
    const repeat = (period, fn) => {
      let g = null;
      every(period, () => {
        if (g) { const old = g; ticks = ticks.filter((x) => x.owner !== old); timers = timers.filter((x) => x.owner !== old); remove(old); }
        g = new THREE.Group(); world.add(g);
        const pc = cur, po = owner; cur = g; owner = g;
        try { fn(g); } finally { cur = pc; owner = po; }
      });
    };

    const v = new THREE.Vector3(), sph = new THREE.Sphere();
    function frame(t, dt) {
      T = t;
      const due = timers.filter((x) => x.t <= t); timers = timers.filter((x) => x.t > t);
      for (const x of due) { const pc = cur, po = owner; cur = x.cur; owner = x.owner; try { x.fn(t); } finally { cur = pc; owner = po; } }
      ticks = ticks.filter((x) => { const pc = cur, po = owner; cur = x.cur; owner = x.owner; try { return !x.fn(t, dt); } finally { cur = pc; owner = po; } });
    }
    function placeLabels() {
      const w = box.clientWidth, h = box.clientHeight;
      for (let i = labels.length - 1; i >= 0; i--) {
        const L = labels[i]; let r = L.obj; while (r.parent) r = r.parent;
        if (!r.isScene) { L.d.remove(); labels.splice(i, 1); continue; }
        L.obj.getWorldPosition(v);
        if (L.off) v.add(L.off);
        else if (L.side) { new THREE.Box3().setFromObject(L.obj).getBoundingSphere(sph); v.x += (L.side === 'left' ? -1 : 1) * Math.max(0.1, sph.radius) * 1.3; }
        else { new THREE.Box3().setFromObject(L.obj).getBoundingSphere(sph); v.y += Math.max(0.15, sph.radius) * 1.15; }
        v.project(camera);
        const hidden = v.z > 1 || !L.obj.visible;
        L.d.style.opacity = hidden ? 0 : 1;
        const lw = L.d.offsetWidth || 60, sx = Math.min(w - 4 - lw / 2, Math.max(4 + lw / 2, ((v.x + 1) / 2) * w)); // reste dans le cadre
        const shift = L.side === 'right' ? 'translate(0, -50%)' : L.side === 'left' ? 'translate(-100%, -50%)' : 'translate(-50%, -100%)';
        L.d.style.transform = `translate(${L.side ? ((v.x + 1) / 2) * w : sx}px, ${((1 - v.y) / 2) * h}px) ${shift}`;
      }
    }
    // k.layers([4, 6, 6, 3], { inputs: grille 0/1 (image), outputs: ['0',…,'9'], winner: index, pulse }) — réseau en couches, de gauche à droite
    const layers = (counts, o = {}) => {
      const g = group(o), gap = o.gap ?? 1.6, n = counts.length, H = o.height ?? 2.6;
      const cols = counts.map((c, i) => Array.from({ length: c }, (_, j) => new THREE.Vector3((i - (n - 1) / 2) * gap, c > 1 ? H / 2 - (j * H) / (c - 1) : 0, 0)));
      const edges = [];
      for (let i = 0; i < n - 1; i++) for (const a of cols[i]) for (const b of cols[i + 1]) edges.push([a, b]);
      const ep = new Float32Array(edges.length * 6); edges.forEach(([a, b], i) => { ep.set([a.x, a.y, a.z, b.x, b.y, b.z], i * 6); });
      const eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.BufferAttribute(ep, 3));
      g.add(new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ color: col('faint'), transparent: true, opacity: 0.55 })));
      const nodes = cols.map((c, i) => c.map((p, j) => { const b = new THREE.Mesh(new THREE.SphereGeometry(o.r ?? 0.13, 32, 24), mat(i === n - 1 && j === o.winner ? 'warm' : i === 0 ? 'accent' : 'ink', { rough: 0.4 })); b.position.copy(p); g.add(b); return b; }));
      if (o.inputs) { // petite image de pixels à gauche
        const px = o.inputs, rows = px.length, cs = 0.16, x0 = cols[0][0].x - gap * 1.1;
        px.forEach((row, y) => [...row].forEach((v, x) => { { const on = +v || v === '#'; const c = new THREE.Mesh(new THREE.BoxGeometry(cs * 0.92, cs * 0.92, on ? 0.06 : 0.02), mat(on ? 'ink' : 'line')); c.position.set(x0 + (x - row.length / 2) * cs, (rows / 2 - y) * cs, 0); g.add(c); } }));
        const tag = new THREE.Object3D(); tag.position.set(x0, (rows / 2 + 1.2) * cs, 0); g.add(tag); label(tag, o.inputLabel || 'Image', { offset: [0, 0, 0] });
      }
      (o.outputs || []).forEach((t, j) => { const b = nodes[n - 1][j]; if (b) label(b, t, { hl: j === o.winner, side: 'right' }); });
      if (o.outputs) { // place réservée aux étiquettes de sortie, pour que le cadrage automatique les garde visibles
        const sp = new THREE.Mesh(new THREE.BoxGeometry(0.9, H, 0.01), new THREE.MeshBasicMaterial({ visible: false }));
        sp.position.set(cols[n - 1][0].x + 0.55, 0, 0); g.add(sp);
      }
      (o.names || []).forEach((t, i) => label(nodes[i][nodes[i].length - 1], t, { offset: [0, -0.45, 0] }));
      if (o.winner != null && nodes[n - 1][o.winner]) pulse(nodes[n - 1][o.winner], 0.25, 4);
      if (o.pulse !== false) every(0.12, () => { // signaux qui avancent de couche en couche
        const [a, b] = edges[Math.floor(Math.random() * edges.length)];
        const s = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), new THREE.MeshBasicMaterial({ color: col('accent') })); s.position.copy(a); s.userData.noFit = true; g.add(s);
        const t0 = T; tick((t) => { const p = (t - t0) / 0.7; s.position.lerpVectors(a, b, Math.min(1, p)); if (p >= 1) { remove(s); return true; } });
      });
      g.userData.nodes = nodes;
      return g;
    };
    const k = { layers, circle, ball, cube, cyl, cone, ring, plane, group, cluster, line, arrow, curve, particles, burst, flash, ground, label,
      tick, at, every, move, pop, fade, spin, orbit, pulse, repeat, remove, mat, V, colors: C };
    return { k, frame, placeLabels };
  }

  J.module('three', (el, build, o) => {
    // hauteur : celle demandée, sinon l'essentiel de l'écran (une 3D de 420 px perdue au milieu d'un grand écran paraît minuscule)
    const H = o.height || Math.max(420, Math.round((window.innerHeight || 700) * 0.66));
    const box = h('div'); box.style.cssText = `width:100%;height:${H}px;position:relative;overflow:hidden`;
    el.appendChild(box);
    const sc = el.closest('.scene');
    Promise.all([loadThree(), loadRoom()]).then(([THREE, room]) => {
      if (!box.isConnected) return;
      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      box.appendChild(renderer.domElement);
      const scene = new THREE.Scene();
      if (room) { const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new room.RoomEnvironment(), 0.04).texture; pm.dispose(); }
      const camera = new THREE.PerspectiveCamera(o.fov || 45, 1, 0.1, 1000);
      camera.position.set(...(o.camera || [0, 2.5, 7]));
      camera.lookAt(0, 0, 0);
      scene.add(new THREE.HemisphereLight(0xffffff, 0xdfe3ea, room ? 0.7 : 1.6));
      const sun = new THREE.DirectionalLight(0xffffff, room ? 1.2 : 1.6); sun.position.set(4, 8, 6); scene.add(sun);
      const world = new THREE.Group(); scene.add(world);
      const resize = () => { const w = box.clientWidth; renderer.setSize(w, H); camera.aspect = w / H; camera.updateProjectionMatrix(); };
      resize(); new ResizeObserver(resize).observe(box);
      const B = bricks(THREE, world, camera, box);
      let update = null;
      try { update = build(THREE, { scene: world, root: scene, camera, renderer, el: box, colors: J.colors, k: B.k }); }
      catch (e) { report('three', e); }
      const view = cameraControl(THREE, world, camera);
      if (sc) { sc._views.push(view); if (sc._pending) view.focus(sc._pending); }
      // Cadrage : on mesure le contenu et on place la caméra pour qu'il remplisse la vue, centré,
      // dans la direction choisie par le dessin (sinon vue de face légèrement plongeante).
      const dir = camera.position.clone().normalize();
      if (Math.abs(dir.x) > 0.85 || Math.abs(dir.z) < 0.25) dir.set(0, 0.32, 1).normalize(); // vue de côté ou de dessus : on revient de face
      const fit = { c: new THREE.Vector3(), d: 7, c1: new THREE.Vector3(), d1: 7, ready: false };
      const measure = () => {
        const ry = world.rotation.y; world.rotation.y = 0; world.updateMatrixWorld(true);
        // boîtes de chaque objet visible (pas les objets invisibles, transparents ou exclus)
        const shown = (x) => { for (let y = x; y; y = y.parent) if (!y.visible) return false; const m = [].concat(x.material || []);
          return !m.length || m.some((mm) => mm.visible !== false && !(mm.transparent && (mm.opacity ?? 1) < 0.08)); };
        const boxes = [];
        world.traverse((x) => { if ((x.isMesh || x.isLine) && !x.userData.noFit && shown(x)) { const b = new THREE.Box3().setFromObject(x); if (isFinite(b.min.x) && !b.isEmpty()) boxes.push(b); } });
        // grands aplats (sol, mer, socle blanc sur fond blanc) : ils ne décident pas du cadrage s'ils débordent largement du reste
        const flat = (b) => { const z = b.getSize(new THREE.Vector3()); return z.y < 0.04 * Math.max(z.x, z.z) || z.x < 0.04 * Math.max(z.y, z.z) || z.z < 0.04 * Math.max(z.x, z.y); };
        // objets isolés très loin du groupe principal (un bateau au large, un avion) : centre médian, distance typique, on écarte au-delà de 2,5 fois
        const solid = boxes.filter((b) => !flat(b));
        if (solid.length >= 4) {
          const cs0 = solid.map((b) => b.getCenter(new THREE.Vector3()));
          const med = (a) => { a = [...a].sort((x, y) => x - y); return a[Math.floor(a.length / 2)]; };
          const m = new THREE.Vector3(med(cs0.map((v) => v.x)), med(cs0.map((v) => v.y)), med(cs0.map((v) => v.z)));
          const ds = cs0.map((v) => v.distanceTo(m)), typ = [...ds].sort((x, y) => x - y)[Math.floor(ds.length * 0.8)];
          for (let i = solid.length - 1; i >= 0; i--) if (ds[i] > 2.5 * typ + 0.5) solid.splice(i, 1);
        }
        const core = new THREE.Box3(); solid.forEach((b) => core.union(b));
        const bb = new THREE.Box3();
        if (core.isEmpty()) boxes.forEach((b) => bb.union(b));
        else {
          const cs = core.getSize(new THREE.Vector3()), cc = core.getCenter(new THREE.Vector3()), reach = Math.max(cs.x, cs.y, cs.z) * 0.75;
          bb.copy(core);
          // un aplat de taille raisonnable compte ; s'il est immense, on n'en garde que ce qui entoure le contenu
          for (const b of boxes.filter(flat)) { const lim = new THREE.Box3(cc.clone().subScalar(reach), cc.clone().addScalar(reach)); bb.union(b.clone().intersect(lim)); }
        }
        world.rotation.y = ry;
        if (bb.isEmpty()) return;
        // le contenu tourne autour de l'axe vertical (orbite) : on cadre tout le cercle qu'il balaie, pas seulement sa position du moment
        if (o.orbit === 'full' || (o.orbit !== false && (o.sway ?? 0.35) > 0)) {
          let r = 0; for (const x of [bb.min.x, bb.max.x]) for (const z of [bb.min.z, bb.max.z]) r = Math.max(r, Math.hypot(x, z));
          if (o.orbit === 'full') { bb.min.x = bb.min.z = -r; bb.max.x = bb.max.z = r; }
        }
        const size = bb.getSize(new THREE.Vector3()), c = bb.getCenter(new THREE.Vector3());
        const vfov = (camera.fov * Math.PI) / 180, hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
        // distance la plus proche où les 8 coins du contenu restent dans l'image (avec marge pour les étiquettes)
        const corners = []; for (const x of [bb.min.x, bb.max.x]) for (const y of [bb.min.y, bb.max.y]) for (const z of [bb.min.z, bb.max.z]) corners.push(new THREE.Vector3(x, y, z));
        const cam = camera.clone(), lim = 1 / (o.margin ?? 1.12);
        const fits = (dd) => { cam.position.copy(dir).multiplyScalar(dd).add(c); cam.lookAt(c); cam.near = 0.01; cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
          return corners.every((p) => { const q = p.clone().project(cam); return q.z < 1 && Math.abs(q.x) <= lim && Math.abs(q.y) <= lim; }); };
        let lo = 0.3, hi = Math.max(2, size.length() * 4);
        for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; }
        const d = hi;
        fit.c1.copy(c); fit.d1 = d;
        if (!fit.ready) { fit.c.copy(c); fit.d = d; fit.ready = true; }
      };
      const autoFrame = o.fit !== false;
      const swayAmp = o.orbit === false ? 0 : o.orbit === 'full' ? null : (o.sway ?? 0.35);
      animate(box, (t, dt) => {
        if (o.orbit === 'full') world.rotation.y = t * (o.speed ?? 0.25);
        B.frame(t, dt);
        if (typeof update === 'function') update(t, dt);
        // mesures répétées : des objets peuvent apparaître ou bouger après le début (k.repeat, k.move…)
        if (autoFrame && (t < 0.05 || (t < 10 && Math.floor(t / 0.8) !== Math.floor((t - dt) / 0.8)))) measure();
        if (autoFrame && fit.ready && !view.engaged()) {
          const k = Math.min(1, dt * 2.5);
          fit.c.lerp(fit.c1, k); fit.d += (fit.d1 - fit.d) * k;
          const a = swayAmp ? Math.sin(t * (o.speed ?? 0.25) * 1.6) * swayAmp : 0;
          const p = dir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), a).multiplyScalar(fit.d).add(fit.c);
          camera.position.copy(p); camera.near = fit.d / 100; camera.far = fit.d * 20; camera.updateProjectionMatrix(); camera.lookAt(fit.c);
        }
        view.apply(dt); // après l'animation : la demande de l'utilisateur l'emporte
        renderer.render(scene, camera);
        B.placeLabels();
      });
    }).catch((e) => report('three (chargement)', e));
  });

  const plain = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  const smooth = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);

  // Caméra pilotable d'une scène 3D : vol fluide vers un objet nommé, qu'elle suit ensuite.
  function cameraControl(THREE, world, camera) {
    let home = null, now = null, move = null;
    const named = () => { const list = []; world.traverse((x) => { if (x !== world && x.name) list.push(x); }); return list; };
    const find = (name) => { const n = plain(name), l = named(); return l.find((x) => plain(x.name) === n) || l.find((x) => plain(x.name).includes(n) || n.includes(plain(x.name))); };
    const sizeOf = (obj) => {
      const s = new THREE.Vector3(); obj.getWorldScale(s);
      if (obj.geometry) { if (!obj.geometry.boundingSphere) obj.geometry.computeBoundingSphere(); return obj.geometry.boundingSphere.radius * Math.max(s.x, s.y, s.z); }
      return new THREE.Box3().setFromObject(obj).getBoundingSphere(new THREE.Sphere()).radius;
    };
    const pointOf = (obj) => (obj ? obj.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3());
    function init() {
      if (home) return;
      const s = new THREE.Spherical().setFromVector3(camera.position);
      home = { radius: s.radius, theta: s.theta, phi: s.phi };
      now = { ...home, look: new THREE.Vector3(), obj: null };
    }
    return {
      engaged: () => !!now,
      names: () => [...new Set(named().map((x) => x.name))],
      has: (name) => !!find(name),
      focus({ target, zoom, yaw = 0, pitch = 0, reset } = {}) {
        init();
        let to;
        if (reset) to = { ...home, obj: null };
        else {
          const obj = target ? find(target) || now.obj : now.obj;
          let radius = now.radius / (zoom || 1);
          if (target && obj) radius = Math.max(0.05, (sizeOf(obj) / Math.tan((camera.fov * Math.PI) / 360)) * 1.9) / (zoom || 1);
          to = { obj, radius, theta: now.theta + (yaw * Math.PI) / 180, phi: Math.min(3.05, Math.max(0.09, now.phi - (pitch * Math.PI) / 180)) };
        }
        move = { p: 0, from: { ...now, look: now.look.clone() }, to };
      },
      apply(dt) {
        if (!now) return;
        if (move) {
          move.p = Math.min(1, move.p + dt / 2.2);
          const k = smooth(move.p), a = move.from, b = move.to;
          now.look.lerpVectors(a.look, pointOf(b.obj), k);
          now.radius = Math.exp(Math.log(a.radius) + (Math.log(b.radius) - Math.log(a.radius)) * k);
          now.theta = a.theta + (b.theta - a.theta) * k;
          now.phi = a.phi + (b.phi - a.phi) * k;
          now.obj = b.obj;
          if (move.p >= 1) move = null;
        } else now.look.copy(pointOf(now.obj));
        camera.position.setFromSphericalCoords(now.radius, now.phi, now.theta).add(now.look);
        camera.near = Math.max(0.001, now.radius / 100); camera.updateProjectionMatrix();
        camera.lookAt(now.look);
      },
    };
  }

  // J.network([3, 4, 4, 2], { labels, pulse, height }) — couches de nœuds reliées, signaux animés.
  J.module('network', (el, layers, o) => {
    const W = 600, H = o.height || 300, C = J.colors;
    const counts = layers.map((l) => (Array.isArray(l) ? l.length : l));
    const xs = counts.map((_, i) => 60 + (i * (W - 120)) / Math.max(1, counts.length - 1));
    const nodes = counts.map((n, i) => Array.from({ length: n }, (_, j) => ({ x: xs[i], y: 30 + ((j + 0.5) * (H - 80)) / n, label: Array.isArray(layers[i]) ? layers[i][j] : null })));
    const edges = [];
    for (let i = 0; i < nodes.length - 1; i++) for (const a of nodes[i]) for (const b of nodes[i + 1]) edges.push({ a, b, layer: i });
    const svg = `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block">
      ${edges.map((e, k) => `<line x1="${e.a.x}" y1="${e.a.y}" x2="${e.b.x}" y2="${e.b.y}" stroke="${C.faint}" stroke-width="1" style="opacity:0;animation:fadeEdge .6s ${0.2 + e.layer * 0.25}s forwards"/>`).join('')}
      <g class="pulses"></g>
      ${nodes.flat().map((n, k) => `<g style="opacity:0;animation:pop .5s ${0.1 + k * 0.03}s forwards;transform-origin:${n.x}px ${n.y}px"><circle cx="${n.x}" cy="${n.y}" r="13" fill="#fff" stroke="${C.ink}" stroke-width="2"/>${n.label ? `<text x="${n.x}" y="${n.y + 4}" text-anchor="middle" font-size="11" fill="${C.ink}">${esc(n.label)}</text>` : ''}</g>`).join('')}
      ${(o.labels || []).map((l, i) => `<text x="${xs[i]}" y="${H - 12}" text-anchor="middle" font-size="13" fill="${C.muted}">${esc(l)}</text>`).join('')}
    </svg><style>@keyframes fadeEdge{to{opacity:1}}</style>`;
    el.innerHTML = svg;
    if (o.pulse === false) return;
    const g = el.querySelector('.pulses'), ns = 'http://www.w3.org/2000/svg';
    const live = [];
    animate(el, (t, dt) => {
      if (Math.random() < 0.08) { const e = edges.filter((x) => x.layer === 0)[Math.floor(Math.random() * nodes[0].length * (nodes[1]?.length || 1))]; if (e) live.push({ e, p: 0 }); }
      for (let i = live.length - 1; i >= 0; i--) {
        const L = live[i]; L.p += dt * 1.4;
        if (!L.c) { L.c = document.createElementNS(ns, 'circle'); L.c.setAttribute('r', 4); L.c.setAttribute('fill', C.accent); g.appendChild(L.c); }
        L.c.setAttribute('cx', L.e.a.x + (L.e.b.x - L.e.a.x) * L.p); L.c.setAttribute('cy', L.e.a.y + (L.e.b.y - L.e.a.y) * L.p);
        if (L.p >= 1) {
          L.c.remove(); live.splice(i, 1);
          const next = edges.filter((x) => x.a === L.e.b);
          if (next.length && Math.random() < 0.9) live.push({ e: next[Math.floor(Math.random() * next.length)], p: 0 });
        }
      }
    });
  });

  // J.chart(données, { labels, unit, height, area, names }) — courbes animées.
  // données : [1, 4, 9] ou [[…], […]] pour plusieurs séries.
  J.module('chart', (el, data, o) => {
    const series = Array.isArray(data[0]) ? data : [data];
    const W = 600, H = o.height || 260, P = 36, C = J.colors, cols = [C.ink, C.accent, C.warm, C.green, C.violet];
    const all = series.flat(), min = Math.min(0, ...all), max = Math.max(...all) || 1;
    const n = Math.max(...series.map((s) => s.length));
    const X = (i) => P + (i * (W - 2 * P)) / Math.max(1, n - 1), Y = (v) => H - P - ((v - min) / (max - min)) * (H - 2 * P);
    const paths = series.map((s, k) => {
      const d = s.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join('');
      const area = o.area !== false && series.length === 1 ? `<path d="${d}L${X(s.length - 1)},${H - P}L${X(0)},${H - P}Z" fill="${cols[k]}" fill-opacity=".07" style="opacity:0;animation:fadeEdge 1s .9s forwards"/>` : '';
      return `${area}<path d="${d}" fill="none" stroke="${cols[k % cols.length]}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" pathLength="1" stroke-dasharray="1" stroke-dashoffset="1" style="animation:draw 1.4s ${k * 0.25}s cubic-bezier(.2,.8,.2,1) forwards"/>
        <circle cx="${X(s.length - 1)}" cy="${Y(s.at(-1))}" r="5" fill="${cols[k % cols.length]}" style="opacity:0;animation:fadeEdge .3s ${1.3 + k * 0.25}s forwards"/>
        <text x="${X(s.length - 1) - 8}" y="${Y(s.at(-1)) - 12}" text-anchor="end" font-size="14" font-weight="600" fill="${cols[k % cols.length]}" style="opacity:0;animation:fadeEdge .3s ${1.3 + k * 0.25}s forwards">${esc(s.at(-1))}${esc(o.unit || '')}${o.names ? ' · ' + esc(o.names[k]) : ''}</text>`;
    }).join('');
    const grid = [0, 0.5, 1].map((f) => `<line x1="${P}" x2="${W - P}" y1="${P + f * (H - 2 * P)}" y2="${P + f * (H - 2 * P)}" stroke="${C.line}"/>`).join('');
    const labels = (o.labels || []).map((l, i) => `<text x="${X(i)}" y="${H - 10}" text-anchor="middle" font-size="12" fill="${C.muted}">${esc(l)}</text>`).join('');
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block">${grid}${paths}${labels}</svg><style>@keyframes draw{to{stroke-dashoffset:0}}@keyframes fadeEdge{to{opacity:1}}</style>`;
  });

  // ---------------- vues partagées (scène + atelier) ----------------
  function treeView(el, paths, { active, fresh = [] } = {}) {
    const box = h('div', 'k-tree');
    const seen = new Set();
    const rows = [];
    [...paths].sort().forEach((p) => {
      const parts = p.split('/');
      for (let d = 1; d < parts.length; d++) {
        const dir = parts.slice(0, d).join('/');
        if (!seen.has(dir)) { seen.add(dir); rows.push({ p: dir, dir: true, depth: d - 1, name: parts[d - 1] }); }
      }
      rows.push({ p, dir: false, depth: parts.length - 1, name: parts.at(-1) });
    });
    rows.forEach((r, i) => {
      const it = h('div', 'it' + (r.dir ? ' dir' : '') + (r.p === active ? ' active' : '') + (fresh.includes(r.p) ? ' fresh' : ''), `<span class="ic">${r.dir ? '▾' : '◦'}</span>${esc(r.name)}`);
      it.style.paddingLeft = `${10 + r.depth * 14}px`;
      it.style.animationDelay = `${Math.min(i, 12) * 0.04}s`;
      box.appendChild(it);
    });
    el.innerHTML = '';
    el.appendChild(box);
    return box;
  }
  function diffView(el, file, before, after, animate) {
    const box = h('div', 'k-code k-diff');
    box.innerHTML = `<div class="bar"><i></i><i></i><i></i><span class="f">${esc(file)}</span></div>`;
    const pre = h('pre', 'mono');
    const L = langOf(file);
    const a = before ? before.split('\n') : [], b = after ? after.split('\n') : [];
    let n = 0;
    a.forEach((l) => { const s = h('span', 'ln del', hl(l, L) || ' '); s.dataset.n = ''; pre.appendChild(s); });
    b.forEach((l, i) => { const s = h('span', 'ln add', hl(l, L) || ' '); s.dataset.n = ''; if (animate) s.style.animationDelay = `${0.3 + i * 0.05}s`; pre.appendChild(s); n++; });
    box.appendChild(pre);
    el.innerHTML = '';
    el.appendChild(box);
    return { box, pre };
  }
  J.treeView = treeView; J.diffView = diffView;

  // ---------------- scène ----------------
  let current = null;
  J.scene = function (opts, mods) {
    if (Array.isArray(opts)) { mods = opts; opts = {}; }
    opts = opts || {};
    mods = (mods || []).flat().filter(Boolean);
    const layer = document.getElementById('sceneLayer');
    const hadOld = !!current;
    if (current) { const old = current; old.classList.add('out'); setTimeout(() => old.remove(), 450); }
    const has3d = mods.some((m) => m && m.__mod === 'three');
    let layout = opts.layout || (mods.length > 1 ? 'stack' : 'center');
    if (has3d) layout = 'stack'; // la 3D a besoin de toute la largeur
    const sc = h('div', 'scene ' + layout);
    sc._views = [];
    sc._has3d = has3d;
    if (opts.cols) sc.style.setProperty('--cols', opts.cols);
    current = sc;
    setTimeout(() => { if (current === sc) layer.appendChild(sc); }, hadOld ? 220 : 0);
    let auto = 0;
    mods.forEach((m) => {
      if (!m || !m.__mod) return;
      const o = m.opts || {};
      const at = o.at ?? auto;
      auto = at + (o.gap ?? 0.3);
      const box = h('div', 'mod' + (o.span === 'full' ? ' full' : o.span === 2 ? ' span2' : ''));
      sc.appendChild(box);
      setTimeout(() => {
        if (current !== sc) return;
        box.classList.add('in');
        try { MODS[m.__mod](box, m.arg, o, J); }
        catch (e) { box.innerHTML = `<div class="k-error">${esc(m.__mod)} : ${esc(e.message)}</div>`; }
      }, at * 1000 + 220);
    });
    // la scène s'adapte toujours à l'espace disponible (jamais coupée)
    const fit = () => {
      if (current !== sc || !sc.isConnected) return;
      sc.style.zoom = 1;
      const need = sc.scrollHeight, avail = layer.clientHeight - 6;
      sc.style.zoom = need > avail ? Math.max(0.5, avail / need).toFixed(3) : 1;
    };
    const last = Math.max(0, ...mods.map((m, i) => (m && m.opts && m.opts.at) ?? i * 0.3));
    [350, 900, 1600, last * 1000 + 900, last * 1000 + 2200].forEach((ms) => setTimeout(fit, ms));
    new ResizeObserver(fit).observe(layer);
    Stage.setMode('scene');
    return sc;
  };

  J.hasScene = () => !!current;
  J.clearScene = () => { if (current) { current.remove(); current = null; } };

  // Pilote la vue de la scène affichée, sans la recréer. Renvoie un message ; lève une erreur si impossible.
  J.view = function (req = {}) {
    const sc = current;
    if (!sc) throw new Error('Aucune animation à l’écran : lance d’abord un dessin.');
    if (sc._has3d) {
      if (!sc._views.length) { sc._pending = req; return 'La 3D se charge, la vue s’appliquera aussitôt.'; }
      const names = [...new Set(sc._views.flatMap((v) => v.names()))];
      if (req.target && !req.reset && !sc._views.some((v) => v.has(req.target))) throw new Error('Cible « ' + req.target + ' » introuvable. Objets nommés à l’écran : ' + (names.join(', ') || 'aucun (utilise zoom, yaw, pitch sans target)'));
      sc._views.forEach((v) => v.focus(req));
      return 'Vue en mouvement. Objets nommés : ' + (names.join(', ') || 'aucun');
    }
    // scène 2D : zoom fluide vers un élément data-name, ou vers un point x, y (0 à 1)
    const v = sc._zoom || { z: 1, x: 0.5, y: 0.5 };
    let { z, x, y } = v;
    if (req.reset) { z = 1; x = 0.5; y = 0.5; }
    else {
      if (req.target) {
        const el = [...sc.querySelectorAll('[data-name]')].find((e) => plain(e.dataset.name) === plain(req.target));
        if (!el) throw new Error('Cette animation est en 2D et n’a pas de cible « ' + req.target + ' » : utilise zoom avec x et y (0 à 1).');
        const a = el.getBoundingClientRect(), b = sc.getBoundingClientRect();
        x = (a.left + a.width / 2 - b.left) / b.width; y = (a.top + a.height / 2 - b.top) / b.height;
        z = 2.5 * (req.zoom || 1);
      } else { z = z * (req.zoom || 1); x = req.x ?? x; y = req.y ?? y; }
    }
    z = Math.max(0.5, Math.min(8, z));
    sc._zoom = { z, x, y };
    sc.style.transition = 'transform 2s cubic-bezier(.65,0,.35,1)';
    sc.style.transformOrigin = '50% 50%';
    sc.style.transform = 'scale(' + z + ') translate(' + (0.5 - x) * 100 * (z > 1 ? 1 : 0) + '%, ' + (0.5 - y) * 100 * (z > 1 ? 1 : 0) + '%)';
    return 'Vue en mouvement.';
  };

  // Vérifie un code de scène sans l'afficher : erreurs de syntaxe, blocs inconnus, arguments manquants.
  J.validate = function (code) {
    const calls = [];
    const probe = new Proxy({}, {
      get(_t, k) {
        if (k === 'scene') return (o, m) => { calls.push('scene'); return null; };
        if (MODS[k]) return (arg, opts) => { if (arg === undefined) throw new Error(`J.${String(k)}() : premier argument manquant`); return { __mod: k, arg, opts }; };
        if (k in J) return J[k];
        throw new Error(`J.${String(k)} n'existe pas. Blocs disponibles : ${Object.keys(MODS).join(', ')}`);
      },
    });
    new Function('J', code)(probe);
    if (!calls.length) throw new Error('Le code doit appeler J.scene(…)');
  };

  window.J = J;
  window.LumenKit = { codeView, treeView, diffView, hl, esc, h, wait };
})();

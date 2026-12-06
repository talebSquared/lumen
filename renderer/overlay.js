// Orbe de Jarvis sur le bureau : vole jusqu'à chaque endroit où il agit, montre ses clics et ce qu'il dit.
const O = window.orb;
const cv = document.getElementById('cv'), g = cv.getContext('2d');
const bubble = document.getElementById('bubble'), act = document.getElementById('act'), say = document.getElementById('say'), stopTag = document.getElementById('stop');

const R = 30; // rayon de l'orbe
const st = { x: -100, y: -100, from: null, to: null, t0: 0, dur: 0, done: null, visible: false, ripples: [], level: 0, hover: false, working: false, hidden: false };
let W = 0, H = 0;
function fit() { const d = devicePixelRatio || 1; W = innerWidth; H = innerHeight; cv.width = W * d; cv.height = H * d; g.setTransform(d, 0, 0, d, 0, 0); }
fit(); addEventListener('resize', fit);

const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
// vol en arc, durée selon la distance
function flyTo(x, y, cb) {
  const dist = Math.hypot(x - st.x, y - st.y);
  st.from = { x: st.x, y: st.y }; st.to = { x, y }; st.t0 = performance.now();
  st.dur = Math.min(480, 140 + dist * 0.3); st.done = cb;
}

function draw(now) {
  g.clearRect(0, 0, W, H);
  if (st.to) {
    const p = Math.min(1, (now - st.t0) / st.dur), k = ease(p);
    const lift = Math.sin(Math.PI * k) * Math.min(120, Math.hypot(st.to.x - st.from.x, st.to.y - st.from.y) * 0.18);
    st.x = st.from.x + (st.to.x - st.from.x) * k; st.y = st.from.y + (st.to.y - st.from.y) * k - lift;
    if (p >= 1) { const cb = st.done; st.to = null; st.done = null; report(); cb && cb(); }
  }
  // ondes de clic
  st.ripples = st.ripples.filter((r) => {
    const p = (now - r.t0) / 650; if (p >= 1) return false;
    g.beginPath(); g.arc(r.x, r.y, 6 + p * 34, 0, Math.PI * 2);
    g.strokeStyle = `rgba(255,170,40,${0.9 * (1 - p)})`; g.lineWidth = 2.5; g.stroke();
    return true;
  });
  if (st.visible && !st.hidden) {
    const t = now / 1000, x = st.x + R * 0.9, y = st.y + R * 0.9; // l'orbe se place à côté du point visé, sans le cacher
    // éclipse solaire : halo doré, ondes d'or qui suivent la voix, disque noir au centre
    const lv = st.level + (st.working ? 0.15 : 0);
    
    { const sh = g.createRadialGradient(x, y, R * 0.4, x, y, R * 1.15); sh.addColorStop(0, 'rgba(7,7,12,.9)'); sh.addColorStop(0.5, 'rgba(7,7,12,.5)'); sh.addColorStop(1, 'rgba(7,7,12,0)'); g.beginPath(); g.arc(x, y, R * 1.15, 0, Math.PI * 2); g.fillStyle = sh; g.fill(); }
    const halo = g.createRadialGradient(x, y, R * 0.5, x, y, R * (0.95 + lv * 0.25));
    halo.addColorStop(0, `rgba(255,243,196,${0.7 + lv * 0.3})`); halo.addColorStop(0.3, 'rgba(255,194,61,.75)');
    halo.addColorStop(0.7, 'rgba(255,122,24,.3)'); halo.addColorStop(1, 'rgba(255,90,0,0)');
    g.beginPath(); g.arc(x, y, R, 0, Math.PI * 2); g.fillStyle = halo; g.fill();
    const amp = 1 + lv * 7;
    const edge = (a) => R * 0.5 + (Math.sin(a * 3 + t * 1.1) * 0.55 + Math.sin(a * 5 - t * 0.8) * 0.45) * (0.6 + lv * 4);
    g.save(); g.globalCompositeOperation = 'lighter'; g.shadowBlur = 8;
    const tones = ['255,236,170', '255,194,61', '255,130,30'];
    for (let k = 0; k < 3; k++) {
      g.beginPath();
      for (let i = 0; i <= 64; i++) {
        const a = (i / 64) * Math.PI * 2;
        const r = edge(a) + R * (0.08 + k * 0.1) + Math.sin(a * 3 + t * (1.6 + k * 0.5)) * amp * (0.5 + k * 0.25) + Math.cos(a * 2 - t * 1.1) * amp * 0.4;
        const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
        i ? g.lineTo(px, py) : g.moveTo(px, py);
      }
      g.closePath(); g.shadowColor = `rgba(${tones[k]},.9)`; g.strokeStyle = `rgba(${tones[k]},${0.85 - k * 0.2})`; g.lineWidth = k === 0 ? 2 : 1.2; g.stroke();
    }
    g.restore();
    g.beginPath();
    for (let i = 0; i <= 64; i++) { const a = (i / 64) * Math.PI * 2, r = edge(a); i ? g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r) : g.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r); }
    g.closePath(); g.fillStyle = '#07070c'; g.fill(); g.strokeStyle = 'rgba(255,236,170,.85)'; g.lineWidth = 1.8; g.stroke();
    if (st.hover) { g.beginPath(); g.arc(x, y, R + 6, 0, Math.PI * 2); g.strokeStyle = 'rgba(255,194,61,.6)'; g.lineWidth = 2; g.stroke(); }
    // bulle : à gauche ou à droite de l'orbe selon la place
    const bw = bubble.offsetWidth, bh = bubble.offsetHeight;
    let bx = x + R + 14, by = y - bh / 2;
    if (bx + bw > W - 12) bx = x - R - 14 - bw;
    by = Math.max(12, Math.min(H - bh - 12, by));
    bubble.style.transform = `translate(${bx}px, ${by}px)`;
  }
  requestAnimationFrame(draw);
}
requestAnimationFrame(draw);

// survol / clic sur l'orbe. La fenêtre laisse passer toute la souris ; le processus principal lit la position du curseur
// et ne rend la fenêtre cliquable que lorsqu'il est sur l'orbe (pas de transfert des mouvements de souris : pas de saccades).
function report() { O.state({ x: st.x + R * 0.9, y: st.y + R * 0.9, r: R + 6, visible: st.visible, working: st.working }); }
function setHover(on) { if (on === st.hover) return; st.hover = on; document.body.style.cursor = on ? 'pointer' : ''; }
addEventListener('click', () => { if (st.hover) O.home(); });

const refreshBubble = () => bubble.classList.toggle('on', st.visible && !st.hidden && !!(act.textContent || say.textContent));
O.on((m) => {
  if (m.type === 'appear') { st.x = m.x; st.y = m.y; st.visible = true; st.working = !!m.working; refreshBubble(); report(); }
  else if (m.type === 'hover') setHover(!!m.on);
  else if (m.type === 'fly') flyTo(m.x, m.y, () => O.reply(m.id));
  else if (m.type === 'click') { st.ripples.push({ x: m.x, y: m.y, t0: performance.now() }); }
  else if (m.type === 'working') { st.working = m.on; stopTag.classList.toggle('on', m.on); report(); }
  else if (m.type === 'action') { act.textContent = m.text || ''; refreshBubble(); }
  else if (m.type === 'say') { say.textContent = m.text || ''; refreshBubble(); }
  else if (m.type === 'level') st.level = m.level || 0;
  else if (m.type === 'hide') { st.hidden = !!m.on; refreshBubble(); stopTag.style.visibility = m.on ? 'hidden' : ''; O.reply(m.id); } // pendant une capture d'écran
  else if (m.type === 'vanish') { st.visible = false; setHover(false); refreshBubble(); stopTag.classList.remove('on'); report(); }
});

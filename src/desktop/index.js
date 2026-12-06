// Contrôle du bureau : Jarvis voit l'écran, l'orbe sort de la fenêtre et vole jusqu'à chaque endroit où il agit.
// Coordonnées données au moteur = pixels de la capture (CAP_W de large) ; converties ici en pixels écran.
const { BrowserWindow, screen, desktopCapturer, globalShortcut, ipcMain } = require('electron');
const path = require('path');
const input = require('./input');

const CAP_W = 1280;
let win = null, overlay = null, active = false, aborted = false, onAbort = null;
// stopped : l'utilisateur a repris la main → plus aucune action jusqu'à son prochain message
let stopped = false;
let orbState = null, hoverOn = false; // position de l'orbe (envoyée par l'overlay) et survol en cours
let replyId = 0; const replies = new Map();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const display = () => screen.getPrimaryDisplay();
function capSize() { const b = display().bounds; return { w: CAP_W, h: Math.round((CAP_W * b.height) / b.width) }; }
// capture → coordonnées de l'écran (DIP, pour l'orbe) et physiques (pour la souris)
function toScreen(x, y) {
  const d = display(), b = d.bounds, c = capSize();
  const dx = (x / c.w) * b.width, dy = (y / c.h) * b.height;
  return { ox: dx, oy: dy, px: (b.x + dx) * d.scaleFactor, py: (b.y + dy) * d.scaleFactor };
}

function orb(msg) { if (overlay && !overlay.isDestroyed()) overlay.webContents.send('orb', msg); }
function orbWait(msg, timeout = 1500) {
  const id = ++replyId;
  return new Promise((resolve) => { replies.set(id, resolve); orb({ ...msg, id }); setTimeout(() => { if (replies.delete(id)) resolve(); }, timeout); });
}

function ensureOverlay() {
  if (overlay && !overlay.isDestroyed()) return Promise.resolve();
  const b = display().bounds;
  overlay = new BrowserWindow({
    x: b.x, y: b.y, width: b.width, height: b.height, transparent: true, frame: false, resizable: false, movable: false,
    alwaysOnTop: true, skipTaskbar: true, focusable: false, hasShadow: false, show: false, fullscreenable: false,
    webPreferences: { preload: path.join(__dirname, '..', '..', 'overlay-preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  overlay.setAlwaysOnTop(true, 'screen-saver');
  overlay.setIgnoreMouseEvents(true); // jamais de « forward » : sous Windows chaque mouvement de souris passerait par l'appli (saccades)
  overlay.setContentProtection(false);
  overlay.loadFile(path.join(__dirname, '..', '..', 'renderer', 'overlay.html'));
  return new Promise((r) => overlay.webContents.once('did-finish-load', () => { overlay.showInactive(); r(); }));
}

// position de l'orbe de la fenêtre Lumen (coin bas-droit de l'affichage), pour qu'il en « sorte »
function dockPoint() {
  const b = display().bounds;
  if (win && !win.isDestroyed() && !win.isMinimized()) { const w = win.getBounds(); return { x: w.x + w.width - 120 - b.x, y: w.y + w.height - 130 - b.y }; }
  return { x: b.width - 110, y: b.height - 150 };
}

// entrée en mode bureau : la fenêtre se réduit, l'orbe sort et devient l'agent visible
async function enter() {
  if (active) return;
  active = true; aborted = false;
  await ensureOverlay();
  const p = dockPoint();
  orb({ type: 'appear', x: p.x, y: p.y, working: true });
  orb({ type: 'working', on: true });
  globalShortcut.register('Escape', abort); // Échap n'est capturé que pendant que Lumen agit
  input.warm();
  input.arm(true); // toute touche, tout clic ou tout mouvement de souris de l'utilisateur l'arrête net
  if (win && !win.isDestroyed() && !win.isMinimized()) { win.minimize(); await sleep(380); }
}
// fin du travail : l'orbe reste flotter dans un coin du bureau ; un clic dessus ramène la fenêtre
async function leave() {
  if (!active) return;
  active = false;
  input.arm(false);
  try { globalShortcut.unregister('Escape'); } catch {}
  orb({ type: 'working', on: false }); orb({ type: 'action', text: '' });
  const b = display().workArea, d = display().bounds;
  await orbWait({ type: 'fly', x: b.x + b.width - 110 - d.x, y: b.y + b.height - 110 - d.y }, 1500);
}
// L'utilisateur reprend la main (Échap, une touche, un clic, la souris) : Lumen se tait et lâche tout, tout de suite.
function abort(why) {
  if (!active || stopped) return;
  aborted = true; stopped = true;
  orb({ type: 'action', text: 'Je vous laisse la main' }); orb({ type: 'say', text: '' });
  if (onAbort) onAbort(typeof why === 'string' ? why : 'escape');
  leave();
}
input.onUser((why) => abort(why));
// nouveau message de l'utilisateur : Lumen a de nouveau le droit d'agir
function resume() { stopped = false; }
// retour dans la fenêtre (clic sur l'orbe, ou fenêtre rouverte à la main)
async function home() {
  if (active) return;
  if (!overlay || overlay.isDestroyed()) return;
  if (win && !win.isDestroyed()) { win.restore(); win.show(); win.focus(); }
  await sleep(250);
  const p = dockPoint();
  await orbWait({ type: 'fly', x: p.x, y: p.y }, 1200);
  orb({ type: 'vanish' });
  overlay.setIgnoreMouseEvents(true); // jamais de « forward » : sous Windows chaque mouvement de souris passerait par l'appli (saccades)
}

async function screenshot() {
  await ensureOverlay();
  await orbWait({ type: 'hide', on: true }, 400); await sleep(60); // l'orbe ne doit pas cacher l'écran
  const c = capSize();
  try {
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: c.w, height: c.h } });
    const id = String(display().id);
    const src = sources.find((s) => s.display_id === id) || sources[0];
    if (!src) throw new Error('capture d’écran impossible');
    const img = src.thumbnail.resize({ width: c.w, height: c.h });
    return { data: img.toJPEG(72).toString('base64'), mimeType: 'image/jpeg', ...c };
  } finally { orb({ type: 'hide', on: false }); }
}

const LABEL = { click: 'Je clique', double: 'Double-clic', right: 'Clic droit', type: 'J’écris', keys: 'Raccourci', scroll: 'Je fais défiler', drag: 'Je fais glisser', look: 'Je regarde l’écran' };

// action = { kind, x, y, x2, y2, text, combo, amount, button, label, look }
async function act(a) {
  if (stopped) throw new Error('L’utilisateur a repris la main (clavier ou souris). Ne touche plus à l’ordinateur, ne dis rien et attends son prochain message.');
  await enter();
  if (aborted) throw new Error('Arrêté : l’utilisateur a repris la main. Ne continue pas et ne dis rien.');
  orb({ type: 'action', text: a.label || LABEL[a.kind] || '' });
  const goto = async (x, y) => { const s = toScreen(x, y); await orbWait({ type: 'fly', x: s.ox, y: s.oy }); return s; };
  switch (a.kind) {
    case 'look': break;
    case 'click': case 'double': case 'right': {
      const s = await goto(a.x, a.y); if (aborted) break;
      orb({ type: 'click', x: s.ox, y: s.oy });
      await input.click(s.px, s.py, a.kind === 'right' ? 'right' : a.button || 'left', a.kind === 'double' ? 2 : 1);
      break;
    }
    case 'type': { // par morceaux, pour s'arrêter net si l'utilisateur reprend la main
      const t = String(a.text ?? '');
      for (let i = 0; i < t.length && !aborted; i += 24) await input.text(t.slice(i, i + 24));
      break;
    }
    case 'keys': {
      // Échap envoyé par Jarvis lui-même ne doit pas déclencher l'arrêt d'urgence
      const esc = /\b(esc|escape|echap|échap)\b/i.test(a.combo);
      if (esc) try { globalShortcut.unregister('Escape'); } catch {}
      try { await input.keys(a.combo); } finally { if (esc && active) globalShortcut.register('Escape', abort); }
      break;
    }
    case 'scroll': { const s = await goto(a.x ?? capSize().w / 2, a.y ?? capSize().h / 2); await input.scroll(s.px, s.py, a.amount || 3); break; }
    case 'drag': {
      const s = await goto(a.x, a.y); await input.move(s.px, s.py); await input.down(); await sleep(80);
      const e = toScreen(a.x2, a.y2); const steps = 12;
      orb({ type: 'fly', x: e.ox, y: e.oy, id: 0 });
      for (let i = 1; i <= steps && !aborted; i++) { await input.move(s.px + ((e.px - s.px) * i) / steps, s.py + ((e.py - s.py) * i) / steps); await sleep(25); }
      await input.up(); break;
    }
    default: throw new Error('action inconnue : ' + a.kind);
  }
  if (aborted) throw new Error('Arrêté : l’utilisateur a repris la main. Ne continue pas et ne dis rien.');
  if (a.look === false) return { ok: true, message: 'Fait.' };
  await sleep(a.kind === 'look' ? 0 : a.wait ?? 450); // laisse l'écran réagir avant de regarder
  const shot = await screenshot();
  return { ok: true, message: `Fait. Capture de l'écran : ${shot.w}×${shot.h} pixels (coordonnées à utiliser pour les prochaines actions).`, image: { data: shot.data, mimeType: shot.mimeType } };
}

function init(mainWindow, { onStop } = {}) {
  win = mainWindow; onAbort = onStop;
  ipcMain.on('orb-reply', (_e, id) => { const r = replies.get(id); if (r) { replies.delete(id); r(); } });
  // survol de l'orbe flottant : simple lecture de la position du curseur (aucun hook, aucun transfert de souris)
  ipcMain.on('orb-state', (_e, st) => { orbState = st; });
  setInterval(() => {
    if (!overlay || overlay.isDestroyed()) return;
    let want = false;
    if (orbState && orbState.visible && !orbState.working && !active) {
      const c = screen.getCursorScreenPoint(), b = display().bounds;
      want = Math.hypot(c.x - b.x - orbState.x, c.y - b.y - orbState.y) < orbState.r;
    }
    if (want !== hoverOn) { hoverOn = want; overlay.setIgnoreMouseEvents(!want); orb({ type: 'hover', on: want }); }
  }, 120);
  ipcMain.on('orb-home', () => home());
  ipcMain.on('caption', (_e, t) => orb({ type: 'say', text: t }));
  ipcMain.on('orb-level', (_e, l) => orb({ type: 'level', level: l }));
  win.on('restore', () => { if (!active && overlay && !overlay.isDestroyed()) home(); });
}

module.exports = {
  init, act, leave, abort, resume, toScreen, capSize,
  get active() { return active; },
  get stopped() { return stopped; },
  get onDesktop() { return !!(overlay && !overlay.isDestroyed()) && !!win && win.isMinimized(); },
  shutdown: () => { input.stop(); if (overlay && !overlay.isDestroyed()) overlay.destroy(); },
};

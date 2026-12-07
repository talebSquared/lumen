// Lumen — interface (processus de rendu)
const J = window.lumen;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const feed = $('feed'), planEl = $('plan'), captions = $('captions'), stage = $('stage');
// des messages flottent à gauche : l'affichage (animations, atelier de code) se décale pour ne pas passer dessous
const sideCheck = () => document.body.classList.toggle('has-side', feed.children.length > 0 || !!planEl.querySelector('li:not(.empty)'));
new MutationObserver(sideCheck).observe(feed, { childList: true });
new MutationObserver(sideCheck).observe(planEl, { childList: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// =====================================================================
// État
// =====================================================================
const S = { mic: false, hearing: false, duck: false, busy: false, speaking: false, transcribing: false, muted: localStorage.lumenMuted === '1', stageMode: 'none', result: false };
const LABELS = { idle: 'En veille', listening: 'J’écoute', transcribing: 'Je transcris', thinking: 'Je travaille', speaking: 'Je parle' };
const state = () => (S.mic || S.hearing ? 'listening' : S.transcribing ? 'transcribing' : S.speaking ? 'speaking' : S.busy ? 'thinking' : 'idle');
function render() {
  const st = state();
  document.body.dataset.state = st === 'transcribing' ? 'thinking' : st;
  $('statePill').textContent = S.busy && st === 'speaking' ? 'Je parle · je travaille' : st === 'idle' && HF.on && HF.node && !HF.paused ? 'À l’écoute' : LABELS[st];
  $('micBtn').setAttribute('aria-pressed', S.mic || !!(HF.on && HF.node && !HF.paused));
  $('muteBtn').classList.toggle('off', S.muted);
  document.body.classList.toggle('showing', S.stageMode !== 'none' || S.result);
  document.body.classList.toggle('busy', S.busy); // bouton Stop flottant
  document.body.classList.toggle('result-on', !!S.result); // les messages s'effacent devant un résultat
}

// =====================================================================
// Fil + plan (colonne gauche)
// =====================================================================
const ICONS = { write: '+', edit: '✎', read: '◔', run: '›', search: '⌕', web: '◍', plan: '≡', agent: '◇', tool: '•' };
function addMsg(cls, html) {
  const d = document.createElement('div');
  d.className = 'msg ' + cls;
  d.innerHTML = html;
  feed.appendChild(d);
  while (feed.children.length > 80) feed.firstElementChild.remove(); // les messages flottent : on ne garde que les plus récents
  feed.scrollTop = feed.scrollHeight;
  return d;
}
let lumenBubble = null;
function appendLumenText(t) {
  if (!lumenBubble) lumenBubble = addMsg('lumen', '');
  lumenBubble.textContent = (lumenBubble.textContent + ' ' + t).trim();
  feed.scrollTop = feed.scrollHeight;
}
function setPlan(steps) {
  planEl.innerHTML = '';
  steps.forEach((txt, i) => {
    const li = document.createElement('li');
    li.textContent = txt;
    li.style.animationDelay = i * 80 + 'ms';
    if (i === 0) li.classList.add('active');
    planEl.appendChild(li);
  });
}
function setStep(n) {
  [...planEl.querySelectorAll('li:not(.empty)')].forEach((li, i) => {
    li.classList.toggle('done', i < n - 1);
    li.classList.toggle('active', i === n - 1);
  });
}
function finishPlan() { planEl.querySelectorAll('li:not(.empty)').forEach((li) => { li.classList.remove('active'); li.classList.add('done'); }); }

// =====================================================================
// Scène (iframe isolée avec le kit d'animation)
// =====================================================================
let stageReady = false, previewBase = '', files = [];
const stagePending = [];
const validations = new Map();
function toStage(msg) { if (stageReady) stage.contentWindow.postMessage(msg, '*'); else stagePending.push(msg); }
window.addEventListener('message', (e) => {
  if (e.source !== stage.contentWindow) return;
  const m = e.data || {};
  if (m.type === 'ready') {
    stageReady = true;
    stage.contentWindow.postMessage({ type: 'init', previewBase, files }, '*');
    stagePending.splice(0).forEach((x) => stage.contentWindow.postMessage(x, '*'));
  } else if (m.type === 'mode') { S.stageMode = m.mode; render(); }
  else if (m.type === 'validated') { const v = validations.get(m.id); if (v) { validations.delete(m.id); v(m); } }
  else if (m.type === 'error') addMsg('error', esc(m.message));
});
function viewStage(req) {
  return new Promise((resolve) => {
    const id = Math.random().toString(36).slice(2);
    validations.set(id, resolve);
    toStage({ type: 'view', id, req });
    setTimeout(() => { if (validations.delete(id)) resolve({ ok: false, error: 'La scène ne répond pas.' }); }, 2000);
  });
}
function validateScene(code) {
  return new Promise((resolve) => {
    const id = Math.random().toString(36).slice(2);
    validations.set(id, resolve);
    toStage({ type: 'validate', id, code });
    setTimeout(() => { if (validations.delete(id)) resolve({ ok: true }); }, 1500);
  });
}

// =====================================================================
// Résultat réel (apparaît par-dessus quand il est présenté)
// =====================================================================
let currentFile = null;
const isViewable = (f) => /\.(html?|svg|png|jpe?g|gif|webp|mp4|md|txt|json)$/i.test(f);
function renderTabs() {
  const tabs = $('tabs');
  tabs.innerHTML = '';
  files.filter(isViewable).sort((a, b) => (a === 'index.html' ? -1 : b === 'index.html' ? 1 : a.localeCompare(b))).forEach((f) => {
    const b = document.createElement('button');
    b.className = 'tab' + (f === currentFile ? ' on' : '');
    b.textContent = f;
    b.onclick = () => openResult(f);
    tabs.appendChild(b);
  });
  $('resultToggle').hidden = S.result || !files.some((f) => /\.html?$/i.test(f));
}
function openResult(f) {
  f = String(f || currentFile || 'index.html').replace(/\\/g, '/').replace(/^\.?\//, '');
  currentFile = f;
  $('frame').src = previewBase + encodeURI(f) + '?t=' + Date.now();
  const r = $('result');
  r.classList.remove('out');
  r.hidden = false;
  S.result = true; render(); renderTabs();
}
function closeResult() {
  if (!S.result) return;
  const r = $('result');
  r.classList.add('out');
  setTimeout(() => { r.hidden = true; r.classList.remove('out'); }, 380);
  S.result = false; render(); renderTabs();
}
$('closeResult').onclick = closeResult;
$('resultToggle').onclick = () => openResult(currentFile || files.find((f) => /\.html?$/i.test(f)));
$('reloadBtn').onclick = () => openResult(currentFile);
$('openBtn').onclick = () => J.openExternal(previewBase + (currentFile ? encodeURI(currentFile) : ''));
$('folderBtn').onclick = () => J.openFolder();
J.onFiles(({ changed, all }) => {
  files = all;
  toStage({ type: 'files', all, changed });
  if (S.result && currentFile && changed.includes(currentFile)) $('frame').src = previewBase + encodeURI(currentFile) + '?t=' + Date.now();
  else if (S.result && changed.some((f) => /\.(css|js|json|png|jpe?g|svg|gif|webp|glb|mp3|wav)$/i.test(f))) $('frame').src = previewBase + encodeURI(currentFile) + '?t=' + Date.now();
  renderTabs();
});

// =====================================================================
// Sous-titres cinétiques
// =====================================================================
// Texte de la bulle du bureau : les mots sont des <span> sans espace entre eux → on les rejoint avec des espaces,
// et on garde une phrase courte (les derniers mots seulement).
const CHUNK = 12; // mots par morceau dans la bulle
function chunkText(words, k) {
  const part = words.slice(k * CHUNK, (k + 1) * CHUNK).join(' ');
  return (k > 0 ? '… ' : '') + part + ((k + 1) * CHUNK < words.length ? ' …' : '');
}
function bubbleText(el) {
  const spans = el.querySelectorAll('span.w');
  const words = (spans.length ? [...spans].map((s) => s.textContent) : el.textContent.split(/\s+/)).filter(Boolean);
  return chunkText(words, 0);
}
function setLine(el) {
  captions.querySelectorAll('.line:not(.old)').forEach((l) => { l.classList.add('old'); setTimeout(() => l.remove(), 600); });
  if (el) captions.appendChild(el);
  J.caption(el && !el.classList.contains('listen') ? bubbleText(el) : ''); // bulle de l'orbe sur le bureau
}
function textLine(text, cls) {
  const d = document.createElement('div');
  d.className = 'line ' + cls;
  d.textContent = text;
  setLine(d);
  return d;
}
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
function isKey(tok, i) {
  const n = tok.replace(/[^\p{L}\p{N}%€$]/gu, '');
  return /\d/.test(n) || n.length >= 8 || (i > 0 && /^\p{Lu}/u.test(n) && n.length > 1);
}
function wordLine(text, words, totalDur) {
  const toks = text.split(/\s+/).filter(Boolean);
  const times = new Array(toks.length).fill(null);
  let k = 0;
  for (let i = 0; i < toks.length && words.length; i++) {
    const nt = norm(toks[i]);
    if (!nt) continue;
    for (let j = k; j < Math.min(k + 4, words.length); j++) {
      const nw = norm(words[j].text);
      if (nw && (nt.includes(nw) || nw.includes(nt))) { times[i] = words[j].t; k = j + 1; break; }
    }
  }
  const per = (totalDur || toks.length * 0.33) / Math.max(1, toks.length);
  for (let i = 0; i < toks.length; i++) if (times[i] == null) times[i] = i ? times[i - 1] + per * 0.6 : 0;
  const d = document.createElement('div');
  d.className = 'line speech';
  const spans = toks.map((t, i) => {
    const s = document.createElement('span');
    s.className = 'w' + (isKey(t, i) ? ' key' : '');
    s.textContent = t;
    d.appendChild(s);
    return s;
  });
  setLine(d);
  return { spans, times };
}

// =====================================================================
// File de lecture : parole + scènes, dans l'ordre de la réponse
// =====================================================================
let queue = [], pumping = false, gen = 0, audio = null, hold = false, curSentence = '';
// Lumen parle français : une phrase nettement anglaise est une note de travail du moteur, pas une réponse à dire.
const EN_WORDS = new Set('the and now is are to of with for on per this that it its i\'ll let me we check fix add then next done first here instead also should will be by from into page server side table files read look'.split(' '));
const FR_WORDS = new Set('le la les de des du et est un une je tu il elle on pour avec sur dans ça c\'est que qui pas plus au aux ce cette mais ou donc ton ta tes mon ma'.split(' '));
function looksEnglish(t) {
  const w = t.toLowerCase().replace(/[^a-zà-ÿ' ]/g, ' ').split(/\s+/).filter(Boolean);
  let en = 0, fr = 0;
  for (const x of w) { if (EN_WORDS.has(x)) en++; if (FR_WORDS.has(x)) fr++; }
  return en >= 2 && en > fr * 2;
}
function enqueueSpeech(text) {
  const t = cleanForSpeech(text);
  if (!t) return;
  appendLumenText(t);
  if (hold) return; // l'utilisateur a dit « top » : Lumen se tait jusqu'à sa prochaine demande
  if (looksEnglish(t)) return; // notes de travail en anglais (« Now the server side… ») : affichées dans le Fil, pas dites
  queue.push({ kind: 'speech', text: t, tts: S.muted ? Promise.resolve({ error: 'muet' }) : J.speak(t) });
  pump();
}
function enqueueVisual(action, payload) { queue.push({ kind: 'visual', action, payload }); pump(); }
async function pump() {
  if (pumping) return;
  pumping = true;
  const myGen = gen;
  while (queue.length && myGen === gen) {
    const it = queue.shift();
    if (it.kind === 'visual') { applyUi(it.action, it.payload); continue; }
    const r = await it.tts;
    // l'utilisateur parle : on attend qu'il ait fini. Mais un bruit continu (vidéo, musique, ventilateur) garde parfois un
    // segment ouvert : on n'attend que s'il y a eu de la voix il y a moins de 0,7 s, et jamais plus de 6 s (sinon Lumen semble figé).
    const t0 = performance.now();
    while (userTalking() && myGen === gen && performance.now() - t0 < 6000) await sleep(120);
    if (myGen !== gen) break;
    await playSpeech(it.text, r, myGen);
  }
  if (myGen === gen) { pumping = false; S.speaking = false; speakEndAt = Date.now(); render(); idleCaption(); }
}
function userTalking() { return (V.seg && performance.now() - V.lastVoice < 700) || (draft && S.transcribing) || (draft && V.seg && performance.now() - V.lastVoice < 700); }
function playSpeech(text, r, myGen) {
  return new Promise((resolve) => {
    S.speaking = true; render();
    curSentence = text; rememberSpoken(text);
    const hasAudio = r && r.audio && !r.error;
    const estDur = text.split(/\s+/).length * 0.36 + 0.4;
    const lastWord = hasAudio && r.words.length ? r.words.at(-1) : null;
    const { spans, times } = wordLine(text, hasAudio ? r.words : [], lastWord ? lastWord.t + lastWord.d : estDur);
    const start = performance.now();
    let done = false, el = null, shownChunk = 0;
    const finish = () => { if (done) return; done = true; spans.forEach((s) => { s.classList.add('on'); s.classList.remove('now'); }); resolve(); };
    if (hasAudio) {
      const url = URL.createObjectURL(new Blob([r.audio], { type: 'audio/mpeg' }));
      el = audio = new Audio(url);
      el.volume = S.duck ? 0.18 : 1;
      el.onended = () => { URL.revokeObjectURL(url); setTimeout(finish, 120); };
      el.onerror = () => { URL.revokeObjectURL(url); finish(); };
      el.play().catch(() => finish());
    } else setTimeout(finish, estDur * 1000);
    const tick = () => {
      if (done) return;
      if (myGen !== gen) { finish(); return; }
      const now = el ? el.currentTime : (performance.now() - start) / 1000;
      speakLevel = el ? 0.35 + 0.65 * Math.abs(Math.sin(now * 11)) : 0.3;
      let cur = -1;
      for (let i = 0; i < spans.length; i++) if (times[i] <= now + 0.05) { spans[i].classList.add('on'); cur = i; }
      spans.forEach((s, i) => s.classList.toggle('now', i === cur));
      // la bulle du bureau avance avec la voix, morceau par morceau
      const k = Math.max(0, Math.floor(cur / CHUNK));
      if (k !== shownChunk) { shownChunk = k; J.caption(chunkText(spans.map((x) => x.textContent), k)); }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}
// Coupe la voix (les scènes en attente sont affichées tout de suite).
function shutUp() {
  gen++;
  const vis = queue.filter((q) => q.kind === 'visual');
  queue = [];
  vis.forEach((v) => applyUi(v.action, v.payload));
  if (audio) { audio.pause(); audio = null; }
  paused = false;
  pumping = false;
  S.speaking = false; speakEndAt = Date.now(); render();
}
function cleanForSpeech(s) {
  return s.replace(/```[\s\S]*?```/g, ' ').replace(/`([^`]*)`/g, '$1').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '').replace(/<\/?[a-z][^>]*>/gi, ' ').replace(/^\s*[-*•]\s+/gm, '').replace(/[*_#>|]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
let pending = '';
function onText(chunk) {
  pending += chunk;
  const re = /([.!?…:;])(\s+)|\n+/g;
  let m, cut = 0;
  while ((m = re.exec(pending))) cut = m.index + m[0].length;
  if (cut > 0 && (cut >= 40 || /[.!?…]\s*$/.test(pending.slice(0, cut)))) {
    enqueueSpeech(pending.slice(0, cut));
    pending = pending.slice(cut);
  }
}
function flushText() { if (pending.trim()) enqueueSpeech(pending); pending = ''; }

// =====================================================================
// Outils MCP → interface
// =====================================================================
function applyUi(action, p) {
  if (action === 'plan') setPlan(p.steps || []);
  else if (action === 'step') setStep(p.index);
  else if (action === 'scene') { closeResult(); localStorage.lumenScene = p.code; toStage({ type: 'scene', code: p.code }); }
  else if (action === 'preview') openResult(p.file);
  else if (action === 'clear') { closeResult(); delete localStorage.lumenScene; toStage({ type: 'clear' }); }
}
J.onUi(async ({ action, payload, reqId }) => {
  if (action === 'drawn') { // dessin fabriqué en parallèle : affiché dès qu'il est prêt, sans attendre la voix
    const v = await validateScene(payload.code);
    J.uiAck(reqId, v.ok, v.error);
    if (v.ok) applyUi('scene', payload);
    return;
  }
  if (action === 'scene') {
    const v = await validateScene(payload.code);
    J.uiAck(reqId, v.ok, v.error);
    if (!v.ok) { addMsg('error', 'Scène refusée : ' + esc(v.error)); return; }
    flushText(); enqueueVisual('scene', payload);            // apparaît quand la voix arrive à cet endroit
    return;
  }
  if (action === 'view') { // pilote l'animation déjà affichée, tout de suite
    closeResult();
    const v = await viewStage(payload);
    J.uiAck(reqId, v.ok, v.error, v.message);
    return;
  }
  J.uiAck(reqId, true);
  if (action === 'preview' || action === 'clear') { flushText(); enqueueVisual(action, payload); }
  else applyUi(action, payload);
});
J.onWork((ev) => toStage({ type: 'work', ev }));
const drawMsgs = new Map();
J.onDraw(({ id, phase, brief, error }) => {
  (window.__drawLog ||= []).push(phase + (error ? ' : ' + error : ''));
  if (phase === 'start') {
    const short = brief.length > 70 ? brief.slice(0, 68) + '…' : brief;
    drawMsgs.set(id, addMsg('tool drawing', `<span class="ic">◇</span>Dessin en cours · ${esc(short)}`));
  } else {
    const m = drawMsgs.get(id);
    if (m) { m.classList.remove('drawing'); m.querySelector('.ic').textContent = phase === 'done' ? '✓' : '!'; }
    if (phase === 'error') addMsg('error', 'Dessin impossible : ' + esc(error));
  }
});

// =====================================================================
// Événements du moteur
// =====================================================================
let lastActivity = '', idleTimer = null;
J.onEngine((ev) => {
  switch (ev.type) {
    case 'busy': S.busy = true; render(); clearTimeout(idleTimer); break;
    case 'text': onText(ev.text); break;
    case 'break': flushText(); break;
    case 'tool':
      flushText();
      addMsg('tool', `<span class="ic">${ICONS[ev.icon] || '•'}</span>${esc(ev.label)}`);
      lastActivity = ev.label;
      lumenBubble = null;
      if (!S.speaking && !queue.length) idleCaption();
      break;
    case 'turn_done':
      flushText();
      S.busy = false; hold = false; render();
      if (ev.error) addMsg('error', esc(ev.error));
      else finishPlan();
      lumenBubble = null;
      if (!S.speaking && !queue.length) idleCaption();
      // une fois tout dit, l'atelier s'efface et l'orbe revient (le résultat et les scènes restent)
      clearTimeout(idleTimer);
      idleTimer = setInterval(() => { if (!S.speaking && !queue.length && !S.busy && !S.mic && !S.hearing) { clearInterval(idleTimer); setTimeout(() => { if (!S.busy) toStage({ type: 'idle' }); }, 3500); } }, 500);
      break;
  }
});
function idleCaption() {
  if (S.busy) textLine(lastActivity || 'Je réfléchis…', 'activity');
  else if (!S.mic && !S.hearing) setLine(null);
}

// =====================================================================
// Envoi — on peut parler pendant que Lumen travaille : le message rejoint le travail en cours.
// =====================================================================
function send(text, note = '') {
  const during = S.busy;
  shutUp(); hold = false;
  addMsg('user', esc(text));
  lumenBubble = null; pending = '';
  if (!during) {
    lastActivity = '';
    toStage({ type: 'newturn' }); // l'animation affichée reste
    textLine('Je réfléchis…', 'activity');
  } else {
    textLine(text, 'user');
  }
  S.busy = true; render();
  J.say(note ? note + '\n' + text : text).then((r) => {
    if (!r || !r.local) return;
    // réflexe exécuté sans le cerveau : courte confirmation à voix haute, et Lumen redevient libre
    // (s'il travaillait déjà sur autre chose, ce travail continue)
    if (r.label) addMsg('tool', `<span class="ic">${ICONS.agent || '•'}</span>${esc(r.label)}`);
    if (r.reply) { onText(r.reply + ' '); flushText(); }
    if (!during) { S.busy = false; render(); if (!S.speaking && !queue.length) idleCaption(); }
  });
}
$('typeForm').onsubmit = (e) => { e.preventDefault(); const v = $('typeInput').value.trim(); if (v) { $('typeInput').value = ''; $('typeInput').blur(); send(v); } };
$('stopBtn').onclick = () => { shutUp(); J.stop(); };
// l'utilisateur a repris la main sur l'ordinateur (clavier, souris, Échap) : silence immédiat jusqu'à sa prochaine demande
J.onHush(() => { shutUp(); hold = true; duck(false); S.busy = false; render(); });
// confirmation dans l'interface de Lumen (pas de boîte de dialogue Windows)
function askConfirm(text, yes = 'Confirmer') {
  const m = $('modal');
  $('modalText').textContent = text; $('modalYes').textContent = yes;
  m.hidden = false; $('modalYes').focus();
  return new Promise((done) => {
    const close = (ok) => { m.hidden = true; $('modalYes').onclick = $('modalNo').onclick = m.onclick = null; document.removeEventListener('keydown', key, true); done(ok); };
    const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(false); } else if (e.key === 'Enter') { e.preventDefault(); close(true); } else if (e.key === ' ') e.stopPropagation(); };
    $('modalYes').onclick = () => close(true);
    $('modalNo').onclick = () => close(false);
    m.onclick = (e) => { if (e.target === m) close(false); };
    document.addEventListener('keydown', key, true);
  });
}
$('newBtn').onclick = async () => {
  if (!(await askConfirm('Repartir sur une nouvelle conversation ?', 'Nouvelle conversation'))) return;
  shutUp(); J.reset(); closeResult(); delete localStorage.lumenScene; toStage({ type: 'reset' }); feed.innerHTML = ''; setLine(null);
  S.busy = false; render();
  planEl.innerHTML = '<li class="empty">Dis-moi ce qu’on construit.</li>';
};
$('muteBtn').onclick = () => { S.muted = !S.muted; localStorage.lumenMuted = S.muted ? '1' : '0'; if (S.muted && audio) audio.pause(); render(); };

// =====================================================================
// Micro + Whisper
//  · mode « mains libres » (par défaut) : le micro reste ouvert, une détection de voix découpe les phrases.
//    Si l'utilisateur parle pendant que Lumen parle, la voix de Lumen baisse, puis se coupe :
//    « top », « stop », « attends »… → Lumen se tait ; une vraie phrase → elle part au moteur, avec ce qu'il disait.
//  · mode manuel : Espace / bouton pour ouvrir et fermer le micro (comme avant).
// =====================================================================
let ctx = null, stream = null, analyser = null, chunks = [], interimTimer = null, interimBusy = false, sttReady = false;
const HF = { on: localStorage.lumenHandsFree !== '0', paused: false, node: null };
async function openMic(onFrame) {
  stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  ctx = new AudioContext({ sampleRate: 16000 });
  await ctx.audioWorklet.addModule('recorder-worklet.js');
  const src = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, 'recorder');
  analyser = ctx.createAnalyser(); analyser.fftSize = 512;
  node.port.onmessage = (e) => onFrame(e.data);
  src.connect(analyser); src.connect(node);
  return node;
}
function closeMic() {
  if (stream) stream.getTracks().forEach((t) => t.stop());
  if (ctx) ctx.close();
  stream = null; ctx = null; analyser = null;
}
const micError = (e) => addMsg('error', 'Impossible d’ouvrir le micro : ' + esc(e.message) + '. Vérifie qu’un micro est branché et autorisé dans Paramètres Windows › Confidentialité › Microphone.');

// ---------- mode manuel ----------
async function micOn() {
  shutUp();
  chunks = [];
  try { await openMic((c) => chunks.push(c)); } catch (e) { micError(e); return; }
  S.mic = true; render();
  textLine(sttReady ? 'Je t’écoute…' : 'Je t’écoute… (Whisper se charge encore)', 'listen');
  $('hint').textContent = 'Espace pour envoyer';
  interimTimer = setInterval(interim, 700);
}
const concat = (list) => {
  const out = new Float32Array(list.reduce((a, c) => a + c.length, 0));
  let o = 0; for (const c of list) { out.set(c, o); o += c.length; }
  return out;
};
const collect = () => concat(chunks);
async function interim() {
  if (!S.mic || interimBusy || !sttReady) return;
  const a = collect();
  if (a.length < 16000 * 0.8) return;
  interimBusy = true;
  const r = await J.transcribe(a, true);
  interimBusy = false;
  if (S.mic && r.text) textLine(r.text, 'listen');
}
async function micOff() {
  if (!S.mic) return;
  clearInterval(interimTimer);
  S.mic = false; S.transcribing = true; render();
  hintText();
  await sleep(250);
  const a = collect();
  closeMic();
  if (a.length < 16000 * 0.4) { S.transcribing = false; render(); textLine('Je n’ai rien entendu.', 'listen'); setTimeout(() => setLine(null), 1800); return; }
  textLine('…', 'listen');
  const r = await J.transcribe(a, false);
  S.transcribing = false; render();
  if (r.error) { addMsg('error', 'Transcription impossible : ' + esc(r.error)); setLine(null); return; }
  if (!r.text) { textLine('Je n’ai rien compris, réessaie.', 'listen'); setTimeout(() => setLine(null), 1800); return; }
  send(r.text);
}

// ---------- mode mains libres : détection de voix ----------
const FRAME = 320;                  // 20 ms à 16 kHz
const START_FRAMES = 5;             // 100 ms de voix pour ouvrir un segment
const END_FRAMES = 40;              // 0,8 s de silence pour le fermer (une reprise juste après est recollée au même message)
const PREROLL = 15;                 // 300 ms gardés avant le début
const CUT_FRAMES = 30;              // 600 ms de voix franche pendant que Lumen parle → il se tait
const MAX_SEG = 16000 * 30;
let speakEndAt = 0;               // fin de la dernière phrase de Lumen (l'écho ne peut venir que pendant ou juste après)
const V = { carry: new Float32Array(0), floor: 0.004, run: 0, silent: 0, voiced: 0, pre: [], seg: null, segLen: 0, cut: false };
function vadFrame(f) {
  let s = 0; for (let i = 0; i < f.length; i++) s += f[i] * f[i];
  const rms = Math.sqrt(s / f.length);
  // seuil adaptatif : il suit le bruit de fond (descend vite, monte lentement) ; plus strict quand Lumen parle (écho)
  const thr = Math.max(V.floor * (S.speaking ? 4 : 3), S.speaking ? 0.02 : 0.01);
  const voice = rms > thr;
  if (!V.seg) {
    V.floor = Math.min(0.015, rms < V.floor ? V.floor * 0.9 + rms * 0.1 : V.floor * 0.997 + rms * 0.003); // plafonné : un bruit de fond durable ne rend pas Lumen sourd
    V.pre.push(f); if (V.pre.length > PREROLL) V.pre.shift();
    V.run = voice ? V.run + 1 : 0;
    if (V.run >= START_FRAMES && !HF.paused) segStart();
    else if (V.run === 25 && HF.paused) textLine('Micro en pause : appuie sur Espace pour que je t’entende.', 'listen'); // on parle alors que le micro est en pause
    return;
  }
  V.seg.push(f); V.segLen += f.length;
  if (voice) { V.silent = 0; V.voiced++; V.lastVoice = performance.now(); } else V.silent++;
  if (!V.cut && V.voiced >= CUT_FRAMES && (S.speaking || audio)) { V.cut = true; holdVoice(); }
  if (V.silent >= END_FRAMES || V.segLen >= MAX_SEG) segEnd();
}
function onHfFrame(c) {
  const all = new Float32Array(V.carry.length + c.length);
  all.set(V.carry); all.set(c, V.carry.length);
  let o = 0;
  for (; o + FRAME <= all.length; o += FRAME) vadFrame(all.slice(o, o + FRAME));
  V.carry = all.slice(o);
}
function segStart() {
  V.seg = V.pre.splice(0); V.segLen = V.seg.reduce((a, c) => a + c.length, 0);
  V.silent = 0; V.voiced = V.run; V.cut = false; V.lastVoice = performance.now();
  V.echoRisk = S.speaking || !!(audio && !audio.paused) || Date.now() - speakEndAt < 2500;
  S.hearing = true; render();
  clearTimeout(draftTimer);
  if (S.speaking) duck(true);
  else textLine('…', 'listen');
  clearInterval(interimTimer);
  interimTimer = setInterval(hfInterim, 700);
}
async function hfInterim() {
  if (!V.seg || interimBusy || !sttReady || (S.speaking && !V.cut)) return;
  const a = concat(V.seg);
  if (a.length < 16000 * 0.8) return;
  interimBusy = true;
  const r = await J.transcribe(a, true);
  interimBusy = false;
  if (V.seg && r.text) textLine(r.text, 'listen');
}
function segEnd() {
  clearInterval(interimTimer);
  const a = concat(V.seg), cut = V.cut, voiced = V.voiced, echoRisk = V.echoRisk;
  V.seg = null; V.segLen = 0; V.run = 0;
  S.hearing = false; render();
  if (voiced < 8) { if (draft) scheduleSend(draft); return release(); }               // un claquement, un souffle : on ignore
  heard(a, cut, voiced, echoRisk);
}

// Transcriptions traitées une par une, dans l'ordre.
let sttChain = Promise.resolve();
function heard(a, cut, voiced = 0, echoRisk = true) {
  sttChain = sttChain.then(async () => {
    if (!sttReady) { release(); textLine('Whisper se charge encore…', 'listen'); return; }
    S.transcribing = true; render();
    // jamais bloqué : au-delà de 20 s, on abandonne cette phrase (sinon toutes les suivantes attendraient derrière)
    const r = await Promise.race([J.transcribe(a, false), sleep(20000).then(() => ({ error: 'transcription trop longue, phrase ignorée' }))]);
    S.transcribing = false; render();
    if (r.error) { release(); addMsg('error', 'Transcription impossible : ' + esc(r.error)); return; }
    const text = dedupe((r.text || '').trim());
    window.__heard?.push(text);
    const why = !text ? 'vide' : isNoise(text) ? 'bruit' : (echoRisk && isEcho(text)) ? 'écho' : '';
    if (why) {
      console.log('[écoute] ignoré (' + why + ') :', text);
      release();
      // une vraie prise de parole (≥ 0,6 s de voix) qui ne donne rien d'utilisable : on le dit au lieu de se taire
      if (why !== 'écho' && voiced >= 30 && !S.speaking) { textLine('Je n’ai pas bien entendu, tu peux répéter ?', 'listen'); setTimeout(() => { if (!S.speaking && !V.seg && !draft) setLine(null); }, 2500); }
      else if (!S.speaking && !S.busy) setLine(null);
      return;
    }
    if (isStopOnly(text)) {
      shutUp(); hold = true; duck(false);
      addMsg('user', esc(text));
      textLine('D’accord, je t’écoute.', 'listen');
      setTimeout(() => { if (!S.speaking && !V.seg) setLine(null); }, 1800);
      return;
    }
    // On ne coupe jamais l'utilisateur : la phrase attend une vraie fin de parole.
    // S'il reprend avant l'envoi, la suite est recollée au même message.
    draft = draft ? draft + ' ' + text : text;
    textLine(draft, 'listen');
    scheduleSend(text);
  });
}
let draft = '', draftTimer = null;
function scheduleSend(last) {
  clearTimeout(draftTimer);
  // phrase qui semble coupée (virgule, points de suspension, pas de ponctuation finale) → on attend un peu plus
  const unfinished = /(\.\.\.|…|,)\s*$/.test(last) || !/[.!?][\s»"”')]*$/.test(last);
  draftTimer = setTimeout(flushDraft, unfinished ? 1100 : 250);
}
function flushDraft() {
  if (!draft) return;
  if ((V.seg && performance.now() - V.lastVoice < 700) || S.transcribing) { draftTimer = setTimeout(flushDraft, 300); return; } // il parle encore : on attend
  const text = draft; draft = '';
  const note = cutSentence ? `[L'utilisateur t'a coupé la parole pendant que tu disais : « ${cutSentence} ». Ne répète pas ce qui a déjà été dit ; intègre ce qu'il dit et reprends ou change de cap selon sa demande.]` : '';
  cutSentence = '';
  duck(false);
  send(text, note);
}
// Whisper boucle parfois sur un mot (« non, non, non… ») : on garde trois répétitions au plus.
function dedupe(t) {
  return t.replace(/(\b[\p{L}']+[,.]?\s+)(?:\1){3,}/giu, '$1$1$1').replace(/((?:\b[\p{L}']+\b[\s,]+){1,4}?)\1{4,}/giu, '$1');
}

// Pendant qu'on vérifie si c'est vraiment l'utilisateur : la voix de Lumen est en pause (pas jetée).
let paused = false, cutSentence = '';
function holdVoice() {
  if (audio && !audio.paused) { cutSentence = curSentence; audio.pause(); paused = true; }
  else if (S.speaking) cutSentence = curSentence;
}
function release() {           // fausse alerte (écho, bruit) : Lumen reprend où il en était
  duck(false);
  if (paused && audio) audio.play().catch(() => {});
  paused = false; cutSentence = '';
}
function duck(on) { S.duck = on; if (audio) audio.volume = on ? 0.18 : 1; }

// ---------- filtres ----------
const words = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9' ]/g, ' ').split(/\s+/).filter(Boolean);
const STOP = new Set(['top', 'stop', 'stoppe', 'stopper', 'attends', 'attend', 'chut', 'silence', 'arrete', 'arretes', 'pause', 'ok', 'okay', 'tais', 'toi', 'lumen', 'non', 'bon', 'ca', 'suffit', 'deux', 'secondes', 'minute', 'une', 'hop', 'ho', 'oh', 'eh', 'he']);
const STOP_CORE = new Set(['top', 'stop', 'stoppe', 'stopper', 'attends', 'attend', 'chut', 'silence', 'arrete', 'arretes', 'pause', 'tais', 'suffit']);
function isStopOnly(t) { const w = words(t); return w.length > 0 && w.length <= 8 && w.every((x) => STOP.has(x)) && w.some((x) => STOP_CORE.has(x)); }
// Hallucinations classiques de Whisper sur du silence
const NOISE = [/sous-?titr/i, /amara\.org/i, /merci d'avoir regard/i, /abonnez-vous/i, /^\W*(merci|musique|\.+)\W*$/i];
const isNoise = (t) => NOISE.some((re) => re.test(t));
// Écho : Lumen s'entend lui-même dans les haut-parleurs → la phrase ressemble à ce qu'il vient de dire
let spokenLog = [];
function rememberSpoken(t) { const now = Date.now(); spokenLog.push({ t: now, w: words(t) }); spokenLog = spokenLog.filter((x) => now - x.t < 45000); }
function isEcho(text) {
  const w = words(text).filter((x) => x.length > 2);
  if (w.length < 3) return false;
  const recent = new Set(spokenLog.flatMap((x) => x.w));
  const hit = w.filter((x) => recent.has(x)).length;
  return hit / w.length >= 0.8;
}

// ---------- marche / arrêt ----------
async function hfStart() {
  if (HF.node) return;
  try { HF.node = await openMic(onHfFrame); } catch (e) { micError(e); HF.on = false; updateHfBtn(); return; }
  HF.paused = false; render(); hintText();
}
function hfStop() {
  clearInterval(interimTimer);
  if (V.seg) { V.seg = null; S.hearing = false; }
  HF.node = null; closeMic(); render(); hintText();
}
function setHandsFree(on) {
  if (S.mic) micOff();
  HF.on = on; localStorage.lumenHandsFree = on ? '1' : '0';
  updateHfBtn();
  if (on) hfStart(); else hfStop();
}
function updateHfBtn() { const b = $('hfBtn'); if (b) { b.classList.toggle('off', !HF.on); b.title = HF.on ? 'Micro toujours ouvert : parle quand tu veux' : 'Micro manuel : Espace pour parler'; } }
function hintText() {
  $('hint').textContent = !HF.on ? (S.mic ? 'Espace pour envoyer' : 'Espace pour parler')
    : HF.paused ? 'Micro en pause · Espace pour reprendre' : 'Parle quand tu veux · « top » pour me couper';
}
function toggleMic() {
  if (!HF.on) return S.mic ? micOff() : micOn();
  if (!HF.node) return hfStart();
  HF.paused = !HF.paused;
  if (HF.paused && V.seg) { V.seg = null; S.hearing = false; clearInterval(interimTimer); release(); }
  render(); hintText();
}
$('micBtn').onclick = (e) => { e.currentTarget.blur(); toggleMic(); };
$('hfBtn').onclick = (e) => { e.currentTarget.blur(); setHandsFree(!HF.on); };
J.onMicToggle(toggleMic);
const typing = () => ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName);
document.addEventListener('keyup', (e) => { if (e.code === 'Space' && !typing()) e.preventDefault(); }, true);
document.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !typing()) { e.preventDefault(); if (!e.repeat) { document.activeElement?.blur?.(); toggleMic(); } }
  if (e.code === 'Escape') { if (typing()) document.activeElement.blur(); else if (S.result) closeResult(); else shutUp(); }
});
J.onSttStatus((s) => {
  const pill = $('sttPill');
  if (s.phase === 'download') pill.textContent = `Whisper : téléchargement ${s.progress}%`;
  else if (s.phase === 'loading') pill.textContent = 'Whisper : chargement…';
  else if (s.phase === 'ready') { sttReady = true; pill.textContent = /dml/.test(s.model) ? 'Whisper · GPU' : 'Whisper · CPU'; pill.classList.add('ready'); pill.title = s.model; }
  else if (s.phase === 'error') { pill.textContent = 'Whisper : erreur'; pill.title = s.message; addMsg('error', 'Reconnaissance vocale indisponible : ' + esc(s.message)); }
});

// =====================================================================
// Orbe
// =====================================================================
const cv = $('orb'), g = cv.getContext('2d');
let level = 0, speakLevel = 0;
const buf = new Uint8Array(512);
function micLevel() {
  if (!analyser) return 0;
  analyser.getByteTimeDomainData(buf);
  let s = 0; for (const v of buf) { const x = (v - 128) / 128; s += x * x; }
  return Math.min(1, Math.sqrt(s / buf.length) * 7);
}
function draw(now) {
  const t = now / 1000, st = state();
  const W = cv.width, C = W / 2;
  let target = 0.06 + Math.sin(t * 1.2) * 0.03;
  if (st === 'listening') target = 0.1 + micLevel();
  if (st === 'speaking') target = 0.15 + speakLevel * 0.45;
  if (st === 'thinking' || st === 'transcribing') target = 0.12;
  level += (target - level) * 0.14;
  g.clearRect(0, 0, W, W);
  const busy = st === 'thinking' || st === 'transcribing';
  // éclipse solaire : fond noir, la lune noire se déforme avec la voix et la lumière dorée part de son bord
  { const sh = g.createRadialGradient(C, C, W * 0.2, C, C, W * 0.49); sh.addColorStop(0, 'rgba(7,7,12,.92)'); sh.addColorStop(0.45, 'rgba(7,7,12,.55)'); sh.addColorStop(1, 'rgba(7,7,12,0)'); g.beginPath(); g.arc(C, C, W * 0.49, 0, Math.PI * 2); g.fillStyle = sh; g.fill(); } // ombre douce, sans disque noir
  const base = W * 0.23;
  const glow = 0.55 + level * 0.9 + (st === 'listening' ? 0.15 : 0);
  const halo = g.createRadialGradient(C, C, base * 0.9, C, C, base + W * (0.13 + level * 0.12));
  halo.addColorStop(0, `rgba(255,243,196,${Math.min(1, glow)})`);
  halo.addColorStop(0.18, `rgba(255,194,61,${Math.min(1, glow * 0.85)})`);
  halo.addColorStop(0.5, `rgba(255,122,24,${Math.min(0.7, glow * 0.35)})`);
  halo.addColorStop(1, 'rgba(255,90,0,0)');
  g.beginPath(); g.arc(C, C, W * 0.49, 0, Math.PI * 2); g.fillStyle = halo; g.fill();
  // bord de la lune : il ondule lui aussi (les ondes dorées en partent)
  const edgeAmp = W * 0.006 + level * W * 0.05;
  const edge = (a) => base + (Math.sin(a * 3 + t * 1.1) * 0.55 + Math.sin(a * 5 - t * 0.8) * 0.45) * edgeAmp;
  const STEP = Math.PI / 90;
  g.save(); g.globalCompositeOperation = 'lighter';
  const tones = ['255,236,170', '255,194,61', '255,150,40', '255,110,20', '255,90,0'];
  for (let k = 1; k < 5; k++) {
    g.beginPath();
    const amp = W * 0.006 + level * W * 0.08 * (1 - k * 0.12);
    for (let a = 0; a <= Math.PI * 2 + 0.02; a += STEP) {
      const n = Math.sin(a * (3 + k) + t * (1.1 + k * 0.3)) * 0.55 + Math.sin(a * (6 - k) - t * (0.8 + k * 0.25)) * 0.45;
      const r = edge(a) + k * W * 0.018 + (Math.max(0, n) + n * 0.25) * amp;
      const x = C + Math.cos(a) * r, y = C + Math.sin(a) * r;
      a === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
    }
    g.closePath();
    g.strokeStyle = `rgba(${tones[k]},${(0.8 - k * 0.13) * Math.min(1, 0.6 + level)})`;
    g.lineWidth = k === 1 ? 3 : 2;
    g.shadowColor = `rgba(${tones[k]},.9)`; g.shadowBlur = 14;
    g.stroke();
  }
  g.restore();
  if (busy) { // réflexion : deux éclats dorés qui tournent autour de la couronne
    g.save(); g.lineCap = 'round'; g.shadowColor = 'rgba(255,194,61,.9)'; g.shadowBlur = 16;
    g.beginPath(); g.arc(C, C, base + W * 0.13, t * 2.4, t * 2.4 + Math.PI * 0.45);
    g.strokeStyle = 'rgba(255,214,110,.9)'; g.lineWidth = 4; g.stroke();
    g.beginPath(); g.arc(C, C, base + W * 0.13, t * 2.4 + Math.PI, t * 2.4 + Math.PI * 1.2);
    g.strokeStyle = 'rgba(255,150,40,.4)'; g.stroke(); g.restore();
  }
  // la lune : forme noire déformée, bordée par la première onde d'or
  g.beginPath();
  for (let a = 0; a <= Math.PI * 2 + 0.02; a += STEP) { const r = edge(a), x = C + Math.cos(a) * r, y = C + Math.sin(a) * r; a === 0 ? g.moveTo(x, y) : g.lineTo(x, y); }
  g.closePath(); g.fillStyle = '#07070c';
  g.save(); g.shadowColor = `rgba(255,214,110,${0.6 + level * 0.4})`; g.shadowBlur = 18; g.fill(); g.restore();
  g.strokeStyle = `rgba(255,236,170,${0.75 + level * 0.25})`; g.lineWidth = 3.5; g.stroke();
  requestAnimationFrame(draw);
}
requestAnimationFrame(draw);
// l'orbe du bureau suit la voix (setInterval : continue fenêtre réduite, contrairement à requestAnimationFrame)
let sentLevel = -1;
setInterval(() => { const st = state(), l = st === 'speaking' ? Math.min(1, speakLevel) : st === 'listening' ? micLevel() * 0.6 : 0; if (Math.abs(l - sentLevel) > 0.04) { sentLevel = l; J.orbLevel(l); } }, 90);

// =====================================================================
// Démarrage
// =====================================================================
(async () => {
  const init = await J.init();
  previewBase = init.previewBase;
  files = init.files;
  stage.src = init.stageUrl;
  if (localStorage.lumenScene) toStage({ type: 'scene', code: localStorage.lumenScene }); // la dernière animation revient
  const es = $('engineSelect');
  init.engines.forEach((e) => {
    const o = document.createElement('option');
    o.value = e.id; o.textContent = e.label + (e.available ? '' : ' (non installé)');
    o.disabled = !e.available;
    es.appendChild(o);
  });
  es.value = init.config.engine;
  // Cerveau et modèle : réglages propres au moteur Claude
  const bs = $('brainSelect'), ms = $('modelSelect');
  bs.value = init.config.brain || 'complet';
  ms.value = ['sonnet', 'opus', 'haiku'].includes(init.config.model) ? init.config.model : 'sonnet';
  const claudeOnly = () => document.querySelectorAll('.claude-only').forEach((el) => { el.hidden = es.value !== 'claude'; });
  claudeOnly();
  es.onchange = () => { J.setConfig({ engine: es.value }); claudeOnly(); addMsg('tool', `<span class="ic">⇄</span>Moteur : ${esc(es.selectedOptions[0].textContent)}`); };
  bs.onchange = () => { J.setConfig({ brain: bs.value }); addMsg('tool', `<span class="ic">⇄</span>Cerveau : ${esc(bs.selectedOptions[0].textContent)}`); };
  ms.onchange = () => { J.setConfig({ model: ms.value }); addMsg('tool', `<span class="ic">⇄</span>Modèle : ${esc(ms.selectedOptions[0].textContent)}`); };
  const vs = $('voiceSelect');
  init.voices.forEach((v) => { const o = document.createElement('option'); o.value = v.id; o.textContent = v.label; vs.appendChild(o); });
  vs.value = init.config.voice;
  vs.onchange = async () => { await J.setConfig({ voice: vs.value }); if (!S.muted) { const r = await J.speak('Voici ma nouvelle voix.'); playSpeech('Voici ma nouvelle voix.', r, gen).then(() => setLine(null)); } };
  if (init.sttModel) { sttReady = true; $('sttPill').textContent = 'Whisper · prêt'; $('sttPill').classList.add('ready'); }
  renderTabs();
  updateHfBtn(); hintText();
  if (HF.on) hfStart();
  render();
})();

// =====================================================================
// Consommation : % de la fenêtre de 5 heures du plan (menu sous le logo)
// =====================================================================
(() => {
  const wrap = $('brandBtn').parentElement, panel = $('usagePanel');
  let snap = null;
  const pct = (v, d) => v == null ? '—' : (v > 0 && v < 0.1 ? '< 0,1' : v.toFixed(d ?? (v < 10 ? 1 : 0)).replace('.', ',')) + ' %';
  const until = (ts) => {
    if (!ts) return '—';
    const m = Math.max(0, Math.round((ts * 1000 - Date.now()) / 60000));
    return m >= 60 ? Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0') : m + ' min';
  };
  // part de la conversation : estimation fine si calibrée, sinon montée réelle (au pour cent près)
  const convPct = (s) => (s.conv.estimated != null ? s.conv.estimated : s.conv.measured);
  function paint() {
    const s = snap; if (!s) return;
    const conv = convPct(s), total = s.five ? s.five.pct : null;
    $('usageBadge').textContent = conv == null ? '— %' : pct(conv);
    $('usageBadge').classList.toggle('warn', total != null && total >= 80);
    $('usageBadge').title = total != null ? 'Fenêtre de 5 h utilisée au total : ' + pct(total, 0) : '';
    $('upConv').textContent = pct(conv);
    const c = Math.min(conv || 0, total || 0);
    $('upConvBar').style.width = (total != null ? c : 0) + '%';
    $('upOther').style.width = (total != null ? Math.max(0, total - c) : 0) + '%';
    $('upTotal').textContent = total != null ? pct(total, 0) + ' utilisés' : '—';
    $('upLast').textContent = s.last ? (s.last.estimated != null ? '≈ ' + pct(s.last.estimated, 2) : 'calibrage…') : '—';
    $('upTurns').textContent = s.conv.turns;
    const src = s.conv.bySource || {};
    $('upSrcMoteur').textContent = src.moteur != null ? pct(src.moteur, 2) : '—';
    $('upSrcArbitre').textContent = src.arbitre != null ? pct(src.arbitre, 2) : '—';
    $('upSrcDessin').textContent = src.dessin != null ? pct(src.dessin, 2) : '—';
    // détail : relecture du cache, nouveau contenu, réécritures (avec leur cause), réponses, sous-agents, dessins
    const d = s.detail || {};
    const kfmt = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1).replace('.', ',') + ' M' : n >= 1000 ? Math.round(n / 1000) + 'k' : String(n));
    const fill = (id, rows) => {
      const el = $(id); if (!rows || !rows.length) return;
      el.innerHTML = rows.map((r) => `<div class="cost-row${/^Réécriture/.test(r.key) ? ' bad' : ''}" title="${esc(r.key)}">
        <div class="cost-top"><span>${esc(r.key)}</span><b>${r.pct != null ? pct(r.pct, 2) : Math.round(r.share) + ' %'}</b></div>
        <div class="cost-bar"><i style="width:${Math.min(100, r.share).toFixed(1)}%"></i></div>
        <div class="cost-sub">${Math.round(r.share)} % du coût${r.tokens ? ' · ' + kfmt(r.tokens) + ' jetons' : ''}</div></div>`).join('');
    };
    fill('costLast', d.last); fill('costConv', d.conv);
    const f = d.free || {};
    $('costFree').textContent = `${f.gemini || 0} réponses · ${f.recherche || 0} recherches · ${f.reflexe || 0} réflexes`;
    $('upReset').textContent = s.five ? until(s.five.resetsAt) : '—';
    $('upWeek').textContent = s.week ? pct(s.week.pct, 0) : '—';
    $('upNote').textContent = !s.five ? 'Lecture en cours…'
      : s.calibrated ? 'Total réel lu chez Anthropic. Le détail par message est estimé.'
      : 'Total réel, au pour cent près. Le détail fin s’affinera après quelques messages.';
  }
  J.onUsage((s) => { snap = s; paint(); });
  J.usage().then((s) => { snap = s; paint(); });
  setInterval(paint, 30000); // compte à rebours de la remise à zéro
  const toggle = (open) => { panel.hidden = !open; wrap.classList.toggle('open', open); if (open) paint(); };
  $('brandBtn').onclick = (e) => { e.stopPropagation(); toggle(panel.hidden); };
  panel.onclick = (e) => e.stopPropagation();
  document.addEventListener('click', () => { if (!panel.hidden) toggle(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) toggle(false); });
  $('upRefresh').onclick = async () => { $('upNote').textContent = 'Lecture en cours…'; snap = await J.usageRefresh(); paint(); };
})();

// =====================================================================
// Clé Gemini (facultative) et mises à jour
// =====================================================================
(() => {
  const k = $('geminiKey'); if (!k) return;
  J.geminiKey().then((s) => { k.placeholder = s.set ? 'enregistrée ✓ (remplacer…)' : 'facultatif — aistudio.google.com'; });
  k.addEventListener('change', async () => { const s = await J.geminiKey(k.value.trim()); k.value = ''; k.placeholder = s.set ? 'enregistrée ✓ (remplacer…)' : 'facultatif — aistudio.google.com'; });
  const u = $('updateBtn');
  J.onUpdate((s) => { if (s.phase === 'ready') { u.hidden = false; u.textContent = `Mise à jour ${s.version} prête · redémarrer`; } });
  u.onclick = () => J.installUpdate();
})();

// Lumen — processus principal Electron.
const { app, BrowserWindow, ipcMain, globalShortcut, shell, session } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const engines = require('./src/engines');
const stt = require('./src/stt');
const tts = require('./src/tts');
const drawer = require('./src/drawer');
const desktop = require('./src/desktop');
const quick = require('./src/quick');
const reflex = require('./src/reflex');
const front = require('./src/front'); // standardiste Gemini : répond seul aux messages simples, confie le reste à Claude
const DESK_TOOLS = /^mcp__lumen__(ecran|cliquer|taper|touches|defiler|glisser)$/; // outils qui pilotent la souris et le clavier
const usage = require('./src/usage');
const { spawnJsonl, findExe, kill } = require('./src/engines/util');
const SYSTEM_PROMPT = require('./src/prompt');
// « Cerveau » : complet (le Claude Code de l'utilisateur, par défaut) ou léger (économie de crédits)
const fullBrain = () => config.brain !== 'leger';
const sessKey = (id) => (fullBrain() ? id + ':complet' : id); // une session par cerveau (dossiers de travail différents)

app.setName('Lumen'); // nom affiché par Windows (fenêtres, notifications)
const ROOT = __dirname;
const WORKSPACE = path.join(ROOT, 'workspace');
const os = require('os');
const FULL_NOTE = `

CERVEAU COMPLET : tu es le Claude Code de l'utilisateur, le même que dans ses sessions de terminal (sa mémoire, son CLAUDE.md, ses compétences, ses connecteurs, tous tes outils). Lumen n'est que ton interface vocale. Tu travailles depuis son dossier personnel (${os.homedir()}) et tu peux agir sur tous ses projets. Lis ta mémoire quand elle est utile et mets-la à jour comme d'habitude.
Ce qui reste valable : tout ton texte est dit à voix haute, donc les règles de parole ci-dessus s'appliquent (court, parlé, sans markdown). TOUJOURS EN FRANÇAIS. Les courtes nouvelles d'avancement que tu donnes d'habitude entre deux outils, tu ne les écris PAS ici : elles seraient lues à voix haute (le Fil montre déjà chaque action). Une phrase au début, le bilan à la fin, rien entre les deux. Les pages, jeux et visualisations faits POUR ÊTRE MONTRÉS vont dans ${WORKSPACE} (preview prend un chemin relatif à ce dossier) ; le travail sur un projet existant se fait dans le projet lui-même.
Les compétences qui demandent de longues procédures écrites (brainstorming, plans détaillés) ne s'imposent pas pour une demande parlée simple : agis directement, et ne lance une procédure longue que pour un vrai chantier.`;
const CONFIG_FILE = path.join(ROOT, 'config.json');
const TOKEN = crypto.randomBytes(16).toString('hex');
fs.mkdirSync(WORKSPACE, { recursive: true });

// ---------------- configuration ----------------
let config = { engine: 'claude', voice: tts.VOICES[0].id, rate: '+6%', sessions: {} };
try { config = { ...config, ...JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')) }; } catch {}
const saveConfig = () => fs.writeFile(CONFIG_FILE, JSON.stringify(config, null, 2), () => {});

let win = null;
const send = (ch, data) => { if (win && !win.isDestroyed()) win.webContents.send(ch, data); };

// ---------------- serveur local : aperçu + pont MCP ----------------
const MIME = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.mp4': 'video/mp4',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.ico': 'image/x-icon', '.wasm': 'application/wasm',
};
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'POST' && url.pathname === '/ui') {
    if (req.headers['x-lumen-token'] !== TOKEN) { res.writeHead(403); return res.end(); }
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 2e6) req.destroy(); });
    req.on('end', () => {
      let msg; try { msg = JSON.parse(body); } catch { res.writeHead(400); return res.end(); }
      if (msg.action === 'desktop') {
        const reply = (r) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(r)); };
        const p = msg.payload || {};
        if (!desktop.stopped) send('engine', { type: 'tool', icon: 'agent', label: (p.label || 'Bureau') + (p.text && p.kind === 'type' ? ' : ' + String(p.text).slice(0, 40) : p.combo ? ' : ' + p.combo : '') });
        return desktop.act(p).then(reply, (e) => reply({ ok: false, error: e.message }));
      }
      if (msg.action === 'quick') { // réflexes rapides : musique, ouvrir, média (pas de capture, pas de mode bureau)
        const reply = (r) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(r)); };
        const p = msg.payload || {}, fn = quick[p.kind];
        if (!fn) return reply({ ok: false, error: 'réflexe inconnu' });
        return fn(p).then((r) => { send('engine', { type: 'tool', icon: 'agent', label: r.label || p.kind }); reply(r); }, (e) => reply({ ok: false, error: e.message }));
      }
      if (msg.action === 'draw') { // non bloquant : le moteur reprend la main tout de suite
        const id = startDraw(msg.payload || {});
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ ok: true, message: `Dessin n°${id} lancé en arrière-plan : il s'affichera tout seul dans quelques secondes. Continue à parler normalement.` }));
      }
      uiCall(msg.action, msg.payload).then((r) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(r)); });
    });
    return;
  }
  if (url.pathname.startsWith('/stage/')) {
    // /stage/vendor/three/ → Three.js ; /stage/vendor/three-addons/ → ses modules complémentaires (éclairage, etc.)
    const addons = url.pathname.startsWith('/stage/vendor/three-addons/');
    const vendor = addons || url.pathname.startsWith('/stage/vendor/three/');
    const STAGE = addons ? path.join(ROOT, 'node_modules', 'three', 'examples', 'jsm') : vendor ? path.join(ROOT, 'node_modules', 'three', 'build') : path.join(ROOT, 'renderer', 'stage');
    const p = path.normalize(path.join(STAGE, decodeURIComponent(url.pathname.slice(addons ? 27 : vendor ? 20 : 7))));
    if (!p.startsWith(STAGE)) { res.writeHead(403); return res.end(); }
    return fs.readFile(p, (e, data) => {
      if (e) { res.writeHead(404); return res.end(); }
      // la scène est isolée (origine opaque) : les modules ES ont besoin de CORS
      res.writeHead(200, { 'Content-Type': MIME[path.extname(p).toLowerCase()] || 'application/octet-stream', 'Cache-Control': vendor ? 'max-age=3600' : 'no-store', 'Access-Control-Allow-Origin': '*' });
      res.end(data);
    });
  }
  if (url.pathname.startsWith('/preview/')) {
    const p = path.normalize(path.join(WORKSPACE, decodeURIComponent(url.pathname.slice(9))));
    if (!p.startsWith(WORKSPACE)) { res.writeHead(403); return res.end(); }
    let file = p;
    try { if (fs.statSync(p).isDirectory()) file = path.join(p, 'index.html'); } catch {}
    return fs.readFile(file, (e, data) => {
      if (e) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Introuvable'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(data);
    });
  }
  res.writeHead(404); res.end();
});
let PORT = 0;
const serverReady = new Promise((resolve) => server.listen(0, '127.0.0.1', () => { PORT = server.address().port; resolve(); }));

// ---------------- workspace ----------------
function listFiles(dir = WORKSPACE, base = '') {
  let out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name.startsWith('.') || ent.name === 'node_modules' || /\.tmp\./.test(ent.name)) continue;
    const r = base ? `${base}/${ent.name}` : ent.name;
    if (ent.isDirectory()) out = out.concat(listFiles(path.join(dir, ent.name), r));
    else out.push(r);
  }
  return out;
}
let watchTimer = null;
const changed = new Set();
fs.watch(WORKSPACE, { recursive: true }, (_e, file) => {
  if (!file || /\.tmp\./.test(file)) return;
  changed.add(file.replace(/\\/g, '/'));
  clearTimeout(watchTimer);
  watchTimer = setTimeout(() => { send('files', { changed: [...changed], all: listFiles() }); changed.clear(); }, 200);
});

// ---------------- moteur ----------------
let sess = null, sessEngine = null;

function rel(p) {
  if (!p) return '';
  const r = path.relative(WORKSPACE, path.resolve(WORKSPACE, p));
  return (r.startsWith('..') ? path.basename(p) : r).replace(/\\/g, '/');
}
function describeTool(name, i) {
  const short = name.replace(/^mcp__([^_]+)__/, '');
  if (name.startsWith('mcp__lumen__')) return null; // déjà visible à l'écran
  switch (name) {
    case 'Write': return { icon: 'write', label: `Crée ${rel(i.file_path)}` };
    case 'Edit': case 'MultiEdit': case 'NotebookEdit': return { icon: 'edit', label: `Modifie ${rel(i.file_path || i.notebook_path)}` };
    case 'Read': return { icon: 'read', label: `Lit ${rel(i.file_path)}` };
    case 'Bash': case 'PowerShell': return { icon: 'run', label: i.description || 'Commande' };
    case 'Glob': case 'Grep': return { icon: 'search', label: `Cherche ${i.pattern || ''}` };
    case 'WebSearch': return { icon: 'web', label: `Recherche « ${i.query || ''} »` };
    case 'WebFetch': return { icon: 'web', label: 'Lit une page web' };
    case 'TodoWrite': case 'TaskCreate': case 'TaskUpdate': return { icon: 'plan', label: 'Organise les tâches' };
    case 'Agent': case 'Task': return { icon: 'agent', label: i.description || 'Lance un sous-agent' };
    default: return { icon: 'tool', label: short };
  }
}

// Lit un champ texte dans un JSON incomplet (l'appel d'outil en cours d'écriture).
function partialField(json, key, needComplete) {
  const m = new RegExp(`"${key}"\\s*:\\s*"`).exec(json);
  if (!m) return null;
  let i = m.index + m[0].length, out = '';
  while (i < json.length) {
    const c = json[i];
    if (c === '"') return out;
    if (c === '\\') {
      const n = json[i + 1];
      if (n === undefined) break;
      if (n === 'u') { const hex = json.slice(i + 2, i + 6); if (hex.length < 4) break; out += String.fromCharCode(parseInt(hex, 16)); i += 6; continue; }
      out += { n: '\n', t: '\t', r: '', b: '\b', f: '\f', '"': '"', '\\': '\\', '/': '/' }[n] ?? n;
      i += 2; continue;
    }
    out += c; i++;
  }
  return needComplete ? null : out;
}

// Traduit les événements d'outils en événements d'atelier (affichés en direct sur la scène).
const lastWork = new Map();
const runs = new Set();
function work(ev, force) {
  const now = Date.now();
  if (!force && now - (lastWork.get(ev.id) || 0) < 90) return; // ~11 images/s max pendant l'écriture
  lastWork.set(ev.id, now);
  send('work', ev);
}
function toWork(ev) {
  const { id, name } = ev;
  if (ev.type === 'tool_input') {
    if (name === 'Write') { const file = partialField(ev.partial, 'file_path', true); const content = partialField(ev.partial, 'content'); if (file != null) work({ kind: 'file', id, file: rel(file), content: content || '' }); }
    else if (name === 'Edit') { const file = partialField(ev.partial, 'file_path', true); if (file != null) work({ kind: 'edit', id, file: rel(file), old: partialField(ev.partial, 'old_string') || '', new: partialField(ev.partial, 'new_string') || '' }); }
    return;
  }
  if (ev.type === 'tool') {
    const i = ev.input || {};
    switch (name) {
      case 'Write': return work({ kind: 'file', id, file: rel(i.file_path), content: String(i.content || ''), done: true }, true);
      case 'Edit': return work({ kind: 'edit', id, file: rel(i.file_path), old: String(i.old_string || ''), new: String(i.new_string || ''), done: true }, true);
      case 'MultiEdit': return work({ kind: 'edit', id, file: rel(i.file_path), old: (i.edits || []).map((e) => e.old_string).join('\n…\n'), new: (i.edits || []).map((e) => e.new_string).join('\n…\n'), done: true }, true);
      case 'Bash': case 'PowerShell': runs.add(id); return work({ kind: 'run', id, command: String(i.command || ''), desc: i.description || '' }, true);
      case 'Read': return work({ kind: 'read', id, label: 'Je lis', detail: rel(i.file_path), file: rel(i.file_path) }, true);
      case 'Glob': case 'Grep': return work({ kind: 'search', id, label: 'Je cherche', detail: i.pattern || '' }, true);
      case 'WebSearch': return work({ kind: 'web', id, label: 'Je cherche sur le web', detail: i.query || '' }, true);
      case 'WebFetch': return work({ kind: 'web', id, label: 'Je lis une page web', detail: i.url || '' }, true);
      case 'Agent': case 'Task': return work({ kind: 'agent', id, label: 'Je délègue à un sous-agent', detail: i.description || '' }, true);
    }
    return;
  }
  if (ev.type === 'tool_result' && runs.has(id)) { runs.delete(id); work({ kind: 'output', id, output: ev.output, isError: ev.isError }, true); }
}

async function getSession() {
  const engine = engines.get(config.engine);
  if (!engine) throw new Error(`Moteur inconnu : ${config.engine}`);
  if (sess && sessEngine === engine.id) return sess;
  if (sess) sess.close();
  sessEngine = engine.id;
  sess = await engine.createSession({
    // Cerveau complet (par défaut) : le Claude Code de l'utilisateur lui-même, lancé depuis son dossier personnel
    // (même mémoire, mêmes compétences, mêmes connecteurs), en Sonnet (Opus sur demande). Mode léger : l'ancien moteur économe, dans workspace.
    cwd: fullBrain() ? os.homedir() : WORKSPACE,
    systemPrompt: SYSTEM_PROMPT + (fullBrain() ? FULL_NOTE : ''),
    full: fullBrain(),
    model: config.model && config.model !== 'auto' ? config.model : 'sonnet', // Sonnet par défaut (économie) ; « passe en Opus » pour un gros chantier
    thinking: config.maxThinking ?? (fullBrain() ? 4096 : 2048), maxContext: config.maxContext || 40000,
    session: config.sessions[sessKey(engine.id)],
    mcp: {
      command: process.execPath,
      args: [path.join(ROOT, 'src', 'mcp', 'lumen-mcp.js')],
      env: { ELECTRON_RUN_AS_NODE: '1', LUMEN_BRIDGE: `http://127.0.0.1:${PORT}`, LUMEN_TOKEN: TOKEN },
    },
    onEvent: (ev) => {
      if (ev.type === 'tool') {
        const d = describeTool(ev.name, ev.input); if (d) send('engine', { type: 'tool', ...d });
        // Il passe à autre chose (commande, fichiers, recherche…) : il ne pilote plus la souris, donc il sort du mode bureau.
        // Sinon l'utilisateur qui touche sa souris pendant une longue commande « reprenait la main » et cassait le travail.
        if (!DESK_TOOLS.test(ev.name)) desktop.leave();
      }
      if (ev.type === 'tool' || ev.type === 'tool_input' || ev.type === 'tool_result') { toWork(ev); return; }
      if (ev.type === 'tool_start') return;
      if (ev.type === 'text') claudeSaid += ev.text; // les réponses de Claude rejoignent le fil du standardiste
      if (ev.type === 'turn_done') {
        desktop.leave(); // fin du tour : l'orbe arrête d'agir et flotte dans un coin du bureau
        if (ev.session) { config.sessions[sessKey(engine.id)] = ev.session; saveConfig(); }
        send('work', { kind: 'done' });
        front.remember('model', claudeSaid); claudeSaid = '';
      }
      send('engine', ev);
    },
  });
  return sess;
}
const MODEL_LABEL = { haiku: 'Haiku · rapide', sonnet: 'Sonnet · équilibré', opus: 'Opus · le plus puissant' };
// Économie : un seul modèle par conversation (changer de modèle efface le cache et fait tout relire au prix fort).
// Sonnet par défaut ; Opus ou Haiku seulement quand l'utilisateur le demande (« passe en Opus », « reviens sur Sonnet »).
const ASK_MODEL = /\b(?:passe|bascule|utilise|prends|mets|reviens|repasse|change)\b[^.?!]{0,25}\b(opus|sonnet|haiku)\b/i;
// « passe en mode léger » / « repasse en cerveau complet »
const ASK_BRAIN = /\b(?:passe|bascule|mets|reviens|repasse|change)\b[^.?!]{0,25}\b(?:mode|cerveau)\s+(l[ée]ger|complet)\b/i;
async function say(text) {
  desktop.resume();
  const b = ASK_BRAIN.exec(String(text).replace(/^\[[\s\S]*?\]\s*/, ''));
  if (b) {
    const brain = /^l/i.test(b[1]) ? 'leger' : 'complet';
    if ((config.brain || 'complet') !== brain) {
      config.brain = brain; delete config.model; saveConfig(); closeSession();
      send('engine', { type: 'tool', icon: 'agent', label: brain === 'leger' ? 'Cerveau : léger (économie, Sonnet)' : 'Cerveau : complet (Claude Code, Sonnet)' });
    }
  } // nouveau message : Lumen peut de nouveau agir sur l'ordinateur
  try {
    const s = await getSession();
    const want = ASK_MODEL.exec(String(text).replace(/^\[[\s\S]*?\]\s*/, ''));
    if (want && s.setModel && s.setModel(want[1].toLowerCase())) {
      config.model = want[1].toLowerCase(); saveConfig();
      send('engine', { type: 'tool', icon: 'agent', label: 'Modèle : ' + MODEL_LABEL[config.model] });
    }
    // ce que Lumen a fait tout seul depuis le dernier message (réflexes), pour que le cerveau garde le fil
    const notes = localNotes.splice(0);
    s.send(notes.length ? `[Entre-temps, Lumen a exécuté seul (sans toi) : ${notes.join(' ; ')}]\n${text}` : text);
  }
  catch (e) { send('engine', { type: 'turn_done', error: e.message }); }
}
function stopEngine() { if (sess) sess.interrupt(); }
function closeSession() { if (sess) { sess.close(); sess = null; sessEngine = null; } }

// Réponses de l'interface aux appels MCP (validation des scènes)
const pendingUi = new Map();
ipcMain.on('ui-ack', (_e, { reqId, ok, error, message }) => { const p = pendingUi.get(reqId); if (p) { pendingUi.delete(reqId); p({ ok, error, message }); } });
function uiCall(action, payload) {
  return new Promise((resolve) => {
    const reqId = crypto.randomUUID();
    pendingUi.set(reqId, resolve);
    send('ui', { action, payload, reqId });
    setTimeout(() => { if (pendingUi.delete(reqId)) resolve({ ok: true }); }, 3000);
  });
}

// ---------------- agent dessinateur (en parallèle du moteur) ----------------
let drawSeq = 0;
function startDraw({ brief }) {
  const id = ++drawSeq;
  brief = String(brief || '').trim();
  send('draw', { id, phase: 'start', brief });
  (async () => {
    let code = null, error = null;
    for (let attempt = 0; attempt < (config.drawAttempts || 1); attempt++) {
      try { code = await drawer.draw(brief, { retry: error && code ? { code, error } : null, model: attempt === 0 ? (config.drawModel || 'sonnet') : (config.drawRetryModel || 'sonnet'), cwd: WORKSPACE }); }
      catch (e) { error = e.message; code = null; continue; }
      const v = await uiCall('drawn', { id, code }); // l'interface valide la scène puis l'affiche
      if (v.ok) return send('draw', { id, phase: 'done' });
      error = v.error;
    }
    send('draw', { id, phase: 'error', error });
  })();
  return id;
}

// ---------------- consommation (fenêtre de 5 h du plan) ----------------
usage.on((snap) => send('usage', snap));
// Sonde : un appel minuscule à Haiku pour lire le pourcentage actuel (coût négligeable).
let probing = null;
function probeUsage() {
  if (probing) return probing;
  probing = (async () => {
    const bin = await findExe([process.env.CLAUDE_BIN, path.join(os.homedir(), '.local', 'bin', 'claude.exe')], 'claude');
    if (!bin) return;
    await new Promise((resolve) => {
      const child = spawnJsonl(bin, ['-p', '--output-format', 'stream-json', '--verbose', '--model', 'haiku', '--setting-sources', '', '--disable-slash-commands',
        '--strict-mcp-config', '--tools', '', '--no-session-persistence', '--system-prompt', 'Réponds uniquement : ok'], {
        cwd: os.tmpdir(), stdin: 'ok', source: 'sonde', onJson: () => {}, onExit: () => { clearTimeout(t); resolve(); },
      });
      const t = setTimeout(() => { kill(child); resolve(); }, 30000);
    });
  })().finally(() => { probing = null; send('usage', usage.snapshot()); });
  return probing;
}
ipcMain.handle('usage', () => usage.snapshot());
ipcMain.handle('usage-refresh', async () => { await probeUsage(); return usage.snapshot(); });

// ---------------- IPC ----------------
ipcMain.handle('init', async () => {
  await serverReady;
  drawer.warm(config.drawModel || 'sonnet', WORKSPACE); // un dessinateur prêt d'avance
  return {
    config, files: listFiles(), previewBase: `http://127.0.0.1:${PORT}/preview/`, stageUrl: `http://127.0.0.1:${PORT}/stage/stage.html`,
    engines: await engines.list(), voices: tts.VOICES, sttModel: stt.model, workspace: WORKSPACE,
  };
});
// Réflexes sans cerveau : une commande simple (musique, pause, volume, ouvrir…) est exécutée ici, sans appeler Claude.
// Le cerveau en est informé au message suivant (une ligne), pour garder le fil.
const localNotes = [];
let claudeSaid = '';
const cut = (t, n) => { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n) + '…' : t; };
const note = (t) => { localNotes.push(t); while (localNotes.length > 8) localNotes.shift(); };
// Standardiste Gemini : actif si une clé est présente (.secrets.json), sauf « désactive Gemini »
const useFront = () => config.front !== 'off' && front.available();
const ASK_FRONT = /\b(d[ée]sactive|coupe|enl[èe]ve|arr[êe]te|active|r[ée]active|remets|rallume)\b[^.?!]{0,20}\bgemini\b/i;
async function reflexOrSay(text) {
  const clean = String(text).replace(/^\[[\s\S]*?\]\s*/, '');
  const sw = ASK_FRONT.exec(clean);
  if (sw) {
    config.front = /^(d|c|e|arr)/i.test(sw[1]) ? 'off' : 'gemini'; saveConfig();
    const off = config.front === 'off';
    return { local: true, reply: off ? 'Gemini désactivé, Claude répond à tout.' : 'Gemini réactivé.', label: off ? 'Standardiste : Claude seul' : 'Standardiste : Gemini' };
  }
  const r = reflex.match(text);
  if (r) {
    try {
      const out = await quick[r.kind](r.args);
      note(`« ${cut(clean, 120)} » → ${out.label || r.kind}`);
      front.remember('user', clean); front.remember('model', r.reply);
      return { local: true, reply: r.reply, label: out.label || r.kind };
    } catch { /* réflexe impossible (appli introuvable…) : le cerveau s'en charge */ }
  }
  // Standardiste : pas pendant un travail de Claude (le message rejoint alors ce travail), ni pour changer de cerveau ou de modèle
  if (useFront() && !(sess && sess.busy) && !ASK_BRAIN.test(clean) && !ASK_MODEL.test(clean)) {
    try {
      const f = await front.handle(text);
      if (!f.delegate) {
        const labels = [];
        for (const a of f.actions) {
          if (a.name === 'dessiner') { startDraw({ brief: a.args.brief }); labels.push('Dessin : ' + cut(a.args.brief, 40)); }
          else if (quick[a.name]) { const out = await quick[a.name](a.args); labels.push(out.label || a.name); }
        }
        const reply = f.reply || "C'est parti.";
        front.remember('model', reply);
        note(`« ${cut(clean, 120)} » → Gemini a ${labels.length ? 'fait : ' + labels.join(', ') + ', et ' : ''}répondu : « ${cut(reply, 160)} »`);
        return { local: true, reply, label: labels.join(' · ') || 'Réponse rapide (Gemini)' };
      }
    } catch (e) { console.log('[standardiste]', e.message); } // Gemini indisponible ou action impossible : Claude prend le relais
  } else front.remember('user', clean);
  say(text);
  return { local: false };
}
ipcMain.handle('say', (_e, text) => reflexOrSay(String(text)));
ipcMain.handle('stop', () => stopEngine());
ipcMain.handle('reset', () => { usage.resetConversation(); closeSession(); delete config.sessions[sessKey(config.engine)]; saveConfig(); });
ipcMain.handle('set-config', (_e, patch) => {
  if (patch.engine && patch.engine !== config.engine) closeSession();
  // cerveau (complet / léger) : chacun a sa propre session → on repart sur la bonne
  if (patch.brain && patch.brain !== (config.brain || 'complet')) closeSession();
  // modèle : changé à chaud si la session le permet (la conversation continue), sinon pris au prochain démarrage
  if (patch.model && patch.model !== config.model && sess && sess.setModel) sess.setModel(patch.model);
  config = { ...config, ...patch }; saveConfig(); return config;
});
ipcMain.handle('stt', async (_e, buf, interim) => {
  const audio = new Float32Array(buf);
  try { return { text: await stt.transcribe(audio, (s) => send('stt-status', s)) }; }
  catch (e) { return { error: e.message }; }
});
ipcMain.handle('tts', async (_e, text) => {
  try { const r = await tts.synth(text, config.voice, config.rate); return { audio: r.audio, words: r.words }; }
  catch (e) { return { error: e.message }; }
});
ipcMain.handle('open-external', (_e, url) => shell.openExternal(url));
ipcMain.handle('open-folder', () => shell.openPath(WORKSPACE));

// ---------------- fenêtre ----------------
function createWindow() {
  win = new BrowserWindow({
    width: 1560, height: 940, minWidth: 1000, minHeight: 640,
    backgroundColor: '#ffffff', title: 'Lumen', show: false, icon: path.join(ROOT, 'assets', 'lumen-eclipse.ico'),
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#ffffff', symbolColor: '#0b0b0c', height: 38 }, // boutons de fenêtre seulement (plus d'en-tête)
    webPreferences: { preload: path.join(ROOT, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }, // la voix continue fenêtre réduite
  });
  win.loadFile(path.join(ROOT, 'renderer', 'index.html'));
  // l'utilisateur reprend la main pendant que Lumen agit : moteur interrompu ET voix coupée tout de suite
  quick.warm(); // liste des applications installées, prête pour « ouvre … »
  desktop.init(win, { onStop: (why) => { stopEngine(); send('hush', { why }); send('engine', { type: 'tool', icon: 'agent', label: 'Vous avez repris la main' }); } });
  win.once('ready-to-show', () => win.show());

  // Mode test : LUMEN_AUTOSAY="…" envoie une demande, LUMEN_SNAP=<dossier> enregistre une capture toutes les 4 s.
  // Mode test : LUMEN_CONSOLE=1 affiche les messages de la scène (erreurs des dessins) dans la console.
  if (process.env.LUMEN_CONSOLE) win.webContents.on('console-message', (e) => console.log('[scène]', e.message || e));
  // Mode test : LUMEN_DESKTEST=<fichier.jpg> → l'orbe sort, regarde l'écran (sans cliquer), enregistre la capture.
  if (process.env.LUMEN_DESKTEST) setTimeout(async () => {
    try {
      const { screen } = require('electron'), d = screen.getPrimaryDisplay(), c = desktop.capSize(), s = desktop.toScreen(c.w / 2, c.h / 2);
      await require('./src/desktop/input').move(s.px, s.py);
      console.log('DESKTEST écran', JSON.stringify(d.bounds), 'échelle', d.scaleFactor, '→ curseur attendu au centre', Math.round(d.bounds.width / 2), Math.round(d.bounds.height / 2), 'réel', JSON.stringify(screen.getCursorScreenPoint()));
      const r = await desktop.act({ kind: 'look', label: 'Je regarde l’écran' }); fs.writeFileSync(process.env.LUMEN_DESKTEST, Buffer.from(r.image.data, 'base64')); console.log('DESKTEST', r.message); }
    catch (e) { console.log('DESKTEST ERR', e.message); }
    await desktop.leave(); console.log('DESKTEST fin');
  }, 4000);
  if (process.env.LUMEN_SNAP) {
    let n = 0;
    setInterval(async () => {
      const img = await win.webContents.capturePage();
      fs.writeFileSync(path.join(process.env.LUMEN_SNAP, `snap-${String(++n).padStart(3, '0')}.png`), img.toPNG());
    }, 4000);
  }
  // Autotest de la chaîne voix : TTS → décodage 16 kHz → Whisper (dans l'app). Résultat dans la console, puis quitte.
  if (process.env.LUMEN_SELFTEST) {
    win.webContents.once('did-finish-load', async () => {
      const phrase = process.env.LUMEN_SELFTEST;
      const res = await win.webContents.executeJavaScript(`(async () => {
        const r = await window.lumen.speak(${JSON.stringify(phrase)});
        if (r.error) return 'TTS ERREUR ' + r.error;
        const ctx = new OfflineAudioContext(1, 16000 * 30, 16000);
        const ab = await ctx.decodeAudioData(r.audio.buffer.slice(r.audio.byteOffset, r.audio.byteOffset + r.audio.byteLength));
        const t0 = performance.now();
        const s = await window.lumen.transcribe(ab.getChannelData(0));
        return JSON.stringify({ words: r.words.length, heard: s.text, error: s.error, ms: Math.round(performance.now() - t0) });
      })()`);
      console.log('SELFTEST', res);
      app.quit();
    });
  }
  // LUMEN_EVAL=<fichier.js> : exécute un test dans l'interface (expression async), affiche le résultat, puis quitte.
  if (process.env.LUMEN_EVAL) {
    win.webContents.once('did-finish-load', async () => {
      await new Promise((r) => setTimeout(r, 2500));
      try { console.log('EVAL', await win.webContents.executeJavaScript(fs.readFileSync(process.env.LUMEN_EVAL, 'utf8'))); }
      catch (e) { console.log('EVAL ERREUR', e.message); }
      if (process.env.LUMEN_DRAWTEST) {
        startDraw({ brief: process.env.LUMEN_DRAWTEST });
        await new Promise((r) => { const t = setInterval(async () => { const st = await win.webContents.executeJavaScript('window.__drawLog || []'); if (st.some((x) => x !== 'start')) { clearInterval(t); console.log('DRAW', JSON.stringify(st)); r(); } }, 500); setTimeout(r, 90000); });
      }
      app.quit();
    });
  }
  // LUMEN_SCENES=<fichier> : joue des scènes de test (séparées par une ligne ---), une toutes les 5 s.
  if (process.env.LUMEN_SCENES) {
    const scenes = fs.readFileSync(process.env.LUMEN_SCENES, 'utf8').split(/^---\s*$/m);
    win.webContents.once('did-finish-load', () => scenes.forEach((code, i) => setTimeout(() => win.webContents.executeJavaScript(`toStage({ type: 'scene', code: ${JSON.stringify(code)} })`), 2500 + i * 5000)));
  }
  const autosay = (text, delay) => win.webContents.once('did-finish-load', () => setTimeout(() => {
    win.webContents.executeJavaScript(`document.getElementById('typeInput').value = ${JSON.stringify(text)}; document.getElementById('typeForm').requestSubmit();`);
  }, delay));
  if (process.env.LUMEN_AUTOSAY) autosay(process.env.LUMEN_AUTOSAY, 1500);
  if (process.env.LUMEN_AUTOSAY2) autosay(process.env.LUMEN_AUTOSAY2, Number(process.env.LUMEN_AUTOSAY2_AT || 30000));
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(['media', 'microphone', 'clipboard-sanitized-write'].includes(perm)));
  session.defaultSession.setPermissionCheckHandler((_wc, perm) => ['media', 'microphone'].includes(perm));
  createWindow();
  globalShortcut.register('Control+Shift+Space', () => { send('mic-toggle'); });
  // préchauffe Whisper en arrière-plan
  stt.load((s) => send('stt-status', s)).catch((e) => send('stt-status', { phase: 'error', message: e.message }));
});
app.on('will-quit', () => { globalShortcut.unregisterAll(); closeSession(); drawer.shutdown(); desktop.shutdown(); });
app.on('window-all-closed', () => app.quit());

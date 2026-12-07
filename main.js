// Lumen — processus principal Electron.
const { app, BrowserWindow, ipcMain, globalShortcut, shell, session } = require('electron');
// Données de l'utilisateur (réglages, clé, créations, modèle Whisper…) : dans le dossier du projet en développement,
// dans %APPDATA%Lumen une fois installé (le dossier du programme est remplacé à chaque mise à jour).
if (!process.env.LUMEN_DATA) process.env.LUMEN_DATA = app.isPackaged ? app.getPath('userData') : __dirname;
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
const websearch = require('./src/websearch'); // recherche web gratuite (DuckDuckGo, Open-Meteo) résumée par Gemini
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
const DATA = process.env.LUMEN_DATA;
const WORKSPACE = path.join(DATA, 'workspace');
const os = require('os');
const FULL_NOTE = `

CERVEAU COMPLET : tu es le Claude Code de l'utilisateur, le même que dans ses sessions de terminal (sa mémoire, son CLAUDE.md, ses compétences, ses connecteurs, tous tes outils). Lumen n'est que ton interface vocale. Tu travailles depuis son dossier personnel (${os.homedir()}) et tu peux agir sur tous ses projets. Lis ta mémoire quand elle est utile et mets-la à jour comme d'habitude.
Ce qui reste valable : tout ton texte est dit à voix haute, donc les règles de parole ci-dessus s'appliquent (court, parlé, sans markdown). TOUJOURS EN FRANÇAIS. Les courtes nouvelles d'avancement que tu donnes d'habitude entre deux outils, tu ne les écris PAS ici : elles seraient lues à voix haute (le Fil montre déjà chaque action). Une phrase au début, le bilan à la fin, rien entre les deux. Les pages, jeux et visualisations faits POUR ÊTRE MONTRÉS vont dans ${WORKSPACE} (preview prend un chemin relatif à ce dossier) ; le travail sur un projet existant se fait dans le projet lui-même.
Les compétences qui demandent de longues procédures écrites (brainstorming, plans détaillés) ne s'imposent pas pour une demande parlée simple : agis directement, et ne lance une procédure longue que pour un vrai chantier.`;
const CONFIG_FILE = path.join(DATA, 'config.json');
const TOKEN = crypto.randomBytes(16).toString('hex');
fs.mkdirSync(WORKSPACE, { recursive: true });

// ---------------- configuration ----------------
let config = { engine: 'claude', voice: tts.VOICES[0].id, rate: '+6%', sessions: {} };
try { config = { ...config, ...JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')) }; } catch {}
const saveConfig = () => fs.writeFile(CONFIG_FILE, JSON.stringify(config, null, 2), () => {});

let win = null;
let remote = null; // accès téléphone (src/remote.js)
const send = (ch, data) => { if (ch === 'engine' && remote) remote.broadcast(data); if (win && !win.isDestroyed()) win.webContents.send(ch, data); };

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
    session: freshEnough() ? config.sessions[sessKey(engine.id)] : undefined,
    mcp: {
      command: process.execPath,
      args: [path.join(ROOT, 'src', 'mcp', 'lumen-mcp.js')],
      env: { ELECTRON_RUN_AS_NODE: '1', LUMEN_DATA: DATA, LUMEN_BRIDGE: `http://127.0.0.1:${PORT}`, LUMEN_TOKEN: TOKEN },
    },
    onEvent: (ev) => {
      if (ev.type === 'tool') {
        guard.tools++; if (guard.tools > guardCfg().maxTools) budgetStop(`${guard.tools} actions pour une seule demande`);
        const d = describeTool(ev.name, ev.input); if (d) send('engine', { type: 'tool', ...d });
        // Il passe à autre chose (commande, fichiers, recherche…) : il ne pilote plus la souris, donc il sort du mode bureau.
        // Sinon l'utilisateur qui touche sa souris pendant une longue commande « reprenait la main » et cassait le travail.
        if (!DESK_TOOLS.test(ev.name)) desktop.leave();
      }
      if (ev.type === 'tool' || ev.type === 'tool_input' || ev.type === 'tool_result') { toWork(ev); return; }
      if (ev.type === 'tool_start') return;
      if (ev.type === 'text') { claudeSaid += ev.text; if (lat.claudeWait) { lat.claudeWait = false; latLog('claude(1er mot)', Date.now() - lat.tc); } } // les réponses de Claude rejoignent le fil du standardiste
      if (ev.type === 'turn_done') {
        agentGate(false); // l'accord ne vaut que pour la demande
        desktop.leave(); // fin du tour : l'orbe arrête d'agir et flotte dans un coin du bureau
        if (ev.session) { config.sessions[sessKey(engine.id)] = ev.session; config.sessionAt = Date.now(); saveConfig(); }
        send('work', { kind: 'done' });
        front.remember('model', claudeSaid); claudeSaid = '';
        costLine(); // d'où vient le coût de ce message (relecture, nouveau contenu, réécriture et sa cause, réponse)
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
// Sous-agents : interdits sauf accord explicite pour la demande en cours (« passe en Opus », « lance le sous-agent », « en parallèle »…)
const AGENT_FLAG = () => path.join(DATA, 'agent-allow.flag');
const ASK_AGENT = /(sous[- ]?agents?|agents? en parall[eè]le|lance (le|un|des) agents?|autorise (le|un|les) (sous[- ]?)?agents?)/i;
function agentGate(on) { try { if (on) fs.writeFileSync(AGENT_FLAG(), '1'); else fs.rmSync(AGENT_FLAG(), { force: true }); } catch {} }
agentGate(false);
async function say(text) {
  lat.claudeWait = true; lat.tc = Date.now();
  desktop.resume();
  guard.tools = 0; guard.tripped = false; guard.startPct = usage.snapshot().five?.pct ?? null; usage.turnStart();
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
    // Changer de modèle en cours de conversation fait réécrire TOUT le cache (≈ 12× le prix d'une relecture).
    // Donc on ne change jamais le modèle de la conversation à la voix : « passe en Opus » = ce travail est confié à un sous-agent Opus,
    // qui part d'un contexte neuf et court ; la conversation principale garde son modèle et son cache.
    let opusNote = '';
    if (want) {
      const m = want[1].toLowerCase();
      if (m === 'opus') { opusNote = "[Pour cette demande, l'utilisateur veut Opus : délègue le travail à un sous-agent (outil Agent, model: \"opus\") avec une consigne complète et autonome, puis résume son résultat en une phrase.]\n"; send('engine', { type: 'tool', icon: 'agent', label: 'Modèle : Opus (sous-agent, pour cette demande)' }); }
      else if (s.setModel && s.setModel(m)) { config.model = m; saveConfig(); send('engine', { type: 'tool', icon: 'agent', label: 'Modèle : ' + MODEL_LABEL[m] }); }
    }
    // ce que Lumen a fait tout seul depuis le dernier message (réflexes), pour que le cerveau garde le fil
    const notes = localNotes.splice(0);
    agentGate(!!opusNote || (ASK_AGENT.test(text) && !/\b(pas|jamais|sans|aucun)\b[^.?!]{0,20}(sous[- ]?)?agent/i.test(text)));
    s.send(opusNote + (notes.length ? `[Entre-temps, Lumen a exécuté seul (sans toi) : ${notes.join(' ; ')}]\n${text}` : text));
  }
  catch (e) { send('engine', { type: 'turn_done', error: e.message }); }
}
// ---------------- détail du coût de chaque message ----------------
const SHORT = (k) => k.replace('Relecture du cache', 'relecture').replace('Nouveau contenu (messages, résultats d’outils)', 'nouveau contenu').replace('Réponse et réflexion', 'réponse')
  .replace(/^Réécriture : (.*)$/, 'RÉÉCRITURE ($1)').replace('Sous-agents et appels internes de Claude Code', 'sous-agents').replace(/^Sous-agent · /, 'sous-agent ').toLowerCase().replace('réécriture (', 'RÉÉCRITURE (');
const kfmt = (n) => (n >= 1000 ? Math.round(n / 1000) + 'k' : String(n));
function costLine() {
  const snap = usage.snapshot(), rows = snap.detail?.last || [];
  if (!rows.length) return;
  const total = snap.last?.estimated;
  const parts = rows.slice(0, 5).map((r) => `${SHORT(r.key)} ${Math.round(r.share)} %${r.tokens ? ' (' + kfmt(r.tokens) + ')' : ''}`);
  send('engine', { type: 'tool', icon: 'agent', label: (total != null ? `Coût ≈ ${total.toFixed(2).replace('.', ',')} %` : 'Coût')
    + (snap.last?.usd != null ? ` (${snap.last.usd.toFixed(2).replace('.', ',')} $ équiv. API)` : '') + ' : ' + parts.join(' · ') });
}

// ---------------- garde-fou de crédit ----------------
// Réglables dans config.json (budget) : turnPct = % max de la fenêtre de 5 h pour UNE demande ; maxTools = actions max par demande ;
// convPct = % max pour toute la conversation Lumen ; windowPct = au-delà de ce remplissage de la fenêtre, Claude n'est plus appelé.
const guard = { tools: 0, startPct: null, tripped: false, unlock: false };
const guardCfg = () => ({ turnPct: 4, maxTools: 30, convPct: 20, windowPct: 85, ...(config.budget || {}) });
// Garde-fou DÉSACTIVÉ par défaut (demande de l'utilisateur, 7 déc.) : Lumen n'arrête ni ne bloque plus jamais Claude.
// Les lignes de coût restent affichées. Pour le réactiver : "budget": { "enabled": true } dans config.json.
const guardOn = () => config.budget?.enabled === true;
const freshEnough = () => Date.now() - (config.sessionAt || 0) < 55 * 60 * 1000; // cache Claude = 1 h : au-delà, reprendre coûterait une réécriture complète → session neuve
function budgetStop(why) {
  if (!guardOn() || guard.tripped || !sess || !sess.busy) return;
  guard.tripped = true; sess.interrupt();
  send('engine', { type: 'tool', icon: 'agent', label: 'Garde-fou crédit : ' + why });
  send('engine', { type: 'text', text: `J'ai arrêté pour protéger tes crédits : ${why}. Dis « continue » si tu veux que je poursuive. ` });
}
// → raison du blocage, ou null
function budgetBlocked() {
  if (!guardOn() || guard.unlock) return null;
  const snap = usage.snapshot(), c = guardCfg();
  if (snap.five?.pct >= c.windowPct) return `ta fenêtre de 5 heures est déjà à ${Math.round(snap.five.pct)} %`;
  const conv = snap.conv?.estimated ?? snap.conv?.measured;
  if (conv != null && conv >= c.convPct) return `cette conversation a déjà pris ${Math.round(conv)} % de ta fenêtre`;
  return null;
}
const ASK_UNLOCK = /\b(d[ée]bloque|ignore le (budget|garde-fou))\b/i;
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
// Ce que le standardiste répond à « quel modèle tourne ? »
front.setState(() => {
  const m = config.model && config.model !== 'auto' ? config.model : 'sonnet';
  const name = { haiku: 'Claude Haiku', sonnet: 'Claude Sonnet', opus: 'Claude Opus' }[m] || m;
  return `toi (standardiste) = Gemini Flash-Lite ; le cerveau qui travaille = ${name} (cerveau ${config.brain === 'leger' ? 'léger' : 'complet'}) ; `
    + `dessins = ${config.drawModel || 'Gemini'} pour un dessin rapide, ${config.drawDetailModel || 'Claude Sonnet'} pour un dessin détaillé ; Opus sur demande (« fais-le avec Opus »).`;
});

// Dessin : Gemini (gratuit) par défaut ; « détaillé » → Claude (drawDetailModel, Sonnet par défaut) ; modèle nommé → celui-là.
// Chaque dessin Claude est un processus séparé : il ne touche pas au cache de la conversation.
function startDraw({ brief, model, detail }) {
  detail = detail === true || detail === 'detaille';
  const id = ++drawSeq;
  brief = String(brief || '').trim();
  const MODELS = ['gemini', 'haiku', 'sonnet', 'opus'];
  if (!MODELS.includes(model)) model = null;
  if (model === 'gemini' && !front.available()) model = null;
  send('draw', { id, phase: 'start', brief });
  (async () => {
    let code = null, error = null;
    // 1er essai : Gemini (gratuit) s'il est disponible ; en cas d'erreur, Claude Sonnet corrige avec le message d'erreur
    const first = model || (detail ? (config.drawDetailModel || 'sonnet') : null) || config.drawModel || (front.available() && config.front !== 'off' ? 'gemini' : 'sonnet');
    const retryModel = first === 'opus' ? 'opus' : (config.drawRetryModel || 'sonnet');
    send('engine', { type: 'tool', icon: 'agent', label: 'Dessin par ' + ({"gemini":"Gemini","haiku":"Claude Haiku","sonnet":"Claude Sonnet","opus":"Claude Opus"}[first] || first) + (detail ? ' (détaillé)' : '') });
    for (let attempt = 0; attempt < (config.drawAttempts || 2); attempt++) {
      try { code = await drawer.draw(brief, { retry: error && code ? { code, error } : null, model: attempt === 0 ? first : retryModel, cwd: WORKSPACE, detail, timeout: first === 'opus' || detail ? 300000 : 150000 }); }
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
usage.on((snap) => {
  send('usage', snap);
  const pct = snap.five?.pct;
  const tp = usage.turnPct(); // Lumen seul (pas ton usage de Claude ailleurs au même moment)
  if (sess && sess.busy && tp != null && tp >= guardCfg().turnPct) budgetStop(`${Math.round(tp)} % de ta fenêtre de 5 h pour une seule demande`);
});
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
  lat.t0 = Date.now(); lat.ttsWait = true; lat.last = Date.now();
  // NFC : Whisper écrit parfois « é » en deux caractères (e + accent), invisibles à l'œil mais ratés par les expressions
  text = String(text).normalize('NFC');
  const clean = text.replace(/^\[[\s\S]*?\]\s*/, '');
  const plain = clean.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  // « débloque » (ou « de bloc », « débloquer »…) : Claude de nouveau autorisé malgré le plafond (jusqu'à la prochaine nouvelle conversation)
  if (guardOn() && (ASK_UNLOCK.test(clean) || /\bde ?bloc|\bde ?bloqu/.test(plain)) && clean.split(/\s+/).length <= 4) { guard.unlock = true; return { local: true, reply: 'Débloqué. Claude répond de nouveau.', label: 'Garde-fou crédit levé' }; }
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
      front.remember('user', clean); front.remember('model', r.reply); usage.countFree('reflexe');
      return { local: true, reply: r.reply, label: out.label || r.kind };
    } catch { /* réflexe impossible (appli introuvable…) : le cerveau s'en charge */ }
  }
  // Standardiste : pas pendant un travail de Claude (le message rejoint alors ce travail), ni pour changer de cerveau ou de modèle
  if (useFront() && !(sess && sess.busy) && !ASK_BRAIN.test(clean) && !ASK_MODEL.test(clean)) {
    try {
      const tf = Date.now();
      const f = await front.handle(text);
      latLog('gemini' + (f.delegate ? '(→Claude)' : ''), Date.now() - tf);
      if (!f.delegate) {
        const labels = []; let found = '';
        for (const a of f.actions) {
          if (a.name === 'dessiner') { startDraw({ brief: a.args.brief, model: a.args.modele, detail: a.args.detail }); labels.push('Dessin : ' + cut(a.args.brief, 40)); }
          else if (a.name === 'rechercher_web') { // recherche gratuite (DuckDuckGo / Open-Meteo + Gemini) ; en cas d'échec, Claude prend le relais
            send('engine', { type: 'tool', icon: 'agent', label: 'Je cherche sur le web (gratuit) : ' + cut(a.args.question, 50) });
            const w = await websearch.answer(String(a.args.question || clean)); found = w.reply; labels.push(w.label); usage.countFree('recherche');
          }
          else if (quick[a.name]) { const out = await quick[a.name](a.args); labels.push(out.label || a.name); }
        }
        const reply = found || f.reply || "C'est parti.";
        front.remember('model', reply);
        note(`« ${cut(clean, 120)} » → Gemini a ${labels.length ? 'fait : ' + labels.join(', ') + ', et ' : ''}répondu : « ${cut(reply, 160)} »`);
        if (!found) usage.countFree('gemini');
        return { local: true, reply, label: labels.join(' · ') || 'Réponse rapide (Gemini, gratuit)' };
      }
    } catch (e) { console.log('[standardiste]', e.message); } // Gemini indisponible ou action impossible : Claude prend le relais
  } else front.remember('user', clean);
  // pendant un travail de Claude, un simple bruit de voix (« hum », « euh », « attends ») ne lui est pas envoyé : chaque message relance un appel complet
  if (sess && sess.busy && /^(h+u+m+|e+u+h+|a+h+|o+h+|b+o+n+|attends?( un peu)?|mmh*|hein|voil[aà])[ .,!?…]*$/i.test(clean.trim())) return { local: true, reply: '', label: '' };
  const blocked = budgetBlocked();
  if (blocked) return { local: true, reply: `Je n'appelle pas Claude : ${blocked}. Je réponds seulement aux questions simples. Dis « débloque » pour passer outre, ou ouvre une nouvelle conversation.`, label: 'Garde-fou crédit' };
  say(text);
  return { local: false };
}
ipcMain.handle('say', (_e, text) => reflexOrSay(String(text)));
ipcMain.handle('stop', () => stopEngine());
ipcMain.handle('remote-info', () => remoteInfo());
async function startRemote() {
  if (config.remote === false) return;
  if (!/^\d{6}$/.test(config.remotePin || '')) { config.remotePin = String(crypto.randomInt(0, 1e6)).padStart(6, '0'); saveConfig(); }
  remote = require('./src/remote').create({
    port: config.remotePort || 7878,
    getPin: () => config.remotePin,
    stop: () => stopEngine(),
    say: async (text) => {
      send('engine', { type: 'tool', icon: 'agent', label: '📱 Téléphone : ' + cut(text, 60) });
      try {
        const r = await reflexOrSay(text);
        if (r && r.local && r.reply) { remote.broadcast({ type: 'text', text: r.reply }); remote.broadcast({ type: 'turn_done' }); }
      } catch (e) { remote.broadcast({ type: 'text', text: 'Erreur : ' + e.message }); remote.broadcast({ type: 'turn_done' }); }
    },
  });
  if (!(await remote.start())) { remote = null; return; }
  console.log('[remote] téléphone : ' + remoteInfo().urls.join(' ') + ' · code ' + config.remotePin);
}
const remoteInfo = () => remote ? { urls: remote.addresses().map((a) => `http://${a}:${remote.port}`), pin: config.remotePin } : null;
ipcMain.handle('reset', () => { guard.unlock = false; usage.resetConversation(); closeSession(); delete config.sessions[sessKey(config.engine)]; saveConfig(); });
ipcMain.handle('set-config', (_e, patch) => {
  if (patch.engine && patch.engine !== config.engine) closeSession();
  // cerveau (complet / léger) : chacun a sa propre session → on repart sur la bonne
  if (patch.brain && patch.brain !== (config.brain || 'complet')) closeSession();
  // modèle : changé à chaud si la session le permet (la conversation continue), sinon pris au prochain démarrage
  if (patch.model && patch.model !== config.model && sess && sess.setModel) sess.setModel(patch.model);
  config = { ...config, ...patch }; saveConfig(); return config;
});
// Journal des délais (données/latence.log) : combien de temps prend chaque étape, et depuis combien de temps Lumen était inactif.
// Sert à trouver ce qui ralentit « après une longue pause » (Whisper, Gemini, Claude ou la voix).
const lat = { last: Date.now(), idle: 0, t0: 0, claudeWait: false, ttsWait: false };
function latLog(stage, ms) {
  try { fs.appendFileSync(path.join(DATA, 'latence.log'), `${new Date().toISOString()} pause=${lat.idle.toFixed(1)}min ${stage}=${Math.round(ms)}ms\n`); } catch {}
}
ipcMain.handle('stt', async (_e, buf, interim) => {
  const audio = new Float32Array(buf);
  if (!interim) {
    tts.warm(config.voice); // il vient de parler : la voix de la réponse se prépare déjà
    lat.idle = (Date.now() - lat.last) / 60000; lat.last = Date.now();
  }
  const t = Date.now();
  try { const text = await stt.transcribe(audio, (s) => send('stt-status', s)); if (!interim) latLog('whisper(' + (audio.length / 16000).toFixed(1) + 's de voix)', Date.now() - t); return { text }; }
  catch (e) { return { error: e.message }; }
});
ipcMain.handle('tts', async (_e, text) => {
  const t = Date.now(), first = lat.ttsWait; lat.ttsWait = false;
  for (let i = 0; i < 2; i++) { // second essai tout de suite (connexion au service vocal qui ne répond pas)
    try { const r = await tts.synth(text, config.voice, config.rate); if (first) { latLog('voix(1re phrase)', Date.now() - t); latLog('total(jusqu\'à la voix)', Date.now() - lat.t0); } return { audio: r.audio, words: r.words }; }
    catch (e) { if (i === 1) return { error: e.message }; }
  }
});
ipcMain.handle('open-external', (_e, url) => shell.openExternal(url));
// Clé Gemini (facultative), saisie dans le menu : enregistrée dans les données de l'utilisateur, jamais dans le programme
ipcMain.handle('gemini-key', (_e, key) => {
  const file = path.join(DATA, '.secrets.json');
  let sec = {}; try { sec = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  if (typeof key === 'string') { if (key.trim()) sec.geminiApiKey = key.trim(); else delete sec.geminiApiKey; fs.writeFileSync(file, JSON.stringify(sec, null, 2)); }
  return { set: !!(sec.geminiApiKey || process.env.GEMINI_API_KEY) };
});

// ---------------- mises à jour (version installée seulement) ----------------
// electron-updater lit les « Releases » GitHub du dépôt (latest.yml) : téléchargement en arrière-plan,
// installation à la fermeture, ou tout de suite avec le bouton « Mise à jour prête · redémarrer ».
let updater = null, updateReady = null;
function initUpdates() {
  if (!app.isPackaged) return;
  try { updater = require('electron-updater').autoUpdater; } catch { return; }
  updater.autoDownload = true; updater.autoInstallOnAppQuit = true;
  updater.on('update-downloaded', (i) => { updateReady = i.version; send('update', { phase: 'ready', version: i.version }); });
  updater.on('error', (e) => console.log('[mise à jour]', e.message));
  const check = () => updater.checkForUpdates().catch(() => {});
  setTimeout(check, 8000); setInterval(check, 6 * 3600 * 1000);
}
ipcMain.handle('install-update', () => { if (updater && updateReady) updater.quitAndInstall(false, true); });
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
  // Démarrage : l'orbe de Lumen flotte sur le bureau pendant le chargement (au moins 1,8 s), puis s'efface et la fenêtre s'ouvre.
  const splash = new BrowserWindow({ width: 360, height: 360, center: true, frame: false, transparent: true, resizable: false, movable: false,
    alwaysOnTop: true, skipTaskbar: true, focusable: false, hasShadow: false, show: false, backgroundColor: '#00000000' });
  splash.setIgnoreMouseEvents(true);
  splash.loadFile(path.join(ROOT, 'renderer', 'splash.html'));
  splash.once('ready-to-show', () => splash.showInactive());
  const t0 = Date.now();
  let shown = false;
  const reveal = () => {
    if (shown) return; shown = true;
    setTimeout(() => {
      if (!splash.isDestroyed()) splash.webContents.executeJavaScript("document.body.classList.add('out')").catch(() => {});
      setTimeout(() => { if (!win.isDestroyed()) win.show(); }, 220);
      setTimeout(() => { if (!splash.isDestroyed()) splash.destroy(); }, 600);
    }, Math.max(0, 1800 - (Date.now() - t0)));
  };
  win.once('ready-to-show', reveal);
  setTimeout(reveal, 12000); // filet de sécurité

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

// Un seul Lumen à la fois : un deuxième lancement ne s'ouvre pas, il ramène la fenêtre déjà ouverte au premier plan.
// (Deux Lumen = deux micros, deux voix, deux sessions Claude qui consomment en double.) Les modes de test font exception.
const TEST_MODE = ['LUMEN_EVAL', 'LUMEN_SNAP', 'LUMEN_DESKTEST', 'LUMEN_DRAWTEST', 'LUMEN_AUTOSAY'].some((k) => process.env[k]);
if (!TEST_MODE && !app.requestSingleInstanceLock()) { app.quit(); }
else app.on('second-instance', () => {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  if (!win.isVisible()) win.show();
  win.focus();
});

app.whenReady().then(() => {
  if (!TEST_MODE && !app.hasSingleInstanceLock()) return; // deuxième lancement : il se ferme
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(['media', 'microphone', 'clipboard-sanitized-write'].includes(perm)));
  session.defaultSession.setPermissionCheckHandler((_wc, perm) => ['media', 'microphone'].includes(perm));
  createWindow();
  initUpdates();
  startRemote();
  globalShortcut.register('Control+Shift+Space', () => { send('mic-toggle'); });
  // préchauffe Whisper en arrière-plan
  stt.load((s) => send('stt-status', s)).catch((e) => send('stt-status', { phase: 'error', message: e.message }));
});
app.on('will-quit', () => { globalShortcut.unregisterAll(); closeSession(); drawer.shutdown(); desktop.shutdown(); });
app.on('window-all-closed', () => app.quit());

// Carte des projets : un petit graphe de connaissances local (fichiers, symboles, liens, notes).
// Aucune dépendance, aucun appel à un modèle : indexer ne coûte pas de crédits.
// Seuls les fichiers modifiés depuis la dernière fois sont relus.
const fs = require('fs');
const os = require('os');
const path = require('path');

const STORE = process.env.LUMEN_GRAPH_DIR || path.join((process.env.LUMEN_DATA || path.join(__dirname, '..')), 'graphes');
const SKIP = /^(\..*|node_modules|dist|build|out|target|venv|__pycache__|models|vendor|coverage|errors|test-tmp|graphes|backup.*|.*\.bak.*)$/i;
const CODE = /\.(js|mjs|cjs|jsx|ts|tsx|py|java|cls|trigger|cs|go|rs|rb|php|c|h|cpp|html|css|md|xml)$/i;
const MAX_FILES = 1500, MAX_SIZE = 300000;

const SYMBOLS = [
  /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\*?\s+([\w$]+)/,
  /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([\w$]+)/,
  /^(?:export\s+)?(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[\w$]+)\s*=>/,
  /^(?:export\s+)?(?:interface|type|enum)\s+([\w$]+)/,
  /^\s*(?:async\s+)?def\s+(\w+)/,
  /^\s*(?:pub\s+)?(?:fn|func|struct|trait)\s+(?:\([^)]*\)\s*)?(\w+)/,
  /^\s*(?:(?:public|private|protected|global)\s+)(?:(?:static|virtual|override|abstract|final|with sharing|without sharing)\s+)*(?:class|interface|enum)\s+(\w+)/i,
  /^\s*(?:(?:public|private|protected|global)\s+)(?:(?:static|virtual|override|abstract|final|async)\s+)*[\w<>\[\], ]+\s+(\w+)\s*\(/i,
  /server\.registerTool\(\s*'([\w-]+)'/,
  /ipcMain\.(?:on|handle)\(\s*'([\w:-]+)'/,
];
const IMPORTS = /(?:require\(\s*|from\s+|import\s+|src=|href=)["'](\.{0,2}\/?[\w./-]+)["']/g;

function parse(text, file) {
  const lines = text.split('\n');
  const symbols = [], imports = new Set();
  lines.forEach((line, i) => {
    if (line.length > 400) return;
    if (/\.md$/i.test(file)) { const h = /^#{1,3}\s+(.+)/.exec(line); if (h) symbols.push([h[1].trim().slice(0, 60), i + 1]); return; }
    for (const re of SYMBOLS) { const m = re.exec(line); if (m) { symbols.push([m[1], i + 1]); break; } }
    for (const m of line.matchAll(IMPORTS)) imports.add(m[1]);
  });
  const first = lines.slice(0, 3).find((l) => /^\s*(\/\/|#(?!!)|\/\*|<!--)/.test(l));
  const about = first && !/\.md$/i.test(file) ? first.replace(/^\s*(\/\/|#|\/\*+|<!--)\s*|\s*(\*\/|-->)\s*$/g, '').slice(0, 110) : '';
  return { lines: lines.length, about, symbols, imports: [...imports] };
}

function walk(root, dir = '', out = []) {
  let entries = [];
  try { entries = fs.readdirSync(path.join(root, dir), { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (out.length >= MAX_FILES) break;
    if (SKIP.test(e.name)) continue;
    const rel = dir ? `${dir}/${e.name}` : e.name;
    if (e.isDirectory()) walk(root, rel, out);
    else if (e.isFile() && CODE.test(e.name)) out.push(rel);
  }
  return out;
}

const storeFile = (root) => path.join(STORE, root.replace(/[^\w-]+/g, '_').slice(-80) + '.json');

function load(root) {
  try { return JSON.parse(fs.readFileSync(storeFile(root), 'utf8')); } catch { return { root, files: {}, notes: [] }; }
}
function save(g) {
  fs.mkdirSync(STORE, { recursive: true });
  fs.writeFileSync(storeFile(g.root), JSON.stringify(g));
}

function resolveProject(project) {
  const p = String(project || '.').trim();
  const candidates = [path.resolve(p), path.join(os.homedir(), p)];
  const root = candidates.find((c) => { try { return fs.statSync(c).isDirectory(); } catch { return false; } });
  if (!root) throw new Error(`Projet introuvable : ${p}`);
  const wide = [os.homedir(), path.parse(root).root].map((d) => path.resolve(d).toLowerCase());
  if (wide.includes(root.toLowerCase())) throw new Error('Dossier trop large : désigne un projet précis.');
  return root;
}

function update(root) {
  const g = load(root), files = {};
  let read = 0;
  for (const rel of walk(root)) {
    let st;
    try { st = fs.statSync(path.join(root, rel)); } catch { continue; }
    if (st.size > MAX_SIZE) continue;
    const old = g.files[rel];
    if (old && old.mtime === st.mtimeMs) { files[rel] = old; continue; }
    files[rel] = { mtime: st.mtimeMs, ...parse(fs.readFileSync(path.join(root, rel), 'utf8'), rel) };
    read++;
  }
  g.files = files;
  save(g);
  return { g, read };
}

// liens entre fichiers : un import relatif qui désigne un autre fichier du projet
function links(g) {
  const out = {}, used = {};
  for (const [rel, f] of Object.entries(g.files)) {
    for (const imp of f.imports) {
      const base = path.posix.join(path.posix.dirname(rel), imp);
      const hit = [base, `${base}.js`, `${base}.ts`, `${base}/index.js`, `${base}/index.ts`].find((c) => g.files[c]);
      if (!hit || hit === rel) continue;
      (out[rel] ||= new Set()).add(hit);
      (used[hit] ||= new Set()).add(rel);
    }
  }
  return { out, used };
}

const clip = (s, max = 7000) => (s.length > max ? s.slice(0, max) + '\n… (tronqué : précise une recherche)' : s);

// Vue compacte du projet, ou recherche ciblée (fichiers et symboles avec leur numéro de ligne).
function map(project, query) {
  const root = resolveProject(project);
  const { g, read } = update(root);
  const { out, used } = links(g);
  const names = Object.keys(g.files).sort();
  const head = [`Projet ${root} : ${names.length} fichiers (${read} réindexés).`];
  if (g.notes.length) head.push('Notes :', ...g.notes.map((n) => `- ${n.date} ${n.text}`));
  const body = [];
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length) {
    const match = (s) => words.some((w) => s.toLowerCase().includes(w));
    for (const rel of names) {
      const f = g.files[rel];
      const syms = f.symbols.filter(([n]) => match(n));
      if (!syms.length && !match(rel) && !match(f.about)) continue;
      body.push(`${rel} (${f.lines} l.)${f.about ? ' — ' + f.about : ''}`);
      const shown = syms.length ? syms : f.symbols;
      if (shown.length) body.push('  ' + shown.slice(0, 40).map(([n, l]) => `${n}:${l}`).join(', '));
      if (out[rel]) body.push('  utilise : ' + [...out[rel]].join(', '));
      if (used[rel]) body.push('  utilisé par : ' + [...used[rel]].join(', '));
    }
    if (!body.length) body.push('Rien dans la carte pour cette recherche : utilise Grep.');
  } else {
    for (const rel of names) {
      const f = g.files[rel];
      const syms = f.symbols.slice(0, 8).map(([n]) => n).join(', ');
      body.push(`${rel} (${f.lines})${f.about ? ' — ' + f.about : ''}${syms ? ` [${syms}${f.symbols.length > 8 ? ', …' : ''}]` : ''}${out[rel] ? ' → ' + [...out[rel]].join(', ') : ''}`);
    }
  }
  return clip([...head, ...body].join('\n'));
}

// Mémoire durable d'un projet : une décision, un piège, un état d'avancement.
function note(project, text) {
  const root = resolveProject(project);
  const g = load(root);
  g.notes = [...g.notes.filter((n) => n.text !== text), { date: new Date().toISOString().slice(0, 10), text: String(text).slice(0, 300) }].slice(-30);
  save(g);
  return `Note enregistrée (${g.notes.length} pour ce projet).`;
}

module.exports = { map, note };

if (require.main === module) console.log(map(process.argv[2], process.argv.slice(3).join(' ')));

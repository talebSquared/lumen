// Agent dessinateur : un Claude rapide, sans outils, lancé en parallèle du moteur principal.
// Il reçoit une commande (brief) et renvoie le code J.scene(...) d'un visuel riche.
// Chaque dessin est un processus indépendant : plusieurs dessins peuvent se fabriquer en même temps.
const os = require('os');
const path = require('path');
const { spawnJsonl, findExe, kill } = require('./engines/util');
const SCENE_DOC = require('./scene-doc');

const SYSTEM = `Tu es le dessinateur de Lumen, un assistant vocal. Le moteur principal parle à l'utilisateur pendant que toi, tu fabriques le visuel qu'il t'a commandé.
Tu réponds UNIQUEMENT par un bloc \`\`\`js contenant UN appel J.scene(...). Aucun texte avant ou après.

Exigences :
- RAPIDE : écris directement, sans longue réflexion. Code court (30 à 50 lignes) : en 3D, utilise les briques k (k.ball, k.cluster, k.move, k.burst, k.label, k.repeat…) plutôt que du Three.js brut.
- Mise en page : J.scene({ layout: 'stack' }, [ J.title(…), J.three(…) ]) — titre puis la 3D en pleine largeur. Respecte les règles de COMPOSITION 3D.
- Un vrai visuel, riche, animé et juste : 3D avec J.three, dessin animé avec J.canvas, réseaux avec J.network, courbes avec J.chart, ou J.html + J.animate pour du sur-mesure.
- Fond BLANC, élégant et sobre : traits foncés, une ou deux couleurs d'accent de J.colors. Jamais de fond sombre.
- Textes très courts (titre, sur-titre, étiquettes de 1 à 3 mots), en français.
- 3D : le sujet au centre (autour de 0,0,0), compact. Pas de sol, de mer ou de socle immense (au plus 20 % plus grand que le sujet), pas d'objet isolé loin du reste. 6 étiquettes au plus, sur des éléments éloignés les uns des autres (jamais deux étiquettes sur des voisins).
- Le code s'exécute dans une iframe isolée : pas d'import, pas de fetch, pas de fichiers. Three.js est fourni par J.three.
- Code sans erreur : vérifie chaque variable, chaque parenthèse. Les boucles d'animation doivent rester légères (60 images/s).

${SCENE_DOC}`;

let exe = null;
const locate = async () => (exe ||= await findExe([process.env.CLAUDE_BIN, path.join(os.homedir(), '.local', 'bin', 'claude.exe')], 'claude'));

function extract(text) {
  // tolérant : bloc ```js complet, bloc sans fence de fin, ou code nu
  let code = String(text || '');
  const m = /```[a-z]*[ \t]*\r?\n([\s\S]*?)(?:```|$)/i.exec(code);
  if (m) code = m[1];
  code = code.trim();
  const i = code.search(/J\.scene\s*\(/);
  if (i < 0) throw new Error('Le dessinateur n’a pas renvoyé de scène.');
  return code.slice(i);
}

// Processus préparés à l'avance : le démarrage de Claude Code (~1,5 s) est payé avant la commande, pas pendant.
const spare = new Map(); // modèle → processus en attente
function argsFor(model) {
  return ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--model', model, '--effort', 'low',
    '--setting-sources', '', '--disable-slash-commands', '--strict-mcp-config', '--tools', '',
    '--no-session-persistence', '--system-prompt', SYSTEM];
}
function launch(bin, model, cwd) {
  const p = { result: null, done: null, exited: false, code: null, err: '' };
  p.child = spawnJsonl(bin, argsFor(model), {
    cwd: cwd || os.tmpdir(), stdin: null, keepStdin: true, source: 'dessin',
    onJson: (ev) => { if (ev.type === 'result') { p.result = ev; try { p.child.stdin.end(); } catch {} } },
    onExit: (code, err) => { p.exited = true; p.code = code; p.err = err; if (p.done) p.done(); },
  });
  return p;
}
function take(bin, model, cwd) {
  let p = spare.get(model); spare.delete(model);
  if (!p || p.exited) p = launch(bin, model, cwd);
  setTimeout(() => { if (!spare.has(model)) spare.set(model, launch(bin, model, cwd)); }, 50); // le suivant se prépare déjà
  return p;
}
async function warm(model = 'haiku', cwd) { const bin = await locate(); if (bin && !spare.has(model)) spare.set(model, launch(bin, model, cwd)); }
function shutdown() { for (const p of spare.values()) kill(p.child); spare.clear(); }

// → Promise<string> (code de la scène). retry = { code, error } pour corriger un essai raté.
const DETAIL = `

VERSION DÉTAILLÉE demandée : ignore la limite de 30 à 50 lignes. Fais un visuel riche et soigné (80 à 200 lignes) : beaucoup d'éléments distincts, proportions et positions crédibles, étiquettes des lieux ou parties clés, mouvements discrets (lumières, circulation, rotation lente). Toujours un code sans erreur.`;
async function draw(brief, { retry, model = 'haiku', cwd, timeout = 150000, detail = false } = {}) {
  if (detail) brief += DETAIL;
  // Gemini (gratuit) : premier essai ; s'il échoue, Lumen relance avec Claude (voir startDraw dans main.js)
  if (model === 'gemini') {
    const text = retry
      ? `Commande : ${brief}\n\nTon code précédent a échoué avec l'erreur :\n${retry.error}\n\nCode :\n\`\`\`js\n${retry.code}\n\`\`\`\nCorrige-le et renvoie le code complet.`
      : `Commande : ${brief}`;
    const r = await require('./gemini').generate({ system: SYSTEM, contents: [{ role: 'user', parts: [{ text }] }], timeout: detail ? 60000 : 30000, thinking: 'low', maxTokens: detail ? 16000 : 8000 });
    return extract(r.text);
  }
  const bin = await locate();
  if (!bin) throw new Error('Claude Code introuvable pour le dessinateur.');
  const prompt = retry
    ? `Commande : ${brief}\n\nTon code précédent a échoué avec l'erreur :\n${retry.error}\n\nCode :\n\`\`\`js\n${retry.code}\n\`\`\`\nCorrige-le et renvoie le code complet.`
    : `Commande : ${brief}`;
  const p = take(bin, model, cwd);
  return new Promise((resolve, reject) => {
    let expired = false;
    const timer = setTimeout(() => { expired = true; kill(p.child); }, timeout);
    p.done = () => {
      clearTimeout(timer);
      const result = p.result;
      if (!result) return reject(new Error(expired ? `dessin trop long (plus de ${Math.round(timeout / 1000)} s), abandonné` : (p.err || `dessinateur arrêté (code ${p.code})`).slice(-400)));
      if (result.is_error) return reject(new Error(String(result.result || 'erreur du dessinateur').slice(0, 400)));
      try { resolve(extract(result.result)); } catch (e) { reject(e); }
    };
    if (p.exited) return p.done();
    p.child.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: prompt }] }, parent_tool_use_id: null, session_id: 'default' }) + '\n');
  });
}

module.exports = { draw, warm, shutdown, SYSTEM, extract };

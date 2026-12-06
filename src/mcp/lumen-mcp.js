#!/usr/bin/env node
// Serveur MCP « lumen » : les outils qu'un moteur (Claude, Codex, ou tout client MCP) utilise pour piloter l'écran de Lumen.
// Lancé par le moteur en stdio. Il relaie chaque appel à l'application via LUMEN_BRIDGE (HTTP local).
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { z } = require('zod');

const BRIDGE = process.env.LUMEN_BRIDGE || 'http://127.0.0.1:4748';
const TOKEN = process.env.LUMEN_TOKEN || '';

async function ui(action, payload) {
  try {
    const r = await fetch(`${BRIDGE}/ui`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Lumen-Token': TOKEN },
      body: JSON.stringify({ action, payload }),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const res = await r.json().catch(() => ({ ok: true }));
    if (!res.ok) return { content: [{ type: 'text', text: `Erreur : ${res.error}. Corrige et rappelle l'outil.` }], isError: true };
    const content = [{ type: 'text', text: res.message || 'OK.' }];
    if (res.image) content.push({ type: 'image', data: res.image.data, mimeType: res.image.mimeType });
    return { content };
  } catch (e) {
    return { content: [{ type: 'text', text: `Lumen n'est pas joignable (${e.message}). Continue sans affichage.` }], isError: true };
  }
}

const SCENE_DOC = require('../scene-doc');
const SCENE_SHORT = `Compose TOI-MÊME une scène SIMPLE et immédiate (titre, étapes, chiffres, liste) sur l'affichage de Lumen, avec le kit J. Pour tout visuel riche (3D, schéma animé, dessin, réseau, courbes) utilise draw, pas scene.
Elle apparaît quand ta voix arrive à cet endroit de ta réponse. Thème blanc et sobre ; couleurs : J.colors.
Forme : J.scene({ layout: 'center'|'stack'|'grid'|'split', cols }, [ blocs… ])   options communes des blocs : at (seconde d'apparition), span: 2|'full'
  J.title(texte, { kicker, sub })   J.text(texte, { size: 's'|'m'|'l', muted })   J.list([…], { numbered, check })
  J.flow(['A','B','C'], { active: n, done: n })   J.counter(87, { prefix, suffix, label })   J.bars([{ label, value, hl }], { unit })
  J.ring(0.72, { label })   J.chips(['mot'], { hl: ['mot'] })   J.timeline([{ label, text }], { active })   J.compare([{ title, items: [...], hl }])
  J.image('fichier.png' | 'https://…', { caption })
Exemple : J.scene({ layout: 'stack' }, [J.title('Déploiement', { kicker: 'Rimal' }), J.flow(['Code', 'Serveur', 'En ligne'], { active: 2 })])`;

const server = new McpServer({ name: 'lumen', version: '4.0.0' });

server.registerTool('scene', {
  title: 'Composer une scène animée',
  // notice courte pour le moteur principal (la notice complète, 3D comprise, sert à l'agent dessinateur) : moins de jetons relus à chaque message
  description: SCENE_SHORT,
  inputSchema: { code: z.string().describe('Code JavaScript qui appelle J.scene(...)') },
}, ({ code }) => ui('scene', { code }));

server.registerTool('draw', {
  title: 'Commander un dessin en arrière-plan',
  description: `Commande un visuel riche (3D, animation, schéma animé) à l'agent dessinateur de Lumen, qui le fabrique EN PARALLÈLE.
L'outil rend la main tout de suite : tu continues à parler pendant que le dessin se fabrique (quelques secondes), puis il s'affiche tout seul dès qu'il est prêt.
Tu peux en lancer plusieurs d'affilée (un par idée) : ils s'affichent dans l'ordre où ils sont prêts.
C'est la façon PRÉFÉRÉE de montrer un visuel élaboré : ne l'écris pas toi-même avec scene (trop lent, l'utilisateur attendrait en silence).
Garde scene pour les scènes très simples et immédiates (titre, étapes, compteur, liste).

brief : décris précisément le visuel attendu, en français : le sujet, ce qui bouge et comment, les éléments et leurs étiquettes courtes, la mise en page, le titre (et éventuellement un sur-titre). Plus c'est précis, meilleur est le dessin.
Pendant la fabrication, parle du sujet en général ; ne décris pas le détail du dessin avant qu'il apparaisse.`,
  inputSchema: {
    brief: z.string().min(10).describe('Description précise du visuel à dessiner'),
    detail: z.boolean().optional().describe('true pour une version riche et détaillée (plus lente)'),
    modele: z.enum(['gemini', 'haiku', 'sonnet', 'opus']).optional().describe("seulement si l'utilisateur nomme un modèle pour le dessin (« fais-le avec Opus » → opus). N'utilise JAMAIS de sous-agent pour un dessin : passe ce paramètre."),
  },
}, ({ brief, detail, modele }) => ui('draw', { brief, detail, model: modele }));

server.registerTool('view', {
  title: "Zoomer / déplacer la vue de l'animation",
  description: `Pilote l'animation DÉJÀ affichée, sans la recréer : la caméra glisse en douceur et l'animation continue.
À utiliser dès que l'utilisateur dit « rapproche-toi de… », « zoome », « recule », « tourne », « vue de dessus », « reviens à la vue d'ensemble ». Ne relance JAMAIS un dessin pour ça.
target : nom de l'objet à cadrer et suivre (ex. « Soleil », « Terre »). En cas de nom inconnu, la réponse donne la liste des noms.
zoom : facteur (2 = deux fois plus près, 0.5 = deux fois plus loin). yaw / pitch : rotation en degrés (pitch positif = plus vu de dessus). reset : vue d'origine.
x, y : seulement pour une scène 2D, point visé de 0 à 1.`,
  inputSchema: { target: z.string().optional(), zoom: z.number().positive().optional(), yaw: z.number().optional(), pitch: z.number().optional(), x: z.number().min(0).max(1).optional(), y: z.number().min(0).max(1).optional(), reset: z.boolean().optional() },
}, (args) => ui('view', args));

// ---------------- réflexes rapides (une fraction de seconde, sans capture) ----------------
const quick = (payload) => ui('quick', payload);
server.registerTool('musique', {
  title: 'Lancer une musique',
  description: "Lance TOUT DE SUITE une musique ou une vidéo : trouve le premier résultat YouTube et l'ouvre en lecture dans le navigateur. Une seule étape, aucune capture ni clic. À utiliser pour « mets/joue/lance [titre, artiste, style] ». query : titre et artiste (ou style, ex. « lofi hip hop »).",
  inputSchema: { query: z.string().min(1) },
}, ({ query }) => quick({ kind: 'musique', query }));
server.registerTool('ouvrir', {
  title: 'Ouvrir',
  description: "Ouvre TOUT DE SUITE un site (URL ou domaine, ex. « https://mail.google.com », « youtube.com »), un lien de protocole (spotify:, ms-settings:, mailto:) ou une application installée par son nom (« Spotify », « Discord », « Calculatrice »). Bien plus rapide que de naviguer à la souris : à préférer dès que tu connais l'adresse ou le nom. Pour une recherche web, ouvre directement l'URL de recherche (ex. https://www.google.com/search?q=…).",
  inputSchema: { cible: z.string().min(1) },
}, ({ cible }) => quick({ kind: 'ouvrir', cible }));
server.registerTool('media', {
  title: 'Touches multimédia',
  description: "Contrôle la lecture en cours, instantanément : touche = pause (pause/lecture), suivant, precedent, volume+, volume-, muet. fois : nombre d'appuis (volume : 1 appui ≈ 2 %).",
  inputSchema: { touche: z.string(), fois: z.number().int().min(1).max(25).optional() },
}, ({ touche, fois }) => quick({ kind: 'media', touche, fois }));

// ---------------- contrôle du bureau ----------------
const DESK = `Contrôle réel de l'ordinateur de l'utilisateur (Windows). L'orbe de Lumen sort de la fenêtre et vole jusqu'à l'endroit où tu agis.
Coordonnées en pixels de la DERNIÈRE capture renvoyée (1280 de large). Chaque action renvoie une nouvelle capture.
label : 2 à 5 mots affichés à côté de l'orbe (« J'ouvre Paramètres »).
SILENCE : pendant que tu agis sur l'ordinateur, n'écris aucun texte entre les actions (il serait dit à voix haute) ; parle seulement si tu dois poser une question, demander une confirmation, ou à la fin en une phrase.
Si une action répond que l'utilisateur a repris la main : arrête tout et ne dis rien.`;
const DESK_SHORT = "Action réelle sur l'ordinateur (voir ecran). Coordonnées = pixels de la dernière capture ; renvoie une nouvelle capture. Silence entre les actions.";
const desk = (payload) => ui('desktop', payload);
const label = z.string().max(60).optional().describe('2 à 5 mots, ce que tu fais');
server.registerTool('ecran', {
  title: "Regarder l'écran",
  description: DESK + "\nPrend une capture de l'écran. À appeler avant la première action sur le bureau.",
  inputSchema: { label },
}, ({ label }) => desk({ kind: 'look', label }));
server.registerTool('cliquer', {
  title: 'Cliquer',
  description: DESK_SHORT + '\nClique au point (x, y) de la capture. double: double-clic ; droit: clic droit.',
  inputSchema: { x: z.number(), y: z.number(), double: z.boolean().optional(), droit: z.boolean().optional(), label },
}, ({ x, y, double, droit, label }) => desk({ kind: droit ? 'right' : double ? 'double' : 'click', x, y, label }));
server.registerTool('taper', {
  title: 'Taper du texte',
  description: DESK_SHORT + "\nTape du texte dans le champ qui a le focus (clique d'abord dedans). \\n = Entrée. Jamais de mot de passe.",
  inputSchema: { texte: z.string().max(4000), label },
}, ({ texte, label }) => desk({ kind: 'type', text: texte, label }));
server.registerTool('touches', {
  title: 'Raccourci clavier',
  description: DESK_SHORT + "\nAppuie sur une touche ou un raccourci : 'enter', 'esc', 'tab', 'ctrl+c', 'ctrl+l', 'alt+tab', 'win', 'win+d', 'win+r', 'ctrl+shift+esc', 'f5', 'up', 'pagedown', 'volumeup'…",
  inputSchema: { combo: z.string(), label },
}, ({ combo, label }) => desk({ kind: 'keys', combo, label }));
server.registerTool('defiler', {
  title: 'Faire défiler',
  description: DESK_SHORT + '\nFait défiler à la position (x, y). quantite > 0 vers le bas, < 0 vers le haut (en crans, 3 par défaut).',
  inputSchema: { x: z.number().optional(), y: z.number().optional(), quantite: z.number().optional(), label },
}, ({ x, y, quantite, label }) => desk({ kind: 'scroll', x, y, amount: quantite ?? 3, label }));
server.registerTool('glisser', {
  title: 'Glisser-déposer',
  description: DESK_SHORT + '\nMaintient le clic en (x, y) et relâche en (x2, y2).',
  inputSchema: { x: z.number(), y: z.number(), x2: z.number(), y2: z.number(), label },
}, ({ x, y, x2, y2, label }) => desk({ kind: 'drag', x, y, x2, y2, label }));

server.registerTool('plan', {
  title: 'Afficher le plan',
  description: 'Affiche les prochaines étapes du travail (2 à 6 étapes de 3 à 8 mots). À appeler au début de tout travail non trivial.',
  inputSchema: { steps: z.array(z.string()).min(1).max(8) },
}, ({ steps }) => ui('plan', { steps }));

server.registerTool('step', {
  title: 'Étape en cours',
  description: "Met en surbrillance l'étape en cours du plan (numérotée à partir de 1), quand tu la commences.",
  inputSchema: { index: z.number().int().min(1) },
}, ({ index }) => ui('step', { index }));

server.registerTool('preview', {
  title: 'Présenter le résultat',
  description: "Fait apparaître en grand le résultat réel (un fichier du workspace, ex. index.html) par-dessus l'affichage. À appeler uniquement quand le résultat est prêt à être montré, en le présentant à voix haute.",
  inputSchema: { file: z.string() },
}, ({ file }) => ui('preview', { file }));

server.registerTool('clear', {
  title: "Revenir à l'orbe",
  description: "Retire l'animation et le résultat affichés. Uniquement si l'utilisateur demande explicitement de les enlever.",
  inputSchema: {},
}, () => ui('clear', {}));

const graph = require('../graph');
const local = (fn) => { try { return { content: [{ type: 'text', text: fn() }] }; } catch (e) { return { content: [{ type: 'text', text: e.message }], isError: true }; } };

server.registerTool('carte', {
  title: 'Carte du projet',
  description: "Graphe de connaissances d'un projet local : fichiers, rôle, symboles avec numéros de ligne, liens entre fichiers, notes des sessions passées. À appeler AVANT de lire du code, puis ne lis que les lignes utiles. project : chemin du dossier, ou son nom sous le dossier utilisateur. query : mots à chercher (omets-le pour la vue d'ensemble).",
  inputSchema: { project: z.string(), query: z.string().optional() },
}, ({ project, query }) => local(() => graph.map(project, query)));

server.registerTool('noter', {
  title: 'Noter dans la mémoire du projet',
  description: "Enregistre durablement une décision, un piège ou un état d'avancement d'un projet (une phrase). La note revient avec carte. Jamais de mot de passe, jeton ou donnée personnelle.",
  inputSchema: { project: z.string(), text: z.string().min(5).max(300) },
}, ({ project, text }) => local(() => graph.note(project, text)));

// Délégation à Gemini (Google AI Studio, gratuit) : lire de gros fichiers ou textes à ta place et n'en rapporter que l'essentiel.
// Économie : ton contexte relu à chaque requête reste petit, Gemini absorbe le volume.
const gemini = require('../gemini');
const fsp = require('fs').promises;
server.registerTool('gemini', {
  title: 'Confier une lecture à Gemini',
  description: "Agent Gemini (gratuit, contexte énorme) : lit des fichiers ou un long texte À TA PLACE et répond à ta question en quelques lignes. À utiliser pour les gros journaux, longs fichiers, documentations, exports, quand seul un résumé ou un passage précis t'est utile : tu économises tes crédits. Pas pour modifier du code (il ne voit pas le projet entier et ne peut rien écrire). Jamais pour des secrets (mots de passe, clés).",
  inputSchema: {
    question: z.string().min(3).describe('ce que tu veux savoir, précisément (ex. « quelles erreurs reviennent, avec les lignes »)'),
    fichiers: z.array(z.string()).max(20).optional().describe('chemins absolus des fichiers à lire'),
    texte: z.string().optional(),
  },
}, async ({ question, fichiers = [], texte = '' }) => {
  try {
    if (!gemini.available()) throw new Error('clé Gemini absente (.secrets.json de Lumen)');
    let corpus = texte ? '--- texte ---\n' + texte + '\n' : '';
    for (const f of fichiers) {
      const buf = await fsp.readFile(f);
      corpus += `--- ${f} ---\n${buf.toString('utf8').slice(0, 1_500_000)}\n`;
    }
    if (!corpus) throw new Error('rien à lire : donne fichiers ou texte');
    const r = await gemini.generate({
      system: 'Tu es un assistant de lecture pour un agent de code. Réponds en français, de façon factuelle, concise et précise (chemins, numéros de ligne, citations courtes exactes). Si l\'information n\'est pas dans les documents, dis-le.',
      contents: [{ role: 'user', parts: [{ text: corpus.slice(0, 3_500_000) + '\n\nQUESTION : ' + question }] }],
      timeout: 90000, thinking: 'low', maxTokens: 2048,
      models: ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.1-flash-lite', 'gemini-flash-latest'],
    });
    return { content: [{ type: 'text', text: (r.text || '(réponse vide)') + `\n[${r.model}]` }] };
  } catch (e) { return { content: [{ type: 'text', text: 'Gemini indisponible : ' + e.message + ' — lis toi-même.' }], isError: true }; }
});

// Recherche web gratuite (DuckDuckGo + Open-Meteo, résumé par Gemini) : à préférer à WebSearch pour un fait simple
const websearch = require('../websearch');
server.registerTool('recherche_web', {
  title: 'Recherche web gratuite',
  description: "Recherche web GRATUITE (ne consomme pas tes crédits) : météo, actualité, prix, résultat, fait récent. Renvoie une réponse courte et ses sources. À préférer à WebSearch pour toute question factuelle simple ; garde WebSearch / WebFetch pour une recherche approfondie.",
  inputSchema: { question: z.string().min(3).describe('question complète en français, avec le lieu ou le sujet précis') },
}, async ({ question }) => {
  try { const r = await websearch.answer(question); return { content: [{ type: 'text', text: r.reply + '\nSources : ' + r.sources.join(' ; ') }] }; }
  catch (e) { return { content: [{ type: 'text', text: 'Recherche gratuite impossible : ' + e.message + ' — utilise WebSearch.' }], isError: true }; }
});

server.connect(new StdioServerTransport());

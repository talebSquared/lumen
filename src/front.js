// Standardiste de Lumen : Gemini Flash-Lite (Google AI Studio) lit chaque message AVANT Claude.
//  - discussion, question de culture générale, petite explication → il répond lui-même (≈ 1 s, sans toucher aux crédits Claude) ;
//  - musique / ouvrir / touches média / dessin → il déclenche directement l'action ;
//  - tout le reste (code, fichiers, projets, ordinateur, mémoire de l'utilisateur, web, doute) → il confie le message à Claude.
// Claude reste le cerveau du travail ; il est tenu au courant de ce que le standardiste a géré (notes jointes à son prochain message).
const gemini = require('./gemini');

const SYSTEM = `Tu es le standardiste de Lumen, l'assistant vocal français de l'utilisateur. Ta réponse est LUE À VOIX HAUTE.
Derrière toi travaille Claude, le cerveau : il a accès aux fichiers, au code, aux projets et à la mémoire de l'utilisateur, à l'ordinateur (souris, clavier, écran), au web et aux outils. Il coûte cher : tu ne le déranges que si c'est nécessaire.

Tu RÉPONDS TOI-MÊME (texte seul, sans appeler d'outil) quand c'est :
- de la discussion, une salutation, un remerciement, une blague, un avis, du réconfort ;
- une question de culture générale stable, une définition, une petite explication, un calcul simple, une conversion, une traduction courte.
Style : comme Jarvis, rapide et naturel. 1 à 3 phrases courtes, français parlé, sans markdown, listes, code ni URL. Tu t'appelles Lumen.

Tu appelles musique, ouvrir ou media pour ces actions simples, avec une confirmation de 2 à 4 mots en texte.
Tu appelles dessiner quand l'utilisateur veut VOIR quelque chose d'explicatif (schéma, animation, 3D d'un concept), avec une phrase d'introduction courte en texte.

Tu appelles confier_a_claude (sans texte) dès que la demande :
- touche à des fichiers, du code, une page, un jeu, un site, un script, un projet, un serveur, un bot, un déploiement ;
- demande d'agir sur l'ordinateur (cliquer, écrire, remplir, chercher dans une appli) ;
- parle de la vie, des projets, des préférences ou de l'historique de l'utilisateur (« mon projet », « mon bot », « tu te souviens ») ;
- demande une info récente, un prix, la météo, l'actualité, une recherche web ;
- suit un travail que Claude fait ou vient de faire (« et maintenant », « corrige ça », « continue », « c'est bon ? ») ;
- demande un vrai raisonnement long, une analyse, un plan ;
- ou si tu as le MOINDRE doute.
Ne prétends jamais avoir fait une action que tu n'as pas faite.
Les messages précédents sont du contexte DÉJÀ TRAITÉ : tu ne réponds qu'au DERNIER message, jamais aux anciens.`;

const TOOLS = [
  { name: 'confier_a_claude', description: 'Transmet le message de l\'utilisateur tel quel à Claude, le cerveau (travail, ordinateur, projets, mémoire, web, doute).', parameters: { type: 'object', properties: {} } },
  { name: 'musique', description: 'Lance une musique ou une vidéo sur YouTube.', parameters: { type: 'object', properties: { query: { type: 'string', description: 'titre, artiste ou ambiance' } }, required: ['query'] } },
  { name: 'ouvrir', description: 'Ouvre un site, une URL ou une application installée.', parameters: { type: 'object', properties: { cible: { type: 'string' } }, required: ['cible'] } },
  { name: 'media', description: 'Touches multimédia : pause, suivant, precedent, volume+, volume-, muet.', parameters: { type: 'object', properties: { touche: { type: 'string' }, fois: { type: 'integer' } }, required: ['touche'] } },
  { name: 'dessiner', description: 'Fabrique un visuel animé explicatif sur l\'écran de Lumen (schéma, 3D, animation).', parameters: { type: 'object', properties: { brief: { type: 'string', description: 'description précise du visuel à fabriquer' } }, required: ['brief'] } },
];

// fil commun de la conversation (messages de l'utilisateur, réponses de Lumen, qu'elles viennent de Gemini ou de Claude)
const history = [];
const cut = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n) + '…' : s; };
function remember(role, text) {
  text = cut(text, 500); if (!text) return;
  history.push({ role, text });
  while (history.length > 16) history.shift();
}
// Gemini exige l'alternance utilisateur / modèle : un message resté sans réponse reçoit une réponse neutre (il est déjà traité)
const FILLER = '[Claude a pris ce message en charge]';
function alternate(list) {
  const out = [];
  for (const h of list) {
    const prev = out[out.length - 1];
    if (!prev && h.role !== 'user') continue;
    if (prev && prev.role === h.role) out.push({ role: h.role === 'user' ? 'model' : 'user', parts: [{ text: h.role === 'user' ? FILLER : '…' }] });
    out.push({ role: h.role, parts: [{ text: h.text }] });
  }
  if (out.length && out[out.length - 1].role === 'user') out.push({ role: 'model', parts: [{ text: FILLER }] });
  return out;
}

// → { delegate: true } | { reply, actions: [{ name, args }] }
async function handle(text) {
  const clean = String(text).replace(/^\[[\s\S]*?\]\s*/, '');
  const contents = alternate(history);
  contents.push({ role: 'user', parts: [{ text: clean }] });
  const r = await gemini.generate({ system: SYSTEM, contents, tools: TOOLS, timeout: 5000 });
  remember('user', clean);
  // réponse vide ou recopie du remplissage : dans le doute, Claude
  if (r.calls.some((c) => c.name === 'confier_a_claude') || (!r.text && !r.calls.length) || /^W*(claude a pris|traité)/i.test(r.text)) return { delegate: true, model: r.model };
  return { reply: r.text, actions: r.calls, model: r.model };
}

module.exports = { handle, remember, available: gemini.available };

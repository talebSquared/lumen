// Arbitre : choisit le modèle du moteur selon la complexité de chaque message.
//  haiku  → conversation, questions courtes, réactions
//  sonnet → travail courant : explication, petite page, modification ciblée, dessin
//  opus   → gros projet, architecture, code complexe, débogage difficile, raisonnement poussé
// Règles rapides d'abord (gratuites, instantanées) ; un petit Haiku tranche seulement les cas ambigus.
const os = require('os');
const path = require('path');
const { spawnJsonl, findExe, kill } = require('./engines/util');

const strip = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
// Gros chantier : demande Opus seulement avec un verbe d'action (pas « système solaire », pas « explique le moteur »)
const HEAVY = /\b(projet|application|appli|logiciel|architecture|refactor|refactorise|refonte|from scratch|de zero|base de donnees|backend|multijoueur|jeu video|plateforme|compilateur|tout le code|entierement)\b/;
// Débogage : Opus directement (c'est là que les petits modèles tournent en rond)
const DEBUG = /\b(bug|bugs|debogue|debugge|debug|plante|crash|ne marche (pas|plus)|marche pas|bloque)\b/;
const ACTION = /\b(cree|creer|fais|faire|code|coder|construis|construire|developpe|programme|ecris|ecrire|modifie|change|corrige|ajoute|enleve|supprime|dessine|montre|explique|analyse|genere|transforme|ameliore|upgrade|implemente|installe|lance|teste|lis|regarde|resume|traduis|cherche|compare|verifie|optimise|deplace|renomme)\b/;

// → modèle, ou null si c'est ambigu (on demande alors au petit arbitre)
function quick(text) {
  const t = strip(text);
  const n = t.split(/\s+/).filter(Boolean).length;
  const act = ACTION.test(t), heavy = HEAVY.test(t);
  if (n > 150) return 'opus';
  if (DEBUG.test(t) && n > 3) return 'opus';
  if (heavy && act) return 'opus';
  if (!act && !heavy && n <= 20) return 'haiku';   // discussion, question courte
  if (act && !heavy && n <= 40) return 'sonnet';   // travail courant : pas besoin d'arbitre
  return null;
}

const SYSTEM = `Tu es l'arbitre d'un assistant vocal. Pour le message de l'utilisateur, choisis le modèle qui le traitera.
haiku : discussion, question simple, réaction, confirmation, petite réponse orale.
sonnet : travail courant : expliquer un concept, une petite page ou un petit script, une modification ciblée, un dessin.
opus : gros projet, application complète, architecture, code difficile, débogage complexe, raisonnement long ou délicat.
Réponds par UN seul mot : haiku, sonnet ou opus.`;

let exe = null;
const locate = async () => (exe ||= await findExe([process.env.CLAUDE_BIN, path.join(os.homedir(), '.local', 'bin', 'claude.exe')], 'claude'));

async function ask(text, recent) {
  const bin = await locate();
  if (!bin) return 'sonnet';
  const prompt = (recent ? `Contexte récent :\n${recent}\n\n` : '') + `Message : ${text}`;
  return new Promise((resolve) => {
    let out = '';
    const child = spawnJsonl(bin, ['-p', '--output-format', 'json', '--model', 'haiku', '--setting-sources', '', '--disable-slash-commands',
      '--strict-mcp-config', '--tools', '', '--no-session-persistence', '--system-prompt', SYSTEM], {
      cwd: os.tmpdir(), stdin: prompt, source: 'arbitre',
      onJson: (ev) => { if (ev.type === 'result') out = String(ev.result || ''); },
      onExit: () => { clearTimeout(timer); const m = /opus|sonnet|haiku/i.exec(out); resolve(m ? m[0].toLowerCase() : 'sonnet'); },
    });
    const timer = setTimeout(() => { kill(child); resolve('sonnet'); }, 5000);
  });
}

// → { model, how } ; how = 'règle' | 'arbitre'
async function route(text, recent = '') {
  const q = quick(text);
  if (q) return { model: q, how: 'règle' };
  return { model: await ask(text, recent), how: 'arbitre' };
}

module.exports = { route, quick };

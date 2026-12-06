// Connecteur de moteurs.
//
// Un moteur = un agent de code en ligne de commande (Claude Code, Codex…) que Jarvis pilote.
// Un moteur exporte :
//   { id, label, live, available(), createSession({ cwd, systemPrompt, mcp, session, onEvent }) }
// createSession renvoie { send(text), interrupt(), close(), busy, session }.
//   - live: true  → send() pendant un tour est intégré au travail en cours (Claude)
//   - live: false → send() pendant un tour est mis en file (Codex)
// mcp = { command, args, env } : le serveur MCP « jarvis » (src/mcp/jarvis-mcp.js) à brancher sur l'agent,
// qui lui donne les outils pour piloter l'écran.
//
// Événements normalisés (onEvent) :
//   busy                                   un tour commence
//   text { text }                          morceau de réponse (lu à voix haute)
//   break                                  nouveau message de l'agent
//   tool_start { id, name }                l'agent commence à écrire un appel d'outil
//   tool_input { id, name, partial }       JSON partiel de l'appel, en direct (code qui s'écrit)
//   tool { id, name, input }               appel d'outil complet
//   tool_result { id, output, isError }    résultat d'un outil
//   turn_done { error, session }           fin du tour
//
// Ajouter un moteur = ajouter un fichier qui respecte cette interface et l'enregistrer ici.

const claude = require('./claude');
const codex = require('./codex');

const ENGINES = { [claude.id]: claude, [codex.id]: codex };

async function list() {
  return Promise.all(Object.values(ENGINES).map(async (e) => ({ id: e.id, label: e.label, available: await e.available().catch(() => false) })));
}

module.exports = { ENGINES, list, get: (id) => ENGINES[id] };

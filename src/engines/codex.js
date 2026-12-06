// Moteur OpenAI Codex CLI (codex exec --json).
// Installation : npm i -g @openai/codex  puis  codex login
// Codex n'accepte pas de message pendant un tour : un message envoyé en cours de travail est mis en file
// et envoyé dès que le tour se termine.
const os = require('os');
const path = require('path');
const { spawnJsonl, findExe, kill } = require('./util');

let exe = null;
const locate = async () => (exe ||= await findExe([process.env.CODEX_BIN, path.join(os.homedir(), 'AppData', 'Roaming', 'npm', 'codex.cmd')], 'codex'));
const toml = (v) => JSON.stringify(v);

module.exports = {
  id: 'codex',
  label: 'Codex',
  live: false,
  async available() { return !!(await locate()); },

  async createSession({ cwd, systemPrompt, mcp, session, onEvent }) {
    const bin = await locate();
    if (!bin) throw new Error('Codex CLI introuvable. Installe-le avec : npm i -g @openai/codex  puis  codex login');
    let sessionId = session || null, child = null, busy = false;
    const queue = [];
    const cfg = [
      '-c', `mcp_servers.jarvis.command=${toml(mcp.command)}`,
      '-c', `mcp_servers.jarvis.args=${toml(mcp.args)}`,
      ...Object.entries(mcp.env || {}).flatMap(([k, v]) => ['-c', `mcp_servers.jarvis.env.${k}=${toml(v)}`]),
    ];

    function run(prompt) {
      busy = true; onEvent({ type: 'busy' });
      const text = sessionId ? prompt : `<consignes_jarvis>\n${systemPrompt}\n</consignes_jarvis>\n\n${prompt}`;
      const args = sessionId
        ? ['exec', 'resume', sessionId, '--json', '--skip-git-repo-check', '--full-auto', ...cfg, '-']
        : ['exec', '--json', '--skip-git-repo-check', '--full-auto', ...cfg, '-'];
      let finished = false;
      const finish = (error) => {
        if (finished) return; finished = true; busy = false; child = null;
        onEvent({ type: 'turn_done', error, session: sessionId });
        if (queue.length) run(queue.splice(0).join('\n\n'));
      };
      child = spawnJsonl(bin, args, {
        cwd, stdin: text,
        onJson: (ev) => {
          if (ev.type === 'thread.started' && ev.thread_id) sessionId = ev.thread_id;
          const it = ev.item || {};
          if (ev.type === 'item.started') {
            if (it.type === 'command_execution') onEvent({ type: 'tool', id: it.id, name: 'Bash', input: { command: it.command } });
            if (it.type === 'mcp_tool_call') onEvent({ type: 'tool', id: it.id, name: `mcp__${it.server}__${it.tool}`, input: it.arguments || {} });
            if (it.type === 'web_search') onEvent({ type: 'tool', id: it.id, name: 'WebSearch', input: { query: it.query } });
          }
          if (ev.type === 'item.completed') {
            if (it.type === 'agent_message' && it.text) { onEvent({ type: 'break' }); onEvent({ type: 'text', text: it.text }); }
            if (it.type === 'command_execution') onEvent({ type: 'tool_result', id: it.id, output: String(it.aggregated_output || '').slice(0, 4000), isError: it.exit_code ? true : false });
            if (it.type === 'file_change') for (const c of it.changes || []) onEvent({ type: 'tool', id: `${it.id}:${c.path}`, name: c.kind === 'add' ? 'Write' : 'Edit', input: { file_path: c.path } });
          }
          if (ev.type === 'turn.completed') finish(null);
          if (ev.type === 'turn.failed' || ev.type === 'error') finish(ev.error?.message || ev.message || 'Erreur Codex');
        },
        onExit: (code, err) => finish(code && code !== 0 ? (err || `Codex s'est arrêté (code ${code})`).slice(-800) : null),
      });
    }

    return {
      send(text) { if (busy) queue.push(text); else run(text); },
      interrupt() { queue.length = 0; if (child) kill(child); },
      close() { queue.length = 0; if (child) kill(child); },
      get busy() { return busy; },
      get session() { return sessionId; },
    };
  },
};

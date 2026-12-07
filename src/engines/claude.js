// Moteur Claude Code — session persistante (stream-json en entrée et en sortie).
// Le processus reste ouvert : on peut lui envoyer un message pendant qu'il travaille, il l'intègre sans s'arrêter.
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnJsonl, findExe, kill } = require('./util');

let exe = null;
const locate = async () => (exe ||= await findExe([process.env.CLAUDE_BIN, path.join(os.homedir(), '.local', 'bin', 'claude.exe')], 'claude'));

module.exports = {
  id: 'claude',
  label: 'Claude',
  live: true, // accepte des messages pendant un tour
  async available() { return !!(await locate()); },

  // → { send(text), interrupt(), close(), busy, session }
  async createSession({ cwd, systemPrompt, mcp, session, onEvent, model = 'sonnet', maxContext = 40000, thinking = 2048, full = false }) {
    // full : « cerveau complet » = le même Claude Code que l'utilisateur (réglages, mémoire, CLAUDE.md, compétences, connecteurs, tous les outils).
    // Pas de remise à zéro du contexte : Claude Code résume lui-même la conversation quand elle devient longue.
    if (full) maxContext = Infinity;
    let current = model;
    const bin = await locate();
    if (!bin) throw new Error('Claude Code introuvable (claude.exe).');
    let sessionId = session || null;
    let child = null, busy = false;
    let interruptedAt = 0, resultSinceInterrupt = true, killedOnPurpose = false; // interruption volontaire (pas une erreur)
    const blocks = new Map(); // index de bloc → { id, name, json }
    // Économie : quand le contexte dépasse maxContext jetons, on repart sur une session neuve
    // avec un court rappel des derniers échanges (au lieu de relire toute la conversation à chaque message).
    const recap = []; let assistantText = '', context = 0, fresh = false;
    const remember = (who, t) => { t = t.replace(/\s+/g, ' ').trim(); if (!t) return; recap.push(who + ' : ' + (t.length > 350 ? t.slice(0, 350) + '…' : t)); while (recap.length > 8) recap.shift(); };

    // Sous-agents seulement avec l'accord de l'utilisateur : crochet PreToolUse (voir src/agent-gate.js).
    // ELECTRON_RUN_AS_NODE seulement dans la commande du crochet (pas dans l'environnement de Claude : ses commandes Bash lanceraient Electron en mode Node).
    const gateHooks = { PreToolUse: [{ matcher: 'Agent|Task', hooks: [{ type: 'command', command: 'ELECTRON_RUN_AS_NODE=1 "' + process.execPath.replace(/\\/g, '/') + '" "' + require('path').join(__dirname, '..', 'agent-gate.js').replace(/\\/g, '/') + '"' }] }] };
    function start() {
      // alwaysLoad : les outils de Lumen sont chargés d'office (sinon, avec la recherche d'outils, il faudrait un aller-retour de plus avant chaque premier dessin ou musique)
      const mcpConfig = JSON.stringify({ mcpServers: { lumen: { type: 'stdio', command: mcp.command, args: mcp.args, env: mcp.env, alwaysLoad: true } } });
      const args = [
        '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
        '--permission-mode', 'auto', '--model', current,
        // complet : tout le Claude Code de l'utilisateur, sauf l'extension superpowers (procédures écrites inutiles à l'oral, ≈ 2 000 jetons par requête)
        // + résumé automatique dès 160 000 jetons (au lieu de 400 000) : le départ pèse ~56k, à 100k chaque tâche avec lecture de fichiers déclenchait un résumé (≈ 35 % du coût de ces demandes) ;
        //   chaque requête relit tout le contexte, c'est 2/3 du coût ; un contexte plafonné garde le prix par message stable.
        ...(full ? ['--settings', JSON.stringify({
          enabledPlugins: { 'superpowers@anthropic-plugin-directory': false },
          hooks: gateHooks,
          modelSettings: Object.fromEntries(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'].map((m) => [m, { autoCompactWindow: 160000 }])),
        })] : [
          // mode léger (économie) : ni extensions, ni hooks, ni connecteurs, ni compétences de l'utilisateur ; seulement l'outil Lumen et les outils de base
          '--setting-sources', '', '--strict-mcp-config', '--disable-slash-commands',
          '--settings', JSON.stringify({ hooks: gateHooks }),
          '--tools', 'Bash,Read,Edit,Write,Glob,Grep,Agent,WebSearch,WebFetch',
        ]),
        '--append-system-prompt', systemPrompt,
        '--mcp-config', mcpConfig,
        '--allowedTools', 'mcp__lumen',
      ];
      if (sessionId) args.push('--resume', sessionId);
      const me = spawnJsonl(bin, args, {
        cwd, stdin: null, keepStdin: true, source: 'moteur',
        // mode complet : connecteurs et recherche d'outils comme dans une session normale (les outils des connecteurs restent différés : contexte léger)
        env: { ...(full ? {} : { ENABLE_TOOL_SEARCH: 'false', ENABLE_CLAUDEAI_MCP_SERVERS: 'false' }), MAX_THINKING_TOKENS: String(thinking),
          LUMEN_AGENT_GATE: require('path').join(process.env.LUMEN_DATA || require('path').join(__dirname, '..', '..'), 'agent-allow.flag') },
        onJson: (ev) => { if (child === me) handle(ev); },
        onExit: (code, err) => {
          if (child !== me) return;
          child = null;
          const quiet = killedOnPurpose; killedOnPurpose = false; // processus coupé exprès : pas d'erreur affichée (la session reprend avec --resume)
          if (busy) { busy = false; onEvent({ type: 'turn_done', error: code && !quiet ? (err || `Claude s'est arrêté (code ${code})`).slice(-800) : null, session: sessionId }); }
        },
      });
      child = me;
    }

    function handle(ev) {
      if (ev.session_id) sessionId = ev.session_id;
      // Réseau : Claude Code réessaie seul (jusqu'à 10 fois) sans rien dire → Lumen paraissait figé. On le montre et on le dit une fois.
      if (ev.type === 'system' && /retry/i.test(ev.subtype || '')) {
        const n = ev.attempt ?? ev.retryAttempt ?? '?', max = ev.max_retries ?? ev.maxRetries ?? 10;
        onEvent({ type: 'tool', icon: 'agent', label: `Connexion à Claude difficile (réseau), nouvel essai ${n}/${max}…` });
        if (n === 1 || n === 2) onEvent({ type: 'text', text: 'La connexion à Claude passe mal, je réessaie. ' });
        return;
      }
      if (ev.type === 'stream_event') {
        const e = ev.event || {};
        if (e.type === 'message_start') { if (!busy) { busy = true; onEvent({ type: 'busy' }); } onEvent({ type: 'break' }); }
        else if (e.type === 'content_block_start' && e.content_block?.type === 'tool_use') {
          blocks.set(e.index, { id: e.content_block.id, name: e.content_block.name, json: '' });
          onEvent({ type: 'tool_start', id: e.content_block.id, name: e.content_block.name });
        } else if (e.type === 'content_block_delta') {
          if (e.delta?.type === 'text_delta') assistantText += e.delta.text, onEvent({ type: 'text', text: e.delta.text });
          else if (e.delta?.type === 'input_json_delta') {
            const b = blocks.get(e.index);
            if (b) { b.json += e.delta.partial_json; onEvent({ type: 'tool_input', id: b.id, name: b.name, partial: b.json }); }
          }
        } else if (e.type === 'content_block_stop') blocks.delete(e.index);
      } else if (ev.type === 'assistant') {
        for (const b of ev.message?.content || []) if (b.type === 'tool_use') onEvent({ type: 'tool', id: b.id, name: b.name, input: b.input || {} });
      } else if (ev.type === 'user') {
        for (const b of ev.message?.content || []) {
          if (b.type !== 'tool_result') continue;
          const out = Array.isArray(b.content) ? b.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n') : String(b.content ?? '');
          onEvent({ type: 'tool_result', id: b.tool_use_id, output: out.slice(0, 4000), isError: !!b.is_error });
        }
      } else if (ev.type === 'result') {
        busy = false;
        remember('Lumen', assistantText); assistantText = '';
        const u = ev.usage || {};
        context = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
        resultSinceInterrupt = true;
        // un tour arrêté exprès (l'utilisateur a repris la main, bouton Stop) n'est pas une erreur à afficher
        const wanted = Date.now() - interruptedAt < 15000;
        onEvent({ type: 'turn_done', error: ev.is_error && !wanted ? String(ev.result || 'Erreur du moteur') : null, session: sessionId });
      }
    }

    function write(obj) {
      if (!child) start();
      child.stdin.write(JSON.stringify(obj) + '\n');
    }

    return {
      // change de modèle sans perdre la conversation (pris en compte au prochain message)
      setModel(m) {
        if (!m || m === current) return false;
        current = m;
        if (child) { try { child.stdin.write(JSON.stringify({ type: 'control_request', request_id: crypto.randomUUID(), request: { subtype: 'set_model', model: m } }) + '\n'); } catch {} }
        return true;
      },
      get model() { return current; },
      get recap() { return recap.slice(-4).join('\n'); },
      send(text) {
        if (!busy && context > maxContext) { // conversation trop longue : session neuve + rappel
          if (child) { const c0 = child; child = null; kill(c0); }
          sessionId = null; context = 0; fresh = true;
        }
        remember('Utilisateur', text);
        if (fresh) { fresh = false; text = `[Nouvelle session (économie de crédits). Derniers échanges, pour le contexte :\n${recap.slice(0, -1).join('\n')}]\n\n${text}`; }
        write({ type: 'user', message: { role: 'user', content: [{ type: 'text', text }] }, parent_tool_use_id: null, session_id: sessionId || 'default' });
        if (!busy) { busy = true; onEvent({ type: 'busy' }); }
      },
      interrupt() {
        if (!child || !busy) return;
        const c = child;
        interruptedAt = Date.now(); resultSinceInterrupt = false;
        try { c.stdin.write(JSON.stringify({ type: 'control_request', request_id: crypto.randomUUID(), request: { subtype: 'interrupt' } }) + '\n'); } catch {}
        // Filet de sécurité : on ne coupe le processus QUE s'il n'a rien répondu à l'interruption.
        // (S'il a terminé le tour puis enchaîne sur un message en attente, il est de nouveau occupé : c'est normal, on ne le tue pas.)
        setTimeout(() => { if (busy && child === c && !resultSinceInterrupt) { killedOnPurpose = true; kill(c); } }, 2500);
      },
      close() { if (child) { const c = child; child = null; kill(c); } },
      get busy() { return busy; },
      get session() { return sessionId; },
    };
  },
};

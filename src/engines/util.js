const { spawn, execFile } = require('child_process');
const fs = require('fs');

// Lance un processus et appelle onJson pour chaque ligne JSON de sa sortie.
// source : 'moteur' | 'arbitre' | 'dessin' | 'sonde' → alimente le suivi de consommation (usage.js)
function spawnJsonl(cmd, args, { cwd, env, stdin, keepStdin, onJson, onExit, source }) {
  const tracker = {};
  const cleanEnv = { ...process.env, ...env };
  for (const k of Object.keys(cleanEnv)) if (k.startsWith('CLAUDECODE') || k === 'CLAUDE_CODE_ENTRYPOINT' || k === 'ELECTRON_RUN_AS_NODE') delete cleanEnv[k];
  const child = spawn(cmd, args, { cwd, env: cleanEnv, windowsHide: true, shell: /\.(cmd|bat)$/i.test(cmd) });
  let buf = '', err = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let ev; try { ev = JSON.parse(line); } catch { continue; }
      try { require('../usage').observe(ev, source, tracker); } catch {}
      try { onJson(ev); } catch {}
    }
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (d) => { err += d; if (err.length > 20000) err = err.slice(-10000); });
  child.on('error', (e) => onExit(-1, e.message));
  child.on('close', (code) => onExit(code, err.trim()));
  child.stdin.on('error', () => {});
  if (stdin != null) { child.stdin.write(stdin); }
  if (!keepStdin) child.stdin.end();
  return child;
}

// Trouve un exécutable : chemins candidats puis PATH (via where.exe).
function findExe(candidates, name) {
  for (const c of candidates) if (c && fs.existsSync(c)) return Promise.resolve(c);
  return new Promise((resolve) => {
    execFile('where.exe', [name], { windowsHide: true }, (e, out) => {
      if (e) return resolve(null);
      const lines = out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      resolve(lines.find((l) => /\.(exe|cmd)$/i.test(l)) || lines[0] || null);
    });
  });
}

function kill(child) {
  if (!child || child.exitCode != null) return;
  if (process.platform === 'win32') execFile('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true }, () => {});
  else child.kill();
}

module.exports = { spawnJsonl, findExe, kill };

// Commande réelle de la souris et du clavier (Windows), sans module natif :
// un PowerShell persistant compile une petite classe C# (SendInput) et exécute les ordres reçus ligne par ligne.
// Coordonnées en PIXELS PHYSIQUES de l'écran (le processus est « DPI aware »).
const { spawn } = require('child_process');

const CS = String.raw`
using System; using System.Runtime.InteropServices; using System.Threading;
public static class JarvisInput {
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
  [StructLayout(LayoutKind.Sequential)] struct POINT { public int X, Y; }
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] i, int size);
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public U u; }
  [StructLayout(LayoutKind.Explicit)] struct U { [FieldOffset(0)] public MI mi; [FieldOffset(0)] public KI ki; }
  [StructLayout(LayoutKind.Sequential)] struct MI { public int dx, dy; public uint data, flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct KI { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
  static void Send(INPUT x) { SendInput(1, new INPUT[] { x }, Marshal.SizeOf(typeof(INPUT))); }
  static void Mouse(uint flags, uint data) { var x = new INPUT(); x.type = 0; x.u.mi.flags = flags; x.u.mi.data = data; Send(x); }
  static bool Ext(int vk) { return (vk >= 0x21 && vk <= 0x28) || vk == 0x2D || vk == 0x2E || vk == 0x5B || vk == 0x5C || vk == 0xA3 || vk == 0xA5 || vk == 0x6F; }
  static void Key(int vk, bool up) { var x = new INPUT(); x.type = 1; x.u.ki.vk = (ushort)vk; x.u.ki.flags = (up ? 2u : 0u) | (Ext(vk) ? 1u : 0u); Send(x); }
  static void Char(char c) { foreach (bool up in new[] { false, true }) { var x = new INPUT(); x.type = 1; x.u.ki.scan = c; x.u.ki.flags = 4u | (up ? 2u : 0u); Send(x); } }
  static void Btn(string b, bool up) { uint f = b == "right" ? (up ? 0x10u : 0x08u) : b == "middle" ? (up ? 0x40u : 0x20u) : (up ? 0x04u : 0x02u); Mouse(f, 0); }

  // --- Surveillance : l'utilisateur reprend la main (touche, clic, molette ou curseur bougé à la main) ---
  // Hooks bas niveau : les entrées envoyées par nous portent le drapeau INJECTED et sont ignorées.
  delegate IntPtr HookProc(int code, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern IntPtr SetWindowsHookEx(int id, HookProc fn, IntPtr mod, uint thread);
  [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr h, int code, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern int GetMessage(out MSG m, IntPtr h, uint a, uint b);
  [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string n);
  [StructLayout(LayoutKind.Sequential)] struct MSG { public IntPtr hwnd; public uint message; public IntPtr w, l; public uint time; public int x, y; }
  [StructLayout(LayoutKind.Sequential)] struct MSLL { public int x, y; public uint data, flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct KBLL { public uint vk, scan, flags, time; public IntPtr extra; }
  [DllImport("user32.dll")] static extern bool UnhookWindowsHookEx(IntPtr h);
  [DllImport("user32.dll")] static extern bool PostThreadMessage(uint tid, uint msg, IntPtr w, IntPtr l);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] static extern bool PeekMessage(out MSG m, IntPtr h, uint a, uint b, uint remove);
  static HookProc kbProc, msProc; // gardés en vie (sinon le ramasse-miettes les supprime)
  // Les hooks ne sont installés QUE pendant que Lumen agit (armed), et retirés à la seconde où l'utilisateur reprend la main :
  // le reste du temps, la souris ne passe plus du tout par nous (aucun risque de saccade).
  static volatile bool armed = false, halted = false, btnHeld = false;
  static volatile string heldBtn = "left", userWhy = "";
  static volatile uint hookThreadId = 0;
  static volatile int busyUntil = 0, lastX = -99999, lastY = -99999;
  static readonly AutoResetEvent userEvt = new AutoResetEvent(false);
  static readonly ManualResetEvent hooksReady = new ManualResetEvent(false);
  static readonly object outLock = new object();
  static void Out(string s) { lock (outLock) { Console.WriteLine(s); Console.Out.Flush(); } }
  // Appelé DANS le hook : ne bloque jamais (pas d'écriture ici), on lève des drapeaux et on réveille le fil « Watch ».
  static void User(string why) { if (!armed) return; armed = false; halted = true; userWhy = why; userEvt.Set(); }
  // Fil séparé : prévient Lumen, retire les hooks, relâche un bouton que Lumen tiendrait encore (glisser interrompu).
  static void Watch() {
    while (true) {
      userEvt.WaitOne();
      StopHooks();
      if (btnHeld) { btnHeld = false; try { Btn(heldBtn, true); } catch {} }
      Out("USER " + userWhy);
    }
  }
  static void StartHooks() {
    if (hookThreadId != 0) return;
    hooksReady.Reset();
    var t = new Thread(Hooks); t.IsBackground = true; t.Start();
    hooksReady.WaitOne(1000);
  }
  static void StopHooks() { uint id = hookThreadId; if (id != 0) PostThreadMessage(id, 0x0012, IntPtr.Zero, IntPtr.Zero); } // WM_QUIT
  static IntPtr Kb(int code, IntPtr w, IntPtr l) {
    if (code >= 0 && armed) { var k = (KBLL)Marshal.PtrToStructure(l, typeof(KBLL));
      if ((k.flags & 0x10) == 0 && ((int)w == 0x100 || (int)w == 0x104)) User("key"); }
    return CallNextHookEx(IntPtr.Zero, code, w, l);
  }
  static IntPtr Ms(int code, IntPtr w, IntPtr l) {
    if (code >= 0 && armed) { var m = (MSLL)Marshal.PtrToStructure(l, typeof(MSLL)); int msg = (int)w;
      if ((m.flags & 0x03) == 0) {
        if (msg == 0x200) { // déplacement : seulement s'il s'éloigne nettement de là où nous l'avons mis
          if (Environment.TickCount - busyUntil > 0 && lastX > -99999 && (Math.Abs(m.x - lastX) > 14 || Math.Abs(m.y - lastY) > 14)) User("mouse");
        } else User("click");
      } else if (msg == 0x200) { lastX = m.x; lastY = m.y; }
    }
    return CallNextHookEx(IntPtr.Zero, code, w, l);
  }
  static void Hooks() {
    kbProc = Kb; msProc = Ms; IntPtr mod = GetModuleHandle(null);
    IntPtr hk = SetWindowsHookEx(13, kbProc, mod, 0), hm = SetWindowsHookEx(14, msProc, mod, 0);
    MSG m; PeekMessage(out m, IntPtr.Zero, 0, 0, 0); // crée la file de messages du fil (pour recevoir WM_QUIT), sans bloquer
    hookThreadId = GetCurrentThreadId(); hooksReady.Set();
    while (GetMessage(out m, IntPtr.Zero, 0, 0) > 0) { }
    UnhookWindowsHookEx(hk); UnhookWindowsHookEx(hm); hookThreadId = 0;
  }
  static void SetPos(int x, int y) { busyUntil = Environment.TickCount + 250; SetCursorPos(x, y); lastX = x; lastY = y; }

  public static void Run() {
    SetProcessDpiAwarenessContext((IntPtr)(-4));
    Console.OutputEncoding = new System.Text.UTF8Encoding(false); // accents des messages d'erreur
    var watch = new Thread(Watch); watch.IsBackground = true; watch.Start();
    string line;
    while ((line = Console.ReadLine()) != null) {
      string[] p = line.Split(' ');
      string err = "";
      try {
        // l'utilisateur a repris la main : tous les ordres déjà en file sont jetés (plus aucun mouvement, clic ni frappe)
        if (halted && p[1] != "arm") throw new Exception("arret : l'utilisateur a repris la main"); // sans accent : PowerShell 5 lit ce source en ANSI
        switch (p[1]) {
          case "arm": {
            POINT c; GetCursorPos(out c); lastX = c.X; lastY = c.Y; busyUntil = Environment.TickCount + 300;
            halted = false;
            if (p[2] == "1") { StartHooks(); armed = true; } else { armed = false; StopHooks(); }
            break; }
          case "move": SetPos(int.Parse(p[2]), int.Parse(p[3])); break;
          case "click": { SetPos(int.Parse(p[3]), int.Parse(p[4])); Thread.Sleep(40); int n = int.Parse(p[5]);
            for (int i = 0; i < n && !halted; i++) { Btn(p[2], false); Thread.Sleep(30); Btn(p[2], true); Thread.Sleep(60); } break; }
          case "down": heldBtn = p[2]; btnHeld = true; Btn(p[2], false); break;
          case "up": btnHeld = false; Btn(p[2], true); break;
          case "scroll": { SetPos(int.Parse(p[2]), int.Parse(p[3])); Thread.Sleep(30); Mouse(0x0800, unchecked((uint)int.Parse(p[4]))); break; }
          case "keys": { string[] k = p[2].Split(','); foreach (var v in k) { Key(int.Parse(v), false); Thread.Sleep(25); }
            for (int i = k.Length - 1; i >= 0; i--) { Key(int.Parse(k[i]), true); Thread.Sleep(15); } break; }
          case "text": { string t = System.Text.Encoding.UTF8.GetString(Convert.FromBase64String(p[2]));
            foreach (char c in t) { if (halted) break; if (c == '\n') { Key(0x0D, false); Key(0x0D, true); } else if (c == '\t') { Key(0x09, false); Key(0x09, true); } else if (c != '\r') Char(c); Thread.Sleep(8); } break; }
        }
      } catch (Exception e) { err = e.Message.Replace('\n', ' '); }
      Out(p[0] + " " + (err == "" ? "ok" : "err " + err));
    }
  }
}`;

// noms de touches → codes virtuels Windows
const VK = {
  ctrl: 0x11, control: 0x11, ctl: 0x11, shift: 0x10, maj: 0x10, alt: 0x12, win: 0x5B, windows: 0x5B, meta: 0x5B, cmd: 0x5B, super: 0x5B,
  enter: 0x0D, entree: 0x0D, return: 0x0D, tab: 0x09, esc: 0x1B, escape: 0x1B, echap: 0x1B, space: 0x20, espace: 0x20,
  backspace: 0x08, retour: 0x08, delete: 0x2E, del: 0x2E, suppr: 0x2E, insert: 0x2D, home: 0x24, end: 0x23, fin: 0x23,
  pageup: 0x21, pagedown: 0x22, up: 0x26, down: 0x28, left: 0x25, right: 0x27, haut: 0x26, bas: 0x28, gauche: 0x25, droite: 0x27,
  capslock: 0x14, printscreen: 0x2C, menu: 0x5D, volumeup: 0xAF, volumedown: 0xAE, mute: 0xAD, playpause: 0xB3, next: 0xB0, prev: 0xB1,
  plus: 0xBB, minus: 0xBD, comma: 0xBC, period: 0xBE,
};
for (let i = 1; i <= 24; i++) VK['f' + i] = 0x6F + i;
function parseCombo(combo) {
  return String(combo).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/\s*\+\s*/).filter(Boolean).map((k) => {
    if (VK[k] != null) return VK[k];
    if (/^[a-z0-9]$/.test(k)) return k.toUpperCase().charCodeAt(0);
    throw new Error(`touche inconnue : « ${k} »`);
  });
}

let ps = null, seq = 0, buf = '', onUser = null;
const waiting = new Map();
function proc() {
  if (ps && ps.exitCode == null) return ps;
  // le script va dans un fichier : l'entrée standard reste libre pour les ordres
  const file = require('path').join(require('os').tmpdir(), 'jarvis-input.ps1');
  require('fs').writeFileSync(file, `$ErrorActionPreference='Stop'\nAdd-Type -TypeDefinition @'\n${CS}\n'@\n[JarvisInput]::Run()\n`, 'utf8');
  ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file], { windowsHide: true });
  ps.stdout.setEncoding('utf8');
  ps.stdout.on('data', (d) => {
    buf += d; let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      const [id, status, ...rest] = line.split(' ');
      if (id === 'USER') { if (onUser) try { onUser(status); } catch {} continue; } // l'utilisateur a repris la main
      const w = waiting.get(id); if (!w) continue;
      waiting.delete(id); status === 'ok' ? w.resolve() : w.reject(new Error(rest.join(' ') || 'action impossible'));
    }
  });
  ps.stderr.on('data', () => {});
  ps.on('exit', () => { for (const w of waiting.values()) w.reject(new Error('commande clavier/souris arrêtée')); waiting.clear(); ps = null; });
  ps.stdin.on('error', () => {});
  return ps;
}
function cmd(...parts) {
  const p = proc(), id = String(++seq);
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    p.stdin.write([id, ...parts].join(' ') + '\n');
    setTimeout(() => { if (waiting.delete(id)) reject(new Error('action trop longue')); }, 20000);
  });
}

module.exports = {
  warm: () => { try { proc(); } catch {} },
  // surveillance de l'utilisateur (touche, clic, molette, curseur bougé à la main) : un seul signal par armement
  arm: (on) => cmd('arm', on ? 1 : 0).catch(() => {}),
  onUser: (fn) => { onUser = fn; },
  move: (x, y) => cmd('move', Math.round(x), Math.round(y)),
  click: (x, y, button = 'left', count = 1) => cmd('click', button, Math.round(x), Math.round(y), count),
  down: (button = 'left') => cmd('down', button),
  up: (button = 'left') => cmd('up', button),
  scroll: (x, y, notches) => cmd('scroll', Math.round(x), Math.round(y), Math.round(-notches * 120)),
  keys: (combo) => cmd('keys', parseCombo(combo).join(',')),
  text: (t) => cmd('text', Buffer.from(String(t), 'utf8').toString('base64')),
  stop: () => { if (ps) { try { ps.kill(); } catch {} ps = null; } },
  parseCombo,
};

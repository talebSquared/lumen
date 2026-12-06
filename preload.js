const { contextBridge, ipcRenderer } = require('electron');

const on = (ch) => (fn) => { const h = (_e, d) => fn(d); ipcRenderer.on(ch, h); return () => ipcRenderer.off(ch, h); };

contextBridge.exposeInMainWorld('lumen', {
  init: () => ipcRenderer.invoke('init'),
  say: (text) => ipcRenderer.invoke('say', text),
  stop: () => ipcRenderer.invoke('stop'),
  reset: () => ipcRenderer.invoke('reset'),
  setConfig: (patch) => ipcRenderer.invoke('set-config', patch),
  transcribe: (float32, interim) => ipcRenderer.invoke('stt', float32.buffer, !!interim),
  speak: (text) => ipcRenderer.invoke('tts', text),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  openFolder: () => ipcRenderer.invoke('open-folder'),
  onEngine: on('engine'),
  onUi: on('ui'),
  onWork: on('work'),
  uiAck: (reqId, ok, error, message) => ipcRenderer.send('ui-ack', { reqId, ok, error, message }),
  onFiles: on('files'),
  onSttStatus: on('stt-status'),
  onMicToggle: on('mic-toggle'),
  onDraw: on('draw'),
  onHush: on('hush'),
  usage: () => ipcRenderer.invoke('usage'),
  usageRefresh: () => ipcRenderer.invoke('usage-refresh'),
  onUsage: on('usage'),
  caption: (t) => ipcRenderer.send('caption', t),
  orbLevel: (l) => ipcRenderer.send('orb-level', l),
  geminiKey: (key) => ipcRenderer.invoke('gemini-key', key), // undefined → état ; chaîne → enregistre (vide = retire)
  onUpdate: on('update'),
  installUpdate: () => ipcRenderer.invoke('install-update'),
});

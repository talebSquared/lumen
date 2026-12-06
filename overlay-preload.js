// Pont minimal de la fenêtre « orbe sur le bureau ».
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('orb', {
  on: (fn) => ipcRenderer.on('orb', (_e, m) => fn(m)),
  reply: (id) => ipcRenderer.send('orb-reply', id),
  state: (s) => ipcRenderer.send('orb-state', s),
  home: () => ipcRenderer.send('orb-home'),
});

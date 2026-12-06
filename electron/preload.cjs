const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('inselsturm', {
  startServer: () => ipcRenderer.invoke('server-start'),
  startTunnel: () => ipcRenderer.invoke('tunnel-start'),
  onTunnelProgress: (fn) => ipcRenderer.on('tunnel-progress', (_e, text) => fn(text)),
});

const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('inselsturm', { startServer: () => ipcRenderer.invoke('server-start') });

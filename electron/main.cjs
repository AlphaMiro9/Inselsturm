// Inselsturm als Windows-App
const { app, BrowserWindow, ipcMain, Menu } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

let server = null;

function createWindow() {
  const win = new BrowserWindow({
    width: 1600, height: 900, minWidth: 1024, minHeight: 640,
    backgroundColor: '#0b1630', title: 'Inselsturm', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false },
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  // F11 = Vollbild
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
  });
}

// Mehrspieler-Server direkt aus der App starten
ipcMain.handle('server-start', async () => {
  if (server) return { ok: true, addresses: server.addresses };
  try {
    const mod = await import(pathToFileURL(path.join(__dirname, '..', 'server', 'server.js')).href);
    const s = mod.startServer({ port: 5290, log: (...a) => console.log(...a) });
    await s.ready;
    server = s;
    return { ok: true, addresses: server.addresses };
  } catch (e) {
    return { ok: false, error: e.code === 'EADDRINUSE' ? 'Port 5290 ist schon belegt – läuft der Server schon? Dann einfach VERBINDEN drücken.' : String(e.message || e) };
  }
});

app.whenReady().then(createWindow);
app.on('window-all-closed', () => { server?.close(); app.quit(); });

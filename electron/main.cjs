// Inselsturm als Windows-App
const { app, BrowserWindow, ipcMain, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const PORT = 5290;
// Offizielles Tunnel-Programm von Cloudflare (läuft auch auf ARM-PCs)
const CLOUDFLARED_URL = 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe';

let server = null;
let tunnel = null; // { proc, host }
let win = null;

function createWindow() {
  win = new BrowserWindow({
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

const progress = (text) => win?.webContents.send('tunnel-progress', text);

async function startLocalServer() {
  if (server) return server;
  const mod = await import(pathToFileURL(path.join(__dirname, '..', 'server', 'server.js')).href);
  const s = mod.startServer({ port: PORT, log: (...a) => console.log(...a) });
  await s.ready;
  server = s;
  return server;
}

// Mehrspieler-Server direkt aus der App starten (Heimnetz)
ipcMain.handle('server-start', async () => {
  try {
    const s = await startLocalServer();
    return { ok: true, addresses: s.addresses };
  } catch (e) {
    return { ok: false, error: e.code === 'EADDRINUSE' ? `Port ${PORT} ist schon belegt – läuft der Server schon? Dann einfach VERBINDEN drücken.` : String(e.message || e) };
  }
});

// Tunnel-Programm beim ersten Mal herunterladen
async function ensureCloudflared() {
  const file = path.join(app.getPath('userData'), 'cloudflared.exe');
  if (fs.existsSync(file) && fs.statSync(file).size > 1e6) return file;
  progress('Lade das Tunnel-Programm von Cloudflare (einmalig, ca. 50 MB) …');
  const res = await fetch(CLOUDFLARED_URL);
  if (!res.ok || !res.body) throw new Error('Download fehlgeschlagen (' + res.status + ')');
  const total = +res.headers.get('content-length') || 0;
  const tmp = file + '.part';
  const out = fs.createWriteStream(tmp);
  let got = 0, lastPct = -1;
  for await (const chunk of res.body) {
    out.write(chunk);
    got += chunk.length;
    const pct = total ? Math.floor((got / total) * 100) : 0;
    if (pct !== lastPct && pct % 5 === 0) { lastPct = pct; progress(`Lade das Tunnel-Programm … ${pct} %`); }
  }
  await new Promise((r, j) => out.end((e) => (e ? j(e) : r())));
  fs.renameSync(tmp, file);
  return file;
}

// Server übers Internet freigeben (Cloudflare-Schnelltunnel, ohne Konto)
ipcMain.handle('tunnel-start', async () => {
  if (tunnel?.host) return { ok: true, host: tunnel.host };
  try {
    try { await startLocalServer(); } catch (e) { if (e.code !== 'EADDRINUSE') throw e; } // läuft schon = gut
    const exe = await ensureCloudflared();
    progress('Öffne den Tunnel ins Internet …');
    const proc = spawn(exe, ['tunnel', '--no-autoupdate', '--url', `http://localhost:${PORT}`], { windowsHide: true });
    tunnel = { proc, host: null };
    const host = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Der Tunnel hat nicht geantwortet (keine Internetverbindung?)')), 45000);
      const look = (buf) => {
        const m = /https:\/\/([a-z0-9-]+\.trycloudflare\.com)/i.exec(buf.toString());
        if (m) { clearTimeout(timer); resolve(m[1]); }
      };
      proc.stdout.on('data', look);
      proc.stderr.on('data', look);
      proc.on('exit', (code) => { clearTimeout(timer); reject(new Error('Tunnel-Programm beendet (Code ' + code + ')')); });
    });
    tunnel.host = host;
    proc.on('exit', () => { tunnel = null; progress('Der Internet-Tunnel wurde geschlossen.'); });
    return { ok: true, host };
  } catch (e) {
    tunnel?.proc?.kill();
    tunnel = null;
    return { ok: false, error: String(e.message || e) };
  }
});

app.whenReady().then(createWindow);
app.on('window-all-closed', () => { tunnel?.proc?.kill(); server?.close(); app.quit(); });

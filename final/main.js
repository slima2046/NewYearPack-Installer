'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { install, resolveFabric } = require('./src/installer');
const { detect, classify, expand } = require('./src/launchers');

const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'manifest.json'), 'utf8'));
const allowedPaths = new Set();
let win = null;
let running = false;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

function createWindow() {
  Menu.setApplicationMenu(null);
  win = new BrowserWindow({
    width: 1024,
    height: 576,
    useContentSize: true,
    resizable: false,
    maximizable: false,
    frame: false,
    show: false,
    backgroundColor: '#040906',
    title: 'New Year Pack // Installer',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: !app.isPackaged
    }
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

if (gotLock) app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());

const asset = (n) => path.join(__dirname, 'assets', n).replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep);
const freesmInstalled = () =>
  fs.existsSync(path.join(process.env.LOCALAPPDATA || '', 'Programs', 'FreesmLauncher', 'freesmlauncher.exe')) ||
  fs.existsSync(path.join(process.env.APPDATA || '', 'FreesmLauncher', 'freesmlauncher.cfg'));

// установщик запускается с обычным окном, чтобы человек видел, что ставит
const runFreesm = () => new Promise((resolve) => {
  execFile(asset('freesm-setup.exe'), [], (err) => resolve(err));
});

async function createInstance(gameDir) {
  const root = path.dirname(gameDir);
  if (fs.existsSync(path.join(root, 'instance.cfg'))) return null;
  const { loaderVersion } = await resolveFabric(manifest.minecraft);
  fs.mkdirSync(gameDir, { recursive: true });
  fs.writeFileSync(path.join(root, 'instance.cfg'), '[General]\nInstanceType=OneSix\nname=' + manifest.name + '\n');
  fs.writeFileSync(path.join(root, 'mmc-pack.json'), JSON.stringify({
    formatVersion: 1,
    components: [
      { uid: 'net.minecraft', version: manifest.minecraft, important: true },
      { uid: 'net.fabricmc.fabric-loader', version: loaderVersion }
    ]
  }, null, 2));
  return root;
}

ipcMain.handle('init', () => ({
  freesmInstalled: freesmInstalled(),
  mascot: fs.existsSync(asset('mascot.glb')) ? fs.readFileSync(asset('mascot.glb')).toString('base64') : null,
  name: manifest.name,
  minecraft: manifest.minecraft,
  loader: manifest.loader,
  mods: manifest.mods,
  shader: manifest.shaders.map((x) => x.name).join(', '),
  targets: detect(manifest.minecraft)
}));

ipcMain.handle('pick-folder', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Выбери папку игры (где лежит mods) или .minecraft',
    properties: ['openDirectory', 'createDirectory']
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const dir = r.filePaths[0];
  const found = expand(dir, manifest.minecraft);
  if (found.length) return found;
  const mode = classify(dir);
  return [{
    id: 'custom:' + dir,
    label: 'Своя папка',
    note: mode === 'vanilla' ? 'Похоже на папку .minecraft: можно поставить и Fabric' : 'Только моды и шейдеры',
    gameDir: dir,
    mode,
    exists: true
  }];
});

ipcMain.handle('install', async (_e, opts) => {
  if (running) return { ok: false, error: 'Установка уже идёт.' };
  running = true;
  let created = null;
  const send = (ev) => {
    if (win && !win.isDestroyed()) win.webContents.send('install-event', ev);
  };
  try {
    if (opts.freesm) {
      send({ type: 'freesm' });
      const err = await runFreesm();
      send({ type: 'log', level: err ? 'warn' : 'ok', text: err ? 'Freesm Launcher не установлен (отменено или ошибка), продолжаю с модами' : 'Freesm Launcher установлен' });
    }
    if (opts.create) created = await createInstance(String(opts.gameDir));
    const summary = await install(
      {
        gameDir: String(opts.gameDir || ''),
        mode: opts.mode === 'vanilla' ? 'vanilla' : 'instance',
        fabric: !!opts.fabric,
        shader: !!opts.shader
      },
      {
        manifest: {
          ...manifest,
          mods: manifest.mods.filter((x) => {
            const off = opts.exclude || [];
            const needed = manifest.mods.some((y) => !off.includes(y.name) && (y.needs || []).includes(x.name));
            return x.lib || needed || !off.includes(x.name);
          })
        },
        assetsDir: path.join(__dirname, 'assets'),
        desktopDir: app.getPath('desktop')
      },
      (ev) => {
        if (win && !win.isDestroyed()) win.webContents.send('install-event', ev);
      }
    );
    allowedPaths.add(summary.modsDir);
    if (summary.backupDir) allowedPaths.add(summary.backupDir);
    return { ok: true, summary };
  } catch (e) {
    if (created) fs.rmSync(created, { recursive: true, force: true });
    return { ok: false, error: e.message || String(e) };
  } finally {
    running = false;
  }
});

ipcMain.handle('open-path', async (_e, p) => {
  if (!allowedPaths.has(p)) return false;
  await shell.openPath(p);
  return true;
});

ipcMain.on('win', (_e, cmd) => {
  if (!win) return;
  if (cmd === 'minimize') win.minimize();
  if (cmd === 'close') win.close();
});

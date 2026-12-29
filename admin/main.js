'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { install, resolveFabric } = require('./src/installer');
const { build, idOf } = require('./src/pack');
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

// Собранный exe хранит свой набор в папке рядом с собой; при запуске из исходников правится assets
const bundledDir = () => path.dirname(asset('mods'));
const packDir = () => app.isPackaged
  ? path.join(process.env.PORTABLE_EXECUTABLE_DIR || app.getPath('userData'), 'NewYearPack-mods')
  : bundledDir();
const activeDir = () => (fs.existsSync(path.join(packDir(), 'mods')) ? packDir() : bundledDir());
const pack = () => build(activeDir(), manifest);

function editableDir() {
  const dir = packDir();
  if (!fs.existsSync(path.join(dir, 'mods'))) {
    for (const sub of ['mods', 'shaders']) fs.cpSync(path.join(bundledDir(), sub), path.join(dir, sub), { recursive: true });
  }
  return dir;
}

ipcMain.handle('admin', async (_e, action, name) => {
  if (running) return null;
  let note = '';
  try {
    if (action === 'add') {
      const r = await dialog.showOpenDialog(win, {
        title: 'Добавить моды (.jar) или шейдеры (.zip)',
        properties: ['openFile', 'multiSelections'],
        filters: [{ name: 'Моды и шейдеры', extensions: ['jar', 'zip'] }]
      });
      for (const src of r.canceled ? [] : r.filePaths) {
        const jar = /\.jar$/i.test(src);
        const id = jar && idOf(src);
        if (jar && !id) { note = path.basename(src) + ': это не Fabric-мод'; continue; }
        const dir = path.join(editableDir(), jar ? 'mods' : 'shaders');
        fs.mkdirSync(dir, { recursive: true });
        const target = path.join(dir, path.basename(src));
        if (path.resolve(src) === path.resolve(target)) continue;
        fs.copyFileSync(src, target);
        // новая версия мода заменяет старую
        if (jar) for (const f of fs.readdirSync(dir)) {
          const old = path.join(dir, f);
          if (old !== target && /\.jar$/i.test(f) && idOf(old) === id) fs.rmSync(old);
        }
      }
    }
    if (action === 'remove') {
      const sub = /\.jar$/i.test(name) ? 'mods' : 'shaders';
      fs.rmSync(path.join(editableDir(), sub, path.basename(name)), { force: true });
    }
    if (action === 'reset' && app.isPackaged) fs.rmSync(packDir(), { recursive: true, force: true });
  } catch (e) {
    note = e.message;
  }
  const { manifest: m, problems } = pack();
  return { mods: m.mods, shaders: m.shaders, problems: note ? [note, ...problems] : problems, dir: activeDir(), packaged: app.isPackaged };
});

ipcMain.handle('init', () => ({
  freesmInstalled: freesmInstalled(),
  mascot: fs.existsSync(asset('mascot.glb')) ? fs.readFileSync(asset('mascot.glb')).toString('base64') : null,
  name: manifest.name,
  minecraft: manifest.minecraft,
  loader: manifest.loader,
  mods: pack().manifest.mods,
  shader: pack().manifest.shaders.map((x) => x.name).join(', '),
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
    const { manifest: current, problems } = pack();
    if (problems.length) throw new Error('Проблема в наборе модов:\n' + problems.join('\n'));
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
          ...current,
          mods: current.mods.filter((x) => {
            const off = opts.exclude || [];
            const needed = current.mods.some((y) => !off.includes(y.name) && (y.needs || []).includes(x.name));
            return x.lib || needed || !off.includes(x.name);
          })
        },
        assetsDir: activeDir(),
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

'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

function isDir(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch (e) {
    return false;
  }
}

function subdirs(p) {
  try {
    return fs
      .readdirSync(p, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
  } catch (e) {
    return [];
  }
}

function has(p, name) {
  return fs.existsSync(path.join(p, name));
}

// Определяет, похожа ли папка на корень .minecraft (можно ставить Fabric) или на папку инстанса (только моды).
function classify(dir) {
  return isDir(path.join(dir, 'versions')) || has(dir, 'launcher_profiles.json') ? 'vanilla' : 'instance';
}

function cfgValue(file, key) {
  try {
    const m = fs.readFileSync(file, 'utf8').match(new RegExp('^' + key + '=(.*)$', 'm'));
    return m ? m[1].trim() : null;
  } catch (e) {
    return null;
  }
}

function instanceTarget(root, launcher, mcVersion) {
  const gd = isDir(path.join(root, 'minecraft')) ? path.join(root, 'minecraft') : path.join(root, '.minecraft');
  let comps = [];
  try {
    comps = JSON.parse(fs.readFileSync(path.join(root, 'mmc-pack.json'), 'utf8')).components || [];
  } catch (e) { /* не MultiMC-формат */ }
  const ver = (comps.find((c) => c.uid === 'net.minecraft') || {}).version;
  const fabric = comps.some((c) => c.uid === 'net.fabricmc.fabric-loader');
  const ok = ver === mcVersion && fabric;
  return {
    id: 'inst:' + root,
    label: launcher + ': ' + (cfgValue(path.join(root, 'instance.cfg'), 'name') || path.basename(root)),
    note: ok
      ? 'Подходит: Minecraft ' + ver + ' + Fabric'
      : 'ВНИМАНИЕ: в инстансе Minecraft ' + (ver || '?') + (fabric ? ' + Fabric' : ' без Fabric') + '. Нужен ' + mcVersion + ' + Fabric, создай такой в лаунчере.',
    gameDir: gd,
    mode: 'instance',
    exists: true,
    score: (/freesm/i.test(launcher) ? 3 : 0) + (ok ? 4 : 0)
  };
}

function instancesIn(dir, launcher, mcVersion) {
  return subdirs(dir)
    .map((n) => path.join(dir, n))
    .filter((r) => has(r, 'instance.cfg'))
    .map((r) => instanceTarget(r, launcher, mcVersion));
}

// корень лаунчера: *.cfg может задавать свою папку инстансов (InstanceDir)
function scanRoot(dir, mcVersion) {
  let cfg = null;
  try {
    cfg = fs.readdirSync(dir).find((f) => /(launcher|multimc|polymc)\.cfg$/i.test(f));
  } catch (e) {
    return [];
  }
  const custom = cfg && cfgValue(path.join(dir, cfg), 'InstanceDir');
  return instancesIn(path.resolve(dir, custom || 'instances'), path.basename(dir), mcVersion);
}

// ручной выбор: инстанс, папка instances или корень (в т.ч. портативного) лаунчера
function expand(dir, mcVersion) {
  if (has(dir, 'instance.cfg')) return [instanceTarget(dir, 'Инстанс', mcVersion)];
  const list = instancesIn(dir, 'Инстанс', mcVersion);
  return list.length ? list : scanRoot(dir, mcVersion);
}

function detect(mcVersion) {
  const appdata = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const targets = [];

  // 1. Стандартная папка .minecraft: официальный лаунчер, TLauncher, Legacy Launcher, SKLauncher и т.п.
  const mc = path.join(appdata, '.minecraft');
  const hints = [];
  if (has(mc, 'launcher_profiles.json') && (has(mc, 'launcher_msa_credentials.bin') || has(mc, 'launcher_accounts.json') || has(mc, 'launcher_accounts_microsoft_store.json'))) {
    hints.push('официальный лаунчер');
  }
  const markers = new Set([...subdirs(appdata), ...subdirs(local)].map((n) => n.toLowerCase()));
  if (has(mc, 'tlauncher_profiles.json') || [...markers].some((n) => /tlauncher/.test(n))) hints.push('TLauncher');
  if ([...markers].some((n) => /legacy.?launcher|llauncher/.test(n))) hints.push('Legacy Launcher');
  if ([...markers].some((n) => /sklauncher/.test(n))) hints.push('SKLauncher');
  targets.push({
    id: 'dotminecraft',
    label: 'Стандартная папка .minecraft',
    note: hints.length
      ? 'Найдено: ' + hints.join(', ')
      : 'Подходит для официального лаунчера, TLauncher, Legacy Launcher и большинства других',
    gameDir: mc,
    mode: 'vanilla',
    exists: isDir(mc),
    score: 1
  });

  // 2. Freesm / Prism / PolyMC и другие форки MultiMC: ищем по структуре, а не по названию папки
  for (const base of [appdata, local]) {
    for (const name of subdirs(base)) targets.push(...scanRoot(path.join(base, name), mcVersion));
  }

  if (!targets.some((t) => t.score >= 7)) {
    targets.push({
      id: 'freesm-new',
      label: 'Freesm Launcher: создать инстанс «Новогодняя сборка»',
      note: 'Инстанс Minecraft ' + mcVersion + ' + Fabric будет создан сам',
      gameDir: path.join(appdata, 'FreesmLauncher', 'instances', 'NewYearPack', 'minecraft'),
      mode: 'instance', exists: true, create: true, score: 5
    });
  }

  // 3. Modrinth App
  const mrProfiles = path.join(appdata, 'ModrinthApp', 'profiles');
  for (const name of subdirs(mrProfiles)) {
    targets.push({
      id: 'modrinth:' + name,
      label: 'Modrinth App: ' + name,
      note: 'Только моды и шейдеры. Загрузчик Fabric выбирается в настройках профиля.',
      gameDir: path.join(mrProfiles, name),
      mode: 'instance',
      exists: true
    });
  }

  // 4. CurseForge
  const cf = path.join(os.homedir(), 'curseforge', 'minecraft', 'Instances');
  for (const name of subdirs(cf)) {
    targets.push({
      id: 'curseforge:' + name,
      label: 'CurseForge: ' + name,
      note: 'Только моды и шейдеры. Загрузчик Fabric выбирается в настройках профиля.',
      gameDir: path.join(cf, name),
      mode: 'instance',
      exists: true
    });
  }

  return targets.sort((a, b) => (b.score || 0) - (a.score || 0));
}

module.exports = { detect, classify, expand };

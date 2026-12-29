'use strict';
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');

const UA = 'NewYearPack-Installer/1.0 (minecraft modpack for friends)';
const cfg = () => ({
  api: process.env.NYP_MODRINTH_API || 'https://api.modrinth.com/v2',
  fabric: process.env.NYP_FABRIC_META || 'https://meta.fabricmc.net/v2',
  mojang:
    process.env.NYP_MOJANG_MANIFEST ||
    'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const enc = encodeURIComponent;
const mb = (n) => (n / 1048576).toFixed(1);

class UserError extends Error {}

function explain(e) {
  if (e instanceof UserError) return e.message;
  const code = e && e.code;
  if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') {
    return 'Файл занят или нет доступа к папке. Закрой Minecraft и лаунчер и запусти установку ещё раз. (' + (e.path || code) + ')';
  }
  if (code === 'ENOSPC') return 'Не хватает места на диске.';
  if (e && /fetch failed|ENOTFOUND|ECONNRESET|ETIMEDOUT|ECONNREFUSED|aborted|timeout/i.test(String(e.message) + String(e.cause && e.cause.code))) {
    return 'Нет соединения с интернетом или сервер не отвечает. Проверь сеть/VPN и повтори.';
  }
  return (e && e.message) || String(e);
}

async function http(url, { method = 'GET', json, raw = false, allow404 = false, tries = 3, timeout = 30000 } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const headers = { 'User-Agent': UA, Accept: 'application/json' };
      if (json !== undefined) headers['Content-Type'] = 'application/json';
      const res = await fetch(url, {
        method,
        headers,
        body: json !== undefined ? JSON.stringify(json) : undefined,
        signal: AbortSignal.timeout(timeout)
      });
      if (res.status === 404 && allow404) return null;
      if (!res.ok) {
        const err = new Error('HTTP ' + res.status + ' ' + url);
        err.fatal = res.status < 500 && res.status !== 429;
        throw err;
      }
      return raw ? await res.text() : await res.json();
    } catch (e) {
      last = e;
      if (e.fatal) break;
      await sleep(700 * (i + 1));
    }
  }
  throw last;
}

async function resolveFabric(mc) {
  const { fabric } = cfg();
  const list = await http(fabric + '/versions/loader/' + enc(mc), { allow404: true });
  if (!Array.isArray(list) || !list.length) {
    throw new UserError('Fabric пока не поддерживает Minecraft ' + mc + '. Сними галочку "Установить Fabric", если он уже есть в лаунчере.');
  }
  const pick = list.find((x) => x.loader && x.loader.stable) || list[0];
  const loaderVersion = pick.loader.version;
  const profileText = await http(
    fabric + '/versions/loader/' + enc(mc) + '/' + enc(loaderVersion) + '/profile/json',
    { raw: true }
  );
  const profile = JSON.parse(profileText);
  if (!profile.id) throw new UserError('Некорректный профиль Fabric');
  return { id: profile.id, loaderVersion, profileText };
}

async function resolveVanilla(mc, gameDir) {
  const { mojang } = cfg();
  const jsonPath = path.join(gameDir, 'versions', mc, mc + '.json');
  const jarPath = path.join(gameDir, 'versions', mc, mc + '.jar');
  const haveJson = fs.existsSync(jsonPath);
  const haveJar = fs.existsSync(jarPath);
  if (haveJson && haveJar) return { have: true };
  const manifest = await http(mojang);
  const v = (manifest.versions || []).find((x) => x.id === mc);
  if (!v) return { missing: true };
  const jsonText = await http(v.url, { raw: true });
  const meta = JSON.parse(jsonText);
  const client = meta.downloads && meta.downloads.client;
  if (!client) return { missing: true };
  return { jsonText, jsonPath, jarPath, haveJar, client };
}

/* ---------- загрузка ---------- */

async function downloadFile(item, dest, onBytes) {
  let last;
  for (let attempt = 0; attempt < 3; attempt++) {
    let counted = 0;
    try {
      const res = await fetch(item.url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(120000) });
      if (!res.ok || !res.body) throw new Error('HTTP ' + res.status);
      const algo = item.sha512 ? 'sha512' : item.sha1 ? 'sha1' : null;
      const hash = algo ? crypto.createHash(algo) : null;
      const out = fs.createWriteStream(dest + '.part');
      const src = Readable.fromWeb(res.body);
      src.on('data', (chunk) => {
        if (hash) hash.update(chunk);
        counted += chunk.length;
        onBytes(chunk.length);
      });
      await pipeline(src, out);
      if (hash) {
        const got = hash.digest('hex');
        const want = algo === 'sha512' ? item.sha512 : item.sha1;
        if (got !== want) throw new Error('не совпала контрольная сумма');
      }
      await fsp.rename(dest + '.part', dest);
      return;
    } catch (e) {
      last = e;
      onBytes(-counted);
      await fsp.rm(dest + '.part', { force: true });
      await sleep(800 * (attempt + 1));
    }
  }
  throw new UserError('Не удалось скачать ' + item.name + ': ' + explain(last));
}

async function pool(list, limit, worker) {
  let idx = 0;
  let stop = false;
  const runners = Array.from({ length: Math.min(limit, list.length) }, async () => {
    while (!stop && idx < list.length) {
      const i = idx++;
      try {
        await worker(list[i], i);
      } catch (e) {
        stop = true;
        throw e;
      }
    }
  });
  await Promise.all(runners);
}

/* ---------- файловые операции ---------- */

async function moveFile(src, dst) {
  try {
    await fsp.rename(src, dst);
  } catch (e) {
    if (e.code === 'EXDEV') {
      await fsp.copyFile(src, dst);
      await fsp.unlink(src);
    } else throw e;
  }
}

async function backupOldMods(modsDir, backupDir, moves, keep) {
  let names = [];
  try {
    names = (await fsp.readdir(modsDir, { withFileTypes: true }))
      .filter((d) => d.isFile() && /\.jar$/i.test(d.name))
      .map((d) => d.name);
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  let movedCount = 0;
  for (const name of names) {
    if (keep && keep.has(name.toLowerCase())) continue;
    const src = path.join(modsDir, name);
    await fsp.mkdir(backupDir, { recursive: true });
    let dst = path.join(backupDir, name);
    let n = 1;
    let dup = false;
    while (fs.existsSync(dst)) {
      const a = await fsp.stat(src);
      const b = await fsp.stat(dst);
      if (a.size === b.size) {
        dup = true;
        break;
      }
      dst = path.join(backupDir, n++ + '_' + name);
    }
    if (dup) {
      await fsp.unlink(src);
      continue;
    }
    await moveFile(src, dst);
    moves.push({ from: src, to: dst });
    movedCount++;
  }
  return movedCount;
}

async function upsertLauncherProfile(gameDir, versionId, name, emit) {
  const file = path.join(gameDir, 'launcher_profiles.json');
  if (!fs.existsSync(file)) return false;
  try {
    const text = await fsp.readFile(file, 'utf8');
    const data = JSON.parse(text);
    if (!data.profiles || typeof data.profiles !== 'object') data.profiles = {};
    const bak = file + '.nyp-backup';
    if (!fs.existsSync(bak)) await fsp.writeFile(bak, text);
    const now = new Date().toISOString();
    data.profiles.newyearpack = {
      name,
      type: 'custom',
      created: (data.profiles.newyearpack && data.profiles.newyearpack.created) || now,
      lastUsed: now,
      icon: 'Furnace',
      lastVersionId: versionId
    };
    await fsp.writeFile(file, JSON.stringify(data, null, 2));
    return true;
  } catch (e) {
    emit({ type: 'log', level: 'warn', text: 'launcher_profiles.json не обновлён (' + explain(e) + '): выбери версию ' + versionId + ' в лаунчере вручную' });
    return false;
  }
}

/* ---------- главный сценарий ---------- */

async function install(opts, ctx, emitRaw) {
  const { manifest, desktopDir } = ctx;
  const mc = manifest.minecraft;
  const gameDir = opts.gameDir;
  const wantFabric = !!opts.fabric && opts.mode === 'vanilla';
  const wantShader = !!opts.shader;
  const TOTAL_STAGES = 5;

  let lastProgress = 0;
  const emit = (ev) => {
    if (ev.type === 'progress') {
      const now = Date.now();
      if (now - lastProgress < 80 && !ev.force) return;
      lastProgress = now;
    }
    emitRaw(ev);
  };
  const stage = (i, title) => emit({ type: 'stage', index: i, total: TOTAL_STAGES, title });
  const log = (level, text) => emit({ type: 'log', level, text });

  const moves = [];
  const copied = [];
  const verify = [];
  const writtenExtra = [];
  const stageDir = path.join(os.tmpdir(), 'NewYearPack-' + Date.now());

  try {
    /* 1. подготовка */
    stage(1, 'Проверка папки игры');
    if (!gameDir) throw new UserError('Не выбрана папка игры.');
    await fsp.mkdir(gameDir, { recursive: true });
    const probe = path.join(gameDir, '.nyp-write-test');
    await fsp.writeFile(probe, 'ok');
    await fsp.rm(probe, { force: true });
    await fsp.mkdir(stageDir, { recursive: true });
    log('ok', 'папка игры: ' + gameDir);

    /* 2. подбор версий */
    stage(2, 'Подготовка Minecraft ' + mc);
    const skipped = [];
    const items = manifest.mods.map((m) => {
      const local = path.join(ctx.assetsDir, 'mods', m.file);
      if (!fs.existsSync(local)) throw new UserError('В установщике нет файла ' + m.file);
      return { name: m.name, filename: m.file, size: fs.statSync(local).size, kind: m.lib ? 'lib' : 'mod', local };
    });
    let fabricInfo = null;
    let vanilla = null;
    if (wantFabric) {
      fabricInfo = await resolveFabric(mc);
      log('ok', 'Fabric Loader ' + fabricInfo.loaderVersion);
      vanilla = await resolveVanilla(mc, gameDir);
      if (vanilla.missing) log('warn', 'Minecraft ' + mc + ' не найден в манифесте Mojang: лаунчер скачает его сам');
    }

    const downloads = items.map((it) => ({ ...it, dest: path.join(stageDir, it.filename), group: it.kind }));
    if (vanilla && vanilla.client) {
      if (!vanilla.haveJar) {
        downloads.push({
          name: 'Minecraft ' + mc + ' (клиент)',
          kind: 'lib',
          filename: mc + '.jar',
          url: vanilla.client.url,
          size: vanilla.client.size || 0,
          sha1: vanilla.client.sha1,
          dest: path.join(stageDir, '_vanilla_' + mc + '.jar'),
          vanillaJar: true
        });
      }
    }

    const totals = {
      mod: downloads.filter((d) => d.kind === 'mod').length,
      lib: downloads.filter((d) => d.kind === 'lib').length,
      bytes: downloads.reduce((s, d) => s + (d.size || 0), 0)
    };
    log('ok', 'к загрузке: ' + totals.mod + ' мод., ' + totals.lib + ' библ., ' + mb(totals.bytes) + ' МБ');

    /* 3. загрузка */
    stage(3, 'Копирование модов и библиотек');
    const done = { mod: 0, lib: 0, bytes: 0 };
    const t0 = Date.now();
    const pushProgress = (current, force) => {
      const sec = Math.max((Date.now() - t0) / 1000, 0.5);
      emit({
        type: 'progress',
        force: !!force,
        mods: { done: done.mod, total: totals.mod },
        libs: { done: done.lib, total: totals.lib },
        files: { done: done.mod + done.lib, total: totals.mod + totals.lib },
        bytes: { done: Math.max(done.bytes, 0), total: totals.bytes },
        speed: done.bytes / sec,
        current
      });
    };
    pushProgress('', true);
    await pool(downloads, 3, async (d) => {
      pushProgress(d.name);
      if (d.local) {
        await fsp.copyFile(d.local, d.dest);
        done.bytes += d.size;
      } else {
        await downloadFile(d, d.dest, (n) => {
          done.bytes += n;
          pushProgress(d.name);
        });
      }
      done[d.kind]++;
      log('ok', d.name + (d.version ? ' ' + d.version : '') + '  ' + (d.size ? mb(d.size) + ' МБ' : ''));
      pushProgress(d.name, true);
    });

    /* 4. установка */
    stage(4, 'Установка файлов');
    const modsDir = path.join(gameDir, 'mods');
    await fsp.mkdir(modsDir, { recursive: true });
    const backupDir = path.join(desktopDir, 'Перенесённые моды');
    const keep = new Set(downloads.filter((x) => !x.vanillaJar).map((x) => x.filename.toLowerCase()));
    const movedCount = await backupOldMods(modsDir, backupDir, moves, keep);
    if (movedCount) log('warn', 'старых модов перенесено на рабочий стол: ' + movedCount);
    else log('ok', 'старых модов в папке mods не было');

    for (const d of downloads.filter((x) => !x.vanillaJar)) {
      const target = path.join(modsDir, d.filename);
      const existed = fs.existsSync(target);
      await fsp.copyFile(d.dest, target);
      if (!existed) copied.push(target);
      verify.push(target);
    }
    log('ok', 'моды и библиотеки скопированы в mods');

    let fabricId = null;
    if (fabricInfo) {
      fabricId = fabricInfo.id;
      const vdir = path.join(gameDir, 'versions', fabricId);
      await fsp.mkdir(vdir, { recursive: true });
      const fjson = path.join(vdir, fabricId + '.json');
      await fsp.writeFile(fjson, fabricInfo.profileText);
      writtenExtra.push(fjson);
      if (vanilla && vanilla.client) {
        await fsp.mkdir(path.dirname(vanilla.jsonPath), { recursive: true });
        if (!fs.existsSync(vanilla.jsonPath)) {
          await fsp.writeFile(vanilla.jsonPath, vanilla.jsonText);
          writtenExtra.push(vanilla.jsonPath);
        }
        if (!vanilla.haveJar) {
          await fsp.copyFile(path.join(stageDir, '_vanilla_' + mc + '.jar'), vanilla.jarPath);
          writtenExtra.push(vanilla.jarPath);
        }
      }
      const profileOk = await upsertLauncherProfile(gameDir, fabricId, manifest.name + ' (Fabric ' + mc + ')', emit);
      log('ok', 'Fabric установлен: версия ' + fabricId + (profileOk ? ', профиль добавлен в лаунчер' : ''));
    }

    let shaderInstalled = false;
    if (wantShader) {
      const shDir = path.join(gameDir, 'shaderpacks');
      await fsp.mkdir(shDir, { recursive: true });
      for (const sh of manifest.shaders) {
        await fsp.copyFile(path.join(ctx.assetsDir, 'shaders', sh.file), path.join(shDir, sh.file));
        log('ok', 'шейдер: ' + sh.name);
      }
      shaderInstalled = true;
    }

    /* 5. проверка */
    stage(5, 'Проверка результата');
    for (const f of verify) {
      if (!fs.existsSync(f)) throw new UserError('Файл не найден после установки: ' + path.basename(f));
    }
    log('ok', 'все файлы на месте');
    await fsp.rm(stageDir, { recursive: true, force: true });

    return {
      modsDir,
      gameDir,
      backupDir: movedCount ? backupDir : null,
      movedCount,
      installed: { mods: totals.mod, libs: totals.lib },
      skipped,
      fabricId,
      shaderInstalled
    };
  } catch (e) {
    // откат: убираем то, что успели положить, и возвращаем старые моды
    for (const f of copied) await fsp.rm(f, { force: true }).catch(() => {});
    for (const f of writtenExtra) await fsp.rm(f, { force: true }).catch(() => {});
    for (const m of moves.reverse()) await moveFile(m.to, m.from).catch(() => {});
    await fsp.rm(stageDir, { recursive: true, force: true }).catch(() => {});
    throw new UserError(explain(e));
  }
}

module.exports = { resolveFabric, install, explain, UserError };

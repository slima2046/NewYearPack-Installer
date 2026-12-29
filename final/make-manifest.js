'use strict';
// Собирает manifest.json из того, что лежит в assets/mods и assets/shaders
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const LIBS = ['fabric-api', 'malilib', 'geckolib', 'resourcefullib', 'midnightlib', 'architectury', 'cloth-config', 'fabric-language-kotlin', 'yet_another_config_lib_v3'];

function unzip(buf) {
  let e = buf.length - 22;
  while (buf.readUInt32LE(e) !== 0x06054b50) e--;
  let p = buf.readUInt32LE(e + 16);
  const files = {};
  for (let i = buf.readUInt16LE(e + 10); i > 0; i--) {
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), n = buf.readUInt16LE(p + 28), at = buf.readUInt32LE(p + 42);
    files[buf.toString('utf8', p + 46, p + 46 + n)] = () => {
      const start = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
      const data = buf.subarray(start, start + size);
      return method ? zlib.inflateRawSync(data) : data;
    };
    p += 46 + n + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return files;
}

const provided = new Set(['minecraft', 'java', 'fabricloader', 'mixinextras']);
function read(buf) {
  const files = unzip(buf);
  if (!files['fabric.mod.json']) return null;
  // в описаниях некоторых модов есть сырые переносы строк
  const meta = JSON.parse(files['fabric.mod.json']().toString('utf8').replace(/[\r\n\t]/g, ' '));
  provided.add(meta.id);
  (meta.provides || []).forEach((x) => provided.add(x));
  for (const j of meta.jars || []) if (files[j.file]) read(files[j.file]());
  return meta;
}

const dir = path.join(__dirname, 'assets');
const list = (sub, ext) => fs.readdirSync(path.join(dir, sub)).filter((f) => f.toLowerCase().endsWith(ext));
const found = list('mods', '.jar').map((file) => {
  const meta = read(fs.readFileSync(path.join(dir, 'mods', file)));
  if (!meta) { console.error('NOT A FABRIC MOD: ' + file); process.exit(1); }
  return { file, meta };
});
if (!found.length) { console.error('assets/mods is empty'); process.exit(1); }

let broken = false;
const mods = found.map(({ file, meta }) => {
  const needs = [];
  for (const id of Object.keys(meta.depends || {})) {
    const other = found.find((x) => x.meta.id === id);
    if (other) needs.push(other.meta.name || id);
    else if (!provided.has(id) && !/^fabric-.+-v\d+$/.test(id) && !(id === 'fabric' && provided.has('fabric-api'))) {
      console.error('MISSING DEPENDENCY: ' + file + ' needs "' + id + '"');
      broken = true;
    }
  }
  console.log(file + '  [minecraft ' + ((meta.depends || {}).minecraft || 'any') + ']');
  return { name: meta.name || meta.id, file, lib: LIBS.includes(meta.id) || undefined, needs: needs.length ? needs : undefined };
});
if (broken) process.exit(1);

const out = path.join(__dirname, 'manifest.json');
const old = JSON.parse(fs.readFileSync(out, 'utf8'));
const shaders = list('shaders', '.zip').map((file) => ({ name: file.replace(/\.zip$/i, ''), file }));
fs.writeFileSync(out, JSON.stringify({ name: old.name, minecraft: old.minecraft, loader: old.loader, mods, shaders }, null, 2));
console.log('manifest.json: ' + mods.length + ' mods, ' + shaders.length + ' shaders, target Minecraft ' + old.minecraft);

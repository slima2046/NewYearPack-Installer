'use strict';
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

// читает fabric.mod.json, заодно учитывая вложенные jar
function readJar(buf, provided) {
  const files = unzip(buf);
  if (!files['fabric.mod.json']) return null;
  const meta = JSON.parse(files['fabric.mod.json']().toString('utf8').replace(/[\r\n\t]/g, ' '));
  provided.add(meta.id);
  (meta.provides || []).forEach((x) => provided.add(x));
  for (const j of meta.jars || []) if (files[j.file]) readJar(files[j.file](), provided);
  return meta;
}

function idOf(file) {
  try {
    const meta = readJar(fs.readFileSync(file), new Set());
    return meta && meta.id;
  } catch (e) {
    return null;
  }
}

function build(dir, base) {
  const provided = new Set(['minecraft', 'java', 'fabricloader', 'mixinextras']);
  const problems = [];
  const list = (sub, ext) => {
    try {
      return fs.readdirSync(path.join(dir, sub)).filter((f) => f.toLowerCase().endsWith(ext));
    } catch (e) {
      return [];
    }
  };
  const found = list('mods', '.jar').map((file) => {
    let meta = null;
    try { meta = readJar(fs.readFileSync(path.join(dir, 'mods', file)), provided); } catch (e) { /* повреждён */ }
    if (!meta) problems.push(file + ': не Fabric-мод или файл повреждён');
    return { file, meta: meta || { id: file } };
  });
  if (!found.length) problems.push('Нет ни одного мода');
  const mods = found.map(({ file, meta }) => {
    const needs = [];
    for (const id of Object.keys(meta.depends || {})) {
      const other = found.find((x) => x.meta.id === id);
      if (other) needs.push(other.meta.name || id);
      else if (!provided.has(id) && !/^fabric-.+-v\d+$/.test(id) && !(id === 'fabric' && provided.has('fabric-api'))) {
        problems.push((meta.name || file) + ': не хватает «' + id + '»');
      }
    }
    return { name: meta.name || meta.id, file, lib: LIBS.includes(meta.id) || undefined, needs: needs.length ? needs : undefined };
  });
  const shaders = list('shaders', '.zip').map((file) => ({ name: file.replace(/\.zip$/i, ''), file }));
  return { manifest: { name: base.name, minecraft: base.minecraft, loader: base.loader, mods, shaders }, problems };
}

module.exports = { build, idOf };

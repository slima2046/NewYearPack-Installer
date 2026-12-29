'use strict';
// Собирает manifest.json из того, что лежит в assets/mods и assets/shaders
const fs = require('fs'), path = require('path');
const { build } = require('./src/pack');
const out = path.join(__dirname, 'manifest.json');
const { manifest, problems } = build(path.join(__dirname, 'assets'), JSON.parse(fs.readFileSync(out, 'utf8')));
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
fs.writeFileSync(out, JSON.stringify(manifest, null, 2));
console.log('manifest.json: ' + manifest.mods.length + ' mods, ' + manifest.shaders.length + ' shaders, Minecraft ' + manifest.minecraft);

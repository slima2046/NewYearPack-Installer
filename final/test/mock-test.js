'use strict';
// проверка установки в режиме инстанса (без сети): node test/mock-test.js
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const { install } = require('../src/installer');
const manifest = require('../manifest.json');
(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nyp-'));
  const game = path.join(tmp, 'game');
  fs.mkdirSync(path.join(game, 'mods'), { recursive: true });
  fs.writeFileSync(path.join(game, 'mods', 'old.jar'), 'x');
  const s = await install({ gameDir: game, mode: 'instance', fabric: false, shader: true },
    { manifest, assetsDir: path.join(__dirname, '..', 'assets'), desktopDir: path.join(tmp, 'desk') }, () => {});
  assert.strictEqual(fs.readdirSync(path.join(game, 'mods')).length, manifest.mods.length);
  assert.strictEqual(fs.readdirSync(path.join(game, 'shaderpacks')).length, 3);
  assert.strictEqual(s.movedCount, 1);
  console.log('OK', s.installed);
  fs.rmSync(tmp, { recursive: true, force: true });
})().catch((e) => { console.error(e); process.exit(1); });

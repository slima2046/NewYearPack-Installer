(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var api = window.api;

  var logo = { setMode: function () {} };
  var targets = [];
  var current = null;
  var overall = 0;
  var logLines = [];
  var unsubscribe = null;
  var meta = null;

  function setLogoMode(m) {
    logo.setMode(m);
    var g = $('glow');
    g.className = 'glow' + (m === 'done' ? ' done' : m === 'error' ? ' error' : '');
    $('hudState').textContent = m === 'done' ? 'SYS: COMPLETE' : m === 'error' ? 'SYS: ERROR' : 'SYS: ' + (installing ? 'WORKING' : 'READY');
  }

  var installing = false;

  /* ---------- список модов ---------- */
  var off = [];
  try { off = JSON.parse(localStorage.getItem('off')) || []; } catch (e) { off = []; }

  function renderMods() {
    var list = $('modsList');
    var items = meta.mods.filter(function (m) { return !m.lib; });
    list.textContent = '';
    items.forEach(function (m) {
      var l = document.createElement('label');
      l.className = 'chk';
      var c = document.createElement('input');
      c.type = 'checkbox';
      c.checked = off.indexOf(m.name) < 0;
      c.addEventListener('change', function () {
        off = off.filter(function (n) { return n !== m.name; });
        if (!c.checked) off.push(m.name);
        renderMods();
      });
      var box = document.createElement('span');
      box.className = 'box';
      var t = document.createElement('span');
      t.textContent = m.name + (m.content ? ' *' : '');
      l.append(c, box, t);
      list.appendChild(l);
    });
    var on = items.filter(function (m) { return off.indexOf(m.name) < 0; }).length;
    $('modCount').textContent = on + '/' + items.length;
    $('btnMods').textContent = '\u25B8 СПИСОК МОДОВ (' + on + '/' + items.length + ')';
    var risk = items.some(function (m) { return m.content && off.indexOf(m.name) >= 0; });
    $('modsWarn').textContent = risk
      ? 'Отключён мод со звёздочкой: без него не зайти в мир хоста, где он есть.'
      : '';
    try { localStorage.setItem('off', JSON.stringify(off)); } catch (e) { /* не критично */ }
  }

  $('btnMods').addEventListener('click', function () { $('mods').hidden = false; });
  $('modsClose').addEventListener('click', function () { $('mods').hidden = true; });
  $('modsAll').addEventListener('click', function () { off = []; renderMods(); });
  $('modsNone').addEventListener('click', function () {
    off = meta.mods.filter(function (m) { return !m.lib; }).map(function (m) { return m.name; });
    renderMods();
  });

  /* ---------- скрытое меню: Shift + 5 кликов по фигуре ---------- */
  var taps = 0, lastTap = 0;
  $('logo').addEventListener('click', function (e) {
    if (!e.shiftKey || installing) return;
    taps = Date.now() - lastTap < 2000 ? taps + 1 : 1;
    lastTap = Date.now();
    if (taps < 5) return;
    taps = 0;
    $('admin').hidden = false;
    api.admin('list').then(renderAdmin);
  });

  function renderAdmin(state) {
    if (!state) return;
    $('adminDir').textContent = state.dir + (state.packaged ? ' · изменения сохраняются в папке рядом с exe' : ' · попадёт в exe после BUILD.bat');
    $('adminWarn').textContent = state.problems.join('; ');
    $('adminReset').hidden = !state.packaged;
    var list = $('adminList');
    list.textContent = '';
    state.mods.concat(state.shaders).forEach(function (item) {
      var row = document.createElement('div');
      row.className = 'item';
      var label = document.createElement('span');
      label.textContent = item.name + (item.lib ? ' (библиотека)' : /zip$/i.test(item.file) ? ' (шейдер)' : '');
      label.title = item.file;
      var del = button('Убрать', 'ghost', function () {
        if (del.textContent !== 'Точно?') { del.textContent = 'Точно?'; return; }
        api.admin('remove', item.file).then(renderAdmin);
      });
      row.append(label, del);
      list.appendChild(row);
    });
  }

  $('adminAdd').addEventListener('click', function () { api.admin('add').then(renderAdmin); });
  $('adminReset').addEventListener('click', function () { api.admin('reset').then(renderAdmin); });
  $('adminClose').addEventListener('click', function () {
    $('admin').hidden = true;
    api.init().then(function (info) {
      meta = info;
      $('shaderName').textContent = info.shader;
      renderMods();
    });
  });

  /* ---------- выбор цели ---------- */
  function renderTargets(selectId) {
    var sel = $('targetSel');
    sel.textContent = '';
    targets.forEach(function (t, i) {
      var o = document.createElement('option');
      o.value = String(i);
      o.textContent = t.label + (t.exists ? '' : ' (будет создана)');
      sel.appendChild(o);
    });
    var idx = Math.max(0, targets.findIndex(function (t) { return t.id === selectId; }));
    sel.value = String(idx);
    applyTarget(idx);
  }

  function applyTarget(i) {
    current = targets[i];
    setTimeout(freesmLabel, 0);
    $('rowFabric').hidden = current.mode !== 'vanilla';
    $('targetPath').textContent = current ? current.gameDir : '';
    $('targetNote').textContent = current ? current.note : '';
    var fab = $('optFabric');
    if (current && current.mode === 'vanilla') {
      fab.disabled = false;
      fab.checked = true;
      $('fabricHint').textContent = '(нужен, если Fabric ' + meta.minecraft + ' ещё не стоит)';
    } else {
      fab.checked = false;
      fab.disabled = true;
      $('fabricHint').textContent = '(в этом лаунчере выбирается в настройках профиля)';
    }
  }

  $('targetSel').addEventListener('change', function (e) { applyTarget(Number(e.target.value)); });

  $('btnBrowse').addEventListener('click', function () {
    api.pickFolder().then(function (found) {
      if (!found) return;
      var ids = found.map(function (t) { return t.id; });
      targets = found.concat(targets.filter(function (x) { return ids.indexOf(x.id) < 0; }));
      renderTargets(found[0].id);
    });
  });

  /* ---------- прогресс ---------- */
  var STAGE_RANGE = { 1: [0, 3], 2: [3, 10], 3: [10, 90], 4: [90, 98], 5: [98, 100] };
  var stageNow = 0;

  function setOverall(p, force) {
    p = Math.max(0, Math.min(100, p));
    if (!force && p < overall) p = overall;
    overall = p;
    $('barFill').style.width = p.toFixed(1) + '%';
    $('barPct').textContent = Math.round(p) + '%';
  }

  function mbs(n) { return (n / 1048576).toFixed(1); }

  function addLog(level, text) {
    var term = $('term');
    var row = document.createElement('div');
    var tags = { ok: '[ OK ]', warn: '[WARN]', fail: '[FAIL]', info: '[ .. ]' };
    row.className = level;
    var tag = document.createElement('span');
    tag.className = 'tag';
    tag.textContent = (tags[level] || '[ .. ]') + ' ';
    row.appendChild(tag);
    row.appendChild(document.createTextNode(text));
    term.appendChild(row);
    while (term.childNodes.length > 500) term.removeChild(term.firstChild);
    term.scrollTop = term.scrollHeight;
    logLines.push(tags[level] + ' ' + text);
  }

  function freesmLabel() {
    if (!current) return;
    $('where').textContent = current.label.replace(': ', ' · ');
    $('freesmChip').hidden = !$('optFreesm').checked;
    $('warnMain').textContent = /^ВНИМАНИЕ/.test(current.note) ? current.note : '';
  }
  $('optFreesm').addEventListener('change', freesmLabel);

  function onEvent(ev) {
    $('stageTitle').parentNode.classList.toggle('alert', ev.type === 'freesm');
    if (ev.type === 'freesm') {
      $('stageTitle').textContent = 'УСТАНАВЛИВАЕТСЯ FREESM LAUNCHER: пройди окно установщика';
      addLog('warn', 'Запущен установщик Freesm Launcher');
      return;
    }
    if (ev.type === 'stage') {
      stageNow = ev.index;
      $('stageNum').textContent = '[' + ev.index + '/' + ev.total + ']';
      $('stageTitle').textContent = ev.title;
      addLog('info', ev.title);
      var indet = ev.index === 2;
      $('barFill').classList.toggle('indet', indet);
      if (!indet) setOverall(STAGE_RANGE[ev.index][0]);
    } else if (ev.type === 'log') {
      addLog(ev.level, ev.text);
    } else if (ev.type === 'progress') {
      $('cMods').textContent = ev.mods.done + ' / ' + ev.mods.total;
      $('cLibs').textContent = ev.libs.done + ' / ' + ev.libs.total;
      $('cBytes').textContent = mbs(ev.bytes.done) + ' / ' + mbs(ev.bytes.total) + ' МБ';
      $('cSpeed').textContent = ev.speed > 0 ? mbs(ev.speed) + ' МБ/с' : '\u2014';
      var frac = ev.bytes.total > 0 ? ev.bytes.done / ev.bytes.total : ev.files.total ? ev.files.done / ev.files.total : 0;
      setOverall(STAGE_RANGE[3][0] + frac * (STAGE_RANGE[3][1] - STAGE_RANGE[3][0]));
      if (ev.current) $('stageTitle').textContent = 'Загрузка: ' + ev.current;
    }
  }

  function button(text, cls, handler) {
    var b = document.createElement('button');
    b.className = 'btn ' + (cls || 'ghost');
    b.textContent = text;
    b.addEventListener('click', handler);
    return b;
  }

  function showResult(ok, title, text, buttons) {
    var r = $('result');
    r.hidden = false;
    r.className = 'result' + (ok ? '' : ' error');
    $('resTitle').textContent = title;
    $('resText').textContent = text;
    var box = $('resBtns');
    box.textContent = '';
    buttons.forEach(function (b) { box.appendChild(b); });
  }

  function backToSetup() {
    $('viewProgress').hidden = true;
    $('viewSetup').hidden = false;
    $('result').hidden = true;
    installing = false;
    setLogoMode('work');
    $('hudState').textContent = 'SYS: READY';
  }

  function startInstall() {
    if (!current || installing) return;
    installing = true;
    overall = 0;
    logLines = [];
    $('term').textContent = '';
    $('result').hidden = true;
    ['cMods', 'cLibs'].forEach(function (id) { $(id).textContent = '0 / 0'; });
    $('cBytes').textContent = '0 / 0 МБ';
    $('cSpeed').textContent = '\u2014';
    $('barFill').className = 'fill';
    setOverall(0, true);
    $('details').hidden = true;
    $('viewSetup').hidden = true;
    $('viewProgress').hidden = false;
    $('stageNum').textContent = '[0/5]';
    $('stageTitle').textContent = 'Запуск';
    setLogoMode('work');
    $('hudState').textContent = 'SYS: WORKING';

    if (unsubscribe) unsubscribe();
    unsubscribe = api.onEvent(onEvent);

    api.install({
      gameDir: current.gameDir,
      mode: current.mode,
      fabric: $('optFabric').checked,
      shader: $('optShader').checked,
      exclude: off,
      freesm: $('optFreesm').checked,
      create: !!current.create
    }).then(function (res) {
      if (unsubscribe) { unsubscribe(); unsubscribe = null; }
      $('barFill').classList.remove('indet');
      installing = false;
      if (res.ok) finishOk(res.summary);
      else finishFail(res.error);
    }).catch(function (e) {
      if (unsubscribe) { unsubscribe(); unsubscribe = null; }
      installing = false;
      finishFail(String(e && e.message || e));
    });
  }

  function finishOk(s) {
    setOverall(100, true);
    $('stageNum').textContent = '[5/5]';
    $('stageTitle').textContent = 'Готово';
    setLogoMode('done');
    var lines = [s.fabricId ? 'Открой лаунчер и выбери версию «' + s.fabricId + '».' : 'Открой лаунчер и запусти «' + current.label.split(': ').pop() + '».'];
    if (s.movedCount) lines.push('Старые моды лежат на рабочем столе в «Перенесённые моды».');
    if (s.skipped && s.skipped.length) lines.push('Без модов: ' + s.skipped.join(', ') + '.');
    var btns = [];
    btns.push(button('Папка модов', 'ghost', function () { api.openPath(s.modsDir); }));
    if (s.backupDir) btns.push(button('Старые моды', 'ghost', function () { api.openPath(s.backupDir); }));
    btns.push(button('Закрыть', 'primary', function () { api.win('close'); }));
    showResult(true, 'Всё готово', lines.join('\n'), btns);
  }

  function finishFail(msg) {
    $('barFill').classList.add('error');
    setLogoMode('error');
    addLog('fail', msg);
    var btns = [
      button('Повторить', 'ghost', backToSetup),
      button('Копировать лог', 'ghost', function () {
        try { navigator.clipboard.writeText(logLines.join('\n')); } catch (e) { /* без буфера обмена */ }
      }),
      button('Закрыть', 'primary', function () { api.win('close'); })
    ];
    showResult(false, 'Не получилось', msg + '\n\nИзменения откатены, старые моды на месте.', btns);
  }

  $('btnSettings').addEventListener('click', function () { $('sheet').hidden = false; });
  $('sheetClose').addEventListener('click', function () { $('sheet').hidden = true; freesmLabel(); });
  $('btnDetails').addEventListener('click', function () { $('details').hidden = !$('details').hidden; });
  $('btnInstall').addEventListener('click', startInstall);
  $('btnMin').addEventListener('click', function () { api.win('minimize'); });
  $('btnClose').addEventListener('click', function () { api.win('close'); });

  /* ---------- старт ---------- */
  api.init().then(function (info) {
    meta = info;
    var custom = info.mascot ? window.Logo3D.load(info.mascot).catch(function () { return null; }) : Promise.resolve(null);
    custom.then(function (geo) { logo = window.Logo3D.init($('logo'), $('logoFallback'), geo); });
    if (info.freesmInstalled) {
      $('optFreesm').checked = false;
      $('rowFreesm').hidden = true;
    }
    freesmLabel();
    targets = info.targets;
    $('packName').textContent = info.name;
    $('mcVer').textContent = info.minecraft;
    $('loaderName').textContent = info.loader.charAt(0).toUpperCase() + info.loader.slice(1);
    renderMods();
    $('shaderName').textContent = info.shader;
    $('hudMc').textContent = 'MC ' + info.minecraft;
    $('hudLoader').textContent = 'LOADER ' + info.loader.toUpperCase();
    renderTargets(targets[0].id);
  });
})();

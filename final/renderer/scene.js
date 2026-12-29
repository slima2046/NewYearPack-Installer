(function () {
  'use strict';
  var cv = document.getElementById('scene'), c = cv.getContext('2d');
  var W = innerWidth, H = innerHeight, dpr = devicePixelRatio || 1;
  cv.width = W * dpr; cv.height = H * dpr; c.scale(dpr, dpr);
  var flakes = Array.from({ length: 90 }, function () {
    return { x: Math.random() * W, y: Math.random() * H, z: 0.3 + Math.random() * 0.7, p: Math.random() * 6 };
  });
  var LIGHTS = ['#ffd36b', '#ff6b57', '#6dffaa', '#7cc8ff'];
  var HINTS = ['Наряжаем ёлку…', 'Развешиваем гирлянды…', 'Греем какао…', 'Расчищаем дорожки…'];

  // ёлка из блоков, в тон моделям
  function tree(x, base, s, t) {
    c.fillStyle = '#3a2416'; c.fillRect(x - s / 2, base - s, s, s);
    for (var i = 0; i < 5; i++) {
      var w = (9 - i * 1.7) * s, y = base - s - (i + 1) * s * 1.5;
      c.fillStyle = i % 2 ? '#14532f' : '#104627'; c.fillRect(x - w / 2, y, w, s * 1.5);
      c.fillStyle = 'rgba(230,245,255,.75)';
      c.fillRect(x - w / 2, y, s * 1.2, s * 0.4); c.fillRect(x + w / 2 - s * 1.2, y, s * 1.2, s * 0.4);
      c.fillStyle = LIGHTS[i % 4]; c.globalAlpha = 0.55 + 0.45 * Math.sin(t * 2 + i * 2 + x);
      c.fillRect(x + (i % 2 ? 1 : -1.6) * s, y + s * 0.6, s * 0.55, s * 0.55);
      c.globalAlpha = 1;
    }
  }

  // гирлянда загорается по мере установки
  function garland(t, lit) {
    var n = 26;
    c.strokeStyle = '#1d4a30'; c.lineWidth = 2; c.beginPath();
    var pts = [];
    for (var i = 0; i <= n; i++) {
      var x = (i / n) * W, y = 8 + 26 * Math.abs(Math.sin((i / n) * Math.PI * 4));
      pts.push([x, y]);
      if (i) c.lineTo(x, y); else c.moveTo(x, y);
    }
    c.stroke();
    pts.forEach(function (p, i) {
      if (p[0] > W - 110 && p[1] < 40) return; // не лезем под кнопки окна
      var on = i / n <= lit, col = LIGHTS[i % 4];
      c.fillStyle = on ? col : '#27402f';
      c.shadowColor = col; c.shadowBlur = on ? 10 + 6 * Math.sin(t * 2.5 + i * 1.7) : 0;
      c.fillRect(p[0] - 3, p[1] + 2, 7, 9);
      c.shadowBlur = 0;
    });
  }

  function frame(ms) {
    var t = ms / 1000;
    var working = !document.getElementById('viewProgress').hidden && document.getElementById('result').hidden;
    var installing = !document.getElementById('viewProgress').hidden;
    var pct = parseFloat(document.getElementById('barFill').style.width) || 0;
    document.getElementById('hint').textContent = working ? HINTS[Math.floor(t / 4) % HINTS.length] : '';
    c.clearRect(0, 0, W, H);
    garland(t, installing ? pct / 100 : 1);
    c.fillStyle = 'rgba(214,235,245,.16)';
    c.beginPath(); c.moveTo(0, H);
    for (var x = 0; x <= W; x += 32) c.lineTo(x, H - 26 - 9 * Math.sin(x / 110) - 5 * Math.sin(x / 47));
    c.lineTo(W, H); c.fill();
    tree(52, H - 20, 9, t); tree(112, H - 16, 5, t); tree(W - 46, H - 20, 7, t); tree(W * 0.47, H - 14, 5, t);
    c.fillStyle = '#fff';
    flakes.forEach(function (f) {
      f.y += f.z * 0.55; f.x += Math.sin(t + f.p) * 0.25 * f.z;
      if (f.y > H) { f.y = -5; f.x = Math.random() * W; }
      c.globalAlpha = f.z * 0.7;
      c.fillRect(f.x, f.y, f.z * 3, f.z * 3);
    });
    c.globalAlpha = 1;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();

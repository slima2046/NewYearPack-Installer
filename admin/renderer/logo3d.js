(function () {
  'use strict';

  var DEPTH = 5.7; // растягиваем тонкую экструзию модели, чтобы логотип читался объёмным
  var TAU = Math.PI * 2;

  /* ---------- GLB -> плоско затенённая геометрия ---------- */
  function b64ToBuf(b64) {
    var bin = atob(b64);
    var u8 = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return u8.buffer;
  }

  function parseGLB(buf) {
    var dv = new DataView(buf);
    var jsonLen = dv.getUint32(12, true);
    var json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen)));
    var bin = 20 + jsonLen + 8;
    function read(i, Type, comps) {
      var a = json.accessors[i];
      var bv = json.bufferViews[a.bufferView];
      var off = bin + (bv.byteOffset || 0) + (a.byteOffset || 0);
      var len = a.count * comps * Type.BYTES_PER_ELEMENT;
      return new Type(buf.slice(off, off + len));
    }
    var prim = json.meshes[0].primitives[0];
    var idxAcc = json.accessors[prim.indices];
    return {
      pos: read(prim.attributes.POSITION, Float32Array, 3),
      nrm: read(prim.attributes.NORMAL, Float32Array, 3),
      idx: read(prim.indices, idxAcc.componentType === 5125 ? Uint32Array : Uint16Array, 1)
    };
  }

  function buildGeometry(m) {
    // узел модели: поворот X +90° (Z-up -> Y-up): (x, y, z) -> (x, -z, y)
    var n = m.pos.length / 3;
    var P = new Float32Array(n * 3);
    var O = new Float32Array(n * 3);
    var min = [Infinity, Infinity, Infinity];
    var max = [-Infinity, -Infinity, -Infinity];
    for (var i = 0; i < n; i++) {
      var x = m.pos[i * 3], y = m.pos[i * 3 + 1], z = m.pos[i * 3 + 2];
      var X = x, Y = -z, Z = y * DEPTH;
      P[i * 3] = X; P[i * 3 + 1] = Y; P[i * 3 + 2] = Z;
      O[i * 3] = m.nrm[i * 3]; O[i * 3 + 1] = -m.nrm[i * 3 + 2]; O[i * 3 + 2] = m.nrm[i * 3 + 1];
      if (X < min[0]) min[0] = X; if (X > max[0]) max[0] = X;
      if (Y < min[1]) min[1] = Y; if (Y > max[1]) max[1] = Y;
      if (Z < min[2]) min[2] = Z; if (Z > max[2]) max[2] = Z;
    }
    var c = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
    var s = 1.5 / Math.max(max[0] - min[0], max[1] - min[1]);
    for (var k = 0; k < n; k++) {
      P[k * 3] = (P[k * 3] - c[0]) * s;
      P[k * 3 + 1] = (P[k * 3 + 1] - c[1]) * s;
      P[k * 3 + 2] = (P[k * 3 + 2] - c[2]) * s;
    }
    var tris = m.idx.length / 3;
    var pos = new Float32Array(tris * 9);
    var nrm = new Float32Array(tris * 9);
    for (var t = 0; t < tris; t++) {
      var ia = m.idx[t * 3], ib = m.idx[t * 3 + 1], ic = m.idx[t * 3 + 2];
      var ax = P[ia * 3], ay = P[ia * 3 + 1], az = P[ia * 3 + 2];
      var bx = P[ib * 3], by = P[ib * 3 + 1], bz = P[ib * 3 + 2];
      var cx = P[ic * 3], cy = P[ic * 3 + 1], cz = P[ic * 3 + 2];
      var ux = bx - ax, uy = by - ay, uz = bz - az;
      var vx = cx - ax, vy = cy - ay, vz = cz - az;
      var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      var l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      nx /= l; ny /= l; nz /= l;
      var hx = O[ia * 3] + O[ib * 3] + O[ic * 3];
      var hy = O[ia * 3 + 1] + O[ib * 3 + 1] + O[ic * 3 + 1];
      var hz = O[ia * 3 + 2] + O[ib * 3 + 2] + O[ic * 3 + 2];
      if (nx * hx + ny * hy + nz * hz < 0) { nx = -nx; ny = -ny; nz = -nz; }
      var o = t * 9;
      pos[o] = ax; pos[o + 1] = ay; pos[o + 2] = az;
      pos[o + 3] = bx; pos[o + 4] = by; pos[o + 5] = bz;
      pos[o + 6] = cx; pos[o + 7] = cy; pos[o + 8] = cz;
      for (var q = 0; q < 3; q++) { nrm[o + q * 3] = nx; nrm[o + q * 3 + 1] = ny; nrm[o + q * 3 + 2] = nz; }
    }
    return { pos: pos, nrm: nrm, count: tris * 3 };
  }

  /* ---------- произвольная модель из assets/mascot.glb ---------- */
  async function load(b64) {
    var buf = b64ToBuf(b64), dv = new DataView(buf), len = dv.getUint32(12, true);
    var j = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, len))), bin = 28 + len;
    function read(i) {
      var a = j.accessors[i], v = j.bufferViews[a.bufferView];
      var n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
      var t = { 5121: ['getUint8', 1, 255], 5123: ['getUint16', 2, 65535], 5125: ['getUint32', 4, 1], 5126: ['getFloat32', 4, 1] }[a.componentType];
      var off = bin + (v.byteOffset || 0) + (a.byteOffset || 0), step = v.byteStride || n * t[1];
      return Array.from({ length: a.count }, function (_, k) {
        return Array.from({ length: n }, function (_, c) {
          var x = dv[t[0]](off + k * step + c * t[1], true);
          return a.normalized ? x / t[2] : x;
        });
      });
    }
    var images = await Promise.all((j.images || []).map(async function (im) {
      var v = j.bufferViews[im.bufferView], s = bin + (v.byteOffset || 0);
      var bmp = await createImageBitmap(new Blob([buf.slice(s, s + v.byteLength)], { type: im.mimeType }));
      var c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
      var x = c.getContext('2d'); x.drawImage(bmp, 0, 0);
      return x.getImageData(0, 0, c.width, c.height);
    }));
    var pos = [], nrm = [], col = [];
    function local(n) {
      if (n.matrix) return new Float32Array(n.matrix);
      var q = n.rotation || [0, 0, 0, 1], s = n.scale || [1, 1, 1], t = n.translation || [0, 0, 0];
      var x = q[0], y = q[1], z = q[2], w = q[3];
      return new Float32Array([
        (1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0,
        2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0,
        2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0,
        t[0], t[1], t[2], 1]);
    }
    function walk(i, parent) {
      var node = j.nodes[i], m = mul(parent, local(node));
      if (node.mesh !== undefined) j.meshes[node.mesh].primitives.forEach(function (p) {
        if (p.mode !== undefined && p.mode !== 4) return;
        var P = read(p.attributes.POSITION).map(function (v) {
          return [0, 1, 2].map(function (r) { return m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r]; });
        });
        var I = p.indices !== undefined ? read(p.indices).map(function (v) { return v[0]; }) : P.map(function (_, k) { return k; });
        var mat = ((j.materials || [])[p.material] || {}).pbrMetallicRoughness || {};
        var f = (mat.baseColorFactor || [1, 1, 1]).map(function (v) { return Math.pow(v, 1 / 2.2); });
        var img = mat.baseColorTexture && images[j.textures[mat.baseColorTexture.index].source];
        var UV = img && p.attributes.TEXCOORD_0 !== undefined ? read(p.attributes.TEXCOORD_0) : null;
        var VC = p.attributes.COLOR_0 !== undefined ? read(p.attributes.COLOR_0) : null;
        for (var k = 0; k < I.length; k += 3) {
          var tri = [I[k], I[k + 1], I[k + 2]];
          var a = P[tri[0]], b = P[tri[1]], c = P[tri[2]];
          var u = [0, 1, 2].map(function (r) { return b[r] - a[r]; }), v = [0, 1, 2].map(function (r) { return c[r] - a[r]; });
          var N = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
          var l = Math.hypot(N[0], N[1], N[2]) || 1;
          var rgb = f.slice(0, 3);
          if (UV) {
            var s = [0, 1].map(function (d) { var q = (UV[tri[0]][d] + UV[tri[1]][d] + UV[tri[2]][d]) / 3; return q - Math.floor(q); });
            var o = (Math.floor(s[1] * img.height) * img.width + Math.floor(s[0] * img.width)) * 4;
            rgb = rgb.map(function (q, d) { return q * img.data[o + d] / 255; });
          }
          if (VC) rgb = rgb.map(function (q, d) { return q * Math.pow(VC[tri[0]][d], 1 / 2.2); });
          tri.forEach(function (t) {
            pos.push(P[t][0], P[t][1], P[t][2]);
            nrm.push(N[0] / l, N[1] / l, N[2] / l);
            col.push(rgb[0], rgb[1], rgb[2]);
          });
        }
      });
      (node.children || []).forEach(function (ch) { walk(ch, m); });
    }
    j.scenes[j.scene || 0].nodes.forEach(function (i) { walk(i, translate(0, 0, 0)); });
    var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    pos.forEach(function (v, i) { lo[i % 3] = Math.min(lo[i % 3], v); hi[i % 3] = Math.max(hi[i % 3], v); });
    var size = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
    return {
      pos: new Float32Array(pos.map(function (v, i) { return (v - (lo[i % 3] + hi[i % 3]) / 2) * 1.7 / size; })),
      nrm: new Float32Array(nrm), col: new Float32Array(col), count: pos.length / 3
    };
  }

  /* ---------- шапка: блоки [x, y, z, ширина, высота, глубина, красный?] ---------- */
  var HAT = [
    [0, 0.065, 0, 0.70, 0.13, 0.38], [0, 0.095, 0, 0.60, 0.19, 0.44],
    [0.02, 0.28, 0, 0.54, 0.19, 0.30, 1], [0.02, 0.28, 0, 0.44, 0.19, 0.36, 1],
    [0.07, 0.43, 0, 0.32, 0.12, 0.24, 1], [0.10, 0.52, 0, 0.20, 0.07, 0.18, 1]
  ];
  function dress(g, at) {
    var pos = Array.from(g.pos), nrm = Array.from(g.nrm);
    var col = g.col ? Array.from(g.col) : [];
    while (col.length < pos.length) col.push(0.945, 0.357, 0.271);
    var c = Math.cos(at.tilt), s = Math.sin(at.tilt);
    HAT.forEach(function (b) {
      var color = b[6] ? [0.80, 0.06, 0.18] : [0.95, 0.95, 0.93];
      for (var a = 0; a < 3; a++) [-1, 1].forEach(function (sign) {
        var u = (a + (sign > 0 ? 1 : 2)) % 3, v = (a + (sign > 0 ? 2 : 1)) % 3;
        [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]].forEach(function (q) {
          var p = [b[0], b[1], b[2]], n = [0, 0, 0];
          p[a] += sign * b[3 + a] / 2; p[u] += q[0] * b[3 + u] / 2; p[v] += q[1] * b[3 + v] / 2;
          n[a] = sign;
          var x = p[0] * at.scale, y = p[1] * at.scale;
          pos.push(at.x + x * c - y * s, at.y + x * s + y * c, p[2] * at.scale);
          nrm.push(n[0] * c - n[1] * s, n[0] * s + n[1] * c, n[2]);
          col.push(color[0], color[1], color[2]);
        });
      });
    });
    return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), col: new Float32Array(col), count: pos.length / 3 };
  }

  /* ---------- матрицы (column-major) ---------- */
  function mul(a, b) {
    var o = new Float32Array(16);
    for (var c = 0; c < 4; c++)
      for (var r = 0; r < 4; r++) {
        var s = 0;
        for (var k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
        o[c * 4 + r] = s;
      }
    return o;
  }
  function perspective(fovy, asp, n, f) {
    var t = 1 / Math.tan(fovy / 2);
    return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0]);
  }
  function translate(x, y, z) {
    return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
  }
  function rotY(a) {
    var c = Math.cos(a), s = Math.sin(a);
    return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]);
  }
  function rotX(a) {
    var c = Math.cos(a), s = Math.sin(a);
    return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]);
  }
  function mat3of(m) {
    return new Float32Array([m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]]);
  }

  /* ---------- шейдеры ---------- */
  var VS = [
    'attribute vec3 aPos; attribute vec3 aNrm; attribute vec3 aCol; varying vec3 vC;',
    'uniform mat4 uMVP; uniform mat4 uModel; uniform mat3 uRot;',
    'varying vec3 vN; varying vec3 vP;',
    'void main(){',
    '  vN = uRot * aNrm; vC = aCol;',
    '  vP = (uModel * vec4(aPos, 1.0)).xyz;',
    '  gl_Position = uMVP * vec4(aPos, 1.0);',
    '}'
  ].join('\n');

  var FS = [
    'precision highp float;',
    'varying vec3 vN; varying vec3 vP; varying vec3 vC; uniform float uUseCol; uniform float uT; uniform float uInv;',
    'uniform vec3 uCam; uniform vec3 uTint; uniform float uGlow; uniform float uTime;',
    'void main(){',
    '  vec3 N = normalize(vN);',
    '  vec3 V = normalize(uCam - vP);',
    '  if (dot(N, V) < 0.0) N = -N;',
    '  vec3 L1 = normalize(vec3(-0.5, 0.8, 1.0));',
    '  vec3 L2 = normalize(vec3(0.9, -0.2, 0.6));',
    '  float d1 = max(dot(N, L1), 0.0);',
    '  float d2 = max(dot(N, L2), 0.0);',
    '  float s1 = pow(max(dot(N, normalize(L1 + V)), 0.0), 64.0);',
    '  float s2 = pow(max(dot(N, normalize(L2 + V)), 0.0), 32.0);',
    '  float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);',
    '  vec3 R = reflect(-V, N);',
    '  float env = smoothstep(-0.6, 0.9, R.y);',
    '  float n = fract(sin(dot(floor(gl_FragCoord.xy / 7.0), vec2(12.9898, 78.233))) * 43758.5453);',
    '  if ((n < uT) == (uInv < 0.5)) discard;',
    '  vec3 base = mix(vec3(0.945, 0.357, 0.271), vC, uUseCol);',
    '  vec3 col = base * (0.62 + 0.48 * d1) + vec3(0.10) * s1 + base * uGlow * 0.04;',
    '  gl_FragColor = vec4(col, 1.0);',
    '}'
  ].join('\n');

  function compile(gl, type, src) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
    return sh;
  }

  var COLORS = {
    work: [0.10, 1.0, 0.42],
    done: [0.40, 1.0, 0.62],
    error: [1.0, 0.24, 0.18]
  };

  function init(canvas, fallbackEl, custom) {
    var gl;
    try {
      gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true }) ||
        canvas.getContext('experimental-webgl');
      if (!gl) throw new Error('no webgl');
      var geo = custom || buildGeometry(parseGLB(b64ToBuf(window.CLAUDE_GLB_B64)));
      var prog = gl.createProgram();
      gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VS));
      gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FS));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
      gl.useProgram(prog);

      var aPos = gl.getAttribLocation(prog, 'aPos');
      var aNrm = gl.getAttribLocation(prog, 'aNrm');
      var aCol = gl.getAttribLocation(prog, 'aCol');
      var uUseCol = gl.getUniformLocation(prog, 'uUseCol');
      var upload = function (data) {
        var buffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        return buffer;
      };
      // [0] своя модель, [1] логотип Claude; без mascot.glb остаётся один логотип
      var models = (custom ? [geo, buildGeometry(parseGLB(b64ToBuf(window.CLAUDE_GLB_B64)))] : [geo]).map(function (raw, i) {
        // своя модель: шапка на плоской макушке; логотип: набекрень на верхних лучах
        var g = dress(raw, custom && i === 0 ? { x: 0, y: 0.6, scale: 1, tilt: 0 } : { x: -0.08, y: 0.55, scale: 0.9, tilt: 0.2 });
        return { p: upload(g.pos), n: upload(g.nrm), c: g.col ? upload(g.col) : null, count: g.count };
      });
      gl.enableVertexAttribArray(aPos);
      gl.enableVertexAttribArray(aNrm);
      var bind = function (loc, buffer) {
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0);
      };
      var uT = gl.getUniformLocation(prog, 'uT');
      var uInv = gl.getUniformLocation(prog, 'uInv');
      var drawModel = function (i) {
        var m = models[i];
        bind(aPos, m.p);
        bind(aNrm, m.n);
        if (m.c) { gl.enableVertexAttribArray(aCol); bind(aCol, m.c); } else gl.disableVertexAttribArray(aCol);
        gl.uniform1f(uUseCol, m.c ? 1 : 0);
        gl.drawArrays(gl.TRIANGLES, 0, m.count);
      };

      var U = {};
      ['uMVP', 'uModel', 'uRot', 'uCam', 'uTint', 'uGlow', 'uTime'].forEach(function (n) {
        U[n] = gl.getUniformLocation(prog, n);
      });
    } catch (err) {
      console.error('3D logo disabled:', err);
      canvas.style.display = 'none';
      if (fallbackEl) fallbackEl.hidden = false;
      return { setMode: function () {} };
    }

    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var cssW = canvas.clientWidth || 260;
    var cssH = canvas.clientHeight || 260;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(0, 0, 0, 0);

    var proj = perspective((30 * Math.PI) / 180, canvas.width / canvas.height, 0.1, 50);
    var CAM = 4.9;

    var mode = 'work';
    var angle = 0.6;
    var speed = 0;
    var tilt = 0;
    var shaderTime = 0;
    var tint = COLORS.work.slice();
    var glow = 0.2;
    var stopAnim = null; // { from, to, t0, dur }
    var last = performance.now();
    var dirty = true;

    var yaw = 0, pitch = 0, spin = 0, drag = null;
    canvas.addEventListener('pointerdown', function (e) {
      drag = { x: e.clientX, y: e.clientY, moved: 0 };
      spin = 0;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      yaw += dx * 0.012;
      pitch = Math.max(-1.1, Math.min(1.1, pitch + dy * 0.01));
      spin = dx * 0.45;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      drag.x = e.clientX; drag.y = e.clientY;
      dirty = true;
    });
    function release() {
      if (drag && drag.moved < 4) spin = 11; // клик: раскрутка
      drag = null;
    }
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);

    function setMode(m) {
      if (m === mode) return;
      mode = m;
      if (m === 'work') {
        stopAnim = null;
        speed = 0;
      } else if (m === 'done') {
        var to = Math.ceil((angle + 1.0) / TAU) * TAU;
        stopAnim = { from: angle, to: to, t0: performance.now(), dur: 2200 };
      }
      dirty = true;
    }

    function smooth(a, b, x) { var v = Math.max(0, Math.min(1, (x - a) / (b - a))); return v * v * (3 - 2 * v); }
    function lerp(a, b, k) { return a + (b - a) * k; }

    function frame(now) {
      var dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      var animating = false;

      if (mode === 'work') {
        speed = lerp(speed, 0.95, 1 - Math.exp(-dt * 2.5));
        angle += speed * dt;
        tilt = 0.14 * Math.sin(now / 1300);
        shaderTime += dt;
        glow = 0.2 + 0.12 * Math.sin(now / 500);
        animating = true;
      } else if (mode === 'done') {
        if (stopAnim) {
          var k = Math.min((now - stopAnim.t0) / stopAnim.dur, 1);
          var e = 1 - Math.pow(1 - k, 3);
          angle = lerp(stopAnim.from, stopAnim.to, e);
          tilt = lerp(tilt, 0, 1 - Math.exp(-dt * 4));
          shaderTime += dt * (1 - k);
          animating = true;
          if (k >= 1) { stopAnim = null; angle = angle % TAU; tilt = 0; }
        }
        glow = lerp(glow, 1.0, 1 - Math.exp(-dt * 3));
      } else if (mode === 'error') {
        speed = lerp(speed, 0, 1 - Math.exp(-dt * 4));
        angle += speed * dt;
        tilt = lerp(tilt, 0, 1 - Math.exp(-dt * 3));
        glow = lerp(glow, 0.5, 1 - Math.exp(-dt * 3));
        if (speed > 0.002) animating = true;
      }

      if (!drag) {
        yaw += spin * dt;
        spin *= Math.exp(-dt * 1.8);
        pitch *= Math.exp(-dt * 3);
        if (mode !== 'work' && Math.abs(spin) < 1) yaw = lerp(yaw, Math.round(yaw / TAU) * TAU, 1 - Math.exp(-dt * 3));
        var rest = mode === 'work' ? 0 : Math.abs(yaw - Math.round(yaw / TAU) * TAU);
        if (Math.abs(spin) > 0.01 || Math.abs(pitch) > 0.002 || rest > 0.002) animating = true;
      }

      var target = COLORS[mode];
      var tk = 1 - Math.exp(-dt * 4);
      var tintMoving = false;
      for (var i = 0; i < 3; i++) {
        var nv = lerp(tint[i], target[i], tk);
        if (Math.abs(nv - target[i]) > 0.003) tintMoving = true;
        tint[i] = nv;
      }

      if (animating || tintMoving || dirty) {
        draw();
        dirty = false;
      }
      requestAnimationFrame(frame);
    }

    function draw() {
      var total = angle + yaw;
      var two = models.length > 1;
      var p = total / Math.PI + 0.5, k = Math.floor(p), f = p - k;
      var near = two ? 1 - smooth(0, 0.3, Math.min(f, 1 - f)) : 0; // 1 в момент, когда фигура стоит ребром
      var W = 0.16, from = k, to = k, t = 0;
      if (two && f < W) { from = k - 1; t = 0.5 + f / (2 * W); }
      else if (two && f > 1 - W) { to = k + 1; t = (f - 1 + W) / (2 * W); }
      var one = function (half, cut, inv) {
        var idx = two ? ((half % 2) + 2) % 2 : 0;
        var model = mul(rotX(tilt + pitch), rotY(two ? total - half * Math.PI : total));
        // к моменту смены высоты обеих фигур сходятся к общей
        var sy = two ? lerp(1, 1.37 / (idx ? 1.5 : 1.236), near) : 1;
        model = mul(model, new Float32Array([1, 0, 0, 0, 0, sy, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]));
      var mvp = mul(proj, mul(translate(0, -0.2, -CAM), model));
      gl.uniformMatrix4fv(U.uMVP, false, mvp);
      gl.uniformMatrix4fv(U.uModel, false, model);
      gl.uniformMatrix3fv(U.uRot, false, mat3of(model));
      gl.uniform3f(U.uCam, 0, 0, CAM);
      gl.uniform3f(U.uTint, tint[0], tint[1], tint[2]);
      gl.uniform1f(U.uGlow, glow);
      gl.uniform1f(U.uTime, shaderTime);
        gl.uniform1f(uT, cut);
        gl.uniform1f(uInv, inv);
        drawModel(idx);
      };
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      if (from === to) one(from, 0, 0);
      else { one(from, t, 0); one(to, t, 1); }
    }

    requestAnimationFrame(frame);
    return { setMode: setMode };
  }

  window.Logo3D = { init: init, load: load };
})();

// Conway's Game of Life on a grid that extends past the view. Anything that touches the grid's border is
// removed whole, with every live cell linked to it through gaps of at most one cell, so spaceships leave the
// view and vanish instead of wrapping around or crashing into a wall.
(function () {
  "use strict";
  var fig = document.getElementById("life");
  if (!fig) return;
  var canvas = fig.querySelector("canvas"), g = canvas.getContext("2d");
  var playBtn = fig.querySelector("[data-play]"), restartBtn = fig.querySelector("[data-restart]"), clearBtn = fig.querySelector("[data-clear]");
  var seg = fig.querySelector(".anim-seg"), caption = fig.querySelector(".anim-caption");
  var M = 32, BAND = 2;                            // hidden margin around the view, and the width of the erasing border
  var INK = "36,77,73";

  // ---------------------------------------------------------------- patterns
  function rle(str) {                              // run-length encoded pattern -> [[x, y], ...]
    var out = [], x = 0, y = 0, k = "";
    for (var i = 0; i < str.length; i++) {
      var ch = str[i];
      if (ch >= "0" && ch <= "9") { k += ch; continue; }
      var r = k ? +k : 1; k = "";
      if (ch === "b") x += r;
      else if (ch === "o") for (var j = 0; j < r; j++) out.push([x++, y]);
      else if (ch === "$") { y += r; x = 0; }
    }
    return out;
  }
  var GUN = "24bo$22bobo$12b2o6b2o12b2o$11bo3bo4b2o12b2o$2o8bo5bo3b2o$2o8bo3bob2o4bobo$10bo5bo7bo$11bo3bo$12b2o!";
  var PRESETS = {
    random: {
      label: "Random", speed: 24, settle: true,
      caption: "A random field settles into still lifes, oscillators, and spaceships.",
      cols: function (w) { return Math.max(60, Math.min(150, Math.round(w / 6))); },
      seed: function (set) { for (var y = 0; y < VH; y++) for (var x = 0; x < VW; x++) if (Math.random() < 0.35) set(x, y); }
    },
    gun: {
      label: "Spaceship gun", speed: 15, settle: false,
      caption: "A Gosper gun releases a small spaceship every 30 generations.",
      cols: function () { return 64; },
      seed: function (set) { var y0 = Math.max(3, Math.floor((VH - 9) / 2)); rle(GUN).forEach(function (p) { set(7 + p[0], y0 + p[1]); }); }
    },
    spaceships: {
      label: "Spaceships", speed: 12, settle: false, repeat: 160,
      caption: "Lightweight spaceships glide across the grid, rebuilding themselves every four generations.",
      cols: function () { return 76; },
      seed: function (set) {
        var ship = rle("bo2bo$o4b$o3bo$4o!");
        [0.28, 0.5, 0.72].forEach(function (fraction, index) {
          var x0 = Math.round(VW * (0.72 + index * 0.05));
          var y0 = Math.floor(VH * fraction) - 2;
          ship.forEach(function (p) { set(x0 + p[0], y0 + p[1]); });
        });
      }
    },
    rpent: {
      label: "R-pentomino", speed: 30, settle: true,
      caption: "Five cells create 1,103 generations of activity before settling.",
      cols: function () { return 130; },
      seed: function (set) {                       // its debris spans 109 x 51 cells, 40 left of and 17 above the start
        var x0 = Math.round((VW - 109) / 2) + 40, y0 = Math.round((VH - 51) / 2) + 17;
        rle("b2o$2o$bo!").forEach(function (p) { set(x0 + p[0], y0 + p[1]); });
      }
    },
    pulsar: {
      label: "Pulsar", speed: 8, settle: false,
      caption: "A pulsar expands and contracts through a three-generation cycle.",
      cols: function () { return 44; },
      seed: function (set) {
        var cells = rle("2b3o3b3o$13b$o4bobo4bo$o4bobo4bo$o4bobo4bo$2b3o3b3o$13b$2b3o3b3o$o4bobo4bo$o4bobo4bo$o4bobo4bo$13b$2b3o3b3o!");
        var x0 = Math.floor((VW - 13) / 2), y0 = Math.floor((VH - 13) / 2);
        cells.forEach(function (p) { set(x0 + p[0], y0 + p[1]); });
      }
    },
    acorn: {
      label: "Acorn", speed: 45, settle: true,
      caption: "Seven cells evolve chaotically for more than 5,000 generations before stabilizing.",
      cols: function () { return 110; },
      seed: function (set) {
        var cells = rle("bo$3bo$2o2b3o!");
        var x0 = Math.floor(VW * .42), y0 = Math.floor(VH / 2);
        cells.forEach(function (p) { set(x0 + p[0], y0 + p[1]); });
      }
    }
  };

  // ---------------------------------------------------------------- the grid
  var VW, VH, GW, GH, c, next, heat, stack;        // heat: 7 alive, 1-5 recently dead (fading), 0 empty
  var gen, total, pops, quiet, touched;
  function build() {
    GW = VW + 2 * M; GH = VH + 2 * M;
    c = new Uint8Array(GW * GH); next = new Uint8Array(GW * GH);
    heat = new Uint8Array(GW * GH); stack = new Int32Array(GW * GH);
  }
  function erase(i0) {                             // remove everything linked to cell i0 through gaps of at most one cell
    var sp = 0; stack[sp++] = i0; c[i0] = 0;
    while (sp) {
      var i = stack[--sp], x = i % GW, y = (i / GW) | 0;
      for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) {
        var xx = x + dx, yy = y + dy, j = yy * GW + xx;
        if (xx >= 0 && yy >= 0 && xx < GW && yy < GH && c[j]) { c[j] = 0; stack[sp++] = j; }
      }
    }
  }
  function step() {
    for (var y = 1; y < GH - 1; y++) for (var x = 1, i = y * GW + 1; x < GW - 1; x++, i++) {
      var s = c[i - GW - 1] + c[i - GW] + c[i - GW + 1] + c[i - 1] + c[i + 1] + c[i + GW - 1] + c[i + GW] + c[i + GW + 1];
      next[i] = s === 3 || (s === 2 && c[i]) ? 1 : 0;
    }
    var t = c; c = next; next = t;
    for (y = 0; y < GH; y++) for (x = 0; x < GW; x++) {   // only the border band is scanned
      if (x === BAND && y >= BAND && y < GH - BAND) x = GW - BAND;
      if (c[y * GW + x]) erase(y * GW + x);
    }
    total = 0;
    for (i = 0; i < GW * GH; i++) {
      if (c[i]) { heat[i] = 7; total++; }
      else if (heat[i] === 7) heat[i] = 5;
      else if (heat[i]) heat[i]--;
    }
    gen++;
  }
  function settled() {                             // true once the population has repeated with period 30 for 3 s
    if (!P.settle || touched) return false;
    pops.push(total);
    if (pops.length > 90) pops.shift();
    if (pops.length < 90) return false;
    for (var k = 30; k < 90; k++) if (pops[k] !== pops[k - 30]) { quiet = 0; return false; }
    return ++quiet > 3 * P.speed;
  }

  // ---------------------------------------------------------------- state
  var preset = "random", P, W = 0, H = 0, acc = 0;
  function restart() {
    P = PRESETS[preset];
    VW = P.cols(W || 700); VH = Math.round(VW * (W ? H / W : 0.625));
    build();
    gen = 0; total = 0; pops = []; quiet = 0; touched = false; acc = 0;
    P.seed(function (x, y) { var i = (y + M) * GW + x + M; c[i] = 1; heat[i] = 7; });
    caption.textContent = P.caption;
    draw();
  }

  // ---------------------------------------------------------------- drawing
  function resize() {
    var dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (P) draw();
  }
  function draw() {
    g.fillStyle = "#f3f5ef"; g.fillRect(0, 0, W, H);
    var cs = W / VW, gap = cs >= 4 ? 1 : 0, pop = 0;
    for (var lv = 1; lv <= 7; lv++) {              // fading ghosts first, then live cells, one fill color per pass
      if (lv === 6) continue;
      g.fillStyle = lv === 7 ? "rgb(" + INK + ")" : "rgba(" + INK + "," + (0.05 * lv) + ")";
      for (var y = 0; y < VH; y++) {
        var py = Math.round(y * cs), ph = Math.round((y + 1) * cs) - py - gap;
        for (var x = 0, i = (y + M) * GW + M; x < VW; x++, i++) {
          if (heat[i] !== lv) continue;
          var px = Math.round(x * cs);
          g.fillRect(px, py, Math.round((x + 1) * cs) - px - gap, ph);
          if (lv === 7) pop++;
        }
      }
    }
  }

  // ---------------------------------------------------------------- drawing cells by hand
  var paint = -1, lastX = 0, lastY = 0, lastType = "";
  function cellAt(e) {
    var r = canvas.getBoundingClientRect(), cs = W / VW;
    return [Math.floor((e.clientX - r.left) / cs), Math.floor((e.clientY - r.top) / cs)];
  }
  function setCell(x, y, v) {
    if (x < 0 || y < 0 || x >= VW || y >= VH) return;
    var i = (y + M) * GW + x + M;
    c[i] = v; heat[i] = v ? 7 : 0; touched = true;
  }
  function strokeTo(x, y) {                        // fill in the cells between pointer events on a fast drag
    var n = Math.max(Math.abs(x - lastX), Math.abs(y - lastY));
    for (var k = 1; k <= n; k++) setCell(Math.round(lastX + (x - lastX) * k / n), Math.round(lastY + (y - lastY) * k / n), paint);
    lastX = x; lastY = y;
    draw();
  }
  canvas.addEventListener("pointerdown", function (e) {
    lastType = e.pointerType;
    if (e.pointerType === "touch") return;         // taps arrive as clicks, so a touch can still scroll the page
    var p = cellAt(e);
    if (p[0] < 0 || p[1] < 0 || p[0] >= VW || p[1] >= VH) return;
    paint = c[(p[1] + M) * GW + p[0] + M] ? 0 : 1;
    lastX = p[0]; lastY = p[1];
    setCell(p[0], p[1], paint); draw();
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", function (e) { if (paint >= 0) { var p = cellAt(e); strokeTo(p[0], p[1]); } });
  canvas.addEventListener("pointerup", function () { paint = -1; });
  canvas.addEventListener("pointercancel", function () { paint = -1; });
  canvas.addEventListener("click", function (e) {
    if (lastType !== "touch") return;
    var p = cellAt(e);
    if (p[0] < 0 || p[1] < 0 || p[0] >= VW || p[1] >= VH) return;
    setCell(p[0], p[1], c[(p[1] + M) * GW + p[0] + M] ? 0 : 1); draw();
  });

  // ---------------------------------------------------------------- loop and controls
  function frame(dt) {
    acc += P.speed * dt;
    var n = 0;
    while (acc >= 1 && n++ < 4) {
      step(); acc -= 1;
      if (settled() || (P.repeat && gen >= P.repeat && !touched)) { restart(); break; }
    }
    if (n) draw();
  }
  var player = new AnimationPlayer(canvas, playBtn, { fps: 24, tick: frame });

  Object.keys(PRESETS).forEach(function (key) {
    var b = document.createElement("button");
    b.type = "button"; b.className = "anim-btn"; b.textContent = PRESETS[key].label;
    b.dataset.preset = key;
    b.setAttribute("aria-pressed", key === preset);
    b.addEventListener("click", function () {
      preset = key;
      seg.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", x === b); });
      restart();
    });
    seg.appendChild(b);
  });
  restartBtn.addEventListener("click", function () {
    preset = "random";
    seg.querySelectorAll("button").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.preset === preset); });
    restart();
  });
  clearBtn.addEventListener("click", function () { player.pause(); c.fill(0); heat.fill(0); touched = true; draw(); });
  new ResizeObserver(resize).observe(canvas);
  resize();
  restart();
})();

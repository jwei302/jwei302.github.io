// Planar Newtonian three-body problem (G = 1), integrated live with Yoshida's 4th-order symplectic
// step. The step size follows the closest pair, so close encounters are resolved instead of slingshotting.
(function () {
  "use strict";
  var fig = document.getElementById("threebody");
  if (!fig) return;
  var canvas = fig.querySelector("canvas"), g = canvas.getContext("2d");
  var playBtn = fig.querySelector("[data-play]"), restartBtn = fig.querySelector("[data-restart]");
  var seg = fig.querySelector(".anim-seg"), caption = fig.querySelector(".anim-caption");
  var COLORS = ["#e9b38b", "#89c6bb", "#e7d48b"];
  var ETA = 0.01;

  // ---------------------------------------------------------------- initial conditions
  var V3 = [-0.93240737, -0.86473146];
  var OMEGA = Math.sqrt(1 / Math.sqrt(3));     // equal unit masses on a unit circle: ω² = m / (√3 R³)
  var PRESETS = {
    eight: {
      label: "Figure eight", view: 1.45, speed: 1.6, trail: 6.4, tmax: Infinity,
      caption: "Three equal masses trace a stable figure-eight orbit.",
      init: function () {
        return [[1, 1, 1], [[-0.97000436, 0.24308753], [0.97000436, -0.24308753], [0, 0]],
          [[-V3[0] / 2, -V3[1] / 2], [-V3[0] / 2, -V3[1] / 2], V3]];
      }
    },
    lagrange: {
      label: "Lagrange", view: 2.6, speed: 3, trail: 6, tmax: 160,
      caption: "A rotating equilateral triangle slowly comes apart as tiny errors grow.",
      init: function () {
        var m = [], p = [], v = [];
        for (var i = 0; i < 3; i++) {
          var a = Math.PI / 2 + 2 * Math.PI * i / 3;
          m.push(1); p.push([Math.cos(a), Math.sin(a)]); v.push([-OMEGA * Math.sin(a), OMEGA * Math.cos(a)]);
        }
        return [m, p, v];
      }
    },
    pythagorean: {
      label: "Pythagorean", view: 5, speed: 2, trail: 5, tmax: 110,
      caption: "Three bodies begin at rest. After close encounters, one is ejected.",
      init: function () { return [[3, 4, 5], [[1, 3], [-2, -1], [1, -1]], [[0, 0], [0, 0], [0, 0]]]; }
    },
    hierarchical: {
      label: "Hierarchical Systems", view: 6.4, speed: 3.2, trail: 8, tmax: 400,
      caption: "A close binary orbits within the much wider orbit of a third body.",
      init: function () {
        // Circular Jacobi orbits: inner separation 0.8, outer separation 5.
        var inner = Math.sqrt(2 / 0.8) / 2, outer = Math.sqrt(2.5 / 5);
        return [[1, 1, 0.5], [[-1.4, 0], [-0.6, 0], [4, 0]],
          [[0, -0.2 * outer - inner], [0, -0.2 * outer + inner], [0, 0.8 * outer]]];
      }
    },
    collinear: {
      label: "Collinear Configuration", view: 2.2, speed: 1, trail: 5.6, tmax: 80,
      caption: "Euler’s rotating line: a tiny perturbation reveals the instability of this collinear orbit.",
      init: function () {
        var omega = Math.sqrt(1.25);
        return [[1, 1, 1], [[-1, 0], [0, 0.0001], [1, 0]], [[0, -omega], [0, 0], [0, omega]]];
      }
    },
    trapezium: {
      label: "Trapezium system", view: 3.4, speed: 1.2, trail: 6, tmax: 100,
      caption: "A compact, non-hierarchical triple: all three separations are comparable, allowing repeated close encounters.",
      init: function () {
        return [[1, 0.85, 1.15], [[-1.1, -0.45], [0.95, -0.55], [0.15, 1]],
          [[0.12, -0.3], [0.26, 0.21], [-0.3, 0.07]]];
      }
    },
    random: {
      label: "Random", view: 2.6, speed: 1.6, trail: 6, tmax: 240,
      caption: "A random bound trio usually ejects one body and leaves a pair.",
      init: function () {
        for (;;) {
          var m = [], p = [], v = [];
          for (var i = 0; i < 3; i++) {
            var r = 1.2 * Math.sqrt(Math.random()), a = 2 * Math.PI * Math.random();
            m.push(0.6 + 0.8 * Math.random()); p.push([r * Math.cos(a), r * Math.sin(a)]);
            v.push([0.4 * (Math.random() - 0.5), 0.4 * (Math.random() - 0.5)]);
          }
          var s = make([m, p, v]), k = 0, u = 0, close = false;
          for (i = 0; i < 3; i++) k += 0.5 * s.m[i] * (s.vx[i] * s.vx[i] + s.vy[i] * s.vy[i]);
          for (i = 0; i < 3; i++) for (var j = i + 1; j < 3; j++) {
            var d = Math.hypot(s.x[j] - s.x[i], s.y[j] - s.y[i]);
            if (d < 0.6) close = true;
            u += s.m[i] * s.m[j] / d;
          }
          if (!close && k < 0.5 * u) return [m, p, v];   // bound, and not starting in a near-collision
        }
      }
    }
  };

  // ---------------------------------------------------------------- physics
  function make(ic) {                             // state in the center-of-mass frame
    var m = ic[0], p = ic[1], v = ic[2], M = m[0] + m[1] + m[2], cx = 0, cy = 0, px = 0, py = 0;
    var s = { t: 0, m: Float64Array.from(m), x: new Float64Array(3), y: new Float64Array(3), vx: new Float64Array(3), vy: new Float64Array(3) };
    for (var i = 0; i < 3; i++) { cx += m[i] * p[i][0]; cy += m[i] * p[i][1]; px += m[i] * v[i][0]; py += m[i] * v[i][1]; }
    for (i = 0; i < 3; i++) { s.x[i] = p[i][0] - cx / M; s.y[i] = p[i][1] - cy / M; s.vx[i] = v[i][0] - px / M; s.vy[i] = v[i][1] - py / M; }
    return s;
  }
  var ax = new Float64Array(3), ay = new Float64Array(3);
  function accel(s) {
    ax.fill(0); ay.fill(0);
    for (var i = 0; i < 3; i++) for (var j = i + 1; j < 3; j++) {
      var dx = s.x[j] - s.x[i], dy = s.y[j] - s.y[i], r2 = dx * dx + dy * dy + 1e-12, inv = 1 / (r2 * Math.sqrt(r2));
      ax[i] += s.m[j] * dx * inv; ay[i] += s.m[j] * dy * inv;
      ax[j] -= s.m[i] * dx * inv; ay[j] -= s.m[i] * dy * inv;
    }
  }
  function timestep(s) {                          // a fraction of the shortest free-fall or crossing time
    var dt = Infinity;
    for (var i = 0; i < 3; i++) for (var j = i + 1; j < 3; j++) {
      var r = Math.hypot(s.x[j] - s.x[i], s.y[j] - s.y[i]), v = Math.hypot(s.vx[j] - s.vx[i], s.vy[j] - s.vy[i]) + 1e-12;
      dt = Math.min(dt, Math.sqrt(r * r * r / (s.m[i] + s.m[j])), r / v);
    }
    return ETA * dt;
  }
  var CBRT2 = Math.cbrt(2), W1 = 1 / (2 - CBRT2), W0 = -CBRT2 * W1;
  var DRIFT = [W1 / 2, (W0 + W1) / 2, (W0 + W1) / 2, W1 / 2], KICK = [W1, W0, W1];
  function step(s, dt) {
    for (var k = 0; k < 4; k++) {
      for (var i = 0; i < 3; i++) { s.x[i] += DRIFT[k] * s.vx[i] * dt; s.y[i] += DRIFT[k] * s.vy[i] * dt; }
      if (k < 3) { accel(s); for (i = 0; i < 3; i++) { s.vx[i] += KICK[k] * ax[i] * dt; s.vy[i] += KICK[k] * ay[i] * dt; } }
    }
    s.t += dt;
  }
  // ---------------------------------------------------------------- state
  var preset = "eight", P, s, trails, last, outFor = 0;
  var W = 0, H = 0, scale = 1;
  var figureEightGuide = [];
  (function () {
    var guideState = make(PRESETS.eight.init());
    while (guideState.t < 6.32) {
      figureEightGuide.push([guideState.x[0], guideState.y[0]]);
      step(guideState, Math.min(0.025, 6.32 - guideState.t));
    }
  })();

  function restart() {
    P = PRESETS[preset];
    s = make(P.init());
    trails = [[], [], []];
    last = [null, null, null];
    outFor = 0;
    record(true);
    caption.textContent = P.caption;
    draw();
  }
  function record(force) {                        // keep a point when the body has moved a pixel or so
    var minD = 1.2 / scale;
    for (var i = 0; i < 3; i++) {
      var l = last[i];
      if (force || !l || Math.hypot(s.x[i] - l[0], s.y[i] - l[1]) > minD || s.t - l[2] > 0.1) {
        l = [s.x[i], s.y[i], s.t]; trails[i].push(l); last[i] = l;
      }
    }
  }
  function advance(dtReal) {
    // Bound work per frame; extremely close encounters slow simulated time.
    var target = s.t + P.speed * dtReal, n = 0, deadline = performance.now() + 2;
    while (s.t < target && n++ < 2000) {
      step(s, Math.min(timestep(s), target - s.t));
      record(false);
      if (n % 32 === 0 && performance.now() >= deadline) break;
    }
    var cut = s.t - P.trail;
    for (var i = 0; i < 3; i++) {
      var tr = trails[i], k = 0;
      while (k < tr.length - 1 && tr[k][2] < cut) k++;
      if (k) tr.splice(0, k);
    }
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
    scale = P === PRESETS.eight ? (W / 2) / P.view : Math.min(W / 2, (H - 56) / 2) / P.view;
    var X = function (x) { return W / 2 + x * scale; }, Y = function (y) { return H / 2 - y * scale; };
    g.fillStyle = "#102526"; g.fillRect(0, 0, W, H);
    g.lineJoin = "round"; g.lineCap = "round";
    if (preset === "eight") {
      g.beginPath();
      for (var q = 0; q < figureEightGuide.length; q++) {
        var point = figureEightGuide[q];
        if (q === 0) g.moveTo(X(point[0]), Y(point[1]));
        else g.lineTo(X(point[0]), Y(point[1]));
      }
      g.strokeStyle = "rgba(217, 233, 219, 0.18)";
      g.lineWidth = 1;
      g.stroke();
    }
    g.lineWidth = 2.2;
    var BUCKETS = 10;
    for (var i = 0; i < 3; i++) {                 // trails fade with age, drawn in a few alpha bands
      var tr = trails[i];
      g.strokeStyle = COLORS[i];
      var cursor = 1;
      for (var b = 0; b < BUCKETS; b++) {
        var lo = s.t - P.trail * (BUCKETS - b) / BUCKETS, hi = s.t - P.trail * (BUCKETS - b - 1) / BUCKETS, open = false;
        g.globalAlpha = 0.95 * (b + 1) / BUCKETS;
        g.beginPath();
        for (var k = cursor; k < tr.length; k++) {
          var t = tr[k][2];
          if (t > hi) break;
          cursor = k + 1;
          if (t < lo) { open = false; continue; }
          if (!open) { g.moveTo(X(tr[k - 1][0]), Y(tr[k - 1][1])); open = true; }
          g.lineTo(X(tr[k][0]), Y(tr[k][1]));
        }
        g.stroke();
      }
    }
    g.globalAlpha = 1;
    for (i = 0; i < 3; i++) {
      var radius = 4.5 + 3 * Math.cbrt(s.m[i]), glowSize = radius * 5;
      g.drawImage(glows[i], X(s.x[i]) - glowSize / 2, Y(s.y[i]) - glowSize / 2, glowSize, glowSize);
      g.beginPath();
      g.arc(X(s.x[i]), Y(s.y[i]), radius, 0, 2 * Math.PI);
      g.fillStyle = COLORS[i]; g.fill();
      g.lineWidth = 1.5; g.strokeStyle = "#f5f6ec"; g.stroke();
    }
  }

  // ---------------------------------------------------------------- loop and controls
  var glows = COLORS.map(function (color) {
    var sprite = document.createElement("canvas");
    sprite.width = sprite.height = 64;
    var context = sprite.getContext("2d"), gradient = context.createRadialGradient(32, 32, 4, 32, 32, 32);
    gradient.addColorStop(0, color + "80"); gradient.addColorStop(1, color + "00");
    context.fillStyle = gradient; context.fillRect(0, 0, 64, 64);
    return sprite;
  });
  function frame(dt) {
    advance(dt);
    var out = true;                               // restart once every body has left the view
    for (var i = 0; i < 3; i++) if (Math.abs(s.x[i]) < 1.1 * P.view && Math.abs(s.y[i]) * scale < 0.55 * H) out = false;
    outFor = out ? outFor + dt : 0;
    if (outFor > 1 || s.t > P.tmax) restart(); else draw();
  }
  var player = new AnimationPlayer(canvas, playBtn, { fps: 24, tick: frame });

  Object.keys(PRESETS).forEach(function (key) {
    var b = document.createElement("button");
    b.type = "button"; b.className = "anim-btn"; b.textContent = PRESETS[key].label;
    b.setAttribute("aria-pressed", key === preset);
    b.addEventListener("click", function () {
      preset = key;
      seg.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", x === b); });
      restart();
    });
    seg.appendChild(b);
  });
  restartBtn.addEventListener("click", restart);
  new ResizeObserver(resize).observe(canvas);
  resize();
  restart();
})();

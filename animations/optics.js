/* One linked scene: nanofin geometry, redirected light, and equivalent lens profiles. */
(function () {
  "use strict";
  const fig = document.getElementById("metalens");
  if (!fig) return;
  const canvas = fig.querySelector("canvas"), g = canvas.getContext("2d");
  const strength = fig.querySelector("[data-focus-strength]");
  const interaction = fig.querySelector(".optics-grid-interaction");
  const gridCanvas = document.createElement("canvas"), gridContext = gridCanvas.getContext("2d");
  const DARK = "#0e2325", MUTED = "#a3bcb4", TAU = 2 * Math.PI;
  let focal = 70, loadedFocal = 70, image = null, phase = null, elapsed = 0, width = 720;
  let requested = false, request = 0, lastFrame = -1, loadTimer = 0, paint = 0, gridDirty = true;
  let zoom = 1, yaw = -.43, tilt = .52, rays = [], geometry;
  const cache = new Map(), pointers = new Map();

  function layout() {
    const mobile = width <= 600;
    return mobile ? {
      height: 760, grid: { x: 20, y: 48, w: 680, h: 330 }, cx: 280, cy: 150, scale: 6,
      lens: 150, start: 174, right: 692, firstY: 438, secondY: 600, fieldHeight: 110,
      firstLabel: 417, secondLabel: 580, focusLabel: 742
    } : {
      height: 460, grid: { x: 18, y: 56, w: 300, h: 350 }, cx: 155, cy: 165, scale: 5.2,
      lens: 379, start: 408, right: 699, firstY: 96, secondY: 279, fieldHeight: 119,
      firstLabel: 76, secondLabel: 259, focusLabel: 437
    };
  }
  function surface(y, x = 0, f = loadedFocal) {
    return -Math.PI * (Math.hypot(x, y, f) - f);
  }
  function label(text, x, y, context = g) {
    context.fillStyle = MUTED;
    context.font = `${Math.max(12, 10 * 720 / width)}px "Source Serif 4", Georgia, serif`;
    context.textAlign = "center"; context.fillText(text, x, y);
  }
  function polygon(context, points, fill, stroke) {
    context.beginPath(); points.forEach((p, i) => i ? context.lineTo(p[0], p[1]) : context.moveTo(p[0], p[1])); context.closePath();
    if (fill) { context.fillStyle = fill; context.fill(); }
    if (stroke) { context.strokeStyle = stroke; context.lineWidth = .65; context.stroke(); }
  }
  function insideGrid(x, y) {
    const r = geometry.grid;
    return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  }
  function rebuildGrid() {
    gridDirty = false;
    gridCanvas.width = canvas.width; gridCanvas.height = canvas.height;
    const c = gridContext, l = geometry, rect = l.grid;
    c.setTransform(canvas.width / 720, 0, 0, canvas.height / l.height, 0, 0);
    c.save(); c.beginPath(); c.rect(rect.x, rect.y, rect.w, rect.h); c.clip();
    const co = Math.cos(yaw), si = Math.sin(yaw), scale = l.scale * zoom;
    const project = (x, y, z = 0) => [l.cx + (x * co - y * si) * scale - z * .6 * scale,
      l.cy + (x * si + y * co) * tilt * scale - z * .9 * scale];
    // Axial distance is compressed in this schematic to keep the rays in view.
    // Fin orientation and the diffraction fields use the same uncompressed phase.
    const focus = project(0, 0, -loadedFocal * .36);
    rays = [[-14, -9], [-8, 15], [0, 0], [14, -9], [8, 15]].map(([x, y]) => ({
      start: project(x, y, 13), surface: project(x, y, .78), end: focus
    }));
    c.strokeStyle = "rgba(173,202,173,.33)"; c.lineWidth = .9;
    rays.forEach(ray => { c.beginPath(); c.moveTo(...ray.start); c.lineTo(...ray.surface); c.stroke(); });
    const rim = Array.from({ length: 96 }, (_, i) => project(23.5 * Math.cos(TAU * i / 96), 23.5 * Math.sin(TAU * i / 96)));
    polygon(c, rim.map(p => [p[0], p[1] + 4 * zoom]), "#1c3a3c", "#4b6e67");
    polygon(c, rim, "#254847", "#6b8a7d");
    const cells = [];
    for (let row = -18; row <= 18; row++) for (let col = -18; col <= 18; col++) {
      const x = col * 1.2, y = row * 1.2;
      if (Math.hypot(x, y) < 22.2) cells.push({ x, y, depth: x * si + y * co });
    }
    cells.sort((a, b) => a.depth - b.depth);
    for (const cell of cells) {
      // Ideal geometric-phase half-wave nanofin: cross-polarized phase = 2 × orientation.
      // Dimensions illustrate a geometry rather than a fabrication-ready design.
      const angle = surface(cell.y, cell.x) / 2, ca = Math.cos(angle), sa = Math.sin(angle);
      const corners = [[-.44, -.15], [.44, -.15], [.44, .15], [-.44, .15]].map(([x, y]) => [cell.x + x * ca - y * sa, cell.y + x * sa + y * ca]);
      const top = corners.map(([x, y]) => project(x, y, .78)), bottom = corners.map(([x, y]) => project(x, y));
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4, dx = corners[j][0] - corners[i][0], dy = corners[j][1] - corners[i][1];
        if (dy * si - dx * co > 0) polygon(c, [bottom[i], bottom[j], top[j], top[i]], "#789488");
      }
      polygon(c, top, "#e0dfbe", "#f6efd580");
    }
    c.strokeStyle = "rgba(221,218,164,.43)"; c.lineWidth = 1;
    rays.forEach(ray => { c.beginPath(); c.moveTo(...ray.surface); c.lineTo(...ray.end); c.stroke(); });
    c.restore();
  }
  function drawGridLight() {
    const rect = geometry.grid;
    g.save(); g.beginPath(); g.rect(rect.x, rect.y, rect.w, rect.h); g.clip();
    rays.forEach((ray, i) => {
      const t = (elapsed * .26 + i * .17) % 1, before = t < .35;
      const a = before ? ray.start : ray.surface, b = before ? ray.surface : ray.end;
      const u = before ? t / .35 : (t - .35) / .65;
      const x = a[0] + (b[0] - a[0]) * u, y = a[1] + (b[1] - a[1]) * u;
      g.fillStyle = "#eee5b9"; g.beginPath(); g.arc(x, y, 1.65, 0, TAU); g.fill();
    });
    if (rays.length) {
      const p = rays[0].end, glow = g.createRadialGradient(p[0], p[1], 0, p[0], p[1], 11);
      glow.addColorStop(0, "rgba(250,235,178,.8)"); glow.addColorStop(.3, "rgba(225,217,157,.25)"); glow.addColorStop(1, "rgba(225,217,157,0)");
      g.fillStyle = glow; g.beginPath(); g.arc(p[0], p[1], 11, 0, TAU); g.fill();
    }
    g.restore();
  }
  function lensShape(y) {
    const l = geometry, h = l.fieldHeight, scale = (l.right - l.start) / 140;
    const edge = Math.hypot(22, loadedFocal), points = [];
    const half = u => 1.2 + (edge - Math.hypot(u, loadedFocal)) * scale;
    for (let i = 0; i <= 60; i++) { const u = -22 + 44 * i / 60; points.push([l.lens - half(u), y + h / 2 + u / 84 * h]); }
    for (let i = 60; i >= 0; i--) { const u = -22 + 44 * i / 60; points.push([l.lens + half(u), y + h / 2 + u / 84 * h]); }
    polygon(g, points, "#7fa99b66", "#d4e5c9");
  }
  function waveRow(y, frame, convex) {
    const l = geometry, h = l.fieldHeight, scale = (l.right - l.start) / 140;
    g.drawImage(image, 0, frame * 256, 360, 256, l.start, y, l.right - l.start, h);
    const left = width <= 600 ? 26 : 336, right = l.lens - 16, wavelength = scale * 2;
    g.save(); g.beginPath(); g.rect(left, y + h * .23, right - left, h * .54); g.clip();
    for (let i = -1; i < 30; i++) {
      const x = left + i * wavelength + frame / 16 * wavelength;
      g.strokeStyle = "#86a89a"; g.lineWidth = .9; g.beginPath(); g.moveTo(x, y + h * .23); g.lineTo(x, y + h * .77); g.stroke();
    }
    g.restore();
    if (convex) lensShape(y);
    else for (let j = 58; j < 198; j++) {
      const v = (Math.cos(phase[j]) + 1) / 2;
      g.fillStyle = `rgb(${90 + 152 * v},${118 + 116 * v},${108 + 91 * v})`;
      g.fillRect(l.lens - 2, y + j / phase.length * h, 4, h / phase.length + .2);
    }
  }
  function draw(force = false) {
    if (!image || !geometry) return;
    const frame = Math.floor(elapsed * 9) % 16;
    if (!force && frame === lastFrame && !gridDirty) return;
    lastFrame = frame;
    if (gridDirty) rebuildGrid();
    const l = geometry;
    g.setTransform(canvas.width / 720, 0, 0, canvas.height / l.height, 0, 0);
    g.fillStyle = DARK; g.fillRect(0, 0, 720, l.height);
    g.drawImage(gridCanvas, 0, 0, 720, l.height); drawGridLight();
    waveRow(l.firstY, frame, true); waveRow(l.secondY, frame, false);
    const focusX = l.start + (l.right - l.start) / 140 * loadedFocal;
    g.strokeStyle = "rgba(232,231,212,.23)"; g.setLineDash([2, 5]);
    g.beginPath(); g.moveTo(focusX, l.firstY); g.lineTo(focusX, l.secondY + l.fieldHeight); g.stroke(); g.setLineDash([]);
    const labelX = width <= 600 ? 139 : (l.lens + l.right) / 2;
    label("Convex glass", labelX, l.firstLabel); label("Flat metasurface", labelX, l.secondLabel);
    label("Same focal distance", Math.min(focusX, 610), l.focusLabel);
    label("Nanofin array & light", width <= 600 ? 220 : 167, 33);
    if (width > 600) {
      g.strokeStyle = "#2e4c49"; g.beginPath(); g.moveTo(325, 54); g.lineTo(325, 405); g.stroke();
    } else {
      g.strokeStyle = "#2e4c49"; g.beginPath(); g.moveTo(30, 394); g.lineTo(690, 394); g.stroke();
    }
  }
  function schedulePaint() {
    gridDirty = true;
    if (!paint) paint = requestAnimationFrame(() => { paint = 0; draw(true); });
  }
  function load() {
    clearTimeout(loadTimer); requested = true;
    const token = ++request, f = focal, key = "focus" + (f === 70 ? "" : "-" + f);
    canvas.setAttribute("aria-busy", "true");
    let next = cache.get(key);
    if (next) cache.delete(key); else next = new Image();
    cache.set(key, next);
    while (cache.size > 3) cache.delete(cache.keys().next().value);
    function show() {
      if (token !== request) return;
      image = next; loadedFocal = f; gridDirty = true;
      phase = Float32Array.from({ length: 256 }, (_, j) => surface((j / 255 - .5) * 84));
      canvas.setAttribute("aria-busy", "false"); draw(true);
    }
    if (next.complete && next.naturalWidth) { show(); return; }
    next.onload = show;
    next.onerror = () => { if (token === request) canvas.setAttribute("aria-busy", "false"); };
    next.src = `assets/optics/${key}.webp`;
  }
  new AnimationPlayer(canvas, fig.querySelector("[data-play]"), {
    fps: 18,
    onStart() { if (!requested) load(); },
    tick(dt) { if (image) { elapsed += dt; draw(); } }
  });
  strength.addEventListener("input", () => {
    focal = 110 - 5 * Number(strength.value);
    strength.setAttribute("aria-valuetext", `Focal distance ${focal} relative units`);
    clearTimeout(loadTimer); loadTimer = setTimeout(load, 75);
  });
  strength.addEventListener("change", load);
  function setZoom(value) { zoom = Math.min(4, Math.max(1, value)); schedulePaint(); }
  fig.querySelectorAll("[data-grid-zoom]").forEach(b => b.addEventListener("click", () => setZoom(zoom * (b.dataset.gridZoom === "in" ? 1.4 : 1 / 1.4))));
  function coordinates(event) {
    const r = canvas.getBoundingClientRect();
    return [(event.clientX - r.left) / r.width * 720, (event.clientY - r.top) / r.height * geometry.height];
  }
  interaction.addEventListener("wheel", event => {
    if (!geometry || !insideGrid(...coordinates(event))) return;
    event.preventDefault(); setZoom(zoom * Math.exp(-event.deltaY * .0015));
  }, { passive: false });
  interaction.addEventListener("pointerdown", event => {
    if (!geometry || !insideGrid(...coordinates(event))) return;
    event.preventDefault(); interaction.setPointerCapture(event.pointerId); pointers.set(event.pointerId, [event.clientX, event.clientY]);
  });
  interaction.addEventListener("pointermove", event => {
    if (!geometry) return;
    const inGrid = insideGrid(...coordinates(event));
    interaction.style.cursor = pointers.size ? "grabbing" : inGrid ? "grab" : "default";
    if (!pointers.has(event.pointerId)) return;
    const old = pointers.get(event.pointerId), others = [...pointers.entries()].filter(([id]) => id !== event.pointerId);
    if (others.length) {
      const p = others[0][1], before = Math.hypot(old[0] - p[0], old[1] - p[1]);
      if (before > 1) setZoom(zoom * Math.hypot(event.clientX - p[0], event.clientY - p[1]) / before);
    } else {
      yaw += (event.clientX - old[0]) * .006;
      tilt = Math.min(.78, Math.max(.25, tilt + (event.clientY - old[1]) * .002)); schedulePaint();
    }
    pointers.set(event.pointerId, [event.clientX, event.clientY]);
  });
  ["pointerup", "pointercancel", "lostpointercapture"].forEach(name => interaction.addEventListener(name, event => pointers.delete(event.pointerId)));
  fig.querySelector("[data-restart]").addEventListener("click", () => {
    elapsed = 0; yaw = -.43; tilt = .52; zoom = 1; schedulePaint();
  });
  new ResizeObserver(() => {
    width = canvas.clientWidth; geometry = layout();
    const dpr = Math.min(devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(width * dpr); canvas.height = Math.round(width * geometry.height / 720 * dpr);
    gridDirty = true;
    interaction.style.left = `${geometry.grid.x / 720 * 100}%`;
    interaction.style.top = `${geometry.grid.y / geometry.height * 100}%`;
    interaction.style.width = `${geometry.grid.w / 720 * 100}%`;
    interaction.style.height = `${geometry.grid.h / geometry.height * 100}%`;
    draw(true);
  }).observe(canvas);
  const observer = new IntersectionObserver(entries => {
    if (entries[0].isIntersecting && !requested) { load(); observer.disconnect(); }
  }, { rootMargin: "240px" });
  observer.observe(canvas);
})();

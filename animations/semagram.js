// Compare whole-image noise transport with counterclockwise stroke sampling.
(function () {
  "use strict";

  const figure = document.getElementById("semagram");
  if (!figure) return;

  const canvas = figure.querySelector(".anim-canvas");
  const ctx = canvas.getContext("2d");
  const playButton = figure.querySelector("[data-play]");
  const restartButton = figure.querySelector("[data-restart]");
  const nextButton = figure.querySelector("[data-next]");
  const resolution = 128;
  const center = resolution / 2;
  const pixels = resolution * resolution;
  const steps = 48;
  const strokeCount = 28;

  const glyphCanvas = document.createElement("canvas");
  glyphCanvas.width = glyphCanvas.height = resolution;
  const glyphContext = glyphCanvas.getContext("2d", { willReadFrequently: true });
  const tileCanvas = document.createElement("canvas");
  tileCanvas.width = tileCanvas.height = resolution;
  const tileContext = tileCanvas.getContext("2d");
  const tileImage = tileContext.createImageData(resolution, resolution);
  const autoregressiveCanvas = document.createElement("canvas");
  autoregressiveCanvas.width = autoregressiveCanvas.height = resolution;
  const autoregressiveContext = autoregressiveCanvas.getContext("2d");

  let diffusionTiles = [];
  let path = [];
  let arGenerator = null;
  let arStrokes = [];
  let position = 0;
  let width = 0;
  let height = 0;
  let spareNormal = null;

  function randomBetween(min, max) { return min + (max - min) * Math.random(); }

  function normal() {
    if (spareNormal !== null) {
      const value = spareNormal;
      spareNormal = null;
      return value;
    }
    const radius = Math.sqrt(-2 * Math.log(Math.max(1e-12, Math.random())));
    const angle = 2 * Math.PI * Math.random();
    spareNormal = radius * Math.sin(angle);
    return radius * Math.cos(angle);
  }

  function makeStyle() {
    return {
      radius: randomBetween(34, 38),
      waveA: randomBetween(2.2, 4.2),
      waveB: randomBetween(1.2, 2.7),
      phaseA: randomBetween(0, 2 * Math.PI),
      phaseB: randomBetween(0, 2 * Math.PI),
      rotation: randomBetween(-Math.PI, Math.PI)
    };
  }

  function ringRadius(angle, style) {
    return style.radius + style.waveA * Math.sin(3 * angle + style.phaseA) +
      style.waveB * Math.cos(7 * angle + style.phaseB);
  }

  function pointOnRing(angle, style) {
    const radius = ringRadius(angle, style);
    return [radius * Math.cos(angle), radius * Math.sin(angle)];
  }

  function makeArc(start, span, style, lineWidth) {
    const points = [];
    const count = 18;
    for (let i = 0; i <= count; i++) {
      points.push(pointOnRing(start + span * i / count, style));
    }
    return { points, width: lineWidth };
  }

  function makeBezier(start, controlA, controlB, end, lineWidth) {
    const points = [];
    const count = 14;
    for (let i = 0; i <= count; i++) {
      const t = i / count;
      const u = 1 - t;
      points.push([
        u * u * u * start[0] + 3 * u * u * t * controlA[0] + 3 * u * t * t * controlB[0] + t * t * t * end[0],
        u * u * u * start[1] + 3 * u * u * t * controlA[1] + 3 * u * t * t * controlB[1] + t * t * t * end[1]
      ]);
    }
    return { points, width: lineWidth };
  }

  function makeRadialMark(angle, style, length, bend, width) {
    const start = pointOnRing(angle, style);
    const radial = [Math.cos(angle), Math.sin(angle)];
    const tangent = [-radial[1], radial[0]];
    const end = [start[0] + length * radial[0] + bend * tangent[0],
      start[1] + length * radial[1] + bend * tangent[1]];
    const controlA = [start[0] + length * .35 * radial[0], start[1] + length * .35 * radial[1]];
    const controlB = [end[0] - length * .25 * radial[0], end[1] - length * .25 * radial[1]];
    return makeBezier(start, controlA, controlB, end, width);
  }

  function createArrivalSampler(randomized) {
    const style = randomized ? makeStyle() : {
      radius: 35.5,
      waveA: 2.8,
      waveB: 1.5,
      phaseA: .45,
      phaseB: 1.15,
      rotation: 0
    };
    const strokes = [];
    const segmentAngle = 2 * Math.PI / strokeCount;
    const offset = randomized ? Math.floor(Math.random() * 5) : 0;
    const clusters = [3 + offset, 11 + offset, 20 + offset, 26 + offset].map(value => value % strokeCount);

    return {
      style,
      strokes,
      next() {
        const index = strokes.length;
        const startAngle = Math.PI / 2 - index * segmentAngle;
        const centerAngle = startAngle - segmentAngle / 2;
        const widthWave = 5.2 + 2.5 * Math.sin(index * .58 + style.phaseB) +
          1.15 * Math.cos(index * 1.31 + style.phaseA);
        const stroke = makeArc(startAngle, -(segmentAngle + .018), style, Math.max(2.8, widthWave));
        stroke.accents = [];
        stroke.blobs = [];

        for (let c = 0; c < clusters.length; c++) {
          const distance = Math.min((index - clusters[c] + strokeCount) % strokeCount,
            (clusters[c] - index + strokeCount) % strokeCount);
          if (distance <= 1) {
            const count = distance === 0 ? 2 : 1;
            for (let j = 0; j < count; j++) {
              const spread = (j - (count - 1) / 2) * .07;
              const length = 7 + 4 * ((index + j + c) % 3);
              const bend = ((index + c + j) % 2 ? 1 : -1) * (2 + (index % 3));
              stroke.accents.push(makeRadialMark(centerAngle + spread, style, length, bend, 1 + .45 * j));
            }
          }
          if (index === clusters[c]) {
            const point = pointOnRing(centerAngle, style);
            stroke.blobs.push({ point, rx: 3.8 + c % 2, ry: 2.6 + (c + 1) % 2, angle: centerAngle });
          }
        }

        strokes.push(stroke);
        return stroke;
      }
    };
  }

  function createStrokeSampler() { return createArrivalSampler(true); }
  function createAutoregressiveSampler() { return createArrivalSampler(false); }

  function drawStroke(context, stroke) {
    if (stroke.dot) {
      context.beginPath();
      context.arc(stroke.point[0], stroke.point[1], stroke.radius, 0, 2 * Math.PI);
      context.fill();
      return;
    }
    if (!stroke.points.length) return;
    context.beginPath();
    context.moveTo(stroke.points[0][0], stroke.points[0][1]);
    for (let i = 1; i < stroke.points.length; i++) context.lineTo(stroke.points[i][0], stroke.points[i][1]);
    context.lineWidth = stroke.width;
    context.stroke();
    if (stroke.blobs) {
      for (const blob of stroke.blobs) {
        context.beginPath();
        context.ellipse(blob.point[0], blob.point[1], blob.rx, blob.ry, blob.angle, 0, 2 * Math.PI);
        context.fill();
      }
    }
    if (stroke.accents) {
      for (const accent of stroke.accents) drawStroke(context, accent);
    }
  }

  function drawStrokeSequence(context, strokes, count, style) {
    context.fillStyle = "#111";
    context.strokeStyle = "#111";
    context.lineCap = "round";
    context.lineJoin = "round";
    context.save();
    context.translate(center, center);
    context.rotate(style.rotation);
    for (let i = 0; i < Math.min(count, strokes.length); i++) drawStroke(context, strokes[i]);
    context.restore();
  }

  function makeTemplate() {
    const sampler = createStrokeSampler();
    while (sampler.strokes.length < strokeCount) sampler.next();

    glyphContext.fillStyle = "#fff";
    glyphContext.fillRect(0, 0, resolution, resolution);
    drawStrokeSequence(glyphContext, sampler.strokes, strokeCount, sampler.style);

    const rgba = glyphContext.getImageData(0, 0, resolution, resolution).data;
    const glyph = new Float32Array(pixels);
    for (let i = 0; i < pixels; i++) {
      glyph[i] = 1 - rgba[i * 4] / 255;
    }
    return { glyph, strokes: sampler.strokes, style: sampler.style };
  }

  function paintDiffusion(sample, pathIndex) {
    if (diffusionTiles[pathIndex]) return diffusionTiles[pathIndex];
    const data = tileImage.data;
    const progress = pathIndex / steps;
    for (let i = 0, p = 0; i < pixels; i++, p += 4) {
      const bounded = Math.tanh(sample[i] * .9);
      const noiseTone = 148 - 82 * bounded;
      const imageTone = 238 - 210 * Math.max(0, Math.min(1, sample[i]));
      const value = Math.round((1 - progress) * noiseTone + progress * imageTone);
      data[p] = value;
      data[p + 1] = value;
      data[p + 2] = value - 2;
      data[p + 3] = 255;
    }
    tileContext.putImageData(tileImage, 0, 0);
    const cached = document.createElement("canvas");
    cached.width = cached.height = resolution;
    cached.getContext("2d").drawImage(tileCanvas, 0, 0);
    diffusionTiles[pathIndex] = cached;
    return cached;
  }

  function paintAutoregressive(strokes, count, style) {
    autoregressiveContext.fillStyle = "#f8f8f4";
    autoregressiveContext.fillRect(0, 0, resolution, resolution);
    drawStrokeSequence(autoregressiveContext, strokes, count, style);
    return autoregressiveCanvas;
  }

  function card(x, y, size, drawTile, active, empty, smooth) {
    ctx.fillStyle = "rgba(37, 70, 64, .10)";
    ctx.fillRect(x + 3, y + 4, size, size);
    ctx.fillStyle = "#fcfcf8";
    ctx.fillRect(x, y, size, size);
    if (!empty) {
      const source = drawTile();
      ctx.imageSmoothingEnabled = smooth;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(source, x, y, size, size);
    }
    ctx.strokeStyle = active ? "#46776c" : "#d2dbd2";
    ctx.lineWidth = active ? 1.6 : 1;
    ctx.strokeRect(x + .5, y + .5, size - 1, size - 1);
  }

  function draw() {
    if (!width || !height || !path.length) return;
    ctx.fillStyle = "#eef1e9";
    ctx.fillRect(0, 0, width, height);

    const margin = Math.max(12, width * .025);
    const gap = Math.max(7, width * .014);
    const firstY = Math.max(54, height * .12);
    const rowGap = height > 380 ? 46 : 34;
    const size = Math.min((width - 2 * margin - 3 * gap) / 4, (height - firstY - rowGap - 30) / 2);
    const secondY = firstY + size + rowGap;
    const firstX = (width - 4 * size - 3 * gap) / 2;
    ctx.fillStyle = "#3d6059";
    ctx.font = '600 11px "Source Serif 4", Georgia, serif';
    ctx.fillText("DIFFUSION", firstX, firstY - 12);
    ctx.fillText("AUTOREGRESSIVE", firstX, secondY - 12);

    const transportIndex = Math.round(steps * (1 - Math.pow(1 - position / steps, 2)));
    const diffusionStages = [0, 16, 32, steps];
    const strokeStages = [7, 14, 21, strokeCount];
    const generatedCount = arStrokes.length;
    for (let j = 0; j < 4; j++) {
      const x = firstX + j * (size + gap);
      const diffusionIndex = Math.min(transportIndex, diffusionStages[j]);
      const diffusionActive = j === 0 ? transportIndex === 0 : transportIndex > diffusionStages[j - 1] && transportIndex <= diffusionStages[j];
      card(x, firstY, size, () => paintDiffusion(path[diffusionIndex], diffusionIndex), diffusionActive, false, true);

      const count = Math.min(generatedCount, strokeStages[j]);
      const strokeActive = j === 0 ? generatedCount <= strokeStages[0] : generatedCount > strokeStages[j - 1] && generatedCount <= strokeStages[j];
      card(x, secondY, size, () => paintAutoregressive(arStrokes, count, arGenerator.style), strokeActive, count === 0, true);
    }

    const barY = height - 13;
    ctx.fillStyle = "#d5ded3";
    ctx.fillRect(margin, barY, width - 2 * margin, 2);
    ctx.fillStyle = "#3f7066";
    ctx.fillRect(margin, barY, (width - 2 * margin) * position / steps, 2);
  }

  function resize() {
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    if (!width || !height) return;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    draw();
  }

  function advanceAutoregressive(count) {
    while (arStrokes.length < count) arGenerator.next();
  }

  function newSample(showComplete) {
    diffusionTiles = [];
    const target = makeTemplate().glyph;
    const noise = new Float32Array(pixels);
    for (let i = 0; i < pixels; i++) noise[i] = .85 * normal();

    path = [];
    for (let step = 0; step <= steps; step++) {
      const time = step / steps;
      const progress = 1 - Math.pow(1 - time, 3);
      const image = new Float32Array(pixels);
      for (let i = 0; i < pixels; i++) image[i] = (1 - progress) * noise[i] + progress * target[i];
      path.push(image);
    }

    arGenerator = createAutoregressiveSampler();
    arStrokes = arGenerator.strokes;
    position = showComplete ? steps : 0;
    if (showComplete) advanceAutoregressive(strokeCount);
    draw();
  }

  function tick() {
    if (position < steps) {
      position++;
      advanceAutoregressive(Math.floor(strokeCount * position / steps));
      draw();
    }
    return position < steps;
  }

  function rewind() {
    position = 0;
    arGenerator = createAutoregressiveSampler();
    arStrokes = arGenerator.strokes;
    draw();
  }
  const player = new AnimationPlayer(canvas, playButton, {
    fps: 1000 / 110,
    tick,
    onStart() { if (position >= steps) rewind(); }
  });
  restartButton.addEventListener("click", rewind);
  nextButton.addEventListener("click", () => {
    newSample(!player.playing);
  });
  new ResizeObserver(resize).observe(canvas);
  newSample(true);
  resize();
  if (document.fonts) document.fonts.ready.then(draw);
})();

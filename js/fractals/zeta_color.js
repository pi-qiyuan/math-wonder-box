(function registerZetaColorMap(global) {
  // ---------------------------------------------------------------
  // Domain colouring of the Riemann zeta function.
  //
  // Every point s = sigma + i t of the window is painted according to the
  // complex number zeta(s):
  //   hue        = the angle (argument) of zeta(s)
  //   darkness   = how close zeta(s) is to 0  (a zero is a black point where every colour meets)
  //   brightness = how large zeta(s) is       (a pole, s = 1, is a white point)
  // The famous non-trivial zeros line up on the vertical line sigma = 1/2.
  //
  // zeta(s) = eta(s) / (1 - 2^(1-s)), eta accelerated with Borwein's algorithm.
  // Rows share their trigonometric tables and columns share their exponential tables,
  // so each pixel costs only a few multiply-adds.
  //
  // Parameters (these map to the four inputs a / b / c / d on the page)
  //   a  colours    0 = hue + shading, 1 = hue only, 2 = contour map of |zeta|
  //   b  stretch    horizontal stretch (1 .. 10): the strip 0 < sigma < 1 is narrow, so sigma is widened
  //   c  markers    1 = mark the zeros and the pole
  //   d  guides     1 = draw the lines sigma = 0, 1/2, 1
  //
  // View: world x = stretch * sigma, world y = -t, view.scale = visible height in t units.
  // ---------------------------------------------------------------
  const ZEROS = [
    14.134725, 21.022040, 25.010858, 30.424876, 32.935062,
    37.586178, 40.918719, 43.327073, 48.005151, 49.773832,
    52.970321, 56.446248, 59.347044, 60.831779, 65.112544,
    67.079811, 69.546402, 72.067158, 75.704691, 77.144840,
    79.337375, 82.910381, 84.735493, 87.425275, 88.809111,
    92.491899, 94.651344, 95.870634, 98.831194, 101.317851,
    103.725538, 105.446623, 107.168611, 111.029536, 111.874659,
    114.320221, 116.226680, 118.790783, 121.370125, 122.946829,
    124.256819, 127.516684, 129.578704, 131.087689, 133.497737,
    134.756510, 138.116042, 139.736209, 141.123707, 143.111846,
    146.000982, 147.422765, 150.053520, 150.925258, 153.024694,
    156.112909, 157.597592, 158.849988, 161.188964, 163.030710,
    165.537069, 167.184440, 169.094515, 169.911976, 173.411537,
    174.754192, 176.441434, 178.377408, 179.916484, 182.207078,
    184.874468, 185.598784, 187.228923, 189.416159, 192.026656,
    193.079727, 195.265397, 196.876482, 198.015310, 201.264752,
    202.493595, 204.189672, 205.394697, 207.906259, 209.576510,
    211.690863, 213.347919, 214.547045, 216.169539, 219.067596,
    220.714919, 221.430706, 224.007000, 224.983325, 227.421444,
    229.337413, 231.250189, 231.987235, 233.693404, 236.524230,
    237.769820, 239.555478, 241.049158, 242.823272, 244.070898,
    247.136990, 248.101990, 249.573690, 251.014948, 253.069987,
    255.306256, 256.380714, 258.610439, 259.874407, 260.805085,
    263.573894, 265.557852, 266.614974, 267.921915, 269.970449,
    271.494056, 273.459609, 275.587493, 276.452050, 278.250744,
    279.229251, 282.465115, 283.211186, 284.835964, 286.667445,
    287.911921, 289.579855, 291.846291, 293.558434, 294.965370,
    295.573255, 297.979277, 299.840326, 301.649325, 302.696750,
    304.864371, 305.728913, 307.219496, 310.109463, 311.165142,
    312.427801, 313.985286, 315.475616, 317.734806, 318.853104,
    321.160134, 322.144559, 323.466970, 324.862866, 327.443901,
    329.033072, 329.953240, 331.474468, 333.645379, 334.211355,
    336.841850, 338.339993, 339.858217, 341.042261, 342.054878,
    344.661703, 346.347871, 347.272678, 349.316261, 350.408419,
    351.878649, 353.488900, 356.017575, 357.151302, 357.952685,
    359.743755, 361.289362, 363.331331, 364.736024, 366.212710,
    367.993575, 368.968438, 370.050919, 373.061928, 373.864874,
    375.825913, 376.324092, 378.436680, 379.872975, 381.484469,
    383.443529, 384.956117, 385.861301, 387.222890, 388.846128,
    391.456084, 392.245083, 393.427744, 395.582870, 396.381854
  ];

  const SIGMA_MIN = -8;      // Borwein's algorithm stays accurate down to about here
  const SIGMA_SPAN_MAX = 20; // widest window, in sigma units
  const T_MAX = 330;         // highest |t| the window may reach
  const SCALE_MIN = 1.5;
  const SCALE_MAX = 600;
  const LN2 = Math.LN2;

  // each preset also carries its own window: centre (sigma, t) and visible height in t
  const PRESETS = [
    { a: 0, b: 6, c: 1, d: 1, win: { s: 0.5, t: 22,  h: 48 }, nameKey: "zeta_preset_strip"   },
    { a: 0, b: 6, c: 0, d: 1, win: { s: 0.5, t: 28,  h: 36 }, nameKey: "zeta_preset_line"    },
    { a: 1, b: 6, c: 0, d: 0, win: { s: 0.5, t: 28,  h: 36 }, nameKey: "zeta_preset_rainbow" },
    { a: 2, b: 6, c: 1, d: 0, win: { s: 0.5, t: 22,  h: 48 }, nameKey: "zeta_preset_contour" },
    { a: 0, b: 1, c: 1, d: 0, win: { s: -1,  t: 0,   h: 8  }, nameKey: "zeta_preset_trivial" },
    { a: 0, b: 1, c: 1, d: 0, win: { s: 0.5, t: 14.134725, h: 2.4 }, nameKey: "zeta_preset_first" },
    { a: 0, b: 6, c: 1, d: 1, win: { s: 0.5, t: 100, h: 30 }, nameKey: "zeta_preset_high"    }
  ];

  const presetRandomizer = new TaboowRandomizer(PRESETS.length, 3);
  let currentPresetIndex = presetRandomizer.next();
  let params = normalize(PRESETS[currentPresetIndex]);
  let randomizedParams = { ...params };
  let windowSpec = PRESETS[currentPresetIndex].win;
  let lastView = null;       // the view most recently drawn, so parameter changes keep the window

  // ---------- helpers ----------

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  function normalize(p) {
    const a = parseFloat(p.a), b = parseFloat(p.b), c = parseFloat(p.c), d = parseFloat(p.d);
    return {
      a: clamp(Math.round(isNaN(a) ? 0 : a), 0, 2),
      b: clamp(Math.round((isNaN(b) ? 6 : b) * 10) / 10, 1, 10),
      c: clamp(Math.round(isNaN(c) ? 1 : c), 0, 1),
      d: clamp(Math.round(isNaN(d) ? 1 : d), 0, 1)
    };
  }

  function t(key, fallback) {
    try {
      const msg = global.chrome && global.chrome.i18n && global.chrome.i18n.getMessage(key);
      return msg || fallback;
    } catch (e) { return fallback; }
  }

  function niceStep(range, target) {
    const rough = range / target;
    const pow = Math.pow(10, Math.floor(Math.log10(rough)));
    const f = rough / pow;
    return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * pow;
  }

  function fmtTick(v, step) {
    if (Math.abs(v) < step * 1e-6) return "0";
    if (step >= 1) return String(Math.round(v));
    return v.toFixed(Math.min(4, Math.ceil(-Math.log10(step))));
  }

  // ---------- Borwein weights ----------

  const weightCache = new Map();
  function borweinWeights(n) {
    if (weightCache.has(n)) return weightCache.get(n);
    const term = new Float64Array(n + 1);
    term[0] = 1;
    for (let i = 0; i < n; i++) term[i + 1] = (term[i] * 4 * (n + i) * (n - i)) / ((2 * i + 1) * (2 * i + 2));
    let total = 0;
    for (let i = 0; i <= n; i++) total += term[i];
    const w = new Float64Array(n);
    let tail = 0;
    for (let k = n - 1; k >= 0; k--) {
      tail += term[k + 1];
      w[k] = (k % 2 === 0 ? 1 : -1) * tail / total;
    }
    const ln = new Float64Array(n);
    for (let k = 0; k < n; k++) ln[k] = Math.log(k + 1);
    const out = { w, ln };
    weightCache.set(n, out);
    return out;
  }

  // zeta on a grid: sigmas[i] (columns) x ts[j] (rows). Writes re / im (row-major, W per row).
  function zetaGrid(sigmas, ts, n, re, im) {
    const W = sigmas.length, H = ts.length;
    const { w, ln } = borweinWeights(n);
    const amp = new Float64Array(W * n);
    const mCol = new Float64Array(W);
    for (let i = 0; i < W; i++) {
      let s = sigmas[i];
      if (Math.abs(s - 1) < 1e-9) s = 1 + 1e-9;
      for (let k = 0; k < n; k++) amp[i * n + k] = w[k] * Math.exp(-s * ln[k]);
      mCol[i] = Math.pow(2, 1 - s);
    }
    const cs = new Float64Array(n), sn = new Float64Array(n);
    for (let j = 0; j < H; j++) {
      const tt = Math.abs(ts[j]);
      const flip = ts[j] < 0 ? -1 : 1;                 // zeta(conj s) = conj zeta(s)
      for (let k = 0; k < n; k++) { const ph = tt * ln[k]; cs[k] = Math.cos(ph); sn[k] = Math.sin(ph); }
      const c2 = Math.cos(tt * LN2), s2 = Math.sin(tt * LN2);
      for (let i = 0; i < W; i++) {
        let er = 0, ei = 0;
        const base = i * n;
        for (let k = 0; k < n; k++) {
          const a = amp[base + k];
          er += a * cs[k];
          ei -= a * sn[k];
        }
        const dr = 1 - mCol[i] * c2;
        const di = mCol[i] * s2;
        const den = dr * dr + di * di;
        const idx = j * W + i;
        re[idx] = (er * dr + ei * di) / den;
        im[idx] = flip * ((ei * dr - er * di) / den);
      }
    }
  }

  const termsFor = (tmax) => clamp(Math.ceil(16 + 0.9 * tmax), 40, 420);

  // ---------- colour ----------

  function hslToRgb(h, s, l, out, o) {
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const hp = h * 6;
    const x = c * (1 - Math.abs((hp % 2) - 1));
    let r = 0, g = 0, b = 0;
    if (hp < 1) { r = c; g = x; } else if (hp < 2) { r = x; g = c; } else if (hp < 3) { g = c; b = x; }
    else if (hp < 4) { g = x; b = c; } else if (hp < 5) { r = x; b = c; } else { r = c; b = x; }
    const m = l - c / 2;
    out[o] = (r + m) * 255; out[o + 1] = (g + m) * 255; out[o + 2] = (b + m) * 255; out[o + 3] = 255;
  }

  function paint(x, y, mode, out, o) {
    const r = Math.hypot(x, y);
    if (mode === 2) {                                   // contour map of |zeta|
      const f = Math.log2(r + 1e-300) * 2;
      const g = 40 + 190 * (f - Math.floor(f));
      out[o] = g; out[o + 1] = g; out[o + 2] = g; out[o + 3] = 255;
      return;
    }
    let h = Math.atan2(y, x) / (2 * Math.PI);
    if (h < 0) h += 1;
    if (mode === 1) { hslToRgb(h, 1, 0.5, out, o); return; }
    const rp = Math.pow(r, 0.35);
    let l = 1 - 1 / (1 + rp);                          // 0 at a zero, 1/2 where |zeta| = 1, 1 at a pole
    const f = Math.log2(r + 1e-300);
    l *= 0.88 + 0.12 * (f - Math.floor(f));            // faint contour lines
    hslToRgb(h, 0.92, clamp(l, 0, 1), out, o);
  }

  // ---------- view ----------

  function calculateOptimalView(canvas, p) {
    return { centerX: windowSpec.s * p.b, centerY: -windowSpec.t, scale: windowSpec.h };
  }

  function fitCanvasToDisplay(canvas) {
    const rect = canvas.getBoundingClientRect();
    const ratio = global.devicePixelRatio || 1;
    const width = Math.max(320, Math.floor(rect.width * ratio));
    const height = Math.max(320, Math.floor(rect.height * ratio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      return true;
    }
    return false;
  }

  function clampView(view, width, height) {
    const K = params.b;
    const aspect = width / height;
    view.scale = clamp(view.scale, SCALE_MIN, Math.min(SCALE_MAX, (SIGMA_SPAN_MAX * K) / aspect));
    const scaleX = view.scale * aspect;                         // in stretched-sigma units
    const sigW = scaleX / K;
    const sigC = Math.max(view.centerX / K, SIGMA_MIN + sigW / 2);
    view.centerX = sigC * K;
    const tLimit = Math.max(0, T_MAX - view.scale / 2);
    view.centerY = clamp(view.centerY, -tLimit, tLimit);
    return { aspect, scaleX };
  }

  // ---------- rendering ----------

  let rafId = null;
  let offscreen = null;

  function cleanup() {
    if (rafId !== null && global.cancelAnimationFrame) global.cancelAnimationFrame(rafId);
    rafId = null;
  }

  function renderPass(canvas, view, B) {
    const ctx = canvas.getContext("2d");
    const width = canvas.width, height = canvas.height;
    const K = params.b;
    const { scaleX } = clampView(view, width, height);
    const cx = view.centerX, cy = view.centerY;

    const W = Math.ceil(width / B), H = Math.ceil(height / B);
    const sigmas = new Float64Array(W), ts = new Float64Array(H);
    for (let i = 0; i < W; i++) sigmas[i] = (cx + (((i + 0.5) * B - width / 2) / width) * scaleX) / K;
    let tmax = 0;
    for (let j = 0; j < H; j++) {
      ts[j] = -(cy + (((j + 0.5) * B - height / 2) / height) * view.scale);
      tmax = Math.max(tmax, Math.abs(ts[j]));
    }
    const re = new Float64Array(W * H), im = new Float64Array(W * H);
    zetaGrid(sigmas, ts, termsFor(tmax), re, im);

    if (!offscreen) offscreen = document.createElement("canvas");
    offscreen.width = W; offscreen.height = H;
    const octx = offscreen.getContext("2d");
    const img = octx.createImageData(W, H);
    const px = img.data;
    for (let idx = 0; idx < W * H; idx++) paint(re[idx], im[idx], params.a, px, idx * 4);
    octx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(offscreen, 0, 0, W, H, 0, 0, width, height);

    drawOverlay(ctx, view, width, height, K, scaleX);
  }

  // text with a dark outline so it stays readable on any colour
  function label(ctx, text, x, y) {
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(0,0,0,0.6)";
    ctx.strokeText(text, x, y);
    ctx.fillStyle = "#fff";
    ctx.fillText(text, x, y);
  }

  function drawOverlay(ctx, view, width, height, K, scaleX) {
    const cx = view.centerX, cy = view.centerY;
    const X = (sigma) => ((sigma * K - cx) / scaleX) * width + width / 2;
    const Y = (tt) => ((-tt - cy) / view.scale) * height + height / 2;
    const fs = Math.round(clamp(width / 68, 11, 17));
    ctx.font = `${fs}px sans-serif`;
    ctx.lineJoin = "round";
    const sigL = (cx - scaleX / 2) / K, sigR = (cx + scaleX / 2) / K;
    const tTop = -(cy - view.scale / 2), tBottom = -(cy + view.scale / 2);   // tTop > tBottom

    // guide lines
    if (params.d === 1) {
      ctx.lineWidth = 1.5;
      ctx.setLineDash([]);
      ctx.strokeStyle = "rgba(255,255,255,0.85)";
      const px = X(0.5);
      ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, height); ctx.stroke();
      ctx.setLineDash([8, 6]);
      ctx.strokeStyle = "rgba(255,255,255,0.6)";
      for (const s of [0, 1]) {
        ctx.beginPath(); ctx.moveTo(X(s), 0); ctx.lineTo(X(s), height); ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.textAlign = "center"; ctx.textBaseline = "bottom";
      [["0", 0], ["1/2", 0.5], ["1", 1]].forEach(([txt, s]) => {
        const x = X(s);
        if (x > 8 && x < width - 8) label(ctx, "σ=" + txt, x, height * 0.78);
      });
    }

    // axis tick labels: sigma along the bottom, t along the left
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "center";
    const stepS = niceStep(sigR - sigL, 6);
    for (let s = Math.ceil(sigL / stepS) * stepS; s <= sigR; s += stepS) {
      label(ctx, fmtTick(s, stepS), X(s), height * 0.78 + 2 * fs);
    }
    ctx.textAlign = "left"; ctx.textBaseline = "middle";
    const stepT = niceStep(view.scale, 6);
    for (let tv = Math.ceil(tBottom / stepT) * stepT; tv <= tTop; tv += stepT) {
      label(ctx, fmtTick(tv, stepT) + "i", 6, Y(tv));
    }

    // markers
    if (params.c === 1) {
      const rr = Math.max(7, Math.min(width, height) * 0.011);
      const ring = (x, y, color) => {
        ctx.strokeStyle = "rgba(0,0,0,0.65)"; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(x, y, rr, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = color; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(x, y, rr, 0, Math.PI * 2); ctx.stroke();
      };
      if (sigL <= 0.5 && sigR >= 0.5) {
        const x = X(0.5);
        for (const g of ZEROS) {
          for (const sign of [1, -1]) {
            const tv = sign * g;
            if (tv > tBottom - 1 && tv < tTop + 1) ring(x, Y(tv), "#ffffff");
          }
        }
      }
      for (let k = 1; k <= 4; k++) {                        // trivial zeros -2, -4, -6, -8
        const s = -2 * k;
        if (s >= sigL && s <= sigR && 0 >= tBottom && 0 <= tTop) {
          const x = X(s), y = Y(0);
          ctx.strokeStyle = "rgba(0,0,0,0.65)"; ctx.lineWidth = 4;
          ctx.strokeRect(x - rr, y - rr, 2 * rr, 2 * rr);
          ctx.strokeStyle = "#ffe08a"; ctx.lineWidth = 2;
          ctx.strokeRect(x - rr, y - rr, 2 * rr, 2 * rr);
        }
      }
      if (1 >= sigL && 1 <= sigR && 0 >= tBottom && 0 <= tTop) {   // the pole
        const x = X(1), y = Y(0);
        for (const [col, lw] of [["rgba(0,0,0,0.65)", 5], ["#ffffff", 2.5]]) {
          ctx.strokeStyle = col; ctx.lineWidth = lw;
          ctx.beginPath();
          ctx.moveTo(x - rr, y - rr); ctx.lineTo(x + rr, y + rr);
          ctx.moveTo(x + rr, y - rr); ctx.lineTo(x - rr, y + rr);
          ctx.stroke();
        }
      }
    }

    // colour wheel (top right): which colour means which direction of zeta(s)
    const wr = Math.max(22, Math.min(width, height) * 0.04);
    const wx = width - wr - 14, wy = wr + 16;
    const tmp = new Uint8ClampedArray(4);
    for (let a = 0; a < 90; a++) {
      hslToRgb(a / 90, 1, 0.5, tmp, 0);
      ctx.beginPath();
      ctx.moveTo(wx, wy);
      ctx.arc(wx, wy, wr, (-a / 90) * 2 * Math.PI, (-(a + 1.3) / 90) * 2 * Math.PI, true);
      ctx.closePath();
      ctx.fillStyle = `rgb(${tmp[0]},${tmp[1]},${tmp[2]})`;
      ctx.fill();
    }
    ctx.textAlign = "center"; ctx.textBaseline = "top";
    label(ctx, t("zeta_wheel", "arg ζ(s)"), wx, wy + wr + 6);

    // text (top left)
    ctx.textAlign = "left"; ctx.textBaseline = "middle";
    const gap = Math.round(fs * 1.55);
    let y = Math.round(fs * 1.4);
    const lines = [];
    lines.push(`σ ∈ [${sigL.toFixed(1)}, ${sigR.toFixed(1)}]    t ∈ [${tBottom.toFixed(1)}, ${tTop.toFixed(1)}]`);
    if (sigL <= 0.5 && sigR >= 0.5) {
      const count = ZEROS.reduce((c, g) => c + (g >= tBottom && g <= tTop ? 1 : 0) + (-g >= tBottom && -g <= tTop ? 1 : 0), 0);
      lines.push(`${t("zeta_zero_count", "Non-trivial zeros in the window")}: ${count}`);
      if (count > 0) lines.push(t("zeta_all_on_line", "all of them on the line σ = 1/2"));
    }
    lines.push(params.a === 0 ? t("zeta_note_0", "Black point: a zero (ζ = 0). White point: a pole.")
      : params.a === 1 ? t("zeta_note_1", "Every colour meets at a zero or a pole.")
      : t("zeta_note_2", "Denser contour lines mean closer to a zero or a pole."));
    if (params.c === 1) lines.push(t("zeta_markers", "○ non-trivial zero   □ trivial zero   ✕ pole at s = 1"));
    lines.forEach((txt) => { label(ctx, txt, 12, y); y += gap; });
    ctx.textBaseline = "alphabetic";
  }

  // coarse pass first, then finer ones, so zooming and dragging stay responsive
  function draw(canvas, view, subsampling = 1) {
    cleanup();
    fitCanvasToDisplay(canvas);
    lastView = view;
    const passes = subsampling > 1 ? [6] : [10, 5, 2];
    let p = 0;
    const step = () => {
      renderPass(canvas, view, passes[p]);
      p++;
      if (p < passes.length) {
        if (global.requestAnimationFrame) rafId = global.requestAnimationFrame(step);
        else step();
      } else {
        rafId = null;
      }
    };
    step();
  }

  // ---------- interface expected by newtab.js ----------

  function getCurrentParams() {
    return { ...params };
  }

  // Changing a parameter keeps the window the user is looking at. Only the stretch
  // needs the view to be converted, because world x is stretch * sigma.
  function setCustomParams(a, b, c, d, canvas) {
    const before = params;
    params = normalize({ a, b, c, d });
    if (!canvas) return undefined;
    if (!lastView) return calculateOptimalView(canvas, params);
    return {
      centerX: (lastView.centerX / before.b) * params.b,
      centerY: lastView.centerY,
      scale: lastView.scale
    };
  }

  function randomize(canvas) {
    currentPresetIndex = presetRandomizer.next();
    params = normalize(PRESETS[currentPresetIndex]);
    windowSpec = PRESETS[currentPresetIndex].win;
    randomizedParams = { ...params };
    return calculateOptimalView(canvas, params);
  }

  function resetCustomParams() {
    params = { ...randomizedParams };
  }

  function reset() {
    resetCustomParams();
    windowSpec = PRESETS[currentPresetIndex].win;
  }

  global.MathWonderSets = {
    ...(global.MathWonderSets || {}),
    ZetaMap: {
      id: "ZetaMap",
      get defaultView() {
        return calculateOptimalView(document.getElementById("mandelbrotCanvas"), params);
      },
      get currentNameKey() { return PRESETS[currentPresetIndex].nameKey; },
      draw,
      cleanup,
      randomize,
      reset,
      getCurrentParams,
      setCustomParams,
      resetCustomParams,
      explanationUrl: "/tools/math-wonder-box/zeta-color.html",
    }
  };
})(window);

(function registerZeroWaves(global) {
  // ---------------------------------------------------------------
  // Building the "prime staircase" out of waves, one zeta zero at a time.
  //
  // Staircase: psi(x) = sum of ln(p) over every prime power p^k <= x
  //            (Chebyshev function; it jumps up at each prime and prime power).
  // Explicit formula (Riemann 1859, von Mangoldt 1895):
  //   psi(x) = x - sum over zeros rho of x^rho / rho - ln(2*pi) - 1/2 ln(1 - x^-2)
  // With rho = 1/2 + i*gamma each pair of zeros gives one real wave:
  //   2 * sqrt(x) * (cos(t)/2 + gamma*sin(t)) / (1/4 + gamma^2),   t = gamma * ln(x)
  //
  // Parameters (these map to the four inputs a / b / c / d on the page)
  //   a  zeros      how many zeros to use (0 .. 200)
  //   b  range      the staircase is shown from x = 1 up to x = b
  //   c  view       0 = staircase psi(x), 1 = deviation psi(x) - x,
  //                 2 = deviation plus the first few single waves
  //   d  animation  1 = build the picture up zero by zero, 0 = show it at once
  // ---------------------------------------------------------------

  // Imaginary parts of the first 200 non-trivial zeros (computed with mpmath).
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

  const LIMITS = { zerosMax: ZEROS.length, rangeMin: 20, rangeMax: 400 };
  const PSI_MAX = 2048;        // the staircase is tabulated up to here
  const PLOT_TOP = 0.07;
  const PLOT_BOTTOM = 0.86;    // leave room for the toolbar overlay
  const MIN_VISIBLE_X = 6;     // closest zoom, in units of x
  const MAX_ZOOM_OUT = 1.6;
  const ANIM_MS = 3200;
  const SINGLE_WAVES = 5;

  const PRESETS = [
    { a: 50,  b: 60,  c: 0, d: 1, nameKey: "zeros_preset_magic"  },
    { a: 12,  b: 40,  c: 0, d: 1, nameKey: "zeros_preset_start"  },
    { a: 100, b: 100, c: 1, d: 1, nameKey: "zeros_preset_error"  },
    { a: 40,  b: 80,  c: 2, d: 1, nameKey: "zeros_preset_waves"  },
    { a: 200, b: 150, c: 0, d: 1, nameKey: "zeros_preset_full"   },
    { a: 200, b: 30,  c: 0, d: 1, nameKey: "zeros_preset_close"  },
    { a: 200, b: 400, c: 1, d: 1, nameKey: "zeros_preset_far"    }
  ];

  const presetRandomizer = new TaboowRandomizer(PRESETS.length, 3);
  let currentPresetIndex = presetRandomizer.next();
  let params = normalize(PRESETS[currentPresetIndex]);
  let randomizedParams = { ...params };

  // ---------- helpers ----------

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  function normalize(p) {
    const a = parseFloat(p.a), b = parseFloat(p.b), c = parseFloat(p.c), d = parseFloat(p.d);
    return {
      a: clamp(Math.round(isNaN(a) ? 50 : a), 0, LIMITS.zerosMax),
      b: clamp(Math.round(isNaN(b) ? 60 : b), LIMITS.rangeMin, LIMITS.rangeMax),
      c: clamp(Math.round(isNaN(c) ? 0 : c), 0, 2),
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

  function fmt(v) {
    return Math.abs(v) >= 1000 ? +(v / 1000).toFixed(1) + "K" : String(+v.toFixed(2));
  }

  // ---------- the exact staircase psi(x) ----------

  const PSI = (function buildPsi() {
    const psi = new Float64Array(PSI_MAX + 1);
    const lambda = new Float64Array(PSI_MAX + 1);
    const composite = new Uint8Array(PSI_MAX + 1);
    for (let p = 2; p <= PSI_MAX; p++) {
      if (composite[p]) continue;
      for (let m = p * p; m <= PSI_MAX; m += p) composite[m] = 1;
      const lp = Math.log(p);
      for (let q = p; q <= PSI_MAX; q *= p) lambda[q] = lp;   // p, p^2, p^3 ...
    }
    for (let n = 1; n <= PSI_MAX; n++) psi[n] = psi[n - 1] + lambda[n];
    return psi;
  })();

  // psi(x) is flat between integers and jumps up at integers
  function psiAt(x) { return PSI[Math.min(PSI_MAX, Math.max(0, Math.floor(x)))]; }

  // ---------- view ----------
  // Same convention as the Mertens page: the horizontal axis is x, view.scale is
  // the visible height in canvas units (visible width = scale * aspect), and the
  // vertical axis is fitted to whatever is visible, so zooming never flattens it.

  function calculateOptimalView(canvas, p) {
    const rect = canvas.getBoundingClientRect();
    const aspect = rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 1;
    return { centerX: p.b / 2, centerY: 0, scale: (p.b * 1.06) / aspect };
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

  // ---------- animation state ----------

  let rafId = null;
  let animStart = null;     // timestamp when the current build-up began
  let animPending = false;  // a new picture was requested: start building it up

  const raf = (fn) => (global.requestAnimationFrame ? global.requestAnimationFrame(fn) : null);
  const now = () => (global.performance ? global.performance.now() : Date.now());

  function cleanup() {
    if (rafId !== null && global.cancelAnimationFrame) global.cancelAnimationFrame(rafId);
    rafId = null;
  }

  // ---------- rendering of one frame ----------

  function renderFrame(canvas, view, kUsed, subsampling) {
    const ctx = canvas.getContext("2d");
    const isDark = document.documentElement.classList.contains("theme-dark");
    const width = canvas.width;
    const height = canvas.height;
    const X = params.b;
    const dev = params.c >= 1;            // deviation view: subtract x

    const C = isDark ? {
      bg: "#121212", grid: "rgba(255,255,255,0.08)", zero: "rgba(255,255,255,0.3)",
      text: "rgba(255,255,255,0.62)", truth: "#e5e7eb", approx: "#f472b6",
      waves: ["#7dd3fc", "#a7f3d0", "#fde68a", "#fdba74", "#c4b5fd"]
    } : {
      bg: "#ffffff", grid: "rgba(0,0,0,0.07)", zero: "rgba(0,0,0,0.3)",
      text: "rgba(0,0,0,0.58)", truth: "#334155", approx: "#be185d",
      waves: ["#1d4ed8", "#047857", "#b45309", "#c2410c", "#6d28d9"]
    };

    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, width, height);

    const aspect = width / height;
    view.scale = clamp(view.scale, MIN_VISIBLE_X / aspect, (X * MAX_ZOOM_OUT) / aspect);
    view.centerX = clamp(view.centerX, 0, X);
    const scaleX = view.scale * aspect;
    const x0 = view.centerX - scaleX / 2;
    const x1 = Math.min(view.centerX + scaleX / 2, PSI_MAX);
    const pxPer = width / scaleX;

    // ----- sample the partial sum once per pixel column -----
    const step = subsampling > 1 ? 3 : 1;
    const cols = [];
    for (let c = 0; c <= width; c += step) cols.push(c);
    const nCols = cols.length;
    const approx = new Float64Array(nCols);
    const valid = new Uint8Array(nCols);
    const showWaves = params.c === 2;
    const nWaves = showWaves ? Math.min(kUsed, SINGLE_WAVES) : 0;
    const waveVals = Array.from({ length: nWaves }, () => new Float64Array(nCols));
    const LN2PI = Math.log(2 * Math.PI);

    for (let i = 0; i < nCols; i++) {
      const x = x0 + cols[i] / pxPer;
      if (x < 2 || x > x1) continue;
      valid[i] = 1;
      const lx = Math.log(x), sx = Math.sqrt(x);
      let sum = 0;
      for (let k = 0; k < kUsed; k++) {
        const g = ZEROS[k];
        const th = g * lx;
        const term = (2 * sx * (0.5 * Math.cos(th) + g * Math.sin(th))) / (0.25 + g * g);
        sum += term;
        if (k < nWaves) waveVals[k][i] = -term;
      }
      // deviation psi(x) - x, approximated:
      approx[i] = -LN2PI - 0.5 * Math.log(1 - 1 / (x * x)) - sum;
    }

    // ----- fit the vertical axis to the visible part of the true staircase and the approximation -----
    let lo = Infinity, hi = -Infinity;
    const lo0 = Math.max(Math.floor(x0), 0), hi0 = Math.floor(x1);
    for (let n = lo0; n <= hi0; n++) {
      for (const v of [PSI[n] - (dev ? n : 0), PSI[Math.max(n - 1, 0)] - (dev ? n : 0)]) {
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    }
    for (let i = 0; i < nCols; i++) {
      if (!valid[i]) continue;
      const x = x0 + cols[i] / pxPer;
      const v = dev ? approx[i] : approx[i] + x;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    if (!isFinite(lo) || !isFinite(hi)) { lo = 0; hi = 1; }
    if (dev) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
    if (hi - lo < 2) { hi += 1; lo -= 1; }
    const pad = (hi - lo) * 0.07;
    hi += pad; lo -= pad;

    const plotTop = height * PLOT_TOP;
    const plotBottom = height * PLOT_BOTTOM;
    const plotH = plotBottom - plotTop;
    const ax = pxPer, bx = -x0 * pxPer;                 // px = x * ax + bx
    const ay = -plotH / (hi - lo);                       // py = y * ay + by
    const by = plotBottom + (lo * plotH) / (hi - lo);
    const fs = Math.round(clamp(width / 68, 11, 17));
    ctx.font = `${fs}px sans-serif`;

    // ----- grid and tick labels -----
    ctx.lineWidth = 1;
    ctx.strokeStyle = C.grid;
    ctx.fillStyle = C.text;
    ctx.textBaseline = "alphabetic";
    const stepX = niceStep(scaleX, 6);
    ctx.textAlign = "center";
    for (let x = Math.ceil(Math.max(x0, 0) / stepX) * stepX; x <= x1; x += stepX) {
      const px = Math.round(x * ax + bx) + 0.5;
      ctx.beginPath(); ctx.moveTo(px, plotTop); ctx.lineTo(px, plotBottom); ctx.stroke();
      ctx.fillText(fmt(x), px, plotBottom + fs + 4);
    }
    const stepY = niceStep(hi - lo, 6);
    ctx.textAlign = "right";
    for (let y = Math.ceil(lo / stepY) * stepY; y <= hi; y += stepY) {
      const py = Math.round(y * ay + by) + 0.5;
      ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(width, py); ctx.stroke();
      ctx.fillText(fmt(y), width - 6, py - 4);
    }
    if (dev) {
      const pyZero = Math.round(by) + 0.5;
      ctx.strokeStyle = C.zero;
      ctx.beginPath(); ctx.moveTo(0, pyZero); ctx.lineTo(width, pyZero); ctx.stroke();
    }

    const lw = Math.max(1.6, width / 560);
    ctx.lineJoin = "round";

    // ----- single waves -----
    for (let k = 0; k < nWaves; k++) {
      ctx.beginPath();
      ctx.strokeStyle = C.waves[k % C.waves.length];
      ctx.lineWidth = Math.max(1.1, lw * 0.7);
      ctx.globalAlpha = 0.75;
      let started = false;
      for (let i = 0; i < nCols; i++) {
        if (!valid[i]) continue;
        const py = waveVals[k][i] * ay + by;
        if (started) ctx.lineTo(cols[i], py); else { ctx.moveTo(cols[i], py); started = true; }
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // ----- true staircase -----
    const off = (x) => (dev ? x : 0);
    ctx.beginPath();
    ctx.strokeStyle = C.truth;
    ctx.lineWidth = lw;
    const startX = Math.max(x0, 0);
    ctx.moveTo(startX * ax + bx, (psiAt(startX) - off(startX)) * ay + by);
    for (let n = Math.ceil(startX); n <= Math.floor(x1); n++) {
      const px = n * ax + bx;
      ctx.lineTo(px, (PSI[Math.max(n - 1, 0)] - off(n)) * ay + by);   // just before the jump
      ctx.lineTo(px, (PSI[n] - off(n)) * ay + by);                     // after the jump
    }
    ctx.lineTo(x1 * ax + bx, (psiAt(x1) - off(x1)) * ay + by);
    ctx.stroke();

    // ----- approximation made of the first kUsed zeros -----
    ctx.beginPath();
    ctx.strokeStyle = C.approx;
    ctx.lineWidth = lw;
    let started = false;
    for (let i = 0; i < nCols; i++) {
      if (!valid[i]) continue;
      const x = x0 + cols[i] / pxPer;
      const v = dev ? approx[i] : approx[i] + x;
      const py = v * ay + by;
      if (started) ctx.lineTo(cols[i], py); else { ctx.moveTo(cols[i], py); started = true; }
    }
    ctx.stroke();

    // ----- legend -----
    const lx = 12, ly = Math.round(fs * 1.6);
    const gap = Math.round(fs * 1.55);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const entries = [
      { color: C.truth, label: dev ? t("zeros_legend_truth_dev", "True staircase, ψ(x) − x") : t("zeros_legend_truth", "True prime staircase ψ(x)") },
      { color: C.approx, label: t("zeros_legend_approx", "Built from zeros") }
    ];
    if (showWaves) entries.push({ color: C.waves[0], label: t("zeros_legend_waves", "Single waves (first 5 zeros)") });
    entries.forEach((e, i) => {
      const y = ly + i * gap;
      ctx.strokeStyle = e.color;
      ctx.lineWidth = lw;
      ctx.beginPath(); ctx.moveTo(lx, y); ctx.lineTo(lx + 28, y); ctx.stroke();
      ctx.fillStyle = C.text;
      ctx.fillText(e.label, lx + 36, y);
    });
    ctx.fillStyle = C.text;
    ctx.fillText(`${t("zeros_used", "Zeros used")}: ${kUsed} / ${params.a}`, lx, ly + entries.length * gap);
    ctx.textBaseline = "alphabetic";
  }

  function draw(canvas, view, subsampling = 1) {
    cleanup();
    fitCanvasToDisplay(canvas);

    if (animPending) {
      animPending = false;
      animStart = params.d === 1 && global.requestAnimationFrame ? now() : null;
    }

    const frame = () => {
      let k = params.a;
      let done = true;
      if (animStart !== null) {
        const p = Math.min(1, (now() - animStart) / ANIM_MS);
        k = Math.round(params.a * (1 - Math.pow(1 - p, 3)));   // ease-out
        done = p >= 1;
        if (done) animStart = null;
      }
      renderFrame(canvas, view, k, subsampling);
      rafId = done ? null : raf(frame);
    };
    frame();
  }

  // ---------- interface expected by newtab.js ----------

  function getCurrentParams() {
    return { ...params };
  }

  function setCustomParams(a, b, c, d, canvas) {
    params = normalize({ a, b, c, d });
    animPending = true;
    return canvas ? calculateOptimalView(canvas, params) : undefined;
  }

  function randomize(canvas) {
    currentPresetIndex = presetRandomizer.next();
    params = normalize(PRESETS[currentPresetIndex]);
    randomizedParams = { ...params };
    animPending = true;
    return calculateOptimalView(canvas, params);
  }

  function resetCustomParams() {
    params = { ...randomizedParams };
  }

  function reset() {
    resetCustomParams();
    animPending = true;
  }

  animPending = true;   // the very first picture builds up as well

  global.MathWonderSets = {
    ...(global.MathWonderSets || {}),
    Zeros: {
      id: "Zeros",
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
      explanationUrl: "/tools/math-wonder-box/zero-waves.html",
    }
  };
})(window);

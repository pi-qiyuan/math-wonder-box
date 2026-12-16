(function registerEulerProduct(global) {
  // ---------------------------------------------------------------
  // Euler's discovery (1737): for s > 1
  //   1 + 1/2^s + 1/3^s + 1/4^s + ...   =   product over primes p of  1 / (1 - p^-s)
  //   "add up all the integers"             "multiply together the primes"
  //
  // The picture lets both calculations run up to N and compares them:
  //   sum      S(N) = sum of n^-s for n <= N
  //   product  P(N) = product of 1/(1 - p^-s) for primes p <= N
  //   limit    zeta(s)  (computed with the Euler-Maclaurin formula)
  //
  // Parameters (these map to the four inputs a / b / c / d on the page)
  //   a  s          the exponent, 1 .. 10 (at s = 1 both calculations diverge)
  //   b  steps      N, how far both calculations run (20 .. 1,000,000)
  //   c  view       0 = values, 1 = error on log-log axes (how fast do they converge?)
  //   d  animation  1 = the picture grows from left to right, 0 = show at once
  // ---------------------------------------------------------------
  const LIMITS = { sMin: 1, sMax: 10, nMin: 20, nMax: 1000000 };
  const PLOT_TOP = 0.07;
  const PLOT_BOTTOM = 0.86;     // leave room for the toolbar overlay
  const MAX_ZOOM_OUT = 1.6;
  const ANIM_MS = 3000;
  const ERR_FLOOR = 1e-13;      // below this, floating-point noise dominates: don't draw

  const PRESETS = [
    { a: 2,   b: 200,     c: 0, d: 1, nameKey: "euler_preset_same"    },
    { a: 3,   b: 100,     c: 0, d: 1, nameKey: "euler_preset_apery"   },
    { a: 1,   b: 100000,  c: 0, d: 1, nameKey: "euler_preset_endless" },
    { a: 1.1, b: 1000000, c: 0, d: 1, nameKey: "euler_preset_slow"    },
    { a: 2,   b: 100000,  c: 1, d: 1, nameKey: "euler_preset_speed"   },
    { a: 5,   b: 10000,   c: 1, d: 1, nameKey: "euler_preset_fast"    },
    { a: 1.5, b: 1000000, c: 0, d: 1, nameKey: "euler_preset_creep"   }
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
      a: clamp(Math.round((isNaN(a) ? 2 : a) * 100) / 100, LIMITS.sMin, LIMITS.sMax),
      b: clamp(Math.round(isNaN(b) ? 1000 : b), LIMITS.nMin, LIMITS.nMax),
      c: clamp(Math.round(isNaN(c) ? 0 : c), 0, 1),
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

  function fmtN(v) {
    const a = Math.abs(v);
    if (a >= 1e6) return +(v / 1e6).toFixed(2) + "M";
    if (a >= 1e3) return +(v / 1e3).toFixed(1) + "K";
    return String(Math.round(v));
  }

  function fmtValue(v, step) {
    if (Math.abs(v) < step * 1e-6) v = 0;
    if (step >= 1) return fmtN(v);
    return v.toFixed(Math.min(6, Math.ceil(-Math.log10(step))));
  }

  const fmtInt = (v) => Math.round(v).toLocaleString("en-US");
  const fmtErr = (e) => (e > ERR_FLOOR ? e.toExponential(1) : "< 1e-13");

  // ---------- zeta(s) by Euler-Maclaurin (s > 1) ----------

  function zeta(s) {
    if (s <= 1) return null;
    const M = 50;
    let sum = 0;
    for (let n = 1; n < M; n++) sum += Math.pow(n, -s);
    sum += Math.pow(M, 1 - s) / (s - 1) + 0.5 * Math.pow(M, -s);
    // Bernoulli corrections: B2k / (2k)! * s (s+1) ... (s+2k-2) * M^(-s-2k+1)
    const coef = [1 / 12, -1 / 720, 1 / 30240, -1 / 1209600];
    let rising = s;                       // s, then s(s+1)(s+2), ...
    for (let k = 1; k <= 4; k++) {
      sum += coef[k - 1] * rising * Math.pow(M, -s - 2 * k + 1);
      rising *= (s + 2 * k - 1) * (s + 2 * k);
    }
    return sum;
  }

  // ---------- the two calculations, cached ----------

  let cache = null;
  function getData(p) {
    if (cache && cache.s === p.a && cache.N >= p.b) return cache;
    const s = p.a, N = p.b;
    const S = new Float64Array(N + 1);
    const P = new Float64Array(N + 1);
    const composite = new Uint8Array(N + 1);
    let sum = 0, comp = 0;               // Kahan summation: keeps tiny terms from being lost
    let prod = 1;
    S[0] = 0; P[0] = 1;
    for (let n = 1; n <= N; n++) {
      const term = Math.pow(n, -s);
      const y = term - comp;
      const tt = sum + y;
      comp = (tt - sum) - y;
      sum = tt;
      S[n] = sum;
      if (n >= 2 && !composite[n]) {
        for (let m = n * n; m <= N; m += n) composite[m] = 1;
        prod *= 1 / (1 - Math.pow(n, -s));
      }
      P[n] = prod;
    }
    cache = { s, N, S, P, zeta: zeta(s) };
    return cache;
  }

  // ---------- view ----------
  // Values view: horizontal axis is N (linear). Error view: horizontal axis is log10(N).
  // view.scale is the visible height in canvas units (visible width = scale * aspect),
  // matching the zoom / drag code in newtab.js. The vertical axis fits automatically.

  function calculateOptimalView(canvas, p) {
    const rect = canvas.getBoundingClientRect();
    const aspect = rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 1;
    if (p.c === 1) {
      const L = Math.log10(p.b);
      return { centerX: (L - 0.1) / 2, centerY: 0, scale: ((L + 0.3) * 1.04) / aspect };
    }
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
  let animStart = null;
  let animPending = true;   // the very first picture grows from the left as well

  const raf = (fn) => (global.requestAnimationFrame ? global.requestAnimationFrame(fn) : null);
  const now = () => (global.performance ? global.performance.now() : Date.now());

  function cleanup() {
    if (rafId !== null && global.cancelAnimationFrame) global.cancelAnimationFrame(rafId);
    rafId = null;
  }

  // ---------- rendering of one frame ----------

  function renderFrame(canvas, view, reveal, subsampling) {
    const ctx = canvas.getContext("2d");
    const isDark = document.documentElement.classList.contains("theme-dark");
    const width = canvas.width;
    const height = canvas.height;
    const logMode = params.c === 1;
    const N = params.b;
    const data = getData(params);
    const { S, P } = data;
    const Z = data.zeta;                          // null when s = 1

    const C = isDark ? {
      bg: "#121212", grid: "rgba(255,255,255,0.08)", limit: "rgba(255,255,255,0.55)",
      text: "rgba(255,255,255,0.62)", sum: "#7dd3fc", prod: "#fbbf24"
    } : {
      bg: "#ffffff", grid: "rgba(0,0,0,0.07)", limit: "rgba(0,0,0,0.5)",
      text: "rgba(0,0,0,0.58)", sum: "#1e3a8a", prod: "#d97706"
    };

    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, width, height);

    // ----- horizontal axis -----
    const aspect = width / height;
    const fullSpan = logMode ? Math.log10(N) + 0.3 : N * 1.06;
    const minSpan = logMode ? 0.3 : 8;
    view.scale = clamp(view.scale, minSpan / aspect, (fullSpan * MAX_ZOOM_OUT) / aspect);
    const xMin = logMode ? 0 : 1, xMax = logMode ? Math.log10(N) : N;   // where data exists
    view.centerX = clamp(view.centerX, xMin, xMax);
    const scaleX = view.scale * aspect;
    const x0 = view.centerX - scaleX / 2;
    const x1 = view.centerX + scaleX / 2;
    const pxPer = width / scaleX;
    const xStart = Math.max(x0, xMin);
    const xEnd = Math.min(x1, xMax);
    const xReveal = xStart + (xEnd - xStart) * reveal;
    const toN = (x) => clamp(Math.floor(logMode ? Math.pow(10, x) + 1e-9 : x), 1, N);

    // value shown by each series at index n (null = nothing to draw)
    const valSum = logMode ? (n) => (Z === null ? null : (Z - S[n] > ERR_FLOOR ? Math.log10(Z - S[n]) : null)) : (n) => S[n];
    const valProd = logMode ? (n) => (Z === null ? null : (Z - P[n] > ERR_FLOOR ? Math.log10(Z - P[n]) : null)) : (n) => P[n];

    // ----- sample once per pixel column -----
    const step = subsampling > 1 ? 3 : 1;
    const cols = [];
    for (let c = 0; c <= width; c += step) cols.push(c);
    const colX = cols.map((c) => x0 + c / pxPer);

    let lo = Infinity, hi = -Infinity;
    function take(v) { if (v !== null) { if (v < lo) lo = v; if (v > hi) hi = v; } }
    for (let i = 0; i < cols.length; i++) {
      const x = colX[i];
      if (x < xStart || x > xEnd) continue;
      const n = toN(x);
      take(valSum(n)); take(valProd(n));
    }
    if (!logMode && Z !== null) take(Z);
    const hasData = isFinite(lo) && isFinite(hi);
    if (!hasData) { lo = 0; hi = 1; }
    if (hi - lo < 1e-9) { hi += 1; lo -= 1; }
    const pad = (hi - lo) * 0.08;
    hi += pad; lo -= pad;

    const plotTop = height * PLOT_TOP;
    const plotBottom = height * PLOT_BOTTOM;
    const plotH = plotBottom - plotTop;
    const ax = pxPer, bx = -x0 * pxPer;
    const ay = -plotH / (hi - lo);
    const by = plotBottom + (lo * plotH) / (hi - lo);
    const fs = Math.round(clamp(width / 68, 11, 17));
    ctx.font = `${fs}px sans-serif`;

    // ----- grid and tick labels -----
    ctx.lineWidth = 1;
    ctx.strokeStyle = C.grid;
    ctx.fillStyle = C.text;
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "center";
    if (logMode) {
      for (let k = Math.ceil(x0); k <= x1; k++) {
        const px = Math.round(k * ax + bx) + 0.5;
        ctx.beginPath(); ctx.moveTo(px, plotTop); ctx.lineTo(px, plotBottom); ctx.stroke();
        ctx.fillText(fmtN(Math.pow(10, k)), px, plotBottom + fs + 4);
      }
    } else {
      const stepX = niceStep(scaleX, 6);
      for (let x = Math.ceil(Math.max(x0, 0) / stepX) * stepX; x <= x1; x += stepX) {
        const px = Math.round(x * ax + bx) + 0.5;
        ctx.beginPath(); ctx.moveTo(px, plotTop); ctx.lineTo(px, plotBottom); ctx.stroke();
        ctx.fillText(fmtN(x), px, plotBottom + fs + 4);
      }
    }
    ctx.textAlign = "right";
    if (logMode) {
      for (let k = Math.ceil(lo); k <= hi; k++) {
        const py = Math.round(k * ay + by) + 0.5;
        ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(width, py); ctx.stroke();
        ctx.fillText(`1e${k}`, width - 6, py - 4);
      }
    } else {
      const stepY = niceStep(hi - lo, 6);
      for (let y = Math.ceil(lo / stepY) * stepY; y <= hi; y += stepY) {
        const py = Math.round(y * ay + by) + 0.5;
        ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(width, py); ctx.stroke();
        ctx.fillText(fmtValue(y, stepY), width - 6, py - 4);
      }
    }

    const lw = Math.max(1.6, width / 560);
    ctx.lineJoin = "round";

    // ----- the limit zeta(s) -----
    if (!logMode && Z !== null) {
      const py = Z * ay + by;
      ctx.setLineDash([9, 6]);
      ctx.strokeStyle = C.limit;
      ctx.lineWidth = Math.max(1.2, lw * 0.8);
      ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(width, py); ctx.stroke();
      ctx.setLineDash([]);
    }

    // ----- the two curves -----
    function drawSeries(val, color) {
      ctx.beginPath();
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      let started = false;
      for (let i = 0; i < cols.length; i++) {
        const x = colX[i];
        if (x < xStart || x > Math.min(xReveal, xEnd)) continue;
        const v = val(toN(x));
        if (v === null) { started = false; continue; }
        const py = v * ay + by;
        if (started) ctx.lineTo(cols[i], py); else { ctx.moveTo(cols[i], py); started = true; }
      }
      ctx.stroke();
    }
    drawSeries(valProd, C.prod);
    drawSeries(valSum, C.sum);

    // ----- legend -----
    const gap = Math.round(fs * 1.55);
    const lx = Math.round(width * 0.36);
    const readoutLines = logMode ? 2 : 3;
    const entryCount = logMode ? 2 : (Z !== null ? 3 : 2);
    const ly = logMode
      ? Math.round(plotTop + fs * 1.2)
      : Math.round(plotBottom - fs * 0.8 - (entryCount + readoutLines - 1) * gap);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const entries = logMode ? [
      { color: C.sum, label: t("euler_legend_err_sum", "Error of the sum") },
      { color: C.prod, label: t("euler_legend_err_prod", "Error of the product") }
    ] : [
      { color: C.sum, label: t("euler_legend_sum", "Add up the integers: 1 + 1/2ˢ + 1/3ˢ + …") },
      { color: C.prod, label: t("euler_legend_prod", "Multiply the primes: Π 1/(1 − p⁻ˢ)") }
    ];
    if (!logMode && Z !== null) entries.push({ color: C.limit, label: t("euler_legend_limit", "The limit ζ(s)"), dash: true });
    entries.forEach((e, i) => {
      const y = ly + i * gap;
      ctx.strokeStyle = e.color;
      ctx.lineWidth = lw;
      ctx.setLineDash(e.dash ? [6, 4] : []);
      ctx.beginPath(); ctx.moveTo(lx, y); ctx.lineTo(lx + 28, y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = C.text;
      ctx.fillText(e.label, lx + 36, y);
    });

    // readout at the right edge of what has been drawn so far
    const nr = toN(Math.min(xReveal, xEnd));
    const lines = [`s = ${params.a}    N = ${fmtInt(nr)}`];
    if (logMode) {
      if (Z === null) lines.push(t("euler_no_limit", "s = 1: there is no limit, so no error to measure"));
      else lines.push(`${t("euler_err_sum_short", "sum error")} ${fmtErr(Z - S[nr])}    ${t("euler_err_prod_short", "product error")} ${fmtErr(Z - P[nr])}`);
    } else {
      lines.push(`Σ = ${S[nr].toFixed(6)}    Π = ${P[nr].toFixed(6)}`);
      lines.push(Z !== null ? `ζ(${params.a}) = ${Z.toFixed(6)}` : t("euler_diverge", "s = 1: both keep growing, there is no limit"));
    }
    lines.forEach((text, i) => {
      ctx.fillStyle = C.text;
      ctx.fillText(text, lx, ly + (entries.length + i) * gap);
    });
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
      let reveal = 1;
      let done = true;
      if (animStart !== null) {
        const p = Math.min(1, (now() - animStart) / ANIM_MS);
        reveal = 1 - Math.pow(1 - p, 2);   // ease-out
        done = p >= 1;
        if (done) animStart = null;
      }
      renderFrame(canvas, view, reveal, subsampling);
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

  global.MathWonderSets = {
    ...(global.MathWonderSets || {}),
    Euler: {
      id: "Euler",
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
      explanationUrl: "/tools/math-wonder-box/euler-product.html",
    }
  };
})(window);

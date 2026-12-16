(function registerCriticalLine(global) {
  // ---------------------------------------------------------------
  // Walk along the vertical line  s = sigma + i t  and watch where the
  // Riemann zeta function  zeta(s)  goes in the complex plane.
  //
  //   sigma = 1/2 (the "critical line"): the path keeps passing through the
  //   origin, once for every zero.  The Riemann Hypothesis says that every
  //   non-trivial zero lies on this line.
  //   Any other sigma: the path still swirls around, but (as far as anyone
  //   has checked) it never hits the origin exactly.
  //
  // zeta(s) is computed as eta(s) / (1 - 2^(1-s)), with the Dirichlet eta function
  // eta(s) = 1 - 2^-s + 3^-s - ...  accelerated by Borwein's algorithm.
  //
  // Parameters (these map to the four inputs a / b / c / d on the page)
  //   a  sigma      the real part, 0.1 .. 2   (0.5 = the critical line)
  //   b  T          walk from t = 0 up to t = T   (10 .. 200)
  //   c  view       0 = path in the complex plane, 1 = distance |zeta| versus t
  //   d  animation  1 = the path is drawn like a pen moving, 0 = show at once
  // ---------------------------------------------------------------
  const LIMITS = { sigmaMin: 0.1, sigmaMax: 2, tMin: 10, tMax: 200 };
  const DT = 0.02;               // step in t when sampling the path
  const ZERO_TOL = 1e-6;         // a distance below this counts as "through the origin"
  const FIT = 1.35;              // how much room to leave around the path
  const PLOT_TOP = 0.07;
  const PLOT_BOTTOM = 0.86;      // distance view: leave room for the toolbar overlay
  const MAX_ZOOM_OUT = 1.6;
  const ANIM_MS = 6500;
  const BUCKETS = 48;            // colour steps along the path

  const PRESETS = [
    { a: 0.5, b: 50,  c: 0, d: 1, nameKey: "crit_preset_line"   },
    { a: 0.6, b: 50,  c: 0, d: 1, nameKey: "crit_preset_miss"   },
    { a: 0.8, b: 50,  c: 0, d: 1, nameKey: "crit_preset_far"    },
    { a: 0.5, b: 100, c: 0, d: 1, nameKey: "crit_preset_twenty" },
    { a: 0.5, b: 100, c: 1, d: 1, nameKey: "crit_preset_dips"   },
    { a: 0.6, b: 100, c: 1, d: 1, nameKey: "crit_preset_close"  },
    { a: 1.5, b: 50,  c: 0, d: 1, nameKey: "crit_preset_right"  }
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
      a: clamp(Math.round((isNaN(a) ? 0.5 : a) * 100) / 100, LIMITS.sigmaMin, LIMITS.sigmaMax),
      b: clamp(Math.round(isNaN(b) ? 50 : b), LIMITS.tMin, LIMITS.tMax),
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

  function fmtTick(v, step) {
    if (Math.abs(v) < step * 1e-6) return "0";
    if (step >= 1) return String(Math.round(v));
    return v.toFixed(Math.min(4, Math.ceil(-Math.log10(step))));
  }

  const fmtDist = (d) => (d < ZERO_TOL ? "≈ 0" : d.toPrecision(3));

  // ---------- zeta(sigma + i t) by Borwein's algorithm ----------

  const LN2 = Math.LN2;
  const weightCache = new Map();

  // weights w_k = (-1)^k * (d_n - d_k) / d_n  for k = 0 .. n-1  (Borwein, algorithm 2)
  function borweinWeights(n) {
    if (weightCache.has(n)) return weightCache.get(n);
    const term = new Float64Array(n + 1);
    term[0] = 1;
    for (let i = 0; i < n; i++) term[i + 1] = (term[i] * 4 * (n + i) * (n - i)) / ((2 * i + 1) * (2 * i + 2));
    let total = 0;
    for (let i = 0; i <= n; i++) total += term[i];
    const w = new Float64Array(n);
    let tail = 0;                                 // sum of term[i] for i > k, built backwards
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

  // number of terms needed for double precision up to height T
  function termsFor(T) { return Math.min(500, Math.ceil(30 + 0.95 * T)); }

  // returns [re, im] of zeta(sigma + i t); amp[k] = w_k * (k+1)^-sigma is prepared by the caller
  function zetaWith(sigma, tt, n, amp, ln) {
    let er = 0, ei = 0;
    for (let k = 0; k < n; k++) {
      const ph = tt * ln[k];
      er += amp[k] * Math.cos(ph);
      ei -= amp[k] * Math.sin(ph);
    }
    // divide by (1 - 2^(1-s)) = 1 - 2^(1-sigma) * (cos(t ln2) - i sin(t ln2))
    const m = Math.pow(2, 1 - sigma);
    const dr = 1 - m * Math.cos(tt * LN2);
    const di = m * Math.sin(tt * LN2);
    const den = dr * dr + di * di;
    return [(er * dr + ei * di) / den, (ei * dr - er * di) / den];
  }

  function zetaPoint(sigma, tt, n) {
    if (Math.abs(sigma - 1) < 1e-6) sigma = 1 + 1e-6;     // s = 1 is a pole
    const { w, ln } = borweinWeights(n);
    const amp = new Float64Array(n);
    for (let k = 0; k < n; k++) amp[k] = w[k] * Math.exp(-sigma * ln[k]);
    return zetaWith(sigma, tt, n, amp, ln);
  }

  // ---------- the sampled path, cached ----------

  let cache = null;
  function getPath(p) {
    if (cache && cache.sigma === p.a && cache.T === p.b) return cache;
    const sigma = Math.abs(p.a - 1) < 1e-6 ? 1 + 1e-6 : p.a;
    const T = p.b;
    const n = termsFor(T);
    const { w, ln } = borweinWeights(n);
    const amp = new Float64Array(n);
    for (let k = 0; k < n; k++) amp[k] = w[k] * Math.exp(-sigma * ln[k]);

    const M = Math.floor(T / DT) + 1;
    const re = new Float64Array(M), im = new Float64Array(M), mag = new Float64Array(M);
    for (let i = 0; i < M; i++) {
      const z = zetaWith(sigma, i * DT, n, amp, ln);
      re[i] = z[0]; im[i] = z[1]; mag[i] = Math.hypot(z[0], z[1]);
    }

    // local minima of |zeta|, each refined by a ternary search: these are the closest passes to the origin
    const minima = [];
    for (let i = 1; i < M - 1; i++) {
      if (mag[i] <= mag[i - 1] && mag[i] < mag[i + 1]) {
        let a = (i - 1) * DT, b = (i + 1) * DT;
        for (let it = 0; it < 40; it++) {
          const m1 = a + (b - a) / 3, m2 = b - (b - a) / 3;
          const z1 = zetaWith(sigma, m1, n, amp, ln), z2 = zetaWith(sigma, m2, n, amp, ln);
          if (Math.hypot(z1[0], z1[1]) < Math.hypot(z2[0], z2[1])) b = m2; else a = m1;
        }
        const tm = (a + b) / 2;
        const zm = zetaWith(sigma, tm, n, amp, ln);
        minima.push({ t: tm, d: Math.hypot(zm[0], zm[1]) });
      }
    }

    // extent of the path, ignoring the very first stretch (it can be huge when sigma is close to 1)
    let minRe = 0, maxRe = 0, minIm = 0, maxIm = 0;
    for (let i = Math.floor(1 / DT); i < M; i++) {
      if (re[i] < minRe) minRe = re[i];
      if (re[i] > maxRe) maxRe = re[i];
      if (im[i] < minIm) minIm = im[i];
      if (im[i] > maxIm) maxIm = im[i];
    }
    cache = { sigma: p.a, T, M, re, im, mag, minima, minRe, maxRe, minIm, maxIm };
    return cache;
  }

  // ---------- view ----------
  // Plane view: world x = Re(zeta), world y = -Im(zeta); view.scale is the visible height in
  // that unit, so zoom and drag work like on the other pages and both axes share one scale.
  // Distance view: horizontal axis is t, vertical axis |zeta| is fitted to what is visible.

  function calculateOptimalView(canvas, p) {
    const rect = canvas.getBoundingClientRect();
    const aspect = rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 1;
    if (p.c === 1) return { centerX: p.b / 2, centerY: 0, scale: (p.b * 1.06) / aspect };
    const d = getPath(p);
    const w = d.maxRe - d.minRe, h = d.maxIm - d.minIm;
    return {
      centerX: (d.minRe + d.maxRe) / 2,
      centerY: -(d.minIm + d.maxIm) / 2,
      scale: Math.max(Math.max(w / aspect, h) * FIT, 0.5)
    };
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
  let animPending = true;   // the very first picture is drawn by the pen as well
  let redrawTimer = null;

  const raf = (fn) => (global.requestAnimationFrame ? global.requestAnimationFrame(fn) : null);
  const now = () => (global.performance ? global.performance.now() : Date.now());

  function cleanup() {
    if (rafId !== null && global.cancelAnimationFrame) global.cancelAnimationFrame(rafId);
    rafId = null;
    if (redrawTimer !== null) global.clearTimeout(redrawTimer);
    redrawTimer = null;
  }

  // ---------- rendering of one frame ----------

  function renderFrame(canvas, view, reveal, subsampling) {
    const ctx = canvas.getContext("2d");
    const isDark = document.documentElement.classList.contains("theme-dark");
    const width = canvas.width;
    const height = canvas.height;
    const planeMode = params.c === 0;
    const data = getPath(params);
    const { M, re, im, mag, minima, T } = data;
    const iCur = Math.max(1, Math.min(M - 1, Math.floor((M - 1) * reveal)));
    const tCur = iCur * DT;

    const C = isDark ? {
      bg: "#121212", grid: "rgba(255,255,255,0.08)", axis: "rgba(255,255,255,0.3)",
      text: "rgba(255,255,255,0.62)", origin: "#f472b6", hit: "#f472b6", plain: "rgba(255,255,255,0.55)",
      line: "#7dd3fc", hue: (h) => `hsl(${h}, 85%, 66%)`
    } : {
      bg: "#ffffff", grid: "rgba(0,0,0,0.07)", axis: "rgba(0,0,0,0.3)",
      text: "rgba(0,0,0,0.58)", origin: "#be185d", hit: "#be185d", plain: "rgba(0,0,0,0.45)",
      line: "#1e3a8a", hue: (h) => `hsl(${h}, 75%, 38%)`
    };

    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, width, height);

    const aspect = width / height;
    const fs = Math.round(clamp(width / 68, 11, 17));
    ctx.font = `${fs}px sans-serif`;
    const lw = Math.max(1.6, width / 560);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    // hits and nearest distance among the part of the path drawn so far
    let hits = 0, nearest = Infinity, nearestT = 0;
    for (const m of minima) {
      if (m.t > tCur) break;
      if (m.d < ZERO_TOL) hits++;
      if (m.d < nearest) { nearest = m.d; nearestT = m.t; }
    }

    if (planeMode) {
      // ----- complex plane -----
      let ext = Math.max(data.maxRe - data.minRe, data.maxIm - data.minIm, 1);
      view.scale = clamp(view.scale, 0.05, ext * 12);
      const scaleX = view.scale * aspect;
      const cx = view.centerX, cy = view.centerY;
      const X = (r) => ((r - cx) / scaleX) * width + width / 2;
      const Y = (i) => ((-i - cy) / view.scale) * height + height / 2;

      const step = niceStep(view.scale, 6);
      ctx.lineWidth = 1;
      ctx.strokeStyle = C.grid;
      ctx.fillStyle = C.text;
      const xLeft = cx - scaleX / 2, xRight = cx + scaleX / 2;
      const yTop = cy - view.scale / 2, yBottom = cy + view.scale / 2;
      for (let r = Math.ceil(xLeft / step) * step; r <= xRight; r += step) {
        const px = Math.round(X(r)) + 0.5;
        ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, height); ctx.stroke();
      }
      for (let w = Math.ceil(yTop / step) * step; w <= yBottom; w += step) {
        const py = Math.round(Y(-w)) + 0.5;
        ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(width, py); ctx.stroke();
      }
      // the two axes, with tick labels kept on screen
      const ax0 = clamp(Math.round(X(0)) + 0.5, 0, width), ay0 = clamp(Math.round(Y(0)) + 0.5, 0, height);
      ctx.strokeStyle = C.axis;
      ctx.beginPath(); ctx.moveTo(ax0, 0); ctx.lineTo(ax0, height); ctx.moveTo(0, ay0); ctx.lineTo(width, ay0); ctx.stroke();
      ctx.textAlign = "center"; ctx.textBaseline = "top";
      const labelY = clamp(ay0 + 4, 0, height * PLOT_BOTTOM + fs);
      for (let r = Math.ceil(xLeft / step) * step; r <= xRight; r += step) {
        if (Math.abs(r) < step * 1e-6) continue;
        ctx.fillText(fmtTick(r, step), X(r), labelY);
      }
      ctx.textAlign = "left"; ctx.textBaseline = "middle";
      const labelX = clamp(ax0 + 5, 0, width - 40);
      for (let w = Math.ceil(yTop / step) * step; w <= yBottom; w += step) {
        if (Math.abs(w) < step * 1e-6) continue;
        ctx.fillText(fmtTick(-w, step) + "i", labelX, Y(-w) - 0);
      }

      // the origin: where zeta(s) = 0
      const rr = Math.max(6, Math.min(width, height) * 0.014);
      ctx.strokeStyle = C.origin;
      ctx.lineWidth = Math.max(2, lw * 1.2);
      ctx.beginPath(); ctx.arc(X(0), Y(0), rr, 0, Math.PI * 2); ctx.stroke();

      // the path, coloured by t
      ctx.lineWidth = lw;
      const stride = subsampling > 1 ? 3 : 1;
      for (let b = 0; b < BUCKETS; b++) {
        const i0 = Math.floor((b * (M - 1)) / BUCKETS), i1 = Math.min(iCur, Math.floor(((b + 1) * (M - 1)) / BUCKETS));
        if (i0 >= iCur) break;
        ctx.strokeStyle = C.hue(200 + 170 * (b / (BUCKETS - 1)));
        ctx.beginPath();
        ctx.moveTo(X(re[i0]), Y(im[i0]));
        for (let i = i0 + stride; i < i1; i += stride) ctx.lineTo(X(re[i]), Y(im[i]));
        ctx.lineTo(X(re[i1]), Y(im[i1]));
        ctx.stroke();
      }
      // pen head
      ctx.fillStyle = C.hue(200 + 170 * (iCur / (M - 1)));
      ctx.beginPath(); ctx.arc(X(re[iCur]), Y(im[iCur]), Math.max(4, lw * 2.4), 0, Math.PI * 2); ctx.fill();
    } else {
      // ----- distance |zeta(s)| versus t -----
      const fullSpan = T * 1.06;
      view.scale = clamp(view.scale, 8 / aspect, (fullSpan * MAX_ZOOM_OUT) / aspect);
      view.centerX = clamp(view.centerX, 0, T);
      const scaleX = view.scale * aspect;
      const x0 = view.centerX - scaleX / 2, x1 = view.centerX + scaleX / 2;
      const pxPer = width / scaleX;
      const step = subsampling > 1 ? 3 : 1;
      const cols = [];
      for (let c = 0; c <= width; c += step) cols.push(c);
      const colI = cols.map((c) => Math.round((x0 + c / pxPer) / DT));

      let hi = 0;
      for (let k = 0; k < cols.length; k++) {
        const i = colI[k];
        if (i >= 0 && i < M && mag[i] > hi) hi = mag[i];
      }
      for (const m of minima) if (m.t >= x0 && m.t <= x1 && m.d > hi) hi = m.d;
      hi = Math.max(hi, 0.5) * 1.12;

      const plotTop = height * PLOT_TOP, plotBottom = height * PLOT_BOTTOM;
      const plotH = plotBottom - plotTop;
      const ax = pxPer, bx = -x0 * pxPer;
      const ay = -plotH / hi, by = plotBottom;

      ctx.lineWidth = 1;
      ctx.strokeStyle = C.grid;
      ctx.fillStyle = C.text;
      ctx.textBaseline = "alphabetic";
      ctx.textAlign = "center";
      const stepX = niceStep(scaleX, 6);
      for (let x = Math.ceil(Math.max(x0, 0) / stepX) * stepX; x <= Math.min(x1, T); x += stepX) {
        const px = Math.round(x * ax + bx) + 0.5;
        ctx.beginPath(); ctx.moveTo(px, plotTop); ctx.lineTo(px, plotBottom); ctx.stroke();
        ctx.fillText(fmtTick(x, stepX), px, plotBottom + fs + 4);
      }
      ctx.textAlign = "right";
      const stepY = niceStep(hi, 5);
      for (let y = 0; y <= hi; y += stepY) {
        const py = Math.round(y * ay + by) + 0.5;
        ctx.strokeStyle = y === 0 ? C.axis : C.grid;
        ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(width, py); ctx.stroke();
        ctx.fillText(fmtTick(y, stepY), width - 6, py - 4);
      }

      ctx.beginPath();
      ctx.strokeStyle = C.line;
      ctx.lineWidth = lw;
      let started = false;
      for (let k = 0; k < cols.length; k++) {
        const i = colI[k];
        if (i < 0 || i > iCur) continue;
        const py = mag[i] * ay + by;
        if (started) ctx.lineTo(cols[k], py); else { ctx.moveTo(cols[k], py); started = true; }
      }
      ctx.stroke();

      // the closest passes to zero
      for (const m of minima) {
        if (m.t > tCur) break;
        const px = m.t * ax + bx;
        if (px < -10 || px > width + 10) continue;
        ctx.fillStyle = m.d < ZERO_TOL ? C.hit : C.plain;
        ctx.beginPath();
        ctx.arc(px, m.d * ay + by, m.d < ZERO_TOL ? Math.max(4, lw * 2.2) : Math.max(3, lw * 1.6), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // ----- legend and readout (top-left) -----
    const lx = 12, ly = Math.round(fs * 1.6);
    const gap = Math.round(fs * 1.55);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const entries = planeMode ? [
      { label: t("crit_legend_path", "Path of ζ(σ + it); colour shows t"), gradient: true },
      { label: t("crit_legend_origin", "Origin, where ζ = 0"), color: C.origin, ring: true }
    ] : [
      { label: t("crit_legend_abs", "Distance |ζ(σ + it)| from the origin"), color: C.line },
      { label: t("crit_legend_hit", "Passes through zero"), color: C.hit, dot: true }
    ];
    entries.forEach((e, i) => {
      const y = ly + i * gap;
      ctx.lineWidth = lw;
      if (e.gradient) {
        const g = ctx.createLinearGradient(lx, 0, lx + 28, 0);
        g.addColorStop(0, C.hue(200)); g.addColorStop(1, C.hue(370));
        ctx.strokeStyle = g;
        ctx.beginPath(); ctx.moveTo(lx, y); ctx.lineTo(lx + 28, y); ctx.stroke();
      } else if (e.ring) {
        ctx.strokeStyle = e.color;
        ctx.beginPath(); ctx.arc(lx + 14, y, 6, 0, Math.PI * 2); ctx.stroke();
      } else if (e.dot) {
        ctx.fillStyle = e.color;
        ctx.beginPath(); ctx.arc(lx + 14, y, 5, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.strokeStyle = e.color;
        ctx.beginPath(); ctx.moveTo(lx, y); ctx.lineTo(lx + 28, y); ctx.stroke();
      }
      ctx.fillStyle = C.text;
      ctx.fillText(e.label, lx + 36, y);
    });

    const onLine = Math.abs(params.a - 0.5) < 1e-9;
    const lines = [
      `σ = ${params.a}    t = ${tCur.toFixed(1)}${onLine ? "    " + t("crit_on_line", "(critical line)") : ""}`,
      `${t("crit_hits", "Passes through the origin")}: ${hits}`,
      `${t("crit_nearest", "Closest approach")}: ${isFinite(nearest) ? fmtDist(nearest) + (nearest < ZERO_TOL ? "" : `  (t = ${nearestT.toFixed(1)})`) : "—"}`
    ];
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
        reveal = p;                      // constant speed: the pen moves steadily in t
        done = p >= 1;
        if (done) animStart = null;
      }
      renderFrame(canvas, view, reveal, subsampling);
      if (done) {
        rafId = null;
        redrawTimer = global.setTimeout(() => {
          redrawTimer = null;
          const ctx = canvas.getContext("2d");
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          cache = null;
          animPending = true;
          draw(canvas, view, subsampling);
        }, 5000);
      } else {
        rafId = raf(frame);
      }
    };
    frame();
  }

  // ---------- interface expected by newtab.js ----------

  function getCurrentParams() {
    return { ...params };
  }

  function setCustomParams(a, b, c, d, canvas) {
    const before = params;
    params = normalize({ a, b, c, d });
    // changing only sigma: redraw at once, so sigma can be tuned live without waiting for the pen
    const onlySigma = params.a !== before.a && params.b === before.b && params.c === before.c && params.d === before.d;
    animPending = !onlySigma;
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
    Critical: {
      id: "Critical",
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
      explanationUrl: "/tools/math-wonder-box/critical-line.html",
    }
  };
})(window);

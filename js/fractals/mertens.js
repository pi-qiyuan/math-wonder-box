(function registerMertensWalk(global) {
  // ---------------------------------------------------------------
  // Parameters (these map to the four inputs a / b / c / d on the page)
  //   a  steps      how many numbers n = 1..a to walk through
  //   b  seed       random seed of the coin-flip walks ("flip again" = new seed)
  //   c  walks      how many coin-flip walks to draw for comparison (0 = none)
  //   d  boundary   0 = hide, 1 = show the +/- sqrt(x) boundary
  //
  // Mertens function  M(x) = mu(1) + mu(2) + ... + mu(x)
  // Fair comparison: the coin-flip walks only move on the same numbers where
  // mu(n) is not 0 (square-free n); they just pick their direction at random.
  // ---------------------------------------------------------------
  const LIMITS = { stepsMin: 100, stepsMax: 1000000, seedMax: 99999, walksMax: 10 };

  const PLOT_TOP = 0.07;      // plot area, as fractions of canvas height
  const PLOT_BOTTOM = 0.86;   // leave room for the toolbar overlay at the bottom
  const MIN_VISIBLE_STEPS = 20;
  const MAX_ZOOM_OUT = 1.6;   // times the full width
  const ENVELOPE_RATIO = 6;   // keep the sqrt(x) cage in view while it is within this multiple of the data

  const PRESETS = [
    { a: 100000,  c: 1, d: 1, nameKey: "mertens_preset_drunk" },
    { a: 200000,  c: 3, d: 1, nameKey: "mertens_preset_duel"  },
    { a: 300000,  c: 0, d: 1, nameKey: "mertens_preset_cage"  },
    { a: 1000,    c: 1, d: 0, nameKey: "mertens_preset_start" },
    { a: 1000000, c: 1, d: 1, nameKey: "mertens_preset_march" },
    { a: 150000,  c: 6, d: 0, nameKey: "mertens_preset_crowd" },
    { a: 20000,   c: 2, d: 1, nameKey: "mertens_preset_close" }
  ];

  const presetRandomizer = new TaboowRandomizer(PRESETS.length, 3);
  let currentPresetIndex = presetRandomizer.next();
  let params = withFreshSeed(PRESETS[currentPresetIndex]);
  let randomizedParams = { ...params };

  // ---------- helpers ----------

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  function normalize(p) {
    const a = parseFloat(p.a), b = parseFloat(p.b), c = parseFloat(p.c), d = parseFloat(p.d);
    return {
      a: clamp(Math.round(isNaN(a) ? 100000 : a), LIMITS.stepsMin, LIMITS.stepsMax),
      b: clamp(Math.round(isNaN(b) ? 1 : b), 0, LIMITS.seedMax),
      c: clamp(Math.round(isNaN(c) ? 1 : c), 0, LIMITS.walksMax),
      d: clamp(Math.round(isNaN(d) ? 1 : d), 0, 1)
    };
  }

  function withFreshSeed(preset) {
    return normalize({ ...preset, b: 1 + Math.floor(Math.random() * LIMITS.seedMax) });
  }

  function mulberry32(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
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
    const a = Math.abs(v);
    if (a >= 1e6) return +(v / 1e6).toFixed(2) + "M";
    if (a >= 1e3) return +(v / 1e3).toFixed(1) + "K";
    return String(Math.round(v));
  }

  // ---------- number crunching (cached) ----------

  // Mobius function by linear sieve, then Mertens function as its running total.
  let mertensCache = null;
  function getMertens(N) {
    if (mertensCache && mertensCache.N === N) return mertensCache;
    const mu = new Int8Array(N + 1);
    const M = new Int32Array(N + 1);
    const composite = new Uint8Array(N + 1);
    const primes = [];
    mu[1] = 1;
    for (let i = 2; i <= N; i++) {
      if (!composite[i]) { primes.push(i); mu[i] = -1; }
      for (let j = 0; j < primes.length; j++) {
        const p = primes[j];
        const ip = i * p;
        if (ip > N) break;
        composite[ip] = 1;
        if (i % p === 0) { mu[ip] = 0; break; }
        mu[ip] = -mu[i];
      }
    }
    let maxRatio = 0;
    M[0] = 0;
    for (let n = 1; n <= N; n++) {
      M[n] = M[n - 1] + mu[n];
      if (n >= 100) {   // very small x give misleading ratios (0.89 at x = 5)
        const r = Math.abs(M[n]) / Math.sqrt(n);
        if (r > maxRatio) maxRatio = r;
      }
    }
    mertensCache = { N, mu, M, maxRatio };
    return mertensCache;
  }

  let walkCache = null;
  function getWalks(N, seed, count) {
    if (walkCache && walkCache.N === N && walkCache.seed === seed && walkCache.count === count) {
      return walkCache.walks;
    }
    const { mu } = getMertens(N);
    const walks = [];
    for (let w = 0; w < count; w++) {
      const rng = mulberry32(seed * 1000003 + w * 9176 + 12345);
      const arr = new Int32Array(N + 1);
      for (let n = 1; n <= N; n++) {
        arr[n] = arr[n - 1] + (mu[n] !== 0 ? (rng() < 0.5 ? 1 : -1) : 0);
      }
      walks.push(arr);
    }
    walkCache = { N, seed, count, walks };
    return walks;
  }

  // ---------- view ----------
  // The horizontal axis is n. view.scale is the visible height in "canvas units",
  // so the visible width is scale * aspect (this matches the zoom/drag code in newtab.js).
  // The vertical axis is fitted automatically to whatever is visible, so zooming
  // in horizontally always keeps the curve readable; vertical dragging is ignored.

  function calculateOptimalView(canvas, p) {
    const rect = canvas.getBoundingClientRect();
    const aspect = rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 1;
    return { centerX: p.a / 2, centerY: 0, scale: (p.a * 1.06) / aspect };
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

  // ---------- drawing ----------

  function cleanup() {
    // Static picture: nothing is animating. Kept for interface parity.
  }

  function draw(canvas, view, subsampling = 1) {
    fitCanvasToDisplay(canvas);
    const ctx = canvas.getContext("2d");
    const isDark = document.documentElement.classList.contains("theme-dark");
    const width = canvas.width;
    const height = canvas.height;
    const N = params.a;

    const C = isDark ? {
      bg: "#121212", grid: "rgba(255,255,255,0.08)", zero: "rgba(255,255,255,0.3)",
      text: "rgba(255,255,255,0.62)", mertens: "#7dd3fc", walk: "#fbbf24",
      env: "rgba(255,255,255,0.5)", envFill: "rgba(255,255,255,0.045)"
    } : {
      bg: "#ffffff", grid: "rgba(0,0,0,0.07)", zero: "rgba(0,0,0,0.3)",
      text: "rgba(0,0,0,0.58)", mertens: "#1e3a8a", walk: "#d97706",
      env: "rgba(0,0,0,0.45)", envFill: "rgba(0,0,0,0.035)"
    };

    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, width, height);

    const { M } = getMertens(N);
    const walks = getWalks(N, params.b, params.c);
    const series = [M, ...walks];

    const aspect = width / height;
    view.scale = clamp(view.scale, MIN_VISIBLE_STEPS / aspect, (N * MAX_ZOOM_OUT) / aspect);
    view.centerX = clamp(view.centerX, 0, N);
    const scaleX = view.scale * aspect;
    const x0 = view.centerX - scaleX / 2;
    const x1 = view.centerX + scaleX / 2;
    const pxPer = width / scaleX;
    const i0 = Math.max(0, Math.floor(x0) - 1);
    const i1 = Math.min(N, Math.ceil(x1) + 1);

    // ----- fit the vertical axis to what is visible -----
    const span = i1 - i0;
    const stride = subsampling > 1 && span > width * 4 ? Math.floor(span / (width * 4)) : 1;
    function hullOf(list) {
      let l = Infinity, h = -Infinity;
      for (const arr of list) {
        for (let n = i0; n <= i1; n += stride) {
          const v = arr[n];
          if (v < l) l = v;
          if (v > h) h = v;
        }
      }
      return { lo: l, hi: h };
    }
    const hullAll = hullOf(series);
    const hullM = walks.length ? hullOf([M]) : hullAll;
    // zoomed in, the coin-flip walks drift far from M: fit to M so its steps stay readable
    let { lo, hi } = (hullAll.hi - hullAll.lo) > 5 * Math.max(hullM.hi - hullM.lo, 1) ? hullM : hullAll;
    const envTop = Math.sqrt(Math.max(Math.min(x1, N), 1));
    const showEnvelope = params.d === 1;
    const envelopeInView = showEnvelope && envTop * 2 <= ENVELOPE_RATIO * Math.max(hi - lo, 1);
    if (envelopeInView) { hi = Math.max(hi, envTop); lo = Math.min(lo, -envTop); }
    if (hi - lo < 2) { hi += 1; lo -= 1; }
    const pad = (hi - lo) * 0.06;
    hi += pad; lo -= pad;

    const plotTop = height * PLOT_TOP;
    const plotBottom = height * PLOT_BOTTOM;
    const plotH = plotBottom - plotTop;
    const ax = pxPer, bx = -x0 * pxPer;                  // px = n * ax + bx
    const ay = -plotH / (hi - lo);                        // py = M * ay + by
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
    for (let x = Math.ceil(Math.max(x0, 0) / stepX) * stepX; x <= Math.min(x1, N); x += stepX) {
      const px = Math.round(x * ax + bx) + 0.5;
      ctx.beginPath(); ctx.moveTo(px, plotTop); ctx.lineTo(px, plotBottom); ctx.stroke();
      ctx.fillText(stepX >= 1000 ? fmt(x) : Math.round(x).toLocaleString("en-US"), px, plotBottom + fs + 4);
    }

    const stepY = Math.max(1, niceStep(hi - lo, 6));
    ctx.textAlign = "right";
    for (let m = Math.ceil(lo / stepY) * stepY; m <= hi; m += stepY) {
      const py = Math.round(m * ay + by) + 0.5;
      ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(width, py); ctx.stroke();
      ctx.fillText(fmt(m), width - 6, py - 4);
    }

    // zero line
    const pyZero = Math.round(by) + 0.5;
    ctx.strokeStyle = C.zero;
    ctx.beginPath(); ctx.moveTo(0, pyZero); ctx.lineTo(width, pyZero); ctx.stroke();

    // ----- sqrt(x) boundary -----
    function envelopePath(sign, reverse, started) {
      const xa = Math.max(x0, 0), xb = Math.min(x1, N);
      const ca = Math.floor(xa * ax + bx), cb = Math.ceil(xb * ax + bx);
      const cols = [];
      for (let c = ca; c < cb; c += 3) cols.push(c);
      cols.push(cb);
      if (reverse) cols.reverse();
      let first = !started;
      for (const c of cols) {
        const x = Math.max((c - bx) / ax, 0);
        const py = sign * Math.sqrt(x) * ay + by;
        if (first) { ctx.moveTo(c, py); first = false; } else ctx.lineTo(c, py);
      }
    }

    if (envelopeInView && x1 > 0) {
      ctx.beginPath();
      envelopePath(1, false, false);
      envelopePath(-1, true, true);
      ctx.closePath();
      ctx.fillStyle = C.envFill;
      ctx.fill();
    }

    // ----- curves -----
    const lw = Math.max(1.5, width / 600);

    function drawSeries(arr, color, lineWidth, alpha) {
      ctx.beginPath();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.lineJoin = "round";
      if (pxPer >= 4) {                       // staircase: M(x) really is a step function
        ctx.moveTo(i0 * ax + bx, arr[i0] * ay + by);
        for (let n = i0 + 1; n <= i1; n++) {
          const x = n * ax + bx;
          ctx.lineTo(x, arr[n - 1] * ay + by);
          ctx.lineTo(x, arr[n] * ay + by);
        }
      } else if (pxPer >= 1) {
        ctx.moveTo(i0 * ax + bx, arr[i0] * ay + by);
        for (let n = i0 + 1; n <= i1; n++) ctx.lineTo(n * ax + bx, arr[n] * ay + by);
      } else {                                // many samples per pixel: first / min / max / last per column
        const step = subsampling > 1 ? Math.max(1, Math.floor(1 / pxPer / 4)) : 1;
        let col = null, first = 0, last = 0, mn = 0, mx = 0, started = false;
        const flush = () => {
          if (col === null) return;
          const X = col + 0.5;
          if (started) ctx.lineTo(X, first * ay + by); else { ctx.moveTo(X, first * ay + by); started = true; }
          ctx.lineTo(X, mn * ay + by);
          ctx.lineTo(X, mx * ay + by);
          ctx.lineTo(X, last * ay + by);
        };
        for (let n = i0; n <= i1; n += step) {
          const c = Math.floor(n * ax + bx);
          const v = arr[n];
          if (c !== col) {
            flush();
            col = c; first = v; mn = v; mx = v;
          } else {
            if (v < mn) mn = v;
            if (v > mx) mx = v;
          }
          last = v;
        }
        flush();
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    const walkAlpha = walks.length > 1 ? 0.55 : 0.85;
    for (const w of walks) drawSeries(w, C.walk, Math.max(1.2, lw * 0.8), walkAlpha);
    drawSeries(M, C.mertens, lw, 1);

    if (envelopeInView && x1 > 0) {
      ctx.setLineDash([8, 6]);
      ctx.strokeStyle = C.env;
      ctx.lineWidth = Math.max(1.2, lw * 0.8);
      ctx.beginPath(); envelopePath(1, false, false); ctx.stroke();
      ctx.beginPath(); envelopePath(-1, false, false); ctx.stroke();
      ctx.setLineDash([]);
    }

    // ----- legend -----
    const lx = 12, ly = Math.round(fs * 1.6);
    const gap = Math.round(fs * 1.55);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const entries = [
      { color: C.mertens, label: t("mertens_legend_m", "Mertens function M(x)"), dash: false }
    ];
    if (walks.length) entries.push({ color: C.walk, label: t("mertens_legend_walk", "Coin-flip random walk"), dash: false });
    if (envelopeInView) entries.push({ color: C.env, label: t("mertens_legend_env", "±√x boundary"), dash: true });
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
    const { maxRatio } = getMertens(N);
    ctx.fillStyle = C.text;
    ctx.fillText(
      `${t("mertens_stat", "max |M(x)|/√x (x ≥ 100)")} = ${maxRatio.toFixed(2)}`,
      lx, ly + entries.length * gap
    );
    ctx.textBaseline = "alphabetic";
  }

  // ---------- interface expected by newtab.js ----------

  function getCurrentParams() {
    return { ...params };
  }

  function setCustomParams(a, b, c, d, canvas) {
    params = normalize({ a, b, c, d });
    return canvas ? calculateOptimalView(canvas, params) : undefined;
  }

  function randomize(canvas) {
    currentPresetIndex = presetRandomizer.next();
    params = withFreshSeed(PRESETS[currentPresetIndex]);
    randomizedParams = { ...params };
    return calculateOptimalView(canvas, params);
  }

  function resetCustomParams() {
    params = { ...randomizedParams };
  }

  function reset() {
    resetCustomParams();
  }

  global.MathWonderSets = {
    ...(global.MathWonderSets || {}),
    Mertens: {
      id: "Mertens",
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
      explanationUrl: "/tools/math-wonder-box/mertens.html",
    }
  };
})(window);

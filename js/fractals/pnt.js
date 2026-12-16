(function registerPrimeNumberTheorem(global) {
  // ---------------------------------------------------------------
  // How many primes are there up to x?
  //   pi(x)   the true count (a staircase that steps up at every prime)
  //   x/ln x  Gauss's first guess
  //   Li(x)   Gauss's better guess: add up the local prime density 1/ln t
  //
  // Parameters (these map to the four inputs a / b / c / d on the page)
  //   a  range      x runs from 1 up to a            (20 .. 1,000,000)
  //   b  view       0 = counts, 1 = deviation pi(x) - guess, 2 = ratio pi(x) / guess
  //   c  guesses    0 = x/ln x only, 1 = Li(x) only, 2 = both
  //   d  animation  1 = the picture grows from left to right, 0 = show at once
  // ---------------------------------------------------------------
  const LIMITS = { rangeMin: 20, rangeMax: 1000000 };
  const PLOT_TOP = 0.07;
  const PLOT_BOTTOM = 0.86;   // leave room for the toolbar overlay
  const MIN_VISIBLE_X = 8;
  const MAX_ZOOM_OUT = 1.6;
  const ANIM_MS = 2800;
  const EULER_GAMMA = 0.5772156649015329;
  const LI_2 = 1.0451637801174927;   // li(2); Li(x) = li(x) - li(2)

  const PRESETS = [
    { a: 200,     b: 0, c: 0, d: 1, nameKey: "pnt_preset_gauss"  },
    { a: 1000,    b: 0, c: 2, d: 1, nameKey: "pnt_preset_two"    },
    { a: 100000,  b: 0, c: 2, d: 1, nameKey: "pnt_preset_which"  },
    { a: 100000,  b: 1, c: 2, d: 1, nameKey: "pnt_preset_gap"    },
    { a: 1000000, b: 2, c: 2, d: 1, nameKey: "pnt_preset_ratio"  },
    { a: 60,      b: 0, c: 2, d: 1, nameKey: "pnt_preset_steps"  },
    { a: 100000,  b: 1, c: 1, d: 1, nameKey: "pnt_preset_li"     }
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
      a: clamp(Math.round(isNaN(a) ? 1000 : a), LIMITS.rangeMin, LIMITS.rangeMax),
      b: clamp(Math.round(isNaN(b) ? 0 : b), 0, 2),
      c: clamp(Math.round(isNaN(c) ? 2 : c), 0, 2),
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
    if (Math.abs(v) < step * 1e-6) v = 0;
    const a = Math.abs(v);
    if (a >= 1e6) return +(v / 1e6).toFixed(2) + "M";
    if (a >= 1e4) return +(v / 1e3).toFixed(1) + "K";
    if (step < 1) return v.toFixed(Math.min(4, Math.ceil(-Math.log10(step))));
    return (Math.round(v) || 0).toLocaleString("en-US");
  }

  const fmtInt = (v) => Math.round(v).toLocaleString("en-US");

  // ---------- the guesses ----------

  const xOverLn = (x) => x / Math.log(x);

  // li(x) = gamma + ln ln x + sum (ln x)^n / (n * n!)   (all terms positive, so no cancellation)
  function li(x) {
    const L = Math.log(x);
    let sum = 0, term = 1;
    for (let n = 1; n < 500; n++) {
      term *= L / n;
      const add = term / n;
      sum += add;
      if (n > L && add < 1e-13 * sum) break;
    }
    return EULER_GAMMA + Math.log(L) + sum;
  }
  const Li = (x) => li(x) - LI_2;

  // ---------- the exact count pi(x), cached ----------

  let piCache = null;
  function getPi(N) {
    if (piCache && piCache.N >= N) return piCache.pi;
    const composite = new Uint8Array(N + 1);
    const pi = new Int32Array(N + 1);
    for (let p = 2; p * p <= N; p++) {
      if (composite[p]) continue;
      for (let m = p * p; m <= N; m += p) composite[m] = 1;
    }
    for (let n = 2; n <= N; n++) pi[n] = pi[n - 1] + (composite[n] ? 0 : 1);
    piCache = { N, pi };
    return pi;
  }

  // ---------- view ----------
  // Same convention as the Mertens and zeros pages: the horizontal axis is x,
  // view.scale is the visible height in canvas units (visible width = scale * aspect),
  // and the vertical axis is fitted automatically to what is visible.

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
    const X = params.a;
    const mode = params.b;
    const showGauss = params.c !== 1;
    const showLi = params.c !== 0;
    const N = X + 2;
    const PI = getPi(N);

    const C = isDark ? {
      bg: "#121212", grid: "rgba(255,255,255,0.08)", base: "rgba(255,255,255,0.32)",
      text: "rgba(255,255,255,0.62)", truth: "#e5e7eb", gauss: "#fbbf24", li: "#7dd3fc"
    } : {
      bg: "#ffffff", grid: "rgba(0,0,0,0.07)", base: "rgba(0,0,0,0.32)",
      text: "rgba(0,0,0,0.58)", truth: "#334155", gauss: "#d97706", li: "#1e3a8a"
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
    const x1 = view.centerX + scaleX / 2;
    const pxPer = width / scaleX;
    const xStart = Math.max(x0, 2);
    const xEnd = Math.min(x1, X);                       // the picture stops at x = a
    const xReveal = xStart + (xEnd - xStart) * reveal;

    // the quantity plotted for each series, given pi(x) and x
    const guesses = [];
    if (showGauss) guesses.push({ f: xOverLn, color: C.gauss, key: "gauss" });
    if (showLi) guesses.push({ f: Li, color: C.li, key: "li" });
    const yOf = (g) =>
      mode === 0 ? (p, x) => g.f(x)
      : mode === 1 ? (p, x) => p - g.f(x)
      : (p, x) => p / g.f(x);
    const series = [];
    if (mode === 0) series.push({ color: C.truth, key: "truth", y: (p) => p, stair: true });
    for (const g of guesses) series.push({ color: g.color, key: g.key, y: yOf(g), stair: mode !== 0 });

    // ----- sample every series once per pixel column (used for the vertical fit) -----
    const step = subsampling > 1 ? 3 : 1;
    const cols = [];
    for (let c = 0; c <= width; c += step) cols.push(c);
    const colX = cols.map((c) => x0 + c / pxPer);
    const fitFrom = xEnd > 200 && mode === 2 ? 30 : 2;   // tiny x give wild ratios: ignore them for the fit
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < cols.length; i++) {
      const x = colX[i];
      if (x < fitFrom || x > xEnd) continue;
      const p = PI[Math.floor(x)];
      for (const s of series) {
        const v = s.y(p, x);
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    }
    if (!isFinite(lo) || !isFinite(hi)) { lo = 0; hi = 1; }
    if (mode === 1) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
    if (mode === 2) { lo = Math.min(lo, 1); hi = Math.max(hi, 1); }
    if (mode === 0) lo = Math.min(lo, 0);
    if (hi - lo < 1e-9) { hi += 1; lo -= 1; }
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
      ctx.fillText(fmtTick(x, stepX), px, plotBottom + fs + 4);
    }
    const stepY = niceStep(hi - lo, 6);
    ctx.textAlign = "right";
    for (let y = Math.ceil(lo / stepY) * stepY; y <= hi; y += stepY) {
      const py = Math.round(y * ay + by) + 0.5;
      ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(width, py); ctx.stroke();
      ctx.fillText(fmtTick(y, stepY), width - 6, py - 4);
    }
    if (mode !== 0) {   // reference line: 0 for deviations, 1 for ratios
      const py = Math.round((mode === 1 ? 0 : 1) * ay + by) + 0.5;
      ctx.strokeStyle = C.base;
      ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(width, py); ctx.stroke();
    }

    // ----- series -----
    const lw = Math.max(1.6, width / 560);
    ctx.lineJoin = "round";

    function drawSeries(s) {
      ctx.beginPath();
      ctx.strokeStyle = s.color;
      ctx.lineWidth = lw;
      const xe = Math.min(xReveal, xEnd);
      if (xe <= xStart) return;
      if (s.stair && pxPer >= 1) {
        // one pixel or more per integer: draw every jump of pi(x)
        ctx.moveTo(xStart * ax + bx, s.y(PI[Math.floor(xStart)], xStart) * ay + by);
        for (let n = Math.ceil(xStart); n <= Math.floor(xe); n++) {
          const px = n * ax + bx;
          ctx.lineTo(px, s.y(PI[n - 1], n) * ay + by);
          ctx.lineTo(px, s.y(PI[n], n) * ay + by);
        }
        ctx.lineTo(xe * ax + bx, s.y(PI[Math.floor(xe)], xe) * ay + by);
      } else {
        let started = false;
        for (let i = 0; i < cols.length; i++) {
          const x = colX[i];
          if (x < xStart || x > xe) continue;
          const py = s.y(PI[Math.floor(x)], x) * ay + by;
          if (started) ctx.lineTo(cols[i], py); else { ctx.moveTo(cols[i], py); started = true; }
        }
      }
      ctx.stroke();
    }
    for (const s of series) drawSeries(s);

    // ----- legend -----
    const names = {
      0: { truth: ["pnt_legend_truth", "Primes up to x: π(x)"], gauss: ["pnt_legend_gauss", "Guess x / ln x"], li: ["pnt_legend_li", "Guess Li(x)"] },
      1: { gauss: ["pnt_legend_diff_gauss", "π(x) − x/ln x"], li: ["pnt_legend_diff_li", "π(x) − Li(x)"] },
      2: { gauss: ["pnt_legend_ratio_gauss", "π(x) ÷ (x/ln x)"], li: ["pnt_legend_ratio_li", "π(x) ÷ Li(x)"] }
    }[mode];
    const lx = 12, ly = Math.round(fs * 1.6);
    const gap = Math.round(fs * 1.55);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    series.forEach((s, i) => {
      const y = ly + i * gap;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = lw;
      ctx.beginPath(); ctx.moveTo(lx, y); ctx.lineTo(lx + 28, y); ctx.stroke();
      ctx.fillStyle = C.text;
      ctx.fillText(t(names[s.key][0], names[s.key][1]), lx + 36, y);
    });

    // readout at the right edge of what has been drawn so far
    const xr = Math.floor(Math.min(xReveal, xEnd) + 1e-9);
    if (xr >= 2) {
      const lines = [`x = ${fmtInt(xr)}    π(x) = ${fmtInt(PI[xr])}`];
      const g = [];
      if (showGauss) g.push(`x/ln x = ${fmtInt(xOverLn(xr))}`);
      if (showLi) g.push(`Li(x) = ${fmtInt(Li(xr))}`);
      lines.push(g.join("    "));
      lines.forEach((text, i) => {
        ctx.fillStyle = C.text;
        ctx.fillText(text, lx, ly + (series.length + i) * gap);
      });
    }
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
    Pnt: {
      id: "Pnt",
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
      explanationUrl: "/tools/math-wonder-box/prime-number-theorem.html",
    }
  };
})(window);

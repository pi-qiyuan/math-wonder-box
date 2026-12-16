(function registerRobinCriterion(global) {
  // ---------------------------------------------------------------
  // Robin's criterion (1984): the Riemann Hypothesis is true  <=>
  //     sigma(n) < e^gamma * n * ln ln n      for every n > 5040,
  // where sigma(n) is the sum of all divisors of n and gamma = 0.5772... (Euler's constant).
  //
  // We use the ratio      r(n) = sigma(n) / ( e^gamma * n * ln ln n )      (n >= 3)
  // so that r(n) < 1 means "Robin's inequality holds" and r(n) >= 1 means "it fails".
  // Exactly 27 numbers up to 5040 fail it; a single failure above 5040 would disprove the hypothesis.
  //
  // Three views:
  //   map    r(n) for every n up to N on a logarithmic axis (cloud, upper envelope, record holders)
  //   shelf  one chosen n: the divisors of n stacked up in a bar, against the "wall" e^gamma n ln ln n
  //   table  the 27 exceptions and the record holders above 5040
  //
  // Parameters (these map to the four inputs a / b / c / d on the page)
  //   a  n         the number to inspect (3 .. 10^12); it is marked on the map as well
  //   b  range     the map covers 3 .. b   (10,000 .. 5,000,000)
  //   c  view      0 = map, 1 = shelf, 2 = table
  //   d  animation 1 = the map is swept from left to right, 0 = show at once
  // ---------------------------------------------------------------
  const LIMITS = { nMin: 3, nMax: 1e12, rangeMin: 10000, rangeMax: 5000000 };
  const E_GAMMA = 1.7810724179901979;     // e^gamma
  const ROBIN_N = 5040;
  const PLOT_TOP = 0.07;
  const PLOT_BOTTOM = 0.86;               // fallback when the toolbar is unavailable
  const Y_MAX_DEFAULT = 1.6;
  const ANIM_MS = 3500;
  const CLOUD_ALL_BELOW = 20000;          // every integer up to here is drawn as a dot
  const CLOUD_SAMPLES = 40000;            // above that, a log-uniform random sample

  const PRESETS = [
    { a: 5040,   b: 1000000, c: 0, d: 1, nameKey: "rb_preset_map"    },
    { a: 5040,   b: 20000,   c: 1, d: 1, nameKey: "rb_preset_last"   },
    { a: 55440,  b: 100000,  c: 1, d: 1, nameKey: "rb_preset_close"  },
    { a: 720720, b: 5000000, c: 2, d: 1, nameKey: "rb_preset_table"  },
    { a: 5040,   b: 20000,   c: 0, d: 1, nameKey: "rb_preset_zoom"   },
    { a: 10007,  b: 100000,  c: 1, d: 1, nameKey: "rb_preset_plain"  },
    { a: 720720, b: 1000000, c: 1, d: 1, nameKey: "rb_preset_many"   }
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
      a: clamp(Math.round(isNaN(a) ? 5040 : a), LIMITS.nMin, LIMITS.nMax),
      b: clamp(Math.round(isNaN(b) ? 1000000 : b), LIMITS.rangeMin, LIMITS.rangeMax),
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

  function mulberry32(s0) {
    let s = s0 >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      let x = s;
      x = Math.imul(x ^ (x >>> 15), x | 1);
      x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
  }

  function niceStep(range, target) {
    const rough = range / target;
    const pow = Math.pow(10, Math.floor(Math.log10(rough)));
    const f = rough / pow;
    return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * pow;
  }

  function fmtN(v) {
    const a = Math.abs(v);
    if (a >= 1e9) return +(v / 1e9).toFixed(2) + "G";
    if (a >= 1e6) return +(v / 1e6).toFixed(2) + "M";
    if (a >= 1e3) return +(v / 1e3).toFixed(1) + "K";
    return String(Math.round(v));
  }

  function fmtTick(v, step) {
    if (Math.abs(v) < step * 1e-9) return "0";
    return step >= 1 ? String(Math.round(v)) : v.toFixed(Math.min(4, Math.ceil(-Math.log10(step))));
  }

  const SUP = { 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹" };
  const sup = (k) => String(k).split("").map((c) => SUP[c]).join("");
  const fmtInt = (v) => Math.round(v).toLocaleString("en-US");

  // ---------- the arithmetic ----------

  const lnln = (n) => Math.log(Math.log(n));
  const ratio = (sigma, n) => sigma / (E_GAMMA * n * lnln(n));       // r(n), for n >= 3

  // prime factorisation by trial division (n up to 1e12 needs primes up to 1e6)
  function factorize(n) {
    const out = [];
    let m = n;
    for (let p = 2; p * p <= m; p += p === 2 ? 1 : 2) {
      if (m % p === 0) {
        let k = 0;
        while (m % p === 0) { m /= p; k++; }
        out.push([p, k]);
      }
    }
    if (m > 1) out.push([m, 1]);
    return out;
  }

  function divisorsOf(factors) {
    let divs = [1];
    for (const [p, k] of factors) {
      const next = [];
      let pk = 1;
      for (let e = 0; e <= k; e++) { for (const d of divs) next.push(d * pk); pk *= p; }
      divs = next;
    }
    return divs.sort((x, y) => x - y);
  }

  function factorString(factors) {
    return factors.map(([p, k]) => (k > 1 ? p + sup(k) : String(p))).join(" × ");
  }

  // sigma(n) for all n <= N by a linear sieve (multiplicative function)
  function buildData(N) {
    const sigma = new Uint32Array(N + 1);
    const low = new Uint32Array(N + 1);     // 1 + p + ... + p^k for the smallest prime p of n
    const pk = new Uint32Array(N + 1);      // that prime power p^k
    const primes = [];
    sigma[1] = 1;
    for (let i = 2; i <= N; i++) {
      if (sigma[i] === 0) { sigma[i] = i + 1; low[i] = i + 1; pk[i] = i; primes.push(i); }
      for (let j = 0; j < primes.length; j++) {
        const p = primes[j];
        const ip = i * p;
        if (ip > N) break;
        if (i % p === 0) {
          pk[ip] = pk[i] * p;
          low[ip] = low[i] + pk[ip];
          sigma[ip] = (sigma[i] / low[i]) * low[ip];
          break;
        }
        pk[ip] = p;
        low[ip] = p + 1;
        sigma[ip] = sigma[i] * (p + 1);
      }
    }
    const r = new Float32Array(N + 1);
    for (let n = 3; n <= N; n++) r[n] = ratio(sigma[n], n);

    const exceptions = [];
    for (let n = 3; n <= Math.min(N, ROBIN_N); n++) if (r[n] >= 1) exceptions.push(n);
    exceptions.unshift(2);                                  // sigma(2) = 3 also fails (ln ln 2 < 0)
    const records = [];
    let best = -1, violators = 0;
    for (let n = ROBIN_N + 1; n <= N; n++) {
      if (r[n] >= 1) violators++;
      if (r[n] > best) { best = r[n]; records.push({ n, r: r[n] }); }
    }
    // the most dangerous number in each order of magnitude above 5040
    const edges = [ROBIN_N, 1e4, 1e5, 1e6, 1e7];
    const champions = [];
    for (let k = 0; k < edges.length - 1; k++) {
      const lo = edges[k] + 1, hi = Math.min(edges[k + 1] - 1, N);
      if (lo > N) break;
      let bestR = -1, bestN = lo;
      for (let n = lo; n <= hi; n++) if (r[n] > bestR) { bestR = r[n]; bestN = n; }
      champions.push({ n: bestN, r: bestR, lo, hi });
    }
    // dots for the cloud: every integer below CLOUD_ALL_BELOW, then a log-uniform random sample
    const cloud = [];
    for (let n = 3; n <= Math.min(N, CLOUD_ALL_BELOW); n++) cloud.push(n);
    if (N > CLOUD_ALL_BELOW) {
      const rng = mulberry32(12345);
      const a = Math.log(CLOUD_ALL_BELOW), b = Math.log(N);
      for (let k = 0; k < CLOUD_SAMPLES; k++) cloud.push(Math.min(N, Math.floor(Math.exp(a + (b - a) * rng()))));
    }
    return { N, sigma, r, exceptions, records, champions, violators, cloud: Uint32Array.from(cloud) };
  }

  let dataCache = null;
  function getData(N) {
    if (!dataCache || dataCache.N !== N) dataCache = buildData(N);
    return dataCache;
  }

  // ---------- view ----------
  // Map: horizontal axis is log10(n); view.scale is the visible height in canvas units, so the visible
  // width in decades is scale * aspect.  Shelf: horizontal axis is sigma / wall.  Table: nothing to move.

  function shelfSpan(n) {
    const f = factorize(n);
    let sigma = 1;
    for (const [p, k] of f) sigma *= (Math.pow(p, k + 1) - 1) / (p - 1);
    return Math.max(1.14, (sigma / (E_GAMMA * n * lnln(n))) * 1.08 + 0.04);
  }

  function calculateOptimalView(canvas, p) {
    const rect = canvas.getBoundingClientRect();
    const aspect = rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 1;
    if (p.c === 1) {
      const span = shelfSpan(p.a);
      return { centerX: span / 2 - 0.02, centerY: 0, scale: span / aspect };
    }
    const lo = Math.log10(3), hi = Math.log10(p.b);
    const span = hi - lo + 0.25;
    return { centerX: (lo + hi) / 2, centerY: 0, scale: span / aspect };
  }

  function fitCanvasToDisplay(canvas) {
    const rect = canvas.getBoundingClientRect();
    const ratioPx = global.devicePixelRatio || 1;
    const width = Math.max(320, Math.floor(rect.width * ratioPx));
    const height = Math.max(320, Math.floor(rect.height * ratioPx));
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
  let animPending = true;

  const raf = (fn) => (global.requestAnimationFrame ? global.requestAnimationFrame(fn) : null);
  const now = () => (global.performance ? global.performance.now() : Date.now());

  function cleanup() {
    if (rafId !== null && global.cancelAnimationFrame) global.cancelAnimationFrame(rafId);
    rafId = null;
  }

  // ---------- rendering ----------

  function palette(isDark) {
    return isDark ? {
      bg: "#121212", grid: "rgba(255,255,255,0.08)", axis: "rgba(255,255,255,0.3)", text: "rgba(255,255,255,0.62)",
      cloud: "rgba(125,211,252,0.32)", env: "#7dd3fc", wall: "#f87171", record: "#fbbf24", mark: "#f472b6",
      stack: [["#38bdf8", "#7dd3fc"], ["#818cf8", "#a5b4fc"]]
    } : {
      bg: "#ffffff", grid: "rgba(0,0,0,0.07)", axis: "rgba(0,0,0,0.3)", text: "rgba(0,0,0,0.58)",
      cloud: "rgba(30,58,138,0.26)", env: "#1e3a8a", wall: "#dc2626", record: "#d97706", mark: "#be185d",
      stack: [["#1d4ed8", "#3b82f6"], ["#6d28d9", "#8b5cf6"]]
    };
  }

  function renderMap(ctx, canvas, view, reveal, C, fs, lw) {
    const width = canvas.width, height = canvas.height, aspect = width / height;
    const N = params.b, data = getData(N);
    const lo = Math.log10(3), hi = Math.log10(N);
    const spanFull = hi - lo + 0.25;
    view.scale = clamp(view.scale, 0.15 / aspect, (spanFull * 2) / aspect);
    view.centerX = clamp(view.centerX, lo, hi);
    const scaleX = view.scale * aspect;
    const x0 = view.centerX - scaleX / 2, x1 = view.centerX + scaleX / 2;
    const pxPer = width / scaleX, bx = -x0 * pxPer;
    const xReveal = x0 + (x1 - x0) * reveal;

    // vertical range: fixed while the small exceptions are in view, otherwise fitted to what is visible
    const plotTop = height * PLOT_TOP, plotBottom = getPlotBottom(canvas), plotH = plotBottom - plotTop;
    const nLeft = Math.max(3, Math.floor(Math.pow(10, x0))), nRight = Math.min(N, Math.ceil(Math.pow(10, x1)));
    let yMax = Y_MAX_DEFAULT;
    if (nLeft > ROBIN_N) {
      let m = 0;
      for (let n = nLeft; n <= nRight; n++) if (data.r[n] > m) m = data.r[n];
      yMax = Math.max(1.05, m * 1.15);
    }
    const ay = -plotH / yMax, by = plotBottom;

    ctx.lineWidth = 1; ctx.strokeStyle = C.grid; ctx.fillStyle = C.text;
    ctx.textBaseline = "alphabetic"; ctx.textAlign = "center";
    for (let k = Math.ceil(x0); k <= x1; k++) {
      const px = Math.round(k * pxPer + bx) + 0.5;
      ctx.beginPath(); ctx.moveTo(px, plotTop); ctx.lineTo(px, plotBottom); ctx.stroke();
      ctx.fillText(fmtN(Math.pow(10, k)), px, plotBottom + fs + 4);
    }
    ctx.textAlign = "right";
    const stepY = niceStep(yMax, 6);
    for (let y = 0; y <= yMax; y += stepY) {
      const py = Math.round(y * ay + by) + 0.5;
      ctx.strokeStyle = y === 0 ? C.axis : C.grid;
      ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(width, py); ctx.stroke();
      ctx.fillText(fmtTick(y, stepY), width - 6, py - 4);
    }
    ctx.textAlign = "center";
    ctx.fillText(t("rb_axis_n", "n (logarithmic axis)"), width / 2, plotBottom + 2 * fs + 10);

    // the wall r = 1 and the line n = 5040
    const pyWall = 1 * ay + by;
    ctx.setLineDash([9, 6]); ctx.strokeStyle = C.wall; ctx.lineWidth = Math.max(1.6, lw);
    ctx.beginPath(); ctx.moveTo(0, pyWall); ctx.lineTo(width, pyWall); ctx.stroke();
    const px5040 = Math.log10(ROBIN_N) * pxPer + bx;
    ctx.setLineDash([3, 5]); ctx.strokeStyle = C.axis; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(px5040, plotTop); ctx.lineTo(px5040, plotBottom); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = C.text; ctx.textAlign = "left";
    if (px5040 > 0 && px5040 < width - 80) ctx.fillText("n = 5040", px5040 + 5, plotTop + fs);

    // cloud
    ctx.fillStyle = C.cloud;
    const dot = Math.max(1.6, width / 560);
    for (let i = 0; i < data.cloud.length; i++) {
      const n = data.cloud[i];
      const lx = Math.log10(n);
      if (lx < x0 || lx > xReveal) continue;
      const py = data.r[n] * ay + by;
      if (py < plotTop - 4) continue;
      ctx.fillRect(lx * pxPer + bx - dot / 2, py - dot / 2, dot, dot);
    }

    // upper envelope: the largest r(n) in every pixel column
    ctx.beginPath(); ctx.strokeStyle = C.env; ctx.lineWidth = lw;
    let started = false;
    for (let c = 0; c <= width; c++) {
      const xa = x0 + c / pxPer, xb = x0 + (c + 1) / pxPer;
      if (xa > xReveal) break;
      const na = Math.max(200, Math.ceil(Math.pow(10, xa))), nb = Math.min(N, Math.floor(Math.pow(10, xb)));
      if (nb < na) { started = false; continue; }
      let m = 0;
      for (let n = na; n <= nb; n++) if (data.r[n] > m) m = data.r[n];
      const py = m * ay + by;
      if (started) ctx.lineTo(c, py); else { ctx.moveTo(c, py); started = true; }
    }
    ctx.stroke();

    // exceptions (r >= 1, n <= 5040) and record holders above 5040
    const mark = (n, rv, color, rad) => {
      const lx = Math.log10(n);
      if (lx < x0 || lx > xReveal) return;
      const px = lx * pxPer + bx;
      let py = rv * ay + by;
      ctx.fillStyle = color;
      if (py < plotTop) {                                    // above the top edge: an arrow
        ctx.beginPath(); ctx.moveTo(px, plotTop - 2); ctx.lineTo(px - rad, plotTop + rad * 1.6); ctx.lineTo(px + rad, plotTop + rad * 1.6); ctx.closePath(); ctx.fill();
      } else {
        ctx.beginPath(); ctx.arc(px, py, rad, 0, Math.PI * 2); ctx.fill();
      }
    };
    for (const n of data.exceptions) if (n >= 3) mark(n, data.r[n], C.wall, Math.max(3, lw * 1.8));
    for (const rec of data.records) mark(rec.n, rec.r, C.record, Math.max(3.5, lw * 2.1));
    ctx.strokeStyle = C.record; ctx.lineWidth = Math.max(1.8, lw);
    for (const ch of data.champions) {
      const lx = Math.log10(ch.n);
      if (lx < x0 || lx > xReveal) continue;
      ctx.beginPath(); ctx.arc(lx * pxPer + bx, ch.r * ay + by, Math.max(7, lw * 3.6), 0, Math.PI * 2); ctx.stroke();
    }

    // the chosen number
    if (params.a <= N) {
      const lx = Math.log10(params.a), px = lx * pxPer + bx;
      ctx.strokeStyle = C.mark; ctx.lineWidth = 1.5; ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(px, plotTop); ctx.lineTo(px, plotBottom); ctx.stroke(); ctx.setLineDash([]);
      const py = Math.max(plotTop + 4, data.r[params.a] * ay + by);
      ctx.beginPath(); ctx.arc(px, py, Math.max(6, lw * 3.2), 0, Math.PI * 2); ctx.lineWidth = 2.2; ctx.stroke();
      ctx.fillStyle = C.mark; ctx.textAlign = "left";
      ctx.fillText(`n = ${fmtInt(params.a)}`, px + 10, py - 8);
    }

    // legend and readout, top right
    const nReveal = Math.pow(10, xReveal);
    let bestRec = null;
    for (const rec of data.records) if (rec.n <= nReveal) bestRec = rec; else break;
    const violatorsSoFar = 0;                                // none: see data.violators for the whole range
    const lx = Math.round(width * 0.40), ly = Math.round(plotTop + fs * 1.5), gap = Math.round(fs * 1.55);
    ctx.textAlign = "left"; ctx.textBaseline = "middle";
    const entries = [
      { color: C.cloud, label: t("rb_legend_cloud", "r(n) for the integers n"), dot: true },
      { color: C.env, label: t("rb_legend_env", "Largest r(n) in each column") },
      { color: C.wall, label: t("rb_legend_wall", "r = 1: Robin's limit, and the 27 numbers (n ≤ 5040) beyond it"), dash: true },
      { color: C.record, label: t("rb_legend_record", "Record holders above 5040"), dot: true },
      { color: C.record, label: t("rb_legend_champion", "Most dangerous number of each order of magnitude"), ring: true }
    ];
    entries.forEach((e, i) => {
      const y = ly + i * gap;
      if (e.ring) { ctx.strokeStyle = e.color; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.arc(lx + 14, y, 6, 0, Math.PI * 2); ctx.stroke(); }
      else if (e.dot) { ctx.fillStyle = e.color === C.cloud ? C.env : e.color; ctx.beginPath(); ctx.arc(lx + 14, y, 4, 0, Math.PI * 2); ctx.fill(); }
      else { ctx.strokeStyle = e.color; ctx.lineWidth = lw; ctx.setLineDash(e.dash ? [6, 4] : []); ctx.beginPath(); ctx.moveTo(lx, y); ctx.lineTo(lx + 28, y); ctx.stroke(); ctx.setLineDash([]); }
      ctx.fillStyle = C.text; ctx.fillText(e.label, lx + 36, y);
    });
    const lines = [
      `${t("rb_range", "Checked")}: 3 ≤ n ≤ ${fmtInt(Math.min(N, nReveal))}`,
      `${t("rb_violators", "Numbers above 5040 with r ≥ 1")}: ${reveal >= 1 ? data.violators : 0}`,
      bestRec ? `${t("rb_closest", "Closest to the limit")}: n = ${fmtInt(bestRec.n)}, r = ${bestRec.r.toFixed(4)}` : ""
    ];
    lines.forEach((txt, i) => { ctx.fillStyle = C.text; ctx.fillText(txt, lx, ly + (entries.length + i) * gap); });
    ctx.textBaseline = "alphabetic";
  }

  // Keep the chart above the toolbar using its live position; no resize listener is needed.
  function getPlotBottom(canvas) {
    const toolbar = document.getElementById("fractalToolbar");
    if (!toolbar) return canvas.height * PLOT_BOTTOM;
    const canvasRect = canvas.getBoundingClientRect();
    const toolbarRect = toolbar.getBoundingClientRect();
    if (!canvasRect.height || toolbarRect.top >= canvasRect.bottom || toolbarRect.bottom <= canvasRect.top) {
      return canvas.height * PLOT_BOTTOM;
    }
    const ratioPx = global.devicePixelRatio || 1;
    const toolbarTop = (toolbarRect.top - canvasRect.top) * ratioPx;
    const gap = Math.max(22, Math.round(canvas.height * 0.015) + 10 * ratioPx);
    return clamp(toolbarTop - gap, canvas.height * 0.3, canvas.height - gap);
  }

  function renderShelf(ctx, canvas, view, C, fs, lw) {
    const width = canvas.width, height = canvas.height, aspect = width / height;
    const n = params.a;
    const factors = factorize(n);
    const divs = divisorsOf(factors);
    let sigma = 0; for (const d of divs) sigma += d;
    const wall = E_GAMMA * n * lnln(n);
    const rr = sigma / wall;                                   // = r(n)

    view.scale = clamp(view.scale, 0.0008 / aspect, 40 / aspect);
    view.centerX = clamp(view.centerX, -0.5, Math.max(rr, 1) + 2);
    const scaleX = view.scale * aspect;
    const x0 = view.centerX - scaleX / 2, x1 = view.centerX + scaleX / 2;
    const pxPer = width / scaleX, bx = -x0 * pxPer;
    const X = (v) => v * pxPer + bx;
    const plotTop = height * PLOT_TOP, plotBottom = getPlotBottom(canvas), plotH = plotBottom - plotTop;

    // ticks in units of the wall
    ctx.lineWidth = 1; ctx.strokeStyle = C.grid; ctx.fillStyle = C.text;
    ctx.textBaseline = "alphabetic"; ctx.textAlign = "center";
    const step = niceStep(scaleX, 8);
    for (let v = Math.ceil(x0 / step) * step; v <= x1; v += step) {
      const px = Math.round(X(v)) + 0.5;
      ctx.beginPath(); ctx.moveTo(px, plotTop); ctx.lineTo(px, plotBottom); ctx.stroke();
      ctx.fillText(fmtTick(v, step), px, plotBottom + fs + 4);
    }
    ctx.fillText(t("rb_axis_wall", "Length, measured in units of the wall e^γ · n · ln ln n"), width / 2, plotBottom + 2 * fs + 10);

    const barH = plotH * 0.16;
    const yA = plotTop + plotH * 0.50, yB = plotTop + plotH * 0.75;

    // row A: all divisors of n, laid end to end (ascending), so the total length is sigma(n)
    let cum = 0;
    divs.forEach((d, i) => {
      const a = X(cum / wall), b = X((cum + d) / wall);
      cum += d;
      if (b < 0 || a > width) return;
      const isN = i === divs.length - 1;
      const pair = C.stack[i % 2];
      const frac = divs.length > 1 ? Math.log(d) / Math.log(n) : 1;
      ctx.fillStyle = isN ? C.record : pair[frac > 0.5 ? 1 : 0];
      ctx.fillRect(a, yA, Math.max(b - a, 0.6), barH);
    });
    // the part beyond the wall
    const xWall = X(1);
    if (rr > 1) {
      ctx.fillStyle = "rgba(220,38,38,0.35)";
      ctx.fillRect(xWall, yA - 6, X(rr) - xWall, barH + 12);
      ctx.strokeStyle = C.wall; ctx.lineWidth = 2; ctx.strokeRect(xWall, yA - 6, X(rr) - xWall, barH + 12);
    }
    // row B: the wall
    ctx.fillStyle = C.wall;
    ctx.fillRect(X(0), yB, X(1) - X(0), barH);
    // the wall line itself, top to bottom
    ctx.setLineDash([9, 6]); ctx.strokeStyle = C.wall; ctx.lineWidth = Math.max(1.8, lw);
    ctx.beginPath(); ctx.moveTo(xWall, plotTop); ctx.lineTo(xWall, plotBottom); ctx.stroke(); ctx.setLineDash([]);

    ctx.textAlign = "left"; ctx.textBaseline = "alphabetic"; ctx.fillStyle = C.text;
    ctx.fillText(t("rb_row_divisors", "All the divisors of n, added up: σ(n)"), 12, yA - 14);
    ctx.fillText(t("rb_row_wall", "The wall: e^γ · n · ln ln n"), 12, yB - 14);

    // text block
    const lx = 12, ly = Math.round(fs * 1.6), gap = Math.round(fs * 1.55);
    ctx.textBaseline = "middle";
    const verdict = rr < 1
      ? t("rb_ok", "σ(n) is below the wall: Robin's inequality holds")
      : (n <= ROBIN_N ? t("rb_fail_known", "σ(n) is beyond the wall: one of the 27 known exceptions") : t("rb_fail_new", "σ(n) is beyond the wall: a counterexample would disprove the Riemann Hypothesis!"));
    const lines = [
      `n = ${fmtInt(n)} = ${factorString(factors)}`,
      `${t("rb_count", "Number of divisors")}: ${divs.length}    σ(n) = ${fmtInt(sigma)}`,
      `σ(n) / n = ${(sigma / n).toFixed(4)}    e^γ · ln ln n = ${(E_GAMMA * lnln(n)).toFixed(4)}`,
      `σ(n) / ${t("rb_wall_short", "wall")} = r(n) = ${rr.toFixed(5)}`,
      verdict
    ];
    lines.forEach((txt, i) => {
      ctx.fillStyle = i === lines.length - 1 && rr >= 1 ? C.wall : C.text;
      ctx.fillText(txt, lx, ly + i * gap);
    });
    ctx.textBaseline = "alphabetic";
  }

  function renderTable(ctx, canvas, C, fs) {
    const width = canvas.width, height = canvas.height;
    const data = getData(params.b);
    const gap = Math.round(fs * 1.7);
    let y = Math.round(fs * 2);
    ctx.textBaseline = "middle"; ctx.textAlign = "left"; ctx.fillStyle = C.text;

    // 1. the exceptions
    ctx.fillText(t("rb_table_exc", "The 27 numbers that break the inequality (all of them ≤ 5040):"), 12, y);
    y += gap;
    let line = "";
    const maxChars = Math.floor(width / (fs * 0.62)) - 4;
    ctx.fillStyle = C.wall;
    data.exceptions.forEach((n, i) => {
      const piece = fmtInt(n) + (i < data.exceptions.length - 1 ? ", " : "");
      if ((line + piece).length > maxChars) { ctx.fillText(line, 12, y); y += gap; line = ""; }
      line += piece;
    });
    ctx.fillText(line, 12, y); y += gap * 1.5;

    const cols = [12, width * 0.20, width * 0.56, width * 0.70, width * 0.85];
    const head = [t("rb_col_n", "n"), t("rb_col_fac", "Factorisation"), "σ(n) / n", "r(n)", t("rb_col_gap", "Gap to 1")];
    function block(title, rows) {
      ctx.fillStyle = C.text;
      ctx.fillText(title, 12, y); y += gap;
      head.forEach((h, i) => ctx.fillText(h, cols[i], y));
      y += gap * 0.55;
      ctx.strokeStyle = C.axis; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(8, y); ctx.lineTo(width - 8, y); ctx.stroke();
      y += gap * 0.65;
      for (const rec of rows) {
        const cells = [fmtInt(rec.n), factorString(factorize(rec.n)), (data.sigma[rec.n] / rec.n).toFixed(4), rec.r.toFixed(5), (100 * (1 - rec.r)).toFixed(2) + "%"];
        cells.forEach((c, i) => { ctx.fillStyle = i === 3 ? C.record : C.text; ctx.fillText(c, cols[i], y); });
        y += gap;
      }
      y += gap * 0.5;
    }
    // 2. the last few record holders above 5040
    block(t("rb_table_rec", "Record holders above 5040 (the last six)"), data.records.slice(-6));
    // 3. the champion of every order of magnitude
    const champs = data.champions.map((c) => ({ n: c.n, r: c.r }));
    block(t("rb_table_champ", "The most dangerous number in each order of magnitude"), champs);
    ctx.fillStyle = C.text;
    ctx.fillText(`${t("rb_table_note", "Checked every n up to")} ${fmtInt(params.b)}: ${t("rb_table_none", "numbers above 5040 that break the inequality")}: ${data.violators}`, 12, y);
    ctx.textBaseline = "alphabetic";
  }

  function renderFrame(canvas, view, reveal) {
    const ctx = canvas.getContext("2d");
    const isDark = document.documentElement.classList.contains("theme-dark");
    const C = palette(isDark);
    const width = canvas.width, height = canvas.height;
    ctx.setLineDash([]); ctx.globalAlpha = 1;
    ctx.fillStyle = C.bg; ctx.fillRect(0, 0, width, height);
    const fs = Math.round(clamp(width / 68, 11, 17));
    ctx.font = `${fs}px sans-serif`;
    const lw = Math.max(1.6, width / 560);
    ctx.lineJoin = "round";
    if (params.c === 0) renderMap(ctx, canvas, view, reveal, C, fs, lw);
    else if (params.c === 1) renderShelf(ctx, canvas, view, C, fs, lw);
    else renderTable(ctx, canvas, C, fs);
  }

  function draw(canvas, view /*, subsampling */) {
    cleanup();
    fitCanvasToDisplay(canvas);
    if (animPending) {
      animPending = false;
      animStart = params.d === 1 && params.c === 0 && global.requestAnimationFrame ? now() : null;
    }
    const frame = () => {
      let reveal = 1, done = true;
      if (animStart !== null) {
        const p = Math.min(1, (now() - animStart) / ANIM_MS);
        reveal = 1 - Math.pow(1 - p, 2);
        done = p >= 1;
        if (done) animStart = null;
      }
      renderFrame(canvas, view, reveal);
      rafId = done ? null : raf(frame);
    };
    frame();
  }

  // ---------- interface expected by newtab.js ----------

  function getCurrentParams() { return { ...params }; }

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

  function resetCustomParams() { params = { ...randomizedParams }; }

  function reset() {
    resetCustomParams();
    animPending = true;
  }

  global.MathWonderSets = {
    ...(global.MathWonderSets || {}),
    Robin: {
      id: "Robin",
      get defaultView() { return calculateOptimalView(document.getElementById("mandelbrotCanvas"), params); },
      get currentNameKey() { return PRESETS[currentPresetIndex].nameKey; },
      draw, cleanup, randomize, reset, getCurrentParams, setCustomParams, resetCustomParams,
      explanationUrl: "/tools/math-wonder-box/robin-criterion.html",
    }
  };
})(window);

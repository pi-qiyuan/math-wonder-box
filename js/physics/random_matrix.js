(function registerRandomMatrix(global) {
  // ---------------------------------------------------------------
  // Random matrices and their energy levels.
  //
  // We fill a square table with random numbers (obeying a symmetry), compute its
  // eigenvalues (the "energy levels") and look at them in three ways:
  //   spacing     how far apart neighbouring levels are  -> level repulsion
  //   semicircle  how the levels are spread out          -> Wigner's semicircle law
  //   rows        the levels of one matrix next to truly random points
  //
  // Two kinds of random matrices:
  //   GOE  real symmetric       (levels repel linearly:  p(s) ~ s   near 0)
  //   GUE  complex Hermitian    (levels repel quadratically: p(s) ~ s^2 near 0)
  // Entries are scaled so the eigenvalues fill the interval [-2, 2].
  //
  // A Hermitian matrix H = A + iB is solved as the real symmetric 2n x 2n matrix
  // [[A, -B], [B, A]], whose eigenvalues are those of H, each appearing twice.
  //
  // Eigenvalues: Householder reduction to tridiagonal form, then implicit QL.
  //
  // Parameters (these map to the four inputs a / b / c / d on the page)
  //   a  size      the matrix is a x a                      (4 .. 200, GUE: up to 150)
  //   b  matrices  how many random matrices to pool         (1 .. 2000)
  //   c  kind      0 = real symmetric (GOE), 1 = Hermitian (GUE)
  //   d  view      0 = level spacing, 1 = semicircle, 2 = rows of points
  // Every press of "Try" (and "Next") rolls a fresh batch of random matrices.
  // ---------------------------------------------------------------
  const LIMITS = { nMin: 4, nMax: 200, nMaxGUE: 150, countMin: 1, countMax: 2000 };
  const FLOP_BUDGET = 1.2e9;      // cap on total work, so a batch always finishes in a few seconds
  const SLICE_MS = 10;            // matrices are computed in slices so the page stays responsive
  const PLOT_TOP = 0.07;
  const PLOT_BOTTOM = 0.86;       // leave room for the toolbar overlay
  const S_MAX = 4, SPACING_BINS = 40;
  const X_MAX = 2.6, DENSITY_BINS = 52;
  const BULK = 1.0;               // spacings are measured in |x| < BULK, where the density is smooth

  const GOE_SMALL = 1 - Math.exp(-Math.PI * 0.09 / 4);
  const GUE_SMALL = 0.0273;
  const POISSON_SMALL = 1 - Math.exp(-0.3);
  const GOE_VAR = 4 / Math.PI - 1;
  const GUE_VAR = 3 * Math.PI / 8 - 1;

  const PRESETS = [
    { a: 40,  b: 400, c: 0, d: 0, nameKey: "rm_preset_goe"      },
    { a: 40,  b: 300, c: 1, d: 0, nameKey: "rm_preset_gue"      },
    { a: 100, b: 100, c: 0, d: 1, nameKey: "rm_preset_circle"   },
    { a: 200, b: 1,   c: 0, d: 1, nameKey: "rm_preset_one"      },
    { a: 6,   b: 500, c: 0, d: 1, nameKey: "rm_preset_small"    },
    { a: 60,  b: 1,   c: 1, d: 2, nameKey: "rm_preset_rows"     },
    { a: 30,  b: 20,  c: 0, d: 0, nameKey: "rm_preset_few"      }
  ];

  const presetRandomizer = new TaboowRandomizer(PRESETS.length, 3);
  let currentPresetIndex = presetRandomizer.next();
  let params = normalize(PRESETS[currentPresetIndex]);
  let randomizedParams = { ...params };
  let seed = newSeed();

  // ---------- helpers ----------

  function newSeed() { return 1 + Math.floor(Math.random() * 99999999); }
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  function normalize(p) {
    const a = parseFloat(p.a), b = parseFloat(p.b), c = parseFloat(p.c), d = parseFloat(p.d);
    const kind = clamp(Math.round(isNaN(c) ? 0 : c), 0, 1);
    return {
      a: clamp(Math.round(isNaN(a) ? 40 : a), LIMITS.nMin, kind === 1 ? LIMITS.nMaxGUE : LIMITS.nMax),
      b: clamp(Math.round(isNaN(b) ? 200 : b), LIMITS.countMin, LIMITS.countMax),
      c: kind,
      d: clamp(Math.round(isNaN(d) ? 0 : d), 0, 2)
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

  function makeGauss(rng) {
    let spare = null;
    return function () {
      if (spare !== null) { const v = spare; spare = null; return v; }
      let u = 0; while (u === 0) u = rng();
      const r = Math.sqrt(-2 * Math.log(u)), th = 2 * Math.PI * rng();
      spare = r * Math.sin(th);
      return r * Math.cos(th);
    };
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
    return v.toFixed(Math.min(3, Math.ceil(-Math.log10(step))));
  }

  const pct = (x) => (100 * x).toFixed(1) + "%";

  // ---------- eigenvalues of a real symmetric matrix ----------

  // Householder reduction to tridiagonal form (eigenvalues only). a is n*n, row-major, destroyed.
  function tridiagonalize(a, n, d, e) {
    for (let i = n - 1; i > 0; i--) {
      const l = i - 1;
      let h = 0, scale = 0;
      if (l > 0) {
        for (let k = 0; k <= l; k++) scale += Math.abs(a[i * n + k]);
        if (scale === 0) {
          e[i] = a[i * n + l];
        } else {
          for (let k = 0; k <= l; k++) { a[i * n + k] /= scale; h += a[i * n + k] * a[i * n + k]; }
          let f = a[i * n + l];
          let g = f >= 0 ? -Math.sqrt(h) : Math.sqrt(h);
          e[i] = scale * g;
          h -= f * g;
          a[i * n + l] = f - g;
          f = 0;
          for (let j = 0; j <= l; j++) {
            g = 0;
            for (let k = 0; k <= j; k++) g += a[j * n + k] * a[i * n + k];
            for (let k = j + 1; k <= l; k++) g += a[k * n + j] * a[i * n + k];
            e[j] = g / h;
            f += e[j] * a[i * n + j];
          }
          const hh = f / (h + h);
          for (let j = 0; j <= l; j++) {
            f = a[i * n + j];
            g = e[j] - hh * f;
            e[j] = g;
            for (let k = 0; k <= j; k++) a[j * n + k] -= f * e[k] + g * a[i * n + k];
          }
        }
      } else {
        e[i] = a[i * n + l];
      }
    }
    e[0] = 0;
    for (let i = 0; i < n; i++) d[i] = a[i * n + i];
  }

  // Implicit QL on a tridiagonal matrix (diagonal d, sub-diagonal e), eigenvalues only.
  function tqli(d, e, n) {
    for (let i = 1; i < n; i++) e[i - 1] = e[i];
    e[n - 1] = 0;
    for (let l = 0; l < n; l++) {
      let iter = 0, m;
      do {
        for (m = l; m < n - 1; m++) {
          const dd = Math.abs(d[m]) + Math.abs(d[m + 1]);
          if (Math.abs(e[m]) <= 1e-15 * dd) break;
        }
        if (m !== l) {
          if (iter++ === 80) break;
          let g = (d[l + 1] - d[l]) / (2 * e[l]);
          let r = Math.hypot(g, 1);
          g = d[m] - d[l] + e[l] / (g + (g >= 0 ? Math.abs(r) : -Math.abs(r)));
          let s = 1, c = 1, p = 0, i;
          for (i = m - 1; i >= l; i--) {
            const f = s * e[i], b = c * e[i];
            r = Math.hypot(f, g);
            e[i + 1] = r;
            if (r === 0) { d[i + 1] -= p; e[m] = 0; break; }
            s = f / r; c = g / r;
            g = d[i + 1] - p;
            r = (d[i] - g) * s + 2 * c * b;
            p = s * r;
            d[i + 1] = g + p;
            g = c * r - b;
          }
          if (r === 0 && i >= l) continue;
          d[l] -= p; e[l] = g; e[m] = 0;
        }
      } while (m !== l);
    }
  }

  function symmetricEigenvalues(a, n) {
    const d = new Float64Array(n), e = new Float64Array(n);
    tridiagonalize(a, n, d, e);
    tqli(d, e, n);
    d.sort();
    return d;
  }

  // ---------- random matrices ----------

  // eigenvalues (n of them, sorted) of one random matrix; entries scaled so the spectrum fills [-2, 2]
  function randomSpectrum(n, kind, gauss) {
    if (kind === 0) {                                   // GOE: real symmetric
      const a = new Float64Array(n * n);
      const off = 1 / Math.sqrt(n), dia = Math.sqrt(2 / n);
      for (let i = 0; i < n; i++) {
        a[i * n + i] = gauss() * dia;
        for (let j = i + 1; j < n; j++) { const v = gauss() * off; a[i * n + j] = v; a[j * n + i] = v; }
      }
      return symmetricEigenvalues(a, n);
    }
    // GUE: H = A + iB solved as the real symmetric matrix [[A, -B], [B, A]]
    const N = 2 * n;
    const m = new Float64Array(N * N);
    const off = 1 / Math.sqrt(2 * n), dia = 1 / Math.sqrt(n);
    for (let i = 0; i < n; i++) {
      const dv = gauss() * dia;
      m[i * N + i] = dv; m[(n + i) * N + (n + i)] = dv;
      for (let j = i + 1; j < n; j++) {
        const av = gauss() * off, bv = gauss() * off;     // A_ij = A_ji = av,  B_ij = bv, B_ji = -bv
        m[i * N + j] = av; m[j * N + i] = av;
        m[(n + i) * N + (n + j)] = av; m[(n + j) * N + (n + i)] = av;
        m[i * N + (n + j)] = -bv; m[j * N + (n + i)] = bv;      // top-right block is -B
        m[(n + i) * N + j] = bv;  m[(n + j) * N + i] = -bv;     // bottom-left block is  B
      }
    }
    const all = symmetricEigenvalues(m, N);
    const out = new Float64Array(n);
    for (let k = 0; k < n; k++) out[k] = (all[2 * k] + all[2 * k + 1]) / 2;   // every level appears twice
    return out;
  }

  // Wigner semicircle: density on [-2, 2] and its cumulative distribution (used to unfold the levels)
  const semicircle = (x) => (Math.abs(x) >= 2 ? 0 : Math.sqrt(4 - x * x) / (2 * Math.PI));
  const semicircleCdf = (x) => (x <= -2 ? 0 : x >= 2 ? 1 : 0.5 + (x * Math.sqrt(4 - x * x)) / (4 * Math.PI) + Math.asin(x / 2) / Math.PI);

  const goeDensity = (s) => (Math.PI / 2) * s * Math.exp((-Math.PI * s * s) / 4);
  const gueDensity = (s) => (32 / (Math.PI * Math.PI)) * s * s * Math.exp((-4 * s * s) / Math.PI);
  const poissonDensity = (s) => Math.exp(-s);

  // ---------- one batch of matrices, computed in slices ----------

  let run = null;

  function startRun(p) {
    const n = p.a;
    const cost = (4 / 3) * Math.pow(p.c === 1 ? 2 * n : n, 3);
    const target = Math.max(1, Math.min(p.b, Math.floor(FLOP_BUDGET / cost)));
    const rng = mulberry32(seed);
    run = {
      n, kind: p.c, requested: p.b, target, done: 0,
      gauss: makeGauss(rng), rng,
      spacingCounts: new Float64Array(SPACING_BINS), spacingN: 0, spacingSum: 0, spacingSq: 0, spacingSmall: 0,
      densityCounts: new Float64Array(DENSITY_BINS), levels: 0,
      first: null,                       // unfolded levels of the first matrix, for the rows view
      key: `${n}|${p.b}|${p.c}|${seed}`
    };
  }

  function advance(ms) {
    const t0 = (global.performance ? global.performance : Date).now();
    while (run.done < run.target) {
      const lam = randomSpectrum(run.n, run.kind, run.gauss);
      const n = run.n;
      const u = new Float64Array(n);
      for (let i = 0; i < n; i++) u[i] = n * semicircleCdf(lam[i]);
      if (run.first === null) run.first = { lam, u };
      for (let i = 0; i < n; i++) {
        const x = lam[i];
        if (x > -X_MAX && x < X_MAX) run.densityCounts[Math.floor(((x + X_MAX) / (2 * X_MAX)) * DENSITY_BINS)]++;
        run.levels++;
        if (i + 1 < n && Math.abs(x) < BULK && Math.abs(lam[i + 1]) < BULK) {
          const s = u[i + 1] - u[i];
          run.spacingN++; run.spacingSum += s; run.spacingSq += s * s;
          if (s < 0.3) run.spacingSmall++;
          if (s < S_MAX) run.spacingCounts[Math.floor((s / S_MAX) * SPACING_BINS)]++;
        }
      }
      run.done++;
      if ((global.performance ? global.performance : Date).now() - t0 > ms) break;
    }
  }

  // ---------- view ----------

  function calculateOptimalView(canvas, p) {
    const rect = canvas.getBoundingClientRect();
    const aspect = rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 1;
    if (p.d === 1) return { centerX: 0, centerY: 0, scale: (2 * X_MAX) / aspect };
    if (p.d === 2) {
      const span = Math.max(12, Math.min(70, p.a * 0.5)) + 2;
      return { centerX: span / 2 - 1, centerY: 0, scale: span / aspect };
    }
    return { centerX: S_MAX / 2, centerY: 0, scale: (S_MAX + 0.3) / aspect };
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

  // ---------- rendering ----------

  let rafId = null;
  function cleanup() {
    if (rafId !== null && global.cancelAnimationFrame) global.cancelAnimationFrame(rafId);
    rafId = null;
  }

  function renderFrame(canvas, view) {
    const ctx = canvas.getContext("2d");
    const isDark = document.documentElement.classList.contains("theme-dark");
    const width = canvas.width, height = canvas.height;
    const C = isDark ? {
      bg: "#121212", grid: "rgba(255,255,255,0.08)", axis: "rgba(255,255,255,0.3)",
      text: "rgba(255,255,255,0.62)", bars: "#7dd3fc", barsFill: "rgba(125,211,252,0.35)",
      poisson: "#fbbf24", theory: "#f472b6", other: "rgba(255,255,255,0.5)"
    } : {
      bg: "#ffffff", grid: "rgba(0,0,0,0.07)", axis: "rgba(0,0,0,0.3)",
      text: "rgba(0,0,0,0.58)", bars: "#1e3a8a", barsFill: "rgba(30,58,138,0.30)",
      poisson: "#d97706", theory: "#be185d", other: "rgba(0,0,0,0.45)"
    };
    ctx.setLineDash([]); ctx.globalAlpha = 1;
    ctx.fillStyle = C.bg; ctx.fillRect(0, 0, width, height);

    const aspect = width / height;
    const fs = Math.round(clamp(width / 68, 11, 17));
    ctx.font = `${fs}px sans-serif`;
    const lw = Math.max(1.6, width / 560);
    ctx.lineJoin = "round";
    const plotTop = height * PLOT_TOP, plotBottom = height * PLOT_BOTTOM, plotH = plotBottom - plotTop;
    const gap = Math.round(fs * 1.55);
    const kindName = params.c === 1 ? "GUE" : "GOE";
    const matrixLabel = `${t("rm_matrices", "Matrices")}: ${run.done} / ${run.target}   (${run.n} × ${run.n}, ${params.c === 1 ? t("rm_hermitian", "Hermitian") : t("rm_symmetric", "real symmetric")})`;
    const capNote = run.target < run.requested ? `   ${t("rm_capped", "(capped to keep the page quick)")}` : "";

    // ---------- histogram views (spacing and semicircle) ----------
    function histogram(opts) {
      const { xMin, xMax, bins, counts, total, binW, curves, xLabel, lo0 } = opts;
      const span = xMax - xMin + 0.3;
      view.scale = clamp(view.scale, 0.5 / aspect, (span * 2) / aspect);
      view.centerX = clamp(view.centerX, xMin, xMax);
      const scaleX = view.scale * aspect;
      const x0 = view.centerX - scaleX / 2, x1 = view.centerX + scaleX / 2;
      const pxPer = width / scaleX, bx = -x0 * pxPer;

      let ymax = opts.yFloor;
      for (let i = 0; i < bins; i++) ymax = Math.max(ymax, total > 0 ? counts[i] / (total * binW) : 0);
      for (const c of curves) for (let k = 0; k <= 120; k++) ymax = Math.max(ymax, c.f(xMin + ((xMax - xMin) * k) / 120));
      ymax *= 1.12;
      const ay = -plotH / ymax, by = plotBottom;

      ctx.lineWidth = 1; ctx.strokeStyle = C.grid; ctx.fillStyle = C.text;
      ctx.textBaseline = "alphabetic"; ctx.textAlign = "center";
      const stepX = niceStep(scaleX, 8);
      for (let x = Math.ceil(x0 / stepX) * stepX; x <= x1; x += stepX) {
        const px = Math.round(x * pxPer + bx) + 0.5;
        ctx.beginPath(); ctx.moveTo(px, plotTop); ctx.lineTo(px, plotBottom); ctx.stroke();
        ctx.fillText(fmtTick(x, stepX), px, plotBottom + fs + 4);
      }
      ctx.textAlign = "right";
      const stepY = niceStep(ymax, 5);
      for (let y = 0; y <= ymax; y += stepY) {
        const py = Math.round(y * ay + by) + 0.5;
        ctx.strokeStyle = y === 0 ? C.axis : C.grid;
        ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(width, py); ctx.stroke();
        ctx.fillText(fmtTick(y, stepY), width - 6, py - 4);
      }
      ctx.textAlign = "center";
      ctx.fillText(xLabel, width / 2, plotBottom + 2 * fs + 10);

      ctx.fillStyle = C.barsFill; ctx.strokeStyle = C.bars; ctx.lineWidth = Math.max(1, lw * 0.7);
      for (let i = 0; i < bins; i++) {
        const h = total > 0 ? (counts[i] / (total * binW)) * -ay : 0;
        const xa = (xMin + i * binW) * pxPer + bx, xb = (xMin + (i + 1) * binW) * pxPer + bx;
        if (xb < 0 || xa > width || h <= 0) continue;
        ctx.fillRect(xa, by - h, xb - xa, h);
        ctx.strokeRect(xa + 0.5, by - h, xb - xa - 1, h);
      }
      for (const c of curves) {
        ctx.beginPath(); ctx.strokeStyle = c.color; ctx.lineWidth = lw; ctx.setLineDash(c.dash || []);
        let started = false;
        for (let px = 0; px <= width; px += 2) {
          const x = (px - bx) / pxPer;
          if (x < c.from || x > c.to) continue;
          const py = c.f(x) * ay + by;
          if (started) ctx.lineTo(px, py); else { ctx.moveTo(px, py); started = true; }
        }
        ctx.stroke(); ctx.setLineDash([]);
      }
      return { ay, by };
    }

    function legend(entries, lines, lx, ly) {
      ctx.textAlign = "left"; ctx.textBaseline = "middle";
      entries.forEach((e, i) => {
        const y = ly + i * gap;
        if (e.box) { ctx.fillStyle = C.barsFill; ctx.fillRect(lx, y - 6, 28, 12); ctx.strokeStyle = C.bars; ctx.lineWidth = 1.2; ctx.strokeRect(lx, y - 6, 28, 12); }
        else { ctx.strokeStyle = e.color; ctx.lineWidth = lw; ctx.setLineDash(e.dash || []); ctx.beginPath(); ctx.moveTo(lx, y); ctx.lineTo(lx + 28, y); ctx.stroke(); ctx.setLineDash([]); }
        ctx.fillStyle = C.text; ctx.fillText(e.label, lx + 36, y);
      });
      lines.forEach((txt, i) => { ctx.fillStyle = C.text; ctx.fillText(txt, lx, ly + (entries.length + i) * gap); });
      ctx.textBaseline = "alphabetic";
    }

    if (params.d === 0) {
      // ----- level spacing -----
      const mine = params.c === 1 ? gueDensity : goeDensity;
      const other = params.c === 1 ? goeDensity : gueDensity;
      const theorySmall = params.c === 1 ? GUE_SMALL : GOE_SMALL;
      const theoryVar = params.c === 1 ? GUE_VAR : GOE_VAR;
      histogram({
        xMin: 0, xMax: S_MAX, bins: SPACING_BINS, counts: run.spacingCounts, total: run.spacingN, binW: S_MAX / SPACING_BINS,
        yFloor: 1.0, xLabel: t("rm_axis_s", "Gap between neighbouring levels, s (average = 1)"),
        curves: [
          { f: other, color: C.other, dash: [6, 5], from: 0, to: S_MAX + 1 },
          { f: poissonDensity, color: C.poisson, from: 0, to: S_MAX + 1 },
          { f: mine, color: C.theory, from: 0, to: S_MAX + 1 }
        ]
      });
      const mean = run.spacingN ? run.spacingSum / run.spacingN : 0;
      const variance = run.spacingN ? run.spacingSq / run.spacingN - mean * mean : 0;
      const nm = t("rm_name_matrix", "matrix"), ng = t("rm_name_theory", "theory"), nr = t("rm_name_random", "random");
      legend([
        { box: true, label: t("rm_legend_levels", "Level gaps of the random matrices") },
        { color: C.theory, label: params.c === 1 ? t("rm_legend_gue", "Theory for Hermitian matrices (GUE)") : t("rm_legend_goe", "Theory for real symmetric matrices (GOE)") },
        { color: C.other, dash: [6, 5], label: params.c === 1 ? t("rm_legend_goe_other", "For comparison: GOE") : t("rm_legend_gue_other", "For comparison: GUE") },
        { color: C.poisson, label: t("rm_legend_poisson", "Random points: e^(−s)") }
      ], [
        matrixLabel + capNote,
        `${t("rm_small", "Gaps below 0.3")}: ${nm} ${run.spacingN ? pct(run.spacingSmall / run.spacingN) : "—"}   ${ng} ${pct(theorySmall)}   ${nr} ${pct(POISSON_SMALL)}`,
        `${t("rm_var", "Variance of the gaps")}: ${nm} ${run.spacingN ? variance.toFixed(3) : "—"}   ${ng} ${theoryVar.toFixed(3)}   ${nr} 1.000`
      ], Math.round(width * 0.40), Math.round(plotTop + fs * 1.4));
    } else if (params.d === 1) {
      // ----- semicircle -----
      histogram({
        xMin: -X_MAX, xMax: X_MAX, bins: DENSITY_BINS, counts: run.densityCounts, total: run.levels, binW: (2 * X_MAX) / DENSITY_BINS,
        yFloor: 0.34, xLabel: t("rm_axis_x", "Eigenvalue x (energy level)"),
        curves: [{ f: semicircle, color: C.theory, from: -2, to: 2 }]
      });
      legend([
        { box: true, label: t("rm_legend_density", "Eigenvalues of the random matrices") },
        { color: C.theory, label: t("rm_legend_semicircle", "Semicircle law") }
      ], [
        matrixLabel + capNote,
        `${t("rm_levels", "Levels counted")}: ${run.levels.toLocaleString("en-US")}`
      ], 12, Math.round(plotTop + fs * 1.4));
    } else {
      // ----- rows of points -----
      const first = run.first;
      const n = run.n;
      // the bulk of the first matrix, with levels re-numbered from 0
      const iLo = Math.max(0, Math.floor(first.lam.findIndex((x) => x > -BULK)));
      let iHi = first.lam.length - 1; while (iHi > 0 && first.lam[iHi] >= BULK) iHi--;
      const base = first.u[iLo];
      const levels = [];
      for (let i = iLo; i <= iHi; i++) levels.push(first.u[i] - base);
      const length = Math.max(2, levels[levels.length - 1] || 2);
      const rng = mulberry32(seed + 7);
      const rand = []; let xr = 0;
      while (xr <= length + 1) { rand.push(xr); xr += -Math.log(1 - rng()); }
      const lattice = []; for (let k = 0; k <= length; k++) lattice.push(k);

      view.scale = clamp(view.scale, 6 / aspect, (length + 6) / aspect);
      view.centerX = clamp(view.centerX, 0, length);
      const scaleX = view.scale * aspect;
      const x0 = view.centerX - scaleX / 2, x1 = view.centerX + scaleX / 2;
      const pxPer = width / scaleX, bx = -x0 * pxPer;
      const rows = [
        { name: t("rm_row_lattice", "Perfectly even"), color: C.other, pos: lattice },
        { name: `${t("rm_row_levels", "Levels of one random matrix")} (${params.c === 1 ? "GUE" : "GOE"})`, color: C.bars, pos: levels },
        { name: t("rm_row_random", "Random points"), color: C.poisson, pos: rand }
      ];
      const rowH = plotH / rows.length;
      ctx.strokeStyle = C.grid; ctx.fillStyle = C.text; ctx.lineWidth = 1;
      ctx.textBaseline = "alphabetic"; ctx.textAlign = "center";
      const stepX = niceStep(scaleX, 8);
      for (let x = Math.ceil(Math.max(x0, 0) / stepX) * stepX; x <= x1; x += stepX) {
        const px = Math.round(x * pxPer + bx) + 0.5;
        ctx.beginPath(); ctx.moveTo(px, plotTop); ctx.lineTo(px, plotBottom); ctx.stroke();
        ctx.fillText(fmtTick(x, stepX), px, plotBottom + fs + 4);
      }
      ctx.fillText(t("rm_axis_pos", "Position along the levels (average gap = 1)"), width / 2, plotBottom + 2 * fs + 10);
      rows.forEach((row, r) => {
        const yMid = plotTop + rowH * (r + 0.5);
        ctx.strokeStyle = C.axis; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(0, yMid); ctx.lineTo(width, yMid); ctx.stroke();
        ctx.strokeStyle = row.color; ctx.lineWidth = Math.max(2, lw * 1.2);
        let prev = null, minGap = Infinity;
        ctx.beginPath();
        for (const p of row.pos) {
          if (p < x0 - 1) { prev = p; continue; }
          if (p > x1 + 1) break;
          if (prev !== null && p - prev < minGap && p <= x1 && prev >= x0) minGap = p - prev;
          prev = p;
          const px = p * pxPer + bx;
          ctx.moveTo(px, yMid - rowH * 0.28); ctx.lineTo(px, yMid + rowH * 0.28);
        }
        ctx.stroke();
        ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.fillStyle = C.text;
        ctx.fillText(row.name, 12, plotTop + rowH * r + fs * 1.1);
        ctx.fillText(`${t("rm_min_gap", "Closest pair in view")}: ${isFinite(minGap) ? minGap.toFixed(2) : "—"}`, 12, plotTop + rowH * r + fs * 1.1 + gap);
      });
      ctx.textBaseline = "alphabetic";
    }
  }

  function draw(canvas, view /*, subsampling */) {
    cleanup();
    fitCanvasToDisplay(canvas);
    const key = `${params.a}|${params.b}|${params.c}|${seed}`;
    if (!run || run.key !== key) startRun(params);
    const frame = () => {
      advance(SLICE_MS);
      renderFrame(canvas, view);
      const finished = run.done >= run.target;
      rafId = finished ? null : (global.requestAnimationFrame ? global.requestAnimationFrame(frame) : (frame(), null));
    };
    frame();
  }

  // ---------- interface expected by newtab.js ----------

  function getCurrentParams() { return { ...params }; }

  function setCustomParams(a, b, c, d, canvas) {
    params = normalize({ a, b, c, d });
    seed = newSeed();                       // pressing "Try" rolls a fresh batch of matrices
    return canvas ? calculateOptimalView(canvas, params) : undefined;
  }

  function randomize(canvas) {
    currentPresetIndex = presetRandomizer.next();
    params = normalize(PRESETS[currentPresetIndex]);
    randomizedParams = { ...params };
    seed = newSeed();
    return calculateOptimalView(canvas, params);
  }

  function resetCustomParams() { params = { ...randomizedParams }; }

  function reset() {
    resetCustomParams();
    seed = newSeed();
  }

  global.MathWonderSets = {
    ...(global.MathWonderSets || {}),
    RandomMatrix: {
      id: "RandomMatrix",
      get defaultView() { return calculateOptimalView(document.getElementById("mandelbrotCanvas"), params); },
      get currentNameKey() { return PRESETS[currentPresetIndex].nameKey; },
      draw, cleanup, randomize, reset, getCurrentParams, setCustomParams, resetCustomParams,
      explanationUrl: "/tools/physics-wonder-box/random-matrix.html"
    }
  };
})(window);

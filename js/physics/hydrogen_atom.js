(function registerHydrogenAtom(global) {
  // ---------------------------------------------------------------
  // The electron cloud of the hydrogen atom.
  //
  // psi(n, l, m) = R_nl(r) * Y_lm(theta, phi)    (units: Bohr radius a0 = 1, so 1 a0 = 0.0529 nm)
  //   R_nl : radial part, built from an associated Laguerre polynomial, with n - l - 1 nodes
  //   Y_lm : angular part; |Y_lm|^2 does not depend on phi, so the cloud is rotationally symmetric about the z axis
  // Energy:  E_n = -13.6 eV / n^2
  //
  // Parameters (these map to the four inputs a / b / c / d on the page)
  //   a  n   principal quantum number     (1 .. 6)
  //   b  l   orbital quantum number       (0 .. n - 1; 0 = s, 1 = p, 2 = d, 3 = f ...)
  //   c  m   magnetic quantum number      (0 .. l; only |m| matters for the cloud)
  //   d  view  0 = cross-section through the nucleus (probability density)
  //            1 = radial probability: how far from the nucleus the electron is found
  //            2 = electron cloud: every dot is one "measurement" of the electron's position
  // ---------------------------------------------------------------
  const N_MAX = 6;
  const LETTERS = ["s", "p", "d", "f", "g", "h"];
  const A0_NM = 0.0529177;
  const RYDBERG_EV = 13.605693;
  const CLOUD_POINTS = 9000;
  const CLOUD_MS = 6000;

  const PRESETS = [
    { a: 1, b: 0, c: 0, d: 0, nameKey: "h_preset_ground"  },
    { a: 2, b: 1, c: 0, d: 0, nameKey: "h_preset_dumbbell" },
    { a: 2, b: 1, c: 1, d: 0, nameKey: "h_preset_donut"   },
    { a: 3, b: 2, c: 0, d: 0, nameKey: "h_preset_d"       },
    { a: 3, b: 0, c: 0, d: 1, nameKey: "h_preset_shells"  },
    { a: 1, b: 0, c: 0, d: 2, nameKey: "h_preset_cloud"   },
    { a: 4, b: 3, c: 1, d: 2, nameKey: "h_preset_f"       },
    { a: 5, b: 2, c: 0, d: 0, nameKey: "h_preset_big"     }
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
    const a = clamp(Math.round(isNaN(parseFloat(p.a)) ? 1 : parseFloat(p.a)), 1, N_MAX);
    const b = clamp(Math.round(isNaN(parseFloat(p.b)) ? 0 : parseFloat(p.b)), 0, a - 1);
    const c = clamp(Math.abs(Math.round(isNaN(parseFloat(p.c)) ? 0 : parseFloat(p.c))), 0, b);
    const d = clamp(Math.round(isNaN(parseFloat(p.d)) ? 0 : parseFloat(p.d)), 0, 2);
    return { a, b, c, d };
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
  const fmtTick = (v, step) => (Math.abs(v) < step * 1e-6 ? "0" : step >= 1 ? String(Math.round(v)) : v.toFixed(Math.min(3, Math.ceil(-Math.log10(step)))));

  const STOPS = [[0, 0, 4], [40, 11, 84], [138, 34, 106], [237, 105, 37], [252, 255, 164]];
  const PALETTE = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const f = (i / 255) * (STOPS.length - 1), k = Math.min(STOPS.length - 2, Math.floor(f)), u = f - k;
    for (let c = 0; c < 3; c++) PALETTE[i * 3 + c] = STOPS[k][c] * (1 - u) + STOPS[k + 1][c] * u;
  }

  // ---------- the wave function ----------

  const factorial = (k) => { let f = 1; for (let i = 2; i <= k; i++) f *= i; return f; };

  // radial function R_nl(r), a0 = 1
  function radial(n, l, r) {
    const rho = (2 * r) / n, p = n - l - 1, alpha = 2 * l + 1;
    let L0 = 1, L1 = 1 + alpha - rho, Lk = p === 0 ? L0 : L1;
    for (let k = 1; k < p; k++) { const Ln = ((2 * k + 1 + alpha - rho) * L1 - (k + alpha) * L0) / (k + 1); L0 = L1; L1 = Ln; Lk = Ln; }
    const norm = Math.sqrt((Math.pow(2 / n, 3) * factorial(n - l - 1)) / (2 * n * factorial(n + l)));
    return norm * Math.exp(-rho / 2) * Math.pow(rho, l) * Lk;
  }

  // |Theta_lm(theta)|^2 with  integral |Theta|^2 sin(theta) d theta = 1, so |Y|^2 = |Theta|^2 / (2 pi)
  function thetaSquared(l, m, cosT) {
    const x = clamp(cosT, -1, 1), s = Math.sqrt(Math.max(0, 1 - x * x));
    let pmm = 1;
    for (let i = 1; i <= m; i++) pmm *= (2 * i - 1) * s;           // P_m^m
    let pl = pmm;
    if (l > m) {
      let pm1 = pmm, pcur = x * (2 * m + 1) * pmm;
      for (let ll = m + 2; ll <= l; ll++) { const pn = ((2 * ll - 1) * x * pcur - (ll + m - 1) * pm1) / (ll - m); pm1 = pcur; pcur = pn; }
      pl = pcur;
    }
    return ((2 * l + 1) / 2) * (factorial(l - m) / factorial(l + m)) * pl * pl;
  }

  const density = (n, l, m, r, cosT) => { const R = radial(n, l, r); return (R * R * thetaSquared(l, m, cosT)) / (2 * Math.PI); };

  // ---------- tables for one state (radial distribution, angular distribution, extent) ----------

  let tableCache = null;
  function getTables(p) {
    const key = `${p.a}|${p.b}|${p.c}`;
    if (tableCache && tableCache.key === key) return tableCache;
    const { a: n, b: l, c: m } = p;
    const rmax = 6 * n * n + 30, NR = 6000, dr = rmax / NR;
    const P = new Float64Array(NR + 1), cdf = new Float64Array(NR + 1);
    let total = 0, mean = 0, peak = 0, peakR = 0;
    for (let i = 0; i <= NR; i++) {
      const r = i * dr, R = radial(n, l, r);
      P[i] = r * r * R * R;
      if (P[i] > peak) { peak = P[i]; peakR = r; }
      total += P[i] * dr; mean += r * P[i] * dr;
      cdf[i] = total;
    }
    for (let i = 0; i <= NR; i++) cdf[i] /= total;
    let rview = rmax;
    for (let i = 0; i <= NR; i++) if (cdf[i] >= 0.9995) { rview = i * dr; break; }
    rview = Math.max(4, Math.ceil(rview / 2) * 2);
    const NT = 720, cdfT = new Float64Array(NT + 1);
    let tt = 0;
    for (let i = 0; i <= NT; i++) { const th = (Math.PI * (i + 0.5)) / (NT + 1); tt += thetaSquared(l, m, Math.cos(th)) * Math.sin(th); cdfT[i] = tt; }
    for (let i = 0; i <= NT; i++) cdfT[i] /= tt;
    // the largest value of the 2-D density on the slice, for colour scaling
    let dmax = 0;
    for (let i = 0; i < 80; i++) for (let j = 0; j < 80; j++) {
      const x = ((i + 0.5) / 80) * rview, z = (((j + 0.5) / 80) * 2 - 1) * rview, r = Math.hypot(x, z);
      if (r > 0) dmax = Math.max(dmax, density(n, l, m, r, z / r));
    }
    tableCache = { key, rmax, NR, dr, P, cdf, cdfT, NT, mean, peak, peakR, rview, dmax };
    return tableCache;
  }

  function lowerBound(arr, v) { let lo = 0, hi = arr.length - 1; while (lo < hi) { const mid = (lo + hi) >> 1; if (arr[mid] < v) lo = mid + 1; else hi = mid; } return lo; }

  // electron positions drawn from |psi|^2, projected onto the x-z plane
  let pointCache = null;
  function getPoints(p) {
    const key = `${p.a}|${p.b}|${p.c}|${seed}`;
    if (pointCache && pointCache.key === key) return pointCache;
    const tb = getTables(p), rng = mulberry32(seed);
    const xs = new Float32Array(CLOUD_POINTS), zs = new Float32Array(CLOUD_POINTS);
    for (let k = 0; k < CLOUD_POINTS; k++) {
      const r = lowerBound(tb.cdf, rng()) * tb.dr;
      const th = (Math.PI * (lowerBound(tb.cdfT, rng()) + 0.5)) / (tb.NT + 1), ph = 2 * Math.PI * rng();
      xs[k] = r * Math.sin(th) * Math.cos(ph); zs[k] = r * Math.cos(th);
    }
    pointCache = { key, xs, zs };
    return pointCache;
  }

  // ---------- view ----------

  function calculateOptimalView(canvas, p) {
    const rect = canvas.getBoundingClientRect();
    const aspect = rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 1;
    const R = getTables(p).rview;
    if (p.d === 1) return { centerX: R / 2, centerY: 0, scale: (R * 1.12) / aspect };
    return { centerX: 0, centerY: 0, scale: Math.max(2.45 * R, (2.45 * R) / aspect) };
  }

  function fitCanvasToDisplay(canvas) {
    const rect = canvas.getBoundingClientRect();
    const ratio = global.devicePixelRatio || 1;
    const width = Math.max(320, Math.floor(rect.width * ratio));
    const height = Math.max(320, Math.floor(rect.height * ratio));
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; return true; }
    return false;
  }

  // ---------- rendering ----------

  let rafId = null, offscreen = null, clockStart = null, lastView = null, lastKey = "";
  const now = () => (global.performance ? global.performance.now() : Date.now());
  function cleanup() { if (rafId !== null && global.cancelAnimationFrame) global.cancelAnimationFrame(rafId); rafId = null; }

  function outlineText(ctx, text, x, y, fill, stroke) {
    ctx.lineWidth = 3; ctx.strokeStyle = stroke; ctx.strokeText(text, x, y);
    ctx.fillStyle = fill; ctx.fillText(text, x, y);
  }

  function textPanel(ctx, lines, x, y, fs, gap, isDark, textColor) {
    ctx.textAlign = "left"; ctx.textBaseline = "middle";
    let w = 0; lines.forEach((l) => { w = Math.max(w, ctx.measureText(l).width); });
    ctx.fillStyle = isDark ? "rgba(18,18,18,0.82)" : "rgba(255,255,255,0.86)";
    ctx.fillRect(x - 8, y - gap * 0.6, w + 16, lines.length * gap + gap * 0.2);
    ctx.fillStyle = textColor;
    lines.forEach((l, i) => ctx.fillText(l, x, y + i * gap));
  }

  function renderFrame(canvas, view, tSec) {
    const ctx = canvas.getContext("2d");
    const isDark = document.documentElement.classList.contains("theme-dark");
    const width = canvas.width, height = canvas.height, aspect = width / height;
    const bg = isDark ? "#121212" : "#ffffff", text = isDark ? "rgba(255,255,255,0.7)" : "rgba(0,0,0,0.62)";
    const halo = isDark ? "rgba(0,0,0,0.65)" : "rgba(255,255,255,0.85)", grid = isDark ? "rgba(255,255,255,0.1)" : "rgba(0,0,0,0.08)";
    ctx.setLineDash([]); ctx.globalAlpha = 1;
    ctx.fillStyle = bg; ctx.fillRect(0, 0, width, height);
    const fs = Math.round(clamp(width / 68, 11, 17));
    ctx.font = `${fs}px sans-serif`;
    ctx.lineJoin = "round"; ctx.lineCap = "round";
    const gap = Math.round(fs * 1.55), lw = Math.max(1.6, width / 560);
    const { a: n, b: l, c: m } = params;
    const tb = getTables(params), R = tb.rview;
    const name = `${n}${LETTERS[l]}`;
    const E = -RYDBERG_EV / (n * n);
    const radialNodes = n - l - 1;
    const meanR = (3 * n * n - l * (l + 1)) / 2;

    const lines = [
      `${t("h_orbital", "Orbital")} ${name}   (n, l, m) = (${n}, ${l}, ${m})`,
      `${t("h_energy", "Energy")} E = −13.6 / ${n}² = ${E.toFixed(2)} eV`,
      `${t("h_nodes", "Nodes")}: ${radialNodes} ${t("h_radial", "radial (spherical shells)")}, ${l} ${t("h_angular", "angular (planes or cones)")}`
    ];

    if (params.d === 1) {
      // ================= radial probability =================
      view.scale = clamp(view.scale, (R * 0.2) / aspect, (R * 2.5) / aspect);
      view.centerX = clamp(view.centerX, 0, R);
      const scaleX = view.scale * aspect, x0 = view.centerX - scaleX / 2, x1 = view.centerX + scaleX / 2;
      const pxPer = width / scaleX, bx = -x0 * pxPer;
      const plotTop = height * 0.07, plotBottom = height * 0.86, plotH = plotBottom - plotTop;
      const ay = -plotH / (tb.peak * 1.15), by = plotBottom;
      ctx.lineWidth = 1; ctx.strokeStyle = grid; ctx.fillStyle = text; ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
      const stepX = niceStep(scaleX, 8);
      for (let x = Math.ceil(Math.max(x0, 0) / stepX) * stepX; x <= x1; x += stepX) {
        const px = Math.round(x * pxPer + bx) + 0.5;
        ctx.beginPath(); ctx.moveTo(px, plotTop); ctx.lineTo(px, plotBottom); ctx.stroke();
        ctx.fillText(fmtTick(x, stepX), px, plotBottom + fs + 4);
      }
      ctx.fillText(t("h_axis_r", "Distance from the nucleus r  (unit: Bohr radius a₀ = 0.053 nm)"), width / 2, plotBottom + 2 * fs + 10);
      ctx.strokeStyle = isDark ? "rgba(255,255,255,0.3)" : "rgba(0,0,0,0.3)";
      ctx.beginPath(); ctx.moveTo(0, plotBottom + 0.5); ctx.lineTo(width, plotBottom + 0.5); ctx.stroke();
      // the curve
      const accent = isDark ? "#fbbf24" : "#d97706", fill = isDark ? "rgba(237,105,37,0.38)" : "rgba(217,119,6,0.30)";
      ctx.beginPath(); ctx.moveTo(Math.max(0, bx), by);
      for (let px = Math.max(0, Math.floor(bx)); px <= width; px += 2) {
        const r = (px - bx) / pxPer; if (r > tb.rmax) break;
        ctx.lineTo(px, by + tb.P[Math.round(r / tb.dr)] * ay);
      }
      ctx.lineTo(Math.min(width, tb.rmax * pxPer + bx), by); ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
      ctx.strokeStyle = accent; ctx.lineWidth = lw; ctx.stroke();
      // marks: the Bohr radius, the mean distance and the most probable distance
      const marks = [[1, t("h_bohr", "a₀ = 1 (Bohr radius)"), text, [4, 5]], [meanR, `${t("h_mean", "average")} ⟨r⟩ = ${meanR.toFixed(1)} a₀`, isDark ? "#7dd3fc" : "#1e3a8a", [8, 5]]];
      ctx.textAlign = "left"; ctx.textBaseline = "middle";
      marks.forEach(([r, label, color, dash], i) => {
        const px = r * pxPer + bx; if (px < 0 || px > width) return;
        ctx.setLineDash(dash); ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(px, plotTop); ctx.lineTo(px, plotBottom); ctx.stroke(); ctx.setLineDash([]);
        outlineText(ctx, label, px + 6, plotTop + fs * (1.4 + i * 1.6) + 160, color, halo);
      });
      lines.push(`${t("h_peak", "Most likely distance")} ≈ ${tb.peakR.toFixed(1)} a₀  =  ${(tb.peakR * A0_NM).toFixed(2)} nm`);
      textPanel(ctx, lines, 12, Math.round(fs * 1.5), fs, gap, isDark, text);
      ctx.textBaseline = "alphabetic";
      return;
    }

    // ================= cross-section / electron cloud =================
    view.scale = clamp(view.scale, R * 0.3, R * 8);
    view.centerX = clamp(view.centerX, -R * 3, R * 3);
    view.centerY = clamp(view.centerY, -R * 3, R * 3);
    const scaleX = view.scale * aspect;
    const X = (x) => ((x - view.centerX) / scaleX) * width + width / 2;
    const Y = (z) => ((-z - view.centerY) / view.scale) * height + height / 2;

    if (params.d === 0) {
      const pw = Math.round(clamp(Math.min(width, height) * 0.8, 240, 480)), ph = pw;
      if (!offscreen) offscreen = document.createElement("canvas");
      offscreen.width = pw; offscreen.height = ph;
      const octx = offscreen.getContext("2d"), img = octx.createImageData(pw, ph), px = img.data;
      for (let j = 0; j < ph; j++) {
        const z = R - ((j + 0.5) * 2 * R) / ph;
        for (let i = 0; i < pw; i++) {
          const x = -R + ((i + 0.5) * 2 * R) / pw, r = Math.hypot(x, z);
          const d = r > 0 ? density(n, l, m, r, z / r) / tb.dmax : 1;
          const id = Math.round(255 * Math.pow(Math.min(1, d), 0.45)) * 3, o = (j * pw + i) * 4;
          px[o] = PALETTE[id]; px[o + 1] = PALETTE[id + 1]; px[o + 2] = PALETTE[id + 2]; px[o + 3] = 255;
        }
      }
      octx.putImageData(img, 0, 0);
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
      ctx.drawImage(offscreen, X(-R), Y(R), X(R) - X(-R), Y(-R) - Y(R));
      lines.push(t("h_note_slice", "A cut through the nucleus: the cloud is the same all the way around the vertical axis"));
    } else {
      // dots: each one is a single measurement of where the electron is
      const pts = getPoints(params);
      const count = Math.min(CLOUD_POINTS, Math.max(1, Math.floor((tSec * 1000 / CLOUD_MS) * CLOUD_POINTS)));
      ctx.fillStyle = isDark ? "rgba(255,190,90,0.5)" : "rgba(160,50,20,0.45)";
      const dot = Math.max(1.4, width / 640);
      for (let k = 0; k < count; k++) ctx.fillRect(X(pts.xs[k]) - dot / 2, Y(pts.zs[k]) - dot / 2, dot, dot);
      lines.push(`${t("h_measured", "Measurements of the electron's position")}: ${count}`);
    }
    // the nucleus and the scale bar
    ctx.fillStyle = isDark ? "#7dd3fc" : "#1d4ed8"; ctx.beginPath(); ctx.arc(X(0), Y(0), Math.max(3, lw * 1.8), 0, Math.PI * 2); ctx.fill();
    const bar = Math.pow(10, Math.floor(Math.log10(R * 0.6))) * (R * 0.6 / Math.pow(10, Math.floor(Math.log10(R * 0.6))) >= 5 ? 5 : R * 0.6 / Math.pow(10, Math.floor(Math.log10(R * 0.6))) >= 2 ? 2 : 1);
    const bx0 = width * 0.06, by0 = height * 0.93;
    ctx.strokeStyle = text; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(bx0, by0); ctx.lineTo(bx0 + (bar / scaleX) * width, by0); ctx.stroke();
    textPanel(ctx, [`${bar} a₀ = ${(bar * A0_NM).toFixed(bar * A0_NM < 1 ? 2 : 1)} nm`], bx0, by0 - gap * 0.9, fs, gap, isDark, text);
    textPanel(ctx, lines, 12, Math.round(fs * 1.5), fs, gap, isDark, text);
    ctx.textBaseline = "alphabetic";
  }

  function draw(canvas, view /*, subsampling */) {
    cleanup();
    fitCanvasToDisplay(canvas);
    lastView = view;
    const key = `${params.a}|${params.b}|${params.c}|${params.d}|${seed}`;
    if (key !== lastKey) { lastKey = key; clockStart = now(); }
    if (clockStart === null) clockStart = now();
    const animated = params.d === 2;
    const frame = () => {
      const tSec = (now() - clockStart) / 1000;
      renderFrame(canvas, lastView, animated ? tSec : 0);
      rafId = animated && global.requestAnimationFrame && tSec * 1000 < CLOUD_MS ? global.requestAnimationFrame(frame) : null;
    };
    frame();
  }

  // ---------- interface expected by newtab.js ----------

  function getCurrentParams() { return { ...params }; }

  function setCustomParams(a, b, c, d, canvas) {
    params = normalize({ a, b, c, d });
    seed = newSeed(); clockStart = now();
    return canvas ? calculateOptimalView(canvas, params) : undefined;
  }

  function randomize(canvas) {
    currentPresetIndex = presetRandomizer.next();
    params = normalize(PRESETS[currentPresetIndex]);
    randomizedParams = { ...params };
    seed = newSeed(); clockStart = now();
    return calculateOptimalView(canvas, params);
  }

  function resetCustomParams() { params = { ...randomizedParams }; }
  function reset() { resetCustomParams(); seed = newSeed(); clockStart = now(); }

  global.MathWonderSets = {
    ...(global.MathWonderSets || {}),
    Hydrogen: {
      id: "Hydrogen",
      get defaultView() { return calculateOptimalView(document.getElementById("mandelbrotCanvas"), params); },
      get currentNameKey() { return PRESETS[currentPresetIndex].nameKey; },
      draw, cleanup, randomize, reset, getCurrentParams, setCustomParams, resetCustomParams,
      explanationUrl: "/tools/physics-wonder-box/hydrogen-atom.html",
    }
  };
})(window);

(function registerDoubleSlit(global) {
  // ---------------------------------------------------------------
  // Double-slit interference: a wave packet of one particle meets a wall with two slits.
  //
  // Units: hbar = m = 1 and one grid cell = 1 length unit, so  i dpsi/dt = -1/2 (psi_xx + psi_yy) + V psi.
  // The particle is a Gaussian wave packet moving to the right with wavelength lambda (momentum k = 2 pi / lambda).
  // The wall is a potential ridge (height 2, thickness 4) with two slits of width w, their centres a distance d apart.
  // The screen is a line 110 cells behind the wall; the probability that arrives there is added up over time
  // (the time-integrated probability current through the line), which is what a row of detectors would count.
  //
  // Time evolution: split-step Fourier method on a 256 x 256 grid, with dt = min(lambda/10, 1). The four edges of the
  // box absorb (a smooth imaginary potential), the right-hand one is the "back" of the screen.
  // Everything on the page comes from this one simulation; nothing is drawn from a formula except the pink ticks.
  //
  // Parameters (these map to the four inputs a / b / c / d on the page)
  //   a  lambda  wavelength of the particle    (6 .. 14, integer)
  //   b  d       distance between the slits    (16 .. 64, integer; always at least w + 6)
  //   c  w       width of each slit            (3 .. 20, integer; at least lambda / 2, see normalize())
  //   d  view    0 = the wave going through the slits, with the pattern building up on the screen
  //              1 = particles landing on the screen one by one
  //              2 = both slits open against one slit open at a time
  // ---------------------------------------------------------------
  const NX = 256, NY = 256;
  const GEO = { X0: 44, SIGX: 9, SIGY: 45, XW: 92, WT: 4, EDGE: 0.7, V0: 2, XF: 202, XR0: 212, XL1: 16, YB: 20, GAM: 0.25 };
  const L_SCREEN = GEO.XF - GEO.XW;          // wall centre to screen
  const SPEED = 70;                           // simulation time units per second of playback (view 0)
  const BUDGET = 26;                          // milliseconds of computing per animation frame
  const Y_SHOW = 100;                         // the screen is read out for |y| <= Y_SHOW (further out it is the absorbing edge)
  const N_DOTS = 4000, BIN = 4;
  const PROFILE_FLOOR = 1e-4;                 // smallest peak (per cell) at which the pattern is drawn full height

  const PRESETS = [
    { a: 10, b: 30, c: 10, d: 0, nameKey: "ds_preset_standard" },
    { a: 10, b: 20, c: 8,  d: 0, nameKey: "ds_preset_closer"   },
    { a: 10, b: 56, c: 8,  d: 0, nameKey: "ds_preset_farther"  },
    { a: 14, b: 40, c: 12, d: 0, nameKey: "ds_preset_longer"   },
    { a: 10, b: 30, c: 5,  d: 0, nameKey: "ds_preset_narrow"   },
    { a: 8,  b: 40, c: 18, d: 0, nameKey: "ds_preset_wide"     },
    { a: 10, b: 30, c: 10, d: 1, nameKey: "ds_preset_onebyone" },
    { a: 10, b: 30, c: 10, d: 2, nameKey: "ds_preset_which"    }
  ];

  const presetRandomizer = new TaboowRandomizer(PRESETS.length, 3);
  let currentPresetIndex = presetRandomizer.next();
  let params = normalize(PRESETS[currentPresetIndex]);
  let randomizedParams = { ...params };

  // ---------- helpers (function declarations: normalize() runs while this file is still initialising) ----------

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function num(v, dflt) { const x = parseFloat(v); return isNaN(x) ? dflt : x; }

  function normalize(p) {
    const lambda = clamp(Math.round(num(p.a, 10)), 6, 14);
    const w = clamp(Math.round(num(p.c, 10)), Math.max(3, Math.ceil(lambda / 2)), 20);    // a slit narrower than half a wavelength lets (almost) nothing through
    const d = Math.max(clamp(Math.round(num(p.b, 30)), 16, 64), w + 6);
    return { a: lambda, b: d, c: w, d: clamp(Math.round(num(p.d, 0)), 0, 2) };
  }

  function t(key, fallback) {
    try {
      const msg = global.chrome && global.chrome.i18n && global.chrome.i18n.getMessage(key);
      return msg || fallback;
    } catch (e) { return fallback; }
  }

  function niceStep(range, target) {
    const rough = range / target, pow = Math.pow(10, Math.floor(Math.log10(rough))), f = rough / pow;
    return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * pow;
  }
  function fmtTick(v, step) { return Math.abs(v) < step * 1e-6 ? "0" : String(Math.round(v)); }
  const now = () => (global.performance ? global.performance.now() : Date.now());

  // ---------- FFT ----------

  function makeFFT(n) {
    const rev = new Uint32Array(n), cs = new Float64Array(n / 2), sn = new Float64Array(n / 2);
    for (let i = 0, j = 0; i < n; i++) { rev[i] = j; let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; }
    for (let k = 0; k < n / 2; k++) { cs[k] = Math.cos((2 * Math.PI * k) / n); sn[k] = -Math.sin((2 * Math.PI * k) / n); }
    return { n, rev, cs, sn };
  }

  // in-place FFT of re/im[off .. off + n); forward uses exp(-i...), inverse exp(+i...) and is not normalised
  function fft(T, re, im, off, inverse) {
    const n = T.n, rev = T.rev, cs = T.cs, sn = T.sn, sg = inverse ? -1 : 1;
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (i < j) { let tmp = re[off + i]; re[off + i] = re[off + j]; re[off + j] = tmp; tmp = im[off + i]; im[off + i] = im[off + j]; im[off + j] = tmp; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const half = len >> 1, stp = n / len;
      for (let i = 0; i < n; i += len) {
        for (let k = 0, tw = 0; k < half; k++, tw += stp) {
          const wr = cs[tw], wi = sg * sn[tw], a = off + i + k, b = a + half;
          const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
          re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
        }
      }
    }
  }

  const FT = makeFFT(NX), colRe = new Float64Array(NY), colIm = new Float64Array(NY);
  function fft2(re, im, inverse) {
    for (let j = 0; j < NY; j++) fft(FT, re, im, j * NX, inverse);
    for (let i = 0; i < NX; i++) {
      for (let j = 0; j < NY; j++) { colRe[j] = re[j * NX + i]; colIm[j] = im[j * NX + i]; }
      fft(FT, colRe, colIm, 0, inverse);
      for (let j = 0; j < NY; j++) { re[j * NX + i] = colRe[j]; im[j * NX + i] = colIm[j]; }
    }
    if (inverse) { const s = 1 / (NX * NY); for (let i = 0; i < NX * NY; i++) { re[i] *= s; im[i] *= s; } }
  }

  // ---------- the simulation ----------

  const kinCache = {};
  function kinTables(dt) {
    const key = dt.toFixed(6);
    if (kinCache[key]) return kinCache[key];
    for (const k in kinCache) delete kinCache[k];
    const kr = new Float64Array(NX * NY), ki = new Float64Array(NX * NY);
    for (let j = 0; j < NY; j++) {
      const ky = ((2 * Math.PI) / NY) * (j < NY / 2 ? j : j - NY);
      for (let i = 0; i < NX; i++) {
        const kx = ((2 * Math.PI) / NX) * (i < NX / 2 ? i : i - NX), ph = ((kx * kx + ky * ky) * dt) / 2;
        kr[j * NX + i] = Math.cos(ph); ki[j * NX + i] = -Math.sin(ph);
      }
    }
    return (kinCache[key] = { kr, ki });
  }

  const kxs = new Float64Array(NX), cph = new Float64Array(NX), sph = new Float64Array(NX);
  for (let i = 0; i < NX; i++) { kxs[i] = ((2 * Math.PI) / NX) * (i < NX / 2 ? i : i - NX); cph[i] = Math.cos(kxs[i] * GEO.XF); sph[i] = Math.sin(kxs[i] * GEO.XF); }
  const GAMMA = new Float64Array(NX * NY);
  for (let j = 0; j < NY; j++) {
    const ay = Math.abs(j - NY / 2) - (NY / 2 - GEO.YB);
    for (let i = 0; i < NX; i++) {
      let g = 0;
      if (i > GEO.XR0) g += GEO.GAM * Math.pow((i - GEO.XR0) / (NX - GEO.XR0), 2);
      if (i < GEO.XL1) g += GEO.GAM * Math.pow((GEO.XL1 - i) / GEO.XL1, 2);
      if (ay > 0) g += GEO.GAM * Math.pow(ay / GEO.YB, 2);
      GAMMA[j * NX + i] = g;
    }
  }
  const lineA = { re: new Float64Array(NY), im: new Float64Array(NY) }, lineB = { re: new Float64Array(NY), im: new Float64Array(NY) };

  // mode: "both" (two slits), "top" (only the upper slit) -- the lower slit alone is the mirror image of the upper one
  function makeSim(p, mode) {
    const lambda = p.a, d = p.b, w = p.c, k0 = (2 * Math.PI) / lambda, dt = Math.min(lambda / 10, 1);
    const N = NX * NY, re = new Float64Array(N), im = new Float64Array(N), V = new Float64Array(N);
    const halfRe = new Float64Array(N), halfIm = new Float64Array(N);
    const slits = mode === "top" ? [d / 2] : [d / 2, -d / 2];
    const th = (z) => Math.tanh(z / GEO.EDGE);
    let norm = 0;
    for (let j = 0; j < NY; j++) {
      const y = j - NY / 2;
      let open = 0;
      for (const yc of slits) open += 0.5 * (th(y - yc + w / 2) - th(y - yc - w / 2));
      open = Math.min(1, Math.max(0, open));
      const envY = Math.exp(-(y * y) / (4 * GEO.SIGY * GEO.SIGY));
      for (let i = 0; i < NX; i++) {
        const n = j * NX + i, wallX = 0.5 * (th(i - GEO.XW + GEO.WT / 2) - th(i - GEO.XW - GEO.WT / 2));
        V[n] = GEO.V0 * wallX * (1 - open);
        const damp = Math.exp((-GAMMA[n] * dt) / 2);
        halfRe[n] = damp * Math.cos((V[n] * dt) / 2); halfIm[n] = -damp * Math.sin((V[n] * dt) / 2);
        const env = envY * Math.exp(-((i - GEO.X0) * (i - GEO.X0)) / (4 * GEO.SIGX * GEO.SIGX));
        re[n] = env * Math.cos(k0 * i); im[n] = env * Math.sin(k0 * i); norm += env * env;
      }
    }
    const sc = 1 / Math.sqrt(norm); for (let n = 0; n < N; n++) { re[n] *= sc; im[n] *= sc; }
    const kin = kinTables(dt);
    const tEnd = (GEO.XF - GEO.X0 + 3.2 * GEO.SIGX + 14) / k0 + 85;
    return { mode, key: `${lambda}|${d}|${w}`, lambda, d, w, k0, dt, tEnd, re, im, V, halfRe, halfIm, kinRe: kin.kr, kinIm: kin.ki,
      I: new Float64Array(NY), time: 0, steps: 0, done: false };
  }

  function applyHalf(s) { const { re, im, halfRe, halfIm } = s; for (let n = 0; n < re.length; n++) { const a = re[n], b = im[n]; re[n] = a * halfRe[n] - b * halfIm[n]; im[n] = a * halfIm[n] + b * halfRe[n]; } }
  function applyKin(s) { const { re, im, kinRe, kinIm } = s; for (let n = 0; n < re.length; n++) { const a = re[n], b = im[n]; re[n] = a * kinRe[n] - b * kinIm[n]; im[n] = a * kinIm[n] + b * kinRe[n]; } }

  // Adds the probability current through the screen line x = XF to s.I. It is computed exactly (spectrally) from the
  // k-space data that is in re/im right after the forward FFT.
  function addFlux(s) {
    const { re, im } = s, aR = lineA.re, aI = lineA.im, bR = lineB.re, bI = lineB.im;
    for (let j = 0; j < NY; j++) {
      let ar = 0, ai = 0, br = 0, bi = 0; const o = j * NX;
      for (let i = 0; i < NX; i++) {
        const r = re[o + i], q = im[o + i], c = cph[i], sn = sph[i], er = r * c - q * sn, ei = r * sn + q * c;
        ar += er; ai += ei; br -= kxs[i] * ei; bi += kxs[i] * er;
      }
      aR[j] = ar; aI[j] = ai; bR[j] = br; bI[j] = bi;
    }
    fft(FTY, aR, aI, 0, true); fft(FTY, bR, bI, 0, true);
    const sc = 1 / (NX * NY);
    for (let j = 0; j < NY; j++) s.I[j] += (aR[j] * bI[j] - aI[j] * bR[j]) * sc * sc * s.dt;
  }
  const FTY = FT;     // NX == NY

  function step(s) {
    applyHalf(s); fft2(s.re, s.im, false); addFlux(s); applyKin(s); fft2(s.re, s.im, true); applyHalf(s);
    s.time += s.dt; s.steps++;
    if (s.time >= s.tEnd) s.done = true;
  }

  // advance until the simulation time reaches `target`, the run is over, or the time budget is used up
  function advance(s, target, budgetMs) {
    const t0 = now();
    while (!s.done && s.time < target && now() - t0 < budgetMs) step(s);
  }

  // ---------- what is stored for the current (lambda, d, w) ----------

  let st = { key: "", sims: {}, dots: null, dotsStart: null, spacing: undefined };
  let clockStart = null, rafId = null, lastView = null;

  function ensureKey() {
    const key = `${params.a}|${params.b}|${params.c}`;
    if (st.key !== key) st = { key, sims: {}, dots: null, dotsStart: null, spacing: undefined };
  }
  function getSim(mode) { ensureKey(); return st.sims[mode] || (st.sims[mode] = makeSim(params, mode)); }
  function restart() {
    ensureKey();
    if (params.d === 0) delete st.sims.both;          // the wave is played again from the start
    st.dots = null; st.dotsStart = null; clockStart = now();
  }

  // ---------- reading the screen ----------

  const J0 = NY / 2;
  function yIndex(y) { return Math.round(y) + J0; }

  // distance between neighbouring bright fringes near the middle of the screen, from the simulated distribution
  function fringeSpacing(I) {
    const n = NY, sm = new Float64Array(n);
    for (let j = 1; j < n - 1; j++) sm[j] = (I[j - 1] + 2 * I[j] + I[j + 1]) / 4;
    let vmax = 0; for (let j = J0 - Y_SHOW; j <= J0 + Y_SHOW; j++) vmax = Math.max(vmax, sm[j]);
    const peaks = [];
    for (let j = J0 - 70; j <= J0 + 70; j++) {
      if (sm[j] > sm[j - 1] && sm[j] >= sm[j + 1] && sm[j] > 0.08 * vmax) {
        const a = sm[j - 1], b = sm[j], c = sm[j + 1], den = a - 2 * b + c;
        peaks.push(j - J0 + (den !== 0 ? (0.5 * (a - c)) / den : 0));
      }
    }
    if (peaks.length < 3 || !peaks.some((y) => y > 3) || !peaks.some((y) => y < -3)) return null;   // no clear fringes on both sides
    let c = 0; for (let i = 1; i < peaks.length; i++) if (Math.abs(peaks[i]) < Math.abs(peaks[c])) c = i;
    // the spacing next to the central fringe (the formula is a small-angle one; further out the fringes drift apart a little)
    return c > 0 && c < peaks.length - 1 ? (peaks[c + 1] - peaks[c - 1]) / 2 : null;
  }
  const theorySpacing = (p) => (p.a * L_SCREEN) / p.b;
  // y of the m-th bright fringe: path difference m * lambda  ->  sin(theta) = m lambda / d
  function fringeY(p, m) { const s = (m * p.a) / p.b; return s < 1 ? L_SCREEN * Math.tan(Math.asin(s)) : null; }

  // ---------- particles landing one at a time ----------

  function mulberry32(a) { return function () { a |= 0; a = (a + 0x6d2b79f5) | 0; let t2 = Math.imul(a ^ (a >>> 15), 1 | a); t2 = (t2 + Math.imul(t2 ^ (t2 >>> 7), 61 | t2)) ^ t2; return ((t2 ^ (t2 >>> 14)) >>> 0) / 4294967296; }; }
  function makeDots(I) {
    const rnd = mulberry32((Math.random() * 4294967296) >>> 0), cdf = new Float64Array(2 * Y_SHOW + 1);
    let acc = 0; for (let k = 0; k <= 2 * Y_SHOW; k++) { acc += Math.max(0, I[J0 - Y_SHOW + k]); cdf[k] = acc; }
    const out = new Float32Array(N_DOTS * 2);
    for (let n = 0; n < N_DOTS; n++) {
      const u = rnd() * acc; let lo = 0, hi = cdf.length - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (cdf[mid] < u) lo = mid + 1; else hi = mid; }
      out[2 * n] = lo - Y_SHOW + (rnd() - 0.5); out[2 * n + 1] = rnd();
    }
    return out;
  }
  const dotsShown = (sec) => Math.min(N_DOTS, Math.floor(16.8 * (Math.exp(Math.max(0, sec) / 2.8) - 1)) + (sec > 0 ? 1 : 0));

  // ---------- view ----------

  function calculateOptimalView(canvas, p) {
    const rect = canvas.getBoundingClientRect();
    const aspect = rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 1;
    if (p.d === 0) return { centerX: 128, centerY: 0, scale: NY };
    return { centerX: 0, centerY: 0, scale: (2 * (Y_SHOW + 6)) / aspect };
  }

  function fitCanvasToDisplay(canvas) {
    const rect = canvas.getBoundingClientRect();
    const ratio = global.devicePixelRatio || 1;
    const width = Math.max(320, Math.floor(rect.width * ratio)), height = Math.max(320, Math.floor(rect.height * ratio));
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; return true; }
    return false;
  }

  // ---------- rendering ----------

  function cleanup() { if (rafId !== null && global.cancelAnimationFrame) global.cancelAnimationFrame(rafId); rafId = null; }

  function textPanel(ctx, lines, x, y, gap, isDark, textColor, fs, maxW) {
    let size = fs; ctx.font = `${size}px sans-serif`;
    const widest = () => lines.reduce((w, l) => Math.max(w, ctx.measureText(l).width), 0);
    while (widest() + 16 > maxW && size > 9) { size -= 0.5; ctx.font = `${size}px sans-serif`; }
    const w = widest();
    ctx.textAlign = "left"; ctx.textBaseline = "middle";
    ctx.fillStyle = isDark ? "rgba(18,18,18,0.82)" : "rgba(255,255,255,0.86)";
    ctx.fillRect(x - 8, y - gap * 0.6, w + 16, lines.length * gap + gap * 0.2);
    ctx.fillStyle = textColor;
    lines.forEach((l, i) => ctx.fillText(l, x, y + i * gap));
    ctx.font = `${fs}px sans-serif`;
  }

  // inferno-like colour table: black, indigo, magenta, orange, pale yellow
  const LUT = (function () {
    const stops = [[0, 0, 0, 4], [0.22, 40, 11, 84], [0.45, 159, 42, 99], [0.7, 245, 125, 21], [1, 252, 255, 164]], out = new Uint8Array(256 * 3);
    for (let i = 0; i < 256; i++) {
      const u = i / 255; let k = 0; while (k < stops.length - 2 && u > stops[k + 1][0]) k++;
      const a = stops[k], b = stops[k + 1], f = (u - a[0]) / (b[0] - a[0]);
      for (let c = 0; c < 3; c++) out[3 * i + c] = Math.round(a[c + 1] + (b[c + 1] - a[c + 1]) * f);
    }
    return out;
  })();
  const PEAK0 = 1 / (2 * Math.PI * GEO.SIGX * GEO.SIGY);   // the largest |psi|^2 at the start

  let offCanvas = null, offData = null;
  function brightnessGain(p) {
    const open = (2 * p.c * Math.exp(-(p.b * p.b) / (8 * GEO.SIGY * GEO.SIGY))) / (Math.sqrt(2 * Math.PI) * GEO.SIGY);
    return clamp(0.2 / open, 1, 3);                       // thin slits let little through: brighten the picture a little
  }
  function fieldImage(sim) {
    if (!offCanvas) { offCanvas = global.document.createElement("canvas"); offCanvas.width = NX; offCanvas.height = NY; }
    const octx = offCanvas.getContext("2d");
    if (!offData) offData = octx.createImageData(NX, NY);
    const px = offData.data, { re, im, V } = sim, scale = brightnessGain(params) / (0.5 * PEAK0);
    for (let j = 0; j < NY; j++) {
      const r = NY - 1 - j;                      // image row 0 is the top = largest y
      for (let i = 0; i < NX; i++) {
        const n = j * NX + i, u = Math.sqrt(Math.min(1, (re[n] * re[n] + im[n] * im[n]) * scale)), c = 3 * Math.round(u * 255);
        let R = LUT[c], G = LUT[c + 1], B = LUT[c + 2];
        const a = Math.min(1, GAMMA[n] / 0.03), vw = Math.min(1, V[n] / GEO.V0);
        if (a > 0) { const f = 1 - 0.55 * a; R *= f; G *= f; B *= f; }
        if (vw > 0) { R += (150 - R) * vw; G += (160 - G) * vw; B += (178 - B) * vw; }
        const o = 4 * (r * NX + i); px[o] = R; px[o + 1] = G; px[o + 2] = B; px[o + 3] = 255;
      }
    }
    octx.putImageData(offData, 0, 0);
    return offCanvas;
  }

  function renderFrame(canvas, view) {
    const ctx = canvas.getContext("2d");
    const isDark = document.documentElement.classList.contains("theme-dark");
    const width = canvas.width, height = canvas.height, aspect = width / height;
    const C = isDark ? {
      bg: "#121212", grid: "rgba(255,255,255,0.08)", axis: "rgba(255,255,255,0.3)", text: "rgba(255,255,255,0.7)",
      main: "#7dd3fc", mainFill: "rgba(125,211,252,0.30)", cl: "#fbbf24", th: "#f472b6", screen: "#0b0d12"
    } : {
      bg: "#ffffff", grid: "rgba(0,0,0,0.07)", axis: "rgba(0,0,0,0.3)", text: "rgba(0,0,0,0.62)",
      main: "#1e3a8a", mainFill: "rgba(30,58,138,0.24)", cl: "#d97706", th: "#be185d", screen: "#0f172a"
    };
    ctx.setLineDash([]); ctx.globalAlpha = 1; ctx.fillStyle = C.bg; ctx.fillRect(0, 0, width, height);
    const fs = Math.round(clamp(width / 68, 11, 17));
    ctx.font = `${fs}px sans-serif`; ctx.lineJoin = "round";
    const gap = Math.round(fs * 1.55), lw = Math.max(1.6, width / 560);
    const plotTop = height * 0.07, plotBottom = height * 0.86;
    const p = params, th = theorySpacing(p), vw = p.d;

    const head = `${t("ds_lbl_lambda", "Wavelength λ")} = ${p.a}    ${t("ds_lbl_d", "Slit spacing d")} = ${p.b}    ${t("ds_lbl_w", "Slit width w")} = ${p.c}`;
    const sd = (sec) => Math.max(0, Math.min(sec, 1e9));
    let lines = [head], sim = null, simB = null, simT = null, fin = null;

    // move the simulation on first, so that the text below describes what is drawn in this very frame
    if (vw === 0) { sim = getSim("both"); advance(sim, ((now() - clockStart) / 1000) * SPEED, BUDGET); }
    else if (vw === 1) { simB = getSim("both"); advance(simB, Infinity, BUDGET); }
    else { simB = getSim("both"); advance(simB, Infinity, BUDGET); if (simB.done) { simT = getSim("top"); advance(simT, Infinity, BUDGET); } }

    if (vw === 0) {
      fin = sim.done;
      if (!fin) lines.push(`${t("ds_lbl_time", "Time")} t = ${sim.time.toFixed(0)} / ${sim.tEnd.toFixed(0)}`);
      else {
        if (st.spacing === undefined) st.spacing = fringeSpacing(sim.I);
        lines.push(st.spacing ? `${t("ds_lbl_sp_sim", "Fringe spacing: simulation")} ${st.spacing.toFixed(1)}    ${t("ds_lbl_sp_th", "formula λL/d")} = ${th.toFixed(1)}` : `${t("ds_lbl_sp_th2", "Fringe spacing from the formula λL/d")} = ${th.toFixed(1)}`);
      }
      lines.push(t("ds_legend0", "Bright: the particle is likely to be found there. Right: the pattern on the screen. Pink ticks: formula"));
    } else if (vw === 1) {
      fin = simB.done;
      if (!fin) lines.push(`${t("ds_lbl_calc", "Working out where particles can land")}… ${Math.min(99, Math.round((100 * simB.time) / simB.tEnd))}%`);
      else {
        if (!st.dots) { st.dots = makeDots(simB.I); st.dotsStart = now(); }
        lines.push(`${t("ds_lbl_count", "Particles landed")}: ${dotsShown((now() - st.dotsStart) / 1000)}`);
      }
      lines.push(t("ds_legend1", "Each dot is one particle (its height on the screen is only spread out at random). Pink: the pattern"));
    } else {
      fin = simB.done && simT && simT.done;
      if (!fin) {
        const part = simB.done ? 50 + (50 * simT.time) / simT.tEnd : (50 * simB.time) / simB.tEnd;
        lines.push(`${t("ds_lbl_calc2", "Working out the patterns")}… ${Math.min(99, Math.round(part))}%`);
      } else {
        let sTop = 0, sBoth = 0; const cen = [simB.I[J0], simT.I[J0]];
        for (let y = -Y_SHOW; y <= Y_SHOW; y++) { sBoth += simB.I[J0 + y]; sTop += simT.I[J0 + y] + simT.I[J0 - y]; }
        lines.push(`${t("ds_lbl_center", "Brightness in the middle, both slits / the two single slits added")}: ${(cen[0] / (2 * cen[1])).toFixed(2)} ${t("ds_lbl_ideal", "(ideal 2)")}`);
        lines.push(`${t("ds_lbl_total", "Total on the screen, both slits / the two single slits added")}: ${(sBoth / sTop).toFixed(2)}`);
      }
      lines.push(t("ds_legend2", "Blue: both slits open. Orange dashed: two one-slit patterns added. Thin orange: one slit open"));
    }
    const panelY = Math.round(fs * 1.5);
    const curveTop = Math.max(plotTop, panelY + (lines.length - 0.4) * gap + fs * 0.6);
    const drawPanel = () => { textPanel(ctx, lines, 12, panelY, gap, isDark, C.text, fs, width - 24); ctx.textBaseline = "alphabetic"; ctx.font = `${fs}px sans-serif`; };
    const plotH = plotBottom - curveTop;

    // ======================= view 0: the wave and the pattern building up =======================
    if (vw === 0) {
      view.scale = clamp(view.scale, 24, NY);
      const S = Math.min(plotH, width * 0.74), hx = 8, hy = curveTop + (plotH - S) / 2, vwid = view.scale;
      view.centerX = clamp(view.centerX, 0, NX); view.centerY = clamp(view.centerY, -NY / 2, NY / 2);
      const xmin = view.centerX - vwid / 2, xmax = view.centerX + vwid / 2, ymin = view.centerY - vwid / 2, ymax = view.centerY + vwid / 2;
      const pxPer = S / vwid, X = (x) => hx + (x - xmin) * pxPer, Y = (y) => hy + (ymax - y) * pxPer;
      ctx.save(); ctx.beginPath(); ctx.rect(hx, hy, S, S); ctx.clip();
      ctx.fillStyle = "#000"; ctx.fillRect(hx, hy, S, S);
      const img = fieldImage(sim);
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "low";      // plain bilinear: cheap, and enough for a smooth field
      // visible part of the grid: cell (i, j) is centred on x = i, y = j - 128
      const sx0 = Math.max(xmin, -0.5), sx1 = Math.min(xmax, NX - 0.5), sy0 = Math.max(ymin, -NY / 2 - 0.5), sy1 = Math.min(ymax, NY / 2 - 0.5);
      if (sx1 > sx0 && sy1 > sy0) ctx.drawImage(img, sx0 + 0.5, NY / 2 - 0.5 - sy1, sx1 - sx0, sy1 - sy0, X(sx0), Y(sy1), (sx1 - sx0) * pxPer, (sy1 - sy0) * pxPer);
      // the screen line and the pink ticks where the formula puts the bright fringes
      ctx.setLineDash([6, 5]); ctx.strokeStyle = C.cl; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(X(GEO.XF), hy); ctx.lineTo(X(GEO.XF), hy + S); ctx.stroke(); ctx.setLineDash([]);
      ctx.strokeStyle = C.th; ctx.lineWidth = 2;
      for (let m = -8; m <= 8; m++) { const y = fringeY(p, Math.abs(m)); if (y === null) continue; const yy = Y(m < 0 ? -y : y); ctx.beginPath(); ctx.moveTo(X(GEO.XF) - 9, yy); ctx.lineTo(X(GEO.XF) + 9, yy); ctx.stroke(); }
      ctx.restore();
      ctx.strokeStyle = C.axis; ctx.lineWidth = 1; ctx.strokeRect(hx + 0.5, hy + 0.5, S - 1, S - 1);
      // the pattern on the screen, drawn to the right of the picture with the same vertical scale
      const px0 = hx + S + 10, pw = width - px0 - 8;
      if (pw > 40) {
        let mx = PROFILE_FLOOR; for (let y = -Y_SHOW; y <= Y_SHOW; y++) mx = Math.max(mx, sim.I[J0 + y]);   // the floor keeps early numerical dust from being blown up
        ctx.save(); ctx.beginPath(); ctx.rect(px0, hy, pw, S); ctx.clip();
        ctx.strokeStyle = C.axis; ctx.beginPath(); ctx.moveTo(px0 + 0.5, hy); ctx.lineTo(px0 + 0.5, hy + S); ctx.stroke();
        if (mx > 0) {
          ctx.beginPath(); ctx.moveTo(px0, Y(NY / 2 - 0.5));
          for (let j = NY - 1; j >= 0; j--) ctx.lineTo(px0 + (Math.max(0, sim.I[j]) / mx) * (pw - 6), Y(j - J0));
          ctx.lineTo(px0, Y(-NY / 2 + 0.5)); ctx.closePath(); ctx.fillStyle = C.mainFill; ctx.fill();
          ctx.beginPath();
          for (let j = NY - 1; j >= 0; j--) { const xx = px0 + (Math.max(0, sim.I[j]) / mx) * (pw - 6), yy = Y(j - J0); j === NY - 1 ? ctx.moveTo(xx, yy) : ctx.lineTo(xx, yy); }
          ctx.strokeStyle = C.main; ctx.lineWidth = lw * 1.2; ctx.stroke();
        }
        ctx.restore();
        ctx.fillStyle = C.text; ctx.textAlign = "center"; ctx.textBaseline = "alphabetic"; ctx.fillText(t("ds_axis_screen", "On the screen"), px0 + pw / 2, hy + S + fs + 4);
      }
      // labels on the picture itself
      ctx.save(); ctx.beginPath(); ctx.rect(hx, hy, S, S); ctx.clip();
      ctx.fillStyle = "rgba(255,255,255,0.85)"; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
      ctx.fillText(t("ds_lbl_source", "source") + " \u2192", X(GEO.X0 - 30), Y(ymin) - 6 > hy + S - 6 ? hy + S - 6 : Y(ymin) - 6 + 0);
      ctx.textAlign = "center"; ctx.fillText(t("ds_lbl_wall", "wall"), X(GEO.XW), hy + fs + 3);
      ctx.fillStyle = C.cl; ctx.fillText(t("ds_lbl_screen", "screen"), X(GEO.XF), hy + fs + 3);
      ctx.restore();
      drawPanel();
      return fin ? "done" : "running";
    }

    // ---- shared by views 1 and 2: the horizontal axis is the position y along the screen ----
    view.scale = clamp(view.scale, 20 / aspect, 256 / aspect); view.centerY = 0;
    const halfW = (view.scale * aspect) / 2; view.centerX = clamp(view.centerX, -NY / 2, NY / 2);
    const y0 = view.centerX - halfW, y1 = view.centerX + halfW, pxPer = width / (2 * halfW), Yx = (y) => (y - y0) * pxPer;
    const xGridLines = (top, bottom) => {
      const step = niceStep(y1 - y0, 8); ctx.lineWidth = 1;
      for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) { const x = Math.round(Yx(y)) + 0.5; ctx.strokeStyle = C.grid; ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bottom); ctx.stroke(); }
      return step;
    };
    const xLabels = (step, yLine, yLabel) => {
      ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
      for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) { ctx.fillStyle = C.text; ctx.fillText(fmtTick(y, step), Yx(y), yLabel); }
      ctx.strokeStyle = C.axis; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, yLine + 0.5); ctx.lineTo(width, yLine + 0.5); ctx.stroke();
      ctx.fillStyle = C.text; ctx.fillText(t("ds_axis_y", "Position along the screen"), width / 2, yLabel + fs + 6);
    };
    const progress = (frac) => {
      const bw = Math.min(width * 0.5, 360), bx = (width - bw) / 2, by = curveTop + plotH / 2;
      ctx.fillStyle = C.grid; ctx.fillRect(bx, by, bw, 8); ctx.fillStyle = C.main; ctx.fillRect(bx, by, bw * clamp(frac, 0, 1), 8);
    };

    // ======================= view 1: particles landing one by one =======================
    if (vw === 1) {
      if (!fin) { progress(simB.time / simB.tEnd); drawPanel(); return "running"; }
      if (!st.dots) { st.dots = makeDots(simB.I); st.dotsStart = now(); }
      const sec = (now() - st.dotsStart) / 1000, n = dotsShown(sec);
      const ub = curveTop + 0.42 * plotH, hTop = ub + 10;
      const step = xGridLines(curveTop, plotBottom);
      ctx.fillStyle = C.screen; ctx.fillRect(0, curveTop, width, ub - curveTop);
      const rad = Math.max(1.3, lw * 0.85);
      ctx.fillStyle = isDark ? "#7dd3fc" : "#bae6fd"; ctx.globalAlpha = 0.9;
      for (let k = 0; k < n; k++) {
        const x = Yx(st.dots[2 * k]); if (x < -2 || x > width + 2) continue;
        ctx.beginPath(); ctx.arc(x, curveTop + 6 + st.dots[2 * k + 1] * (ub - curveTop - 12), rad, 0, 6.2832); ctx.fill();
      }
      ctx.globalAlpha = 1;
      // histogram of the dots and the distribution they are drawn from
      const nb = (2 * Y_SHOW) / BIN, counts = new Float64Array(nb), expect = new Float64Array(nb);
      for (let k = 0; k < n; k++) { const b = Math.floor((st.dots[2 * k] + Y_SHOW) / BIN); if (b >= 0 && b < nb) counts[b]++; }
      let tot = 0; for (let y = -Y_SHOW; y <= Y_SHOW; y++) tot += Math.max(0, simB.I[J0 + y]);
      for (let y = -Y_SHOW; y < Y_SHOW; y++) expect[Math.floor((y + Y_SHOW) / BIN)] += (Math.max(0, simB.I[J0 + y]) / tot) * n;
      let cmax = 1; for (let b = 0; b < nb; b++) cmax = Math.max(cmax, counts[b], expect[b]); cmax *= 1.12;
      const yH = (c) => plotBottom - (c / cmax) * (plotBottom - hTop);
      for (let b = 0; b < nb; b++) {
        const xa = Yx(-Y_SHOW + b * BIN), xb = Yx(-Y_SHOW + (b + 1) * BIN);
        ctx.fillStyle = C.mainFill; ctx.fillRect(xa + 0.5, yH(counts[b]), Math.max(1, xb - xa - 1), plotBottom - yH(counts[b]));
      }
      ctx.beginPath();
      for (let b = 0; b < nb; b++) { const xa = Yx(-Y_SHOW + b * BIN), xb = Yx(-Y_SHOW + (b + 1) * BIN); if (b === 0) ctx.moveTo(xa, yH(expect[b])); ctx.lineTo(xa, yH(expect[b])); ctx.lineTo(xb, yH(expect[b])); }
      ctx.strokeStyle = C.th; ctx.lineWidth = lw * 1.3; ctx.stroke();
      xLabels(step, plotBottom, plotBottom + fs + 4);
      drawPanel();
      return n < N_DOTS ? "running" : "done";
    }

    // ======================= view 2: which slit =======================
    if (!fin) { progress(simB.done ? 0.5 + (0.5 * simT.time) / simT.tEnd : (0.5 * simB.time) / simB.tEnd); drawPanel(); return "running"; }
    const both = simB.I, top = simT.I;
    const at = (arr, y) => { const j = J0 + y, v = arr[Math.min(NY - 1, Math.max(0, Math.round(j)))]; return Math.max(0, v); };
    const bot = (y) => at(top, -y);
    let mx = 0; for (let y = -Y_SHOW; y <= Y_SHOW; y++) mx = Math.max(mx, at(both, y), at(top, y) + bot(y));
    const yI = (v) => plotBottom - (v / (mx * 1.1)) * plotH;
    const step = xGridLines(curveTop, plotBottom);
    ctx.save(); ctx.beginPath(); ctx.rect(0, curveTop, width, plotH + 1); ctx.clip();
    const curve = (fn, color, lwid, dash, fill) => {
      ctx.beginPath();
      for (let px = 0; px <= width; px++) { const y = y0 + px / pxPer, yy = yI(fn(y)); px ? ctx.lineTo(px, yy) : ctx.moveTo(px, yy); }
      if (fill) { ctx.lineTo(width, plotBottom); ctx.lineTo(0, plotBottom); ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); ctx.beginPath(); for (let px = 0; px <= width; px++) { const y = y0 + px / pxPer, yy = yI(fn(y)); px ? ctx.lineTo(px, yy) : ctx.moveTo(px, yy); } }
      ctx.setLineDash(dash || []); ctx.strokeStyle = color; ctx.lineWidth = lwid; ctx.stroke(); ctx.setLineDash([]);
    };
    const lerp = (arr, y) => { const j = y + J0, a = Math.floor(j), f = j - a; return Math.max(0, arr[Math.min(NY - 1, Math.max(0, a))] * (1 - f) + arr[Math.min(NY - 1, Math.max(0, a + 1))] * f); };
    ctx.globalAlpha = 0.55;
    curve((y) => lerp(top, y), C.cl, lw, null, null); curve((y) => lerp(top, -y), C.cl, lw, null, null);
    ctx.globalAlpha = 1;
    curve((y) => lerp(top, y) + lerp(top, -y), C.cl, lw * 1.4, [8, 6], null);
    curve((y) => lerp(both, y), C.main, lw * 1.5, null, C.mainFill);
    ctx.restore();
    xLabels(step, plotBottom, plotBottom + fs + 4);
    drawPanel();
    return "done";
  }

  function draw(canvas, view /*, subsampling */) {
    cleanup();
    fitCanvasToDisplay(canvas);
    lastView = view;
    if (clockStart === null) clockStart = now();
    const live = !!global.requestAnimationFrame;
    const frame = () => {
      const status = renderFrame(canvas, lastView);
      rafId = live && status === "running" ? global.requestAnimationFrame(frame) : null;
    };
    frame();
  }

  // ---------- interface expected by newtab.js ----------

  function getCurrentParams() { return { ...params }; }

  function setCustomParams(a, b, c, d, canvas) {
    params = normalize({ a, b, c, d });
    restart();
    return canvas ? calculateOptimalView(canvas, params) : undefined;
  }

  function randomize(canvas) {
    currentPresetIndex = presetRandomizer.next();
    params = normalize(PRESETS[currentPresetIndex]);
    randomizedParams = { ...params };
    restart();
    return calculateOptimalView(canvas, params);
  }

  function resetCustomParams() { params = { ...randomizedParams }; }
  function reset() { resetCustomParams(); restart(); }

  global.MathWonderSets = {
    ...(global.MathWonderSets || {}),
    DoubleSlit: {
      id: "DoubleSlit",
      get defaultView() { return calculateOptimalView(document.getElementById("mandelbrotCanvas"), params); },
      get currentNameKey() { return PRESETS[currentPresetIndex].nameKey; },
      draw, cleanup, randomize, reset, getCurrentParams, setCustomParams, resetCustomParams,
      explanationUrl: "/tools/physics-wonder-box/double-slit.html",
    }
  };
})(window);

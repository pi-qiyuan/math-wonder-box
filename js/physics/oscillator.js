(function registerQuantumOscillator(global) {
  // ---------------------------------------------------------------
  // Quantum harmonic oscillator.
  //
  // Units: hbar = m = omega = 1, so the potential is V(x) = x^2 / 2 and the energy levels are
  //   E_n = n + 1/2,   n = 0, 1, 2, ...
  // The wave function of level n is the Hermite function
  //   psi_n(x) = (2^n n! sqrt(pi))^(-1/2) H_n(x) exp(-x^2 / 2),
  // computed with the stable recurrence
  //   psi_0 = pi^(-1/4) exp(-x^2/2),  psi_1 = sqrt(2) x psi_0,
  //   psi_{m+1} = sqrt(2/(m+1)) x psi_m - sqrt(m/(m+1)) psi_{m-1}.
  // A classical oscillator of energy E_n swings between the turning points x = +-A, A = sqrt(2 E_n) = sqrt(2n+1),
  // and its probability density is 1 / (pi sqrt(A^2 - x^2)) (it lingers near the ends, rushes through the middle).
  // The "forbidden region" is |x| > A: classically the particle can never be there, quantum mechanically it can.
  //
  // View 2 is a superposition of neighbouring levels
  //   Psi(x,t) = sum_m c_m psi_m(x) exp(-i (m + 1/2) t),   c_m ~ exp(-(m - n)^2 / (4 k^2))  (m >= 0, all positive),
  // so |c_m|^2 is a bell curve of width k around level n. All the c_m are positive, so at t = 0 the packet sits at
  // its right-most position. The level spacing is exactly 1, so everything repeats exactly after t = 2 pi; the page
  // plays this as a fixed period of 6 seconds. The classical oscillator drawn as a yellow dot has the same average
  // energy <E> and starts at its right turning point.
  //
  // Parameters (these map to the four inputs a / b / c / d on the page)
  //   a  n     level of the particle              (0 .. 40, integer)
  //   b  k     spread of the superposition        (0 .. 10; only used by view 2; 0 = a single level)
  //   c  cl    classical comparison               (0 = off, 1 = on)
  //              view 0: turning points and the forbidden region      view 1: the classical curve and the forbidden region
  //              view 2: the classical oscillator (yellow dot)
  //   d  view  0 = potential, energy levels and the wave function psi_n of level n
  //            1 = probability |psi_n|^2 against the classical probability
  //            2 = time evolution of a superposition, with the share of each level below
  // ---------------------------------------------------------------
  const N_MAX = 40, K_MAX = 10, XLIM = 16.5;
  const PERIOD = 6, PLAY_PERIODS = 5;          // seconds per period, how many periods are played before it stops
  const SUPER_NX = 1201;

  const PRESETS = [
    { a: 0,  b: 0, c: 1, d: 0, nameKey: "ho_preset_ground"  },
    { a: 3,  b: 0, c: 1, d: 0, nameKey: "ho_preset_higher"  },
    { a: 2,  b: 0, c: 1, d: 0, nameKey: "ho_preset_leak"    },
    { a: 1,  b: 0, c: 1, d: 1, nameKey: "ho_preset_reverse" },
    { a: 30, b: 0, c: 1, d: 1, nameKey: "ho_preset_classic" },
    { a: 8,  b: 2, c: 1, d: 2, nameKey: "ho_preset_breath"  },
    { a: 16, b: 4, c: 1, d: 2, nameKey: "ho_preset_steady"  },
    { a: 3,  b: 0, c: 1, d: 2, nameKey: "ho_preset_static"  }
  ];

  const presetRandomizer = new TaboowRandomizer(PRESETS.length, 3);
  let currentPresetIndex = presetRandomizer.next();
  let params = normalize(PRESETS[currentPresetIndex]);
  let randomizedParams = { ...params };

  // ---------- helpers (function declarations: normalize() runs while this file is still initialising) ----------

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function num(v, dflt) { const x = parseFloat(v); return isNaN(x) ? dflt : x; }
  function tenth(v, lo, hi, dflt) { return clamp(Math.round(num(v, dflt) * 10) / 10, lo, hi); }

  function normalize(p) {
    const c = num(p.c, 1);
    return {
      a: clamp(Math.round(num(p.a, 0)), 0, N_MAX),
      b: tenth(p.b, 0, K_MAX, 0),
      c: c >= 0.5 ? 1 : 0,
      d: clamp(Math.round(num(p.d, 0)), 0, 2)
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
  function fmtTick(v, step) { return Math.abs(v) < step * 1e-6 ? "0" : step >= 1 ? String(Math.round(v)) : v.toFixed(Math.min(3, Math.ceil(-Math.log10(step)))); }
  function pct(x) { return (100 * x).toFixed(1) + "%"; }
  function f2(v) { return (Math.abs(v) < 0.005 ? 0 : v).toFixed(2); }

  // ---------- the physics ----------

  const PI_M14 = Math.pow(Math.PI, -0.25);

  // psi_n(x) for one level
  function psiN(x, n) {
    let p0 = PI_M14 * Math.exp(-x * x / 2);
    if (n === 0) return p0;
    let p1 = Math.SQRT2 * x * p0;
    for (let m = 1; m < n; m++) { const p2 = Math.sqrt(2 / (m + 1)) * x * p1 - Math.sqrt(m / (m + 1)) * p0; p0 = p1; p1 = p2; }
    return p1;
  }

  // psi_0 .. psi_M at one point x
  function psiRow(x, M, out) {
    out[0] = PI_M14 * Math.exp(-x * x / 2);
    if (M >= 1) out[1] = Math.SQRT2 * x * out[0];
    for (let m = 1; m < M; m++) out[m + 1] = Math.sqrt(2 / (m + 1)) * x * out[m] - Math.sqrt(m / (m + 1)) * out[m - 1];
  }

  const turning = (n) => Math.sqrt(2 * n + 1);

  // probability of finding the particle in the classically forbidden region |x| > A (Simpson's rule)
  const forbCache = {};
  function forbidden(n) {
    if (forbCache[n] !== undefined) return forbCache[n];
    const A = turning(n), M = 4000, hi = A + 9, h = (hi - A) / M;
    let s = 0;
    for (let i = 0; i <= M; i++) {
      const f = psiN(A + i * h, n); const w = i === 0 || i === M ? 1 : i % 2 ? 4 : 2;
      s += w * f * f;
    }
    return (forbCache[n] = 2 * s * h / 3);
  }

  // largest value of |psi_n|^2 (sets the height of the plot in view 1)
  const peakCache = {};
  function peakDensity(n) {
    if (peakCache[n] !== undefined) return peakCache[n];
    const A = turning(n); let best = 0;
    for (let i = 0; i <= 2000; i++) { const f = psiN((i / 2000) * (A + 1), n); best = Math.max(best, f * f); }
    return (peakCache[n] = best);
  }

  // ---------- the superposition ----------

  let superCache = null;

  function getSuper(n, k) {
    const key = `${n}|${k}`;
    if (superCache && superCache.key === key) return superCache;
    const single = k <= 1e-9;
    const R = single ? 0 : Math.max(1, Math.ceil(5 * k));
    const mLo = Math.max(0, n - R), mHi = n + R, L = mHi - mLo + 1;
    const c = new Float64Array(L);
    let s = 0;
    for (let l = 0; l < L; l++) { const m = mLo + l; c[l] = single ? 1 : Math.exp(-((m - n) * (m - n)) / (4 * k * k)); s += c[l] * c[l]; }
    const norm = Math.sqrt(s); let meanE = 0;
    for (let l = 0; l < L; l++) { c[l] /= norm; meanE += c[l] * c[l] * (mLo + l + 0.5); }
    const X = Math.max(Math.sqrt(2 * mHi + 1) + 2.5, 6.5), NX = SUPER_NX, dx = (2 * X) / (NX - 1);
    const table = new Float64Array(L * NX), row = new Float64Array(mHi + 1);
    for (let i = 0; i < NX; i++) {
      psiRow(-X + i * dx, mHi, row);
      for (let l = 0; l < L; l++) table[l * NX + i] = row[mLo + l];
    }
    const S = { key, n, k, single, mLo, mHi, L, c, X, NX, dx, table, meanE, Ac: Math.sqrt(2 * meanE),
      re: new Float64Array(NX), im: new Float64Array(NX), dens: new Float64Array(NX), ymax: 0 };
    // the tallest the density ever gets (it repeats after half a period, mirrored), so the plot does not jump about
    let best = 0;
    const SAMPLES = single ? 1 : 40;
    for (let i = 0; i < SAMPLES; i++) { fieldAt(S, (i / SAMPLES) * Math.PI); for (let j = 0; j < NX; j++) best = Math.max(best, S.dens[j]); }
    S.ymax = best * 1.08;
    return (superCache = S);
  }

  // Psi(x,t) on the grid (the constant phase exp(-i t / 2) is dropped); fills S.re, S.im, S.dens
  function fieldAt(S, tt) {
    const { re, im, dens, NX, L, c, table, mLo } = S;
    re.fill(0); im.fill(0);
    for (let l = 0; l < L; l++) {
      const ph = (mLo + l - S.n) * tt, cr = c[l] * Math.cos(ph), ci = -c[l] * Math.sin(ph), o = l * NX;
      for (let i = 0; i < NX; i++) { const f = table[o + i]; re[i] += cr * f; im[i] += ci * f; }
    }
    for (let i = 0; i < NX; i++) dens[i] = re[i] * re[i] + im[i] * im[i];
  }

  function moments(S) {
    let m0 = 0, m1 = 0, m2 = 0;
    for (let i = 0; i < S.NX; i++) { const x = -S.X + i * S.dx, p = S.dens[i] * S.dx; m0 += p; m1 += x * p; m2 += x * x * p; }
    return { total: m0, mean: m1, sd: Math.sqrt(Math.max(0, m2 - m1 * m1)) };
  }

  // ---------- view ----------

  function etop(n) { return (n + 0.5) * 1.3 + 1.2; }                       // energy at the top of view 0

  function halfWidth(p) {
    const n = p.a;
    if (p.d === 0) return Math.sqrt(2 * etop(n));
    if (p.d === 1) return Math.max(3.6, turning(n) + 2.6);
    return Math.sqrt(2 * (n + 3 * p.b) + 1) + 2;
  }

  function calculateOptimalView(canvas, p) {
    const rect = canvas.getBoundingClientRect();
    const aspect = rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 1;
    return { centerX: 0, centerY: 0, scale: (2 * halfWidth(p)) / aspect };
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

  let rafId = null, clockStart = null, lastView = null;
  const now = () => (global.performance ? global.performance.now() : Date.now());
  function cleanup() { if (rafId !== null && global.cancelAnimationFrame) global.cancelAnimationFrame(rafId); rafId = null; }

  // a block of text on a translucent plate; shrinks the font if the longest line would not fit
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

  function xGrid(ctx, C, fs, x0, x1, pxPer, bx, yTop, yLine, yLabel) {
    const step = niceStep(x1 - x0, 8);
    ctx.lineWidth = 1; ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
    for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) {
      const px = Math.round(x * pxPer + bx) + 0.5;
      ctx.strokeStyle = C.grid; ctx.beginPath(); ctx.moveTo(px, yTop); ctx.lineTo(px, yLine); ctx.stroke();
      ctx.fillStyle = C.text; ctx.fillText(fmtTick(x, step), px, yLabel);
    }
    ctx.strokeStyle = C.axis; ctx.beginPath(); ctx.moveTo(0, yLine + 0.5); ctx.lineTo(width_of(ctx), yLine + 0.5); ctx.stroke();
  }
  function width_of(ctx) { return ctx.canvas.width; }

  function renderFrame(canvas, view) {
    const ctx = canvas.getContext("2d");
    const isDark = document.documentElement.classList.contains("theme-dark");
    const width = canvas.width, height = canvas.height, aspect = width / height;
    const C = isDark ? {
      bg: "#121212", grid: "rgba(255,255,255,0.08)", axis: "rgba(255,255,255,0.3)", text: "rgba(255,255,255,0.7)",
      wave: "#7dd3fc", waveFill: "rgba(125,211,252,0.30)", pot: "#f472b6", potFill: "rgba(244,114,182,0.26)",
      cl: "#fbbf24", level: "rgba(255,255,255,0.14)"
    } : {
      bg: "#ffffff", grid: "rgba(0,0,0,0.07)", axis: "rgba(0,0,0,0.3)", text: "rgba(0,0,0,0.62)",
      wave: "#1e3a8a", waveFill: "rgba(30,58,138,0.24)", pot: "#be185d", potFill: "rgba(190,24,93,0.20)",
      cl: "#d97706", level: "rgba(0,0,0,0.12)"
    };
    ctx.setLineDash([]); ctx.globalAlpha = 1; ctx.fillStyle = C.bg; ctx.fillRect(0, 0, width, height);
    const fs = Math.round(clamp(width / 68, 11, 17));
    ctx.font = `${fs}px sans-serif`; ctx.lineJoin = "round";
    const gap = Math.round(fs * 1.55), lw = Math.max(1.6, width / 560);
    const plotTop = height * 0.07, plotBottom = height * 0.86;
    const { a: n, b: k, c: cl, d: dview } = params;
    const A = turning(n), En = n + 0.5;

    // horizontal axis is the position x in every view
    view.scale = clamp(view.scale, 2 / aspect, (2 * XLIM) / aspect);
    view.centerX = clamp(view.centerX, -XLIM, XLIM); view.centerY = 0;
    const scaleX = view.scale * aspect, x0 = view.centerX - scaleX / 2, x1 = view.centerX + scaleX / 2;
    const pxPer = width / scaleX, bx = -x0 * pxPer;
    const X = (x) => x * pxPer + bx;
    const xAt = (px) => (px - bx) / pxPer;

    // ----- the text block is worked out first, so the curves can stay below it -----
    const lvl = `${t("ho_lbl_n", "Level n")} = ${n}    ${t("ho_lbl_e", "Energy E")} = n + ½ = ${En.toFixed(1)}`;
    let lines = [], S = null, tph = 0, mom = null;
    if (dview === 0) {
      lines = [lvl];
      if (cl) { lines.push(`${t("ho_lbl_turn", "Classical turning points")}: x = ±${A.toFixed(2)}`); lines.push(`${t("ho_lbl_forb", "Probability of being in the forbidden region")}: ${pct(forbidden(n))}`); }
      lines.push(cl ? t("ho_legend0_cl", "Blue: wave function ψ, drawn on its own level. Pink: where classical physics forbids it") : t("ho_legend0", "Blue: wave function ψ, drawn on its own energy level"));
    } else if (dview === 1) {
      lines = [lvl];
      if (cl) lines.push(`${t("ho_lbl_forb_q", "Quantum: probability of being in the forbidden region")}: ${pct(forbidden(n))}    ${t("ho_lbl_forb_c", "Classical: 0%")}`);
      lines.push(cl ? t("ho_legend1_cl", "Blue: quantum probability. Orange: classical probability (it lingers near the ends)") : t("ho_legend1", "Blue: the probability of finding the particle at each position"));
    } else {
      S = getSuper(n, k);
      const elapsed = Math.min((now() - clockStart) / 1000, PERIOD * PLAY_PERIODS);
      tph = (2 * Math.PI * elapsed) / PERIOD;
      fieldAt(S, tph); mom = moments(S);
      lines = [
        `${t("ho_lbl_n", "Level n")} = ${n}    ${t("ho_lbl_k", "Spread k")} = ${k.toFixed(1)}    ${t("ho_lbl_time", "Time")} = ${(elapsed % PERIOD / PERIOD).toFixed(2)} ${t("ho_lbl_period", "periods")}`,
        `${t("ho_lbl_center", "Packet centre")} ⟨x⟩ = ${f2(mom.mean)}    ${t("ho_lbl_width", "Width")} Δx = ${f2(mom.sd)}`,
        S.single ? t("ho_k0", "k = 0: a single level, so the density never changes") : `${t("ho_lbl_meanE", "Average energy")} ⟨E⟩ = ${S.meanE.toFixed(1)}    ${t("ho_lbl_nlev", "Levels mixed")}: ${S.L}`,
        cl ? t("ho_legend2_cl", "Blue: probability. Yellow dot: classical oscillator of the same energy") : t("ho_legend2", "Blue: the probability of finding the particle at each position")
      ];
    }
    const panelY = Math.round(fs * 1.5);
    const curveTop = Math.max(plotTop, panelY + (lines.length - 0.4) * gap + fs * 0.6);
    const drawPanel = () => { textPanel(ctx, lines, 12, panelY, gap, isDark, C.text, fs, width - 24); ctx.textBaseline = "alphabetic"; ctx.font = `${fs}px sans-serif`; };
    const clipPlot = (yTop, yBot) => { ctx.save(); ctx.beginPath(); ctx.rect(0, yTop, width, yBot - yTop); ctx.clip(); };

    if (dview === 0) {
      // ================= potential, levels and the wave function of level n =================
      const Etop = etop(n), plotH = plotBottom - curveTop;
      const yE = (e) => plotBottom - (e / Etop) * plotH;
      xGrid(ctx, C, fs, x0, x1, pxPer, bx, curveTop, plotBottom, plotBottom + fs + 4);
      ctx.fillStyle = C.text; ctx.textAlign = "center"; ctx.fillText(t("ho_axis_x", "Position x"), width / 2, plotBottom + 2 * fs + 10);
      clipPlot(curveTop, plotBottom + 1);
      // all the energy levels
      ctx.lineWidth = 1; ctx.strokeStyle = C.level;
      for (let m = 0; m + 0.5 <= Etop; m++) { if (m === n) continue; const y = Math.round(yE(m + 0.5)) + 0.5; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke(); }
      // the forbidden region: where the potential is higher than the energy
      const parab = (px) => yE(xAt(px) ** 2 / 2);
      if (cl) {
        ctx.fillStyle = C.potFill;
        [[1, X(A), width], [-1, 0, X(-A)]].forEach(([, pa, pb]) => {
          ctx.beginPath(); ctx.moveTo(pa, yE(En));
          for (let px = pa; px <= pb; px += 2) ctx.lineTo(px, parab(px));
          ctx.lineTo(pb, parab(pb)); ctx.lineTo(pb, yE(En)); ctx.closePath(); ctx.fill();
        });
        ctx.setLineDash([7, 6]); ctx.strokeStyle = C.pot; ctx.lineWidth = 1.5;
        [-A, A].forEach((xt) => { ctx.beginPath(); ctx.moveTo(Math.round(X(xt)) + 0.5, yE(En)); ctx.lineTo(Math.round(X(xt)) + 0.5, plotBottom); ctx.stroke(); });
        ctx.setLineDash([]);
      }
      // the potential
      ctx.strokeStyle = C.pot; ctx.lineWidth = lw * 1.3; ctx.beginPath();
      for (let px = 0; px <= width; px += 2) { const y = parab(px); px ? ctx.lineTo(px, y) : ctx.moveTo(px, y); }
      ctx.stroke();
      // the level of this state
      ctx.strokeStyle = C.cl; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, yE(En)); ctx.lineTo(width, yE(En)); ctx.stroke();
      // the wave function, drawn on its own level. Its height is only illustrative: the peak is drawn
      // 0.9 energy-steps high for small n and up to 2.5 for large n, so that fast wiggles stay readable
      const peakUnits = Math.min(2.5, 0.9 + 0.06 * Math.max(0, n - 5));
      const ampPx = (peakUnits / Math.sqrt(peakDensity(n))) * plotH / Etop, base = yE(En);
      ctx.beginPath(); ctx.moveTo(0, base);
      for (let px = 0; px <= width; px += 1) ctx.lineTo(px, base - psiN(xAt(px), n) * ampPx);
      ctx.lineTo(width, base); ctx.closePath(); ctx.fillStyle = C.waveFill; ctx.fill();
      ctx.beginPath();
      for (let px = 0; px <= width; px += 1) { const y = base - psiN(xAt(px), n) * ampPx; px ? ctx.lineTo(px, y) : ctx.moveTo(px, y); }
      ctx.strokeStyle = C.wave; ctx.lineWidth = lw; ctx.stroke();
      ctx.restore();
      ctx.font = `${fs}px sans-serif`; ctx.textBaseline = "bottom"; ctx.textAlign = "left";
      ctx.fillStyle = C.cl; ctx.fillText(`E = ${En.toFixed(1)}`, 8, yE(En) - 4);
      const xv = Math.sqrt(2 * Etop * 0.82);
      if (X(xv) < width - 8 && X(xv) > 80) { ctx.textAlign = "right"; ctx.fillStyle = C.pot; ctx.fillText(t("ho_lbl_v", "Potential V = ½x²"), X(xv) - 8, yE(Etop * 0.82)); }
      ctx.textBaseline = "alphabetic";
      drawPanel();
      return;
    }

    if (dview === 1) {
      // ================= probability: quantum against classical =================
      const ymax = peakDensity(n) * 1.12, plotH = plotBottom - curveTop;
      const yP = (p) => plotBottom - (p / ymax) * plotH;
      xGrid(ctx, C, fs, x0, x1, pxPer, bx, curveTop, plotBottom, plotBottom + fs + 4);
      ctx.fillStyle = C.text; ctx.textAlign = "center"; ctx.fillText(t("ho_axis_x", "Position x"), width / 2, plotBottom + 2 * fs + 10);
      const stepY = niceStep(ymax, 4); ctx.textAlign = "right";
      for (let p = stepY; p <= ymax; p += stepY) { const y = Math.round(yP(p)) + 0.5; ctx.strokeStyle = C.grid; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke(); ctx.fillStyle = C.text; ctx.fillText(fmtTick(p, stepY), width - 6, y - 4); }
      ctx.textAlign = "left"; ctx.fillStyle = C.text; ctx.fillText(t("ho_axis_p", "Probability density"), 8, plotBottom - 6);
      clipPlot(curveTop, plotBottom + 1);
      const ys = new Float64Array(width + 1);
      for (let px = 0; px <= width; px++) { const f = psiN(xAt(px), n); ys[px] = yP(f * f); }
      if (cl) {
        ctx.fillStyle = C.potFill;
        [[0, X(-A)], [X(A), width]].forEach(([pa, pb]) => { if (pb > pa) ctx.fillRect(pa, curveTop, pb - pa, plotH); });
        ctx.setLineDash([7, 6]); ctx.strokeStyle = C.pot; ctx.lineWidth = 1.5;
        [-A, A].forEach((xt) => { const px = Math.round(X(xt)) + 0.5; ctx.beginPath(); ctx.moveTo(px, curveTop); ctx.lineTo(px, plotBottom); ctx.stroke(); });
        ctx.setLineDash([]);
      }
      ctx.beginPath(); ctx.moveTo(0, plotBottom);
      for (let px = 0; px <= width; px++) ctx.lineTo(px, ys[px]);
      ctx.lineTo(width, plotBottom); ctx.closePath(); ctx.fillStyle = C.waveFill; ctx.fill();
      ctx.beginPath();
      for (let px = 0; px <= width; px++) px ? ctx.lineTo(px, ys[px]) : ctx.moveTo(px, ys[px]);
      ctx.strokeStyle = C.wave; ctx.lineWidth = lw * 1.2; ctx.stroke();
      if (cl) {
        ctx.beginPath(); ctx.strokeStyle = C.cl; ctx.lineWidth = lw * 1.2; let started = false;
        for (let px = 0; px <= width; px++) {
          const x = xAt(px); if (Math.abs(x) >= A) continue;
          const v = Math.min(1 / (Math.PI * Math.sqrt(A * A - x * x)), ymax * 50), y = yP(v);
          if (started) ctx.lineTo(px, y); else { ctx.moveTo(px, y); started = true; }
        }
        ctx.stroke();
      }
      ctx.restore();
      drawPanel();
      return;
    }

    // ================= time evolution of a superposition =================
    const plotH = plotBottom - curveTop;
    const ub = curveTop + 0.62 * plotH, bt = curveTop + 0.76 * plotH;
    xGrid(ctx, C, fs, x0, x1, pxPer, bx, curveTop, ub, ub + fs + 4);
    ctx.fillStyle = C.text; ctx.textAlign = "center"; ctx.fillText(t("ho_axis_x", "Position x"), width / 2, ub + 2 * fs + 10);
    const yD = (p) => ub - (p / S.ymax) * (ub - curveTop);
    clipPlot(curveTop, ub + 1);
    const dens = (px) => { const fi = (xAt(px) + S.X) / S.dx; if (fi < 0 || fi > S.NX - 1) return 0; const i = Math.floor(fi), u = fi - i; return S.dens[i] * (1 - u) + S.dens[Math.min(i + 1, S.NX - 1)] * u; };
    ctx.beginPath(); ctx.moveTo(0, ub);
    for (let px = 0; px <= width; px++) ctx.lineTo(px, yD(dens(px)));
    ctx.lineTo(width, ub); ctx.closePath(); ctx.fillStyle = C.waveFill; ctx.fill();
    ctx.beginPath();
    for (let px = 0; px <= width; px++) { const y = yD(dens(px)); px ? ctx.lineTo(px, y) : ctx.moveTo(px, y); }
    ctx.strokeStyle = C.wave; ctx.lineWidth = lw * 1.2; ctx.stroke();
    ctx.restore();
    if (cl) {
      const xc = S.Ac * Math.cos(tph), px = X(xc);
      ctx.strokeStyle = C.cl; ctx.lineWidth = 1.2; ctx.setLineDash([4, 5]); ctx.beginPath(); ctx.moveTo(px, curveTop); ctx.lineTo(px, ub); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = C.cl; ctx.beginPath(); ctx.arc(px, ub, Math.max(6, lw * 3.2), 0, Math.PI * 2); ctx.fill();
    }
    // the share of every level
    const cmax = Math.max(...Array.from(S.c, (v) => v * v)) * 1.12, bh = plotBottom - bt - fs * 1.2;
    const cm = (S.mLo + S.mHi) / 2, half = Math.max(S.L, 9) / 2, lo = Math.max(-0.5, cm - half), hi = lo + 2 * half;
    const bL = width * 0.05, bR = width * 0.95, unit = (bR - bL) / (hi - lo);
    const mX = (m) => bL + (m - lo) * unit;
    const stepM = Math.max(1, Math.round(niceStep(hi - lo, 8)));
    ctx.textAlign = "center"; ctx.lineWidth = 1;
    for (let m = Math.ceil(lo / stepM) * stepM; m <= hi; m += stepM) { if (m < 0) continue; ctx.strokeStyle = C.grid; ctx.beginPath(); ctx.moveTo(Math.round(mX(m)) + 0.5, bt + fs * 1.2); ctx.lineTo(Math.round(mX(m)) + 0.5, plotBottom); ctx.stroke(); ctx.fillStyle = C.text; ctx.fillText(String(m), mX(m), plotBottom + fs + 4); }
    ctx.fillText(t("ho_axis_m", "Level m"), width / 2, plotBottom + 2 * fs + 10);
    ctx.strokeStyle = C.axis; ctx.beginPath(); ctx.moveTo(bL - 6, plotBottom + 0.5); ctx.lineTo(bR + 6, plotBottom + 0.5); ctx.stroke();
    const bw = Math.min(unit * 0.8, width * 0.06);
    for (let l = 0; l < S.L; l++) {
      const m = S.mLo + l, h = (S.c[l] * S.c[l] / cmax) * bh;
      ctx.fillStyle = m === n ? C.cl : C.wave; ctx.globalAlpha = m === n ? 0.95 : 0.8;
      ctx.fillRect(mX(m) - bw / 2, plotBottom - h, bw, h);
    }
    ctx.globalAlpha = 1;
    textPanel(ctx, [t("ho_bars_title", "Share of each level")], 12, bt + fs * 0.4, gap, isDark, C.text, fs, width - 24);
    drawPanel();
  }

  function draw(canvas, view /*, subsampling */) {
    cleanup();
    fitCanvasToDisplay(canvas);
    lastView = view;
    if (clockStart === null) clockStart = now();
    const live = !!global.requestAnimationFrame;
    const frame = () => {
      renderFrame(canvas, lastView);
      const playing = params.d === 2 && (params.b > 1e-9 || params.c === 1) && (now() - clockStart) / 1000 < PERIOD * PLAY_PERIODS;
      rafId = live && playing ? global.requestAnimationFrame(frame) : null;
    };
    frame();
  }

  // ---------- interface expected by newtab.js ----------

  function getCurrentParams() { return { ...params }; }

  function setCustomParams(a, b, c, d, canvas) {
    params = normalize({ a, b, c, d });
    clockStart = now();
    return canvas ? calculateOptimalView(canvas, params) : undefined;
  }

  function randomize(canvas) {
    currentPresetIndex = presetRandomizer.next();
    params = normalize(PRESETS[currentPresetIndex]);
    randomizedParams = { ...params };
    clockStart = now();
    return calculateOptimalView(canvas, params);
  }

  function resetCustomParams() { params = { ...randomizedParams }; }
  function reset() { resetCustomParams(); clockStart = now(); }

  global.MathWonderSets = {
    ...(global.MathWonderSets || {}),
    Oscillator: {
      id: "Oscillator",
      get defaultView() { return calculateOptimalView(document.getElementById("mandelbrotCanvas"), params); },
      get currentNameKey() { return PRESETS[currentPresetIndex].nameKey; },
      draw, cleanup, randomize, reset, getCurrentParams, setCustomParams, resetCustomParams,
      explanationUrl: "/tools/physics-wonder-box/quantum-oscillator.html",
    }
  };
})(window);

(function registerQuantumTunneling(global) {
  // ---------------------------------------------------------------
  // Quantum tunnelling: a wave packet meets a barrier.
  //
  // Units: hbar = m = 1, so  i dpsi/dt = -1/2 d2psi/dx2 + V(x) psi.
  // The packet is a Gaussian (width sigma = 12) with central wave number k0 = sqrt(2 E), launched at x = -60.
  // The barrier has height V0 and width w, centred at x = 0 (edges slightly rounded).
  // Time evolution: split-step Fourier method (4096 points on [-150, 150]); the two ends of the box absorb the
  // waves that reach them.
  //
  // Exact transmission of a rectangular barrier at one energy E (used for comparison):
  //   E < V0 :  T = 1 / (1 + V0^2 sinh^2(kappa w) / (4 E (V0 - E))),   kappa = sqrt(2 (V0 - E))
  //   E > V0 :  T = 1 / (1 + V0^2 sin^2(q w)      / (4 E (E - V0))),   q     = sqrt(2 (E - V0))
  // A packet contains a range of energies, so its transmission is the average of T over that range.
  //
  // Parameters (these map to the four inputs a / b / c / d on the page)
  //   a  E     energy of the particle          (0.2 .. 8)
  //   b  V0    height of the barrier           (0.2 .. 8)
  //   c  w     width of the barrier            (0.2 .. 8)
  //   d  view  0 = probability density |psi|^2
  //            1 = the wave itself: Re psi and its envelope |psi|
  //            2 = the transmission probability as a function of energy
  // ---------------------------------------------------------------
  const N = 4096, L = 300, DX = L / N, SIGMA = 12, X0 = -60, DT = 0.04;
  const PLAY_SECONDS = 12;
  const E_AXIS_MAX = 8;
  const EDGE = 0.1;

  const PRESETS = [
    { a: 1.0, b: 2.0, c: 2.0, d: 0, nameKey: "tn_preset_wall"      },
    { a: 1.0, b: 2.0, c: 0.8, d: 0, nameKey: "tn_preset_thin"      },
    { a: 1.0, b: 2.0, c: 5.0, d: 0, nameKey: "tn_preset_thick"     },
    { a: 3.0, b: 2.0, c: 2.0, d: 0, nameKey: "tn_preset_above"     },
    { a: 3.2, b: 2.0, c: 2.0, d: 0, nameKey: "tn_preset_clear"     },
    { a: 1.0, b: 2.0, c: 2.0, d: 1, nameKey: "tn_preset_wave"      },
    { a: 1.0, b: 2.0, c: 2.0, d: 2, nameKey: "tn_preset_curve"     },
    { a: 0.4, b: 1.0, c: 1.5, d: 0, nameKey: "tn_preset_slow"      }
  ];

  const presetRandomizer = new TaboowRandomizer(PRESETS.length, 3);
  let currentPresetIndex = presetRandomizer.next();
  let params = normalize(PRESETS[currentPresetIndex]);
  let randomizedParams = { ...params };

  // ---------- helpers ----------

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function tenth(v, lo, hi, dflt) { return clamp(Math.round((isNaN(v) ? dflt : v) * 10) / 10, lo, hi); }

  function normalize(p) {
    return {
      a: tenth(parseFloat(p.a), 0.2, 8, 1),
      b: tenth(parseFloat(p.b), 0.2, 8, 2),
      c: tenth(parseFloat(p.c), 0.2, 8, 2),
      d: clamp(Math.round(isNaN(parseFloat(p.d)) ? 0 : parseFloat(p.d)), 0, 2)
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
  const fmtTick = (v, step) => (Math.abs(v) < step * 1e-6 ? "0" : step >= 1 ? String(Math.round(v)) : v.toFixed(Math.min(3, Math.ceil(-Math.log10(step)))));
  const pct = (x) => (100 * x).toFixed(1) + "%";

  // ---------- exact transmission ----------

  function transmission(E, V0, w) {
    if (E <= 0) return 0;
    if (Math.abs(E - V0) < 1e-9) return 1 / (1 + (V0 * w * w) / 2);
    if (E < V0) {
      const kappa = Math.sqrt(2 * (V0 - E)), s = Math.sinh(kappa * w);
      return 1 / (1 + (V0 * V0 * s * s) / (4 * E * (V0 - E)));
    }
    const q = Math.sqrt(2 * (E - V0)), s = Math.sin(q * w);
    return 1 / (1 + (V0 * V0 * s * s) / (4 * E * (E - V0)));
  }

  // average of T over the energies contained in the packet: |phi(k)|^2 ~ exp(-2 sigma^2 (k - k0)^2)
  function packetTransmission(E, V0, w) {
    const k0 = Math.sqrt(2 * E), width = 1 / (2 * SIGMA);
    let sum = 0, norm = 0;
    for (let i = -400; i <= 400; i++) {
      const k = k0 + (i / 400) * 6 * width;
      if (k <= 0) continue;
      const wgt = Math.exp(-((k - k0) * (k - k0)) / (2 * width * width));
      sum += wgt * transmission((k * k) / 2, V0, w); norm += wgt;
    }
    return sum / norm;
  }

  // ---------- the simulation ----------

  function fft(re, im, inverse) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { let tr = re[i]; re[i] = re[j]; re[j] = tr; tr = im[i]; im[i] = im[j]; im[j] = tr; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = ((inverse ? 2 : -2) * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang), half = len >> 1;
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < half; k++) {
          const a = i + k, b = a + half;
          const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
          re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
          const ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr;
        }
      }
    }
    if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
  }

  let sim = null;

  function makeSim(p) {
    const E = p.a, V0 = p.b, w = p.c, k0 = Math.sqrt(2 * E);
    const re = new Float64Array(N), im = new Float64Array(N);
    const halfRe = new Float64Array(N), halfIm = new Float64Array(N);    // exp(-i V dt/2 - gamma dt/2)
    const kinRe = new Float64Array(N), kinIm = new Float64Array(N);       // exp(-i k^2 dt/2)
    const V = new Float64Array(N), xs = new Float64Array(N);
    const norm = Math.pow(2 * Math.PI * SIGMA * SIGMA, -0.25);
    const xa = 0.8 * (L / 2);
    for (let j = 0; j < N; j++) {
      const x = -L / 2 + j * DX; xs[j] = x;
      const env = norm * Math.exp(-((x - X0) * (x - X0)) / (4 * SIGMA * SIGMA));
      re[j] = env * Math.cos(k0 * x); im[j] = env * Math.sin(k0 * x);
      V[j] = V0 * 0.5 * (Math.tanh((x + w / 2) / EDGE) - Math.tanh((x - w / 2) / EDGE));
      const gamma = Math.abs(x) > xa ? 0.08 * Math.pow((Math.abs(x) - xa) / (L / 2 - xa), 2) : 0;
      const damp = Math.exp(-gamma * DT / 2);
      halfRe[j] = damp * Math.cos(V[j] * DT / 2); halfIm[j] = -damp * Math.sin(V[j] * DT / 2);
      const kk = ((2 * Math.PI) / L) * (j < N / 2 ? j : j - N);
      kinRe[j] = Math.cos((kk * kk * DT) / 2); kinIm[j] = -Math.sin((kk * kk * DT) / 2);
    }
    const tEnd = (Math.abs(X0) + 75) / k0 + 12 + w / k0;
    return { key: `${p.a}|${p.b}|${p.c}`, E, V0, w, k0, re, im, halfRe, halfIm, kinRe, kinIm, V, xs, tEnd, time: 0, steps: 0 };
  }

  function step(s) {
    const { re, im, halfRe, halfIm, kinRe, kinIm } = s;
    for (let j = 0; j < N; j++) { const a = re[j], b = im[j]; re[j] = a * halfRe[j] - b * halfIm[j]; im[j] = a * halfIm[j] + b * halfRe[j]; }
    fft(re, im, false);
    for (let j = 0; j < N; j++) { const a = re[j], b = im[j]; re[j] = a * kinRe[j] - b * kinIm[j]; im[j] = a * kinIm[j] + b * kinRe[j]; }
    fft(re, im, true);
    for (let j = 0; j < N; j++) { const a = re[j], b = im[j]; re[j] = a * halfRe[j] - b * halfIm[j]; im[j] = a * halfIm[j] + b * halfRe[j]; }
    s.time += DT; s.steps++;
  }

  function advanceTo(s, target, maxSteps) {
    let n = 0;
    while (s.time < Math.min(target, s.tEnd) && n < maxSteps) { step(s); n++; }
  }

  // probability on the left of, inside, and on the right of the barrier
  function regions(s) {
    let left = 0, mid = 0, right = 0;
    const a = -s.w / 2 - 1, b = s.w / 2 + 1;
    for (let j = 0; j < N; j++) {
      const p = (s.re[j] * s.re[j] + s.im[j] * s.im[j]) * DX, x = s.xs[j];
      if (x < a) left += p; else if (x > b) right += p; else mid += p;
    }
    return { left, mid, right };
  }

  // ---------- view ----------
  // Views 0 and 1: horizontal axis is position x. View 2: horizontal axis is the energy.

  function calculateOptimalView(canvas, p) {
    const rect = canvas.getBoundingClientRect();
    const aspect = rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 1;
    if (p.d === 2) return { centerX: E_AXIS_MAX / 2, centerY: 0, scale: (E_AXIS_MAX * 1.04) / aspect };
    return { centerX: 0, centerY: 0, scale: 225 / aspect };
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

  function textPanel(ctx, lines, x, y, gap, isDark, textColor, boldFrom) {
    ctx.textAlign = "left"; ctx.textBaseline = "middle";
    let w = 0; lines.forEach((l) => { w = Math.max(w, ctx.measureText(l).width); });
    ctx.fillStyle = isDark ? "rgba(18,18,18,0.82)" : "rgba(255,255,255,0.86)";
    ctx.fillRect(x - 8, y - gap * 0.6, w + 16, lines.length * gap + gap * 0.2);
    ctx.fillStyle = textColor;
    lines.forEach((l, i) => ctx.fillText(l, x, y + i * gap));
  }

  function renderFrame(canvas, view) {
    const ctx = canvas.getContext("2d");
    const isDark = document.documentElement.classList.contains("theme-dark");
    const width = canvas.width, height = canvas.height, aspect = width / height;
    const C = isDark ? {
      bg: "#121212", grid: "rgba(255,255,255,0.08)", axis: "rgba(255,255,255,0.3)", text: "rgba(255,255,255,0.7)",
      wave: "#7dd3fc", waveFill: "rgba(125,211,252,0.35)", barrier: "rgba(244,114,182,0.30)", barrierLine: "#f472b6", energy: "#fbbf24", env: "rgba(255,255,255,0.45)"
    } : {
      bg: "#ffffff", grid: "rgba(0,0,0,0.07)", axis: "rgba(0,0,0,0.3)", text: "rgba(0,0,0,0.62)",
      wave: "#1e3a8a", waveFill: "rgba(30,58,138,0.28)", barrier: "rgba(190,24,93,0.22)", barrierLine: "#be185d", energy: "#d97706", env: "rgba(0,0,0,0.4)"
    };
    ctx.setLineDash([]); ctx.globalAlpha = 1; ctx.fillStyle = C.bg; ctx.fillRect(0, 0, width, height);
    const fs = Math.round(clamp(width / 68, 11, 17));
    ctx.font = `${fs}px sans-serif`; ctx.lineJoin = "round";
    const gap = Math.round(fs * 1.55), lw = Math.max(1.6, width / 560);
    const plotTop = height * 0.07, plotBottom = height * 0.86, plotH = plotBottom - plotTop;
    const { a: E, b: V0, c: w } = params;
    const kind = E < V0 ? t("tn_below", "E < V₀: a classical ball would always bounce back") : E > V0 ? t("tn_above", "E > V₀: a classical ball would always go over") : t("tn_equal", "E = V₀");
    const Tpack = packetTransmission(E, V0, w);

    if (params.d === 2) {
      // ================= transmission probability against energy =================
      view.scale = clamp(view.scale, 0.8 / aspect, (E_AXIS_MAX * 2) / aspect);
      view.centerX = clamp(view.centerX, 0, E_AXIS_MAX);
      const scaleX = view.scale * aspect, x0 = view.centerX - scaleX / 2, x1 = view.centerX + scaleX / 2;
      const pxPer = width / scaleX, bx = -x0 * pxPer, ay = -plotH, by = plotBottom;
      ctx.lineWidth = 1; ctx.strokeStyle = C.grid; ctx.fillStyle = C.text; ctx.textBaseline = "alphabetic"; ctx.textAlign = "center";
      const stepX = niceStep(scaleX, 8);
      for (let x = Math.ceil(Math.max(0, x0) / stepX) * stepX; x <= x1; x += stepX) {
        const px = Math.round(x * pxPer + bx) + 0.5; ctx.beginPath(); ctx.moveTo(px, plotTop); ctx.lineTo(px, plotBottom); ctx.stroke(); ctx.fillText(fmtTick(x, stepX), px, plotBottom + fs + 4);
      }
      ctx.fillText(t("tn_axis_e", "Energy of the particle E"), width / 2, plotBottom + 2 * fs + 10);
      ctx.textAlign = "right";
      for (let y = 0; y <= 1.0001; y += 0.25) {
        const py = Math.round(y * ay + by) + 0.5; ctx.strokeStyle = y === 0 ? C.axis : C.grid; ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(width, py); ctx.stroke();
        ctx.fillText(`${Math.round(y * 100)}%`, width - 6, py - 4);
      }
      // classical answer: a step at E = V0
      ctx.setLineDash([8, 6]); ctx.strokeStyle = C.axis; ctx.lineWidth = 1.6; ctx.beginPath();
      const pV = V0 * pxPer + bx;
      ctx.moveTo(0, by); ctx.lineTo(pV, by); ctx.lineTo(pV, by + ay); ctx.lineTo(width, by + ay); ctx.stroke(); ctx.setLineDash([]);
      // the quantum answer
      ctx.beginPath(); ctx.strokeStyle = C.wave; ctx.lineWidth = lw * 1.2;
      let started = false;
      for (let px = 0; px <= width; px += 2) {
        const e = (px - bx) / pxPer; if (e <= 0.005) continue;
        const py = by + transmission(e, V0, w) * ay;
        if (started) ctx.lineTo(px, py); else { ctx.moveTo(px, py); started = true; }
      }
      ctx.stroke();
      // where the particle is now
      const pE = E * pxPer + bx, pT = by + transmission(E, V0, w) * ay;
      const spread = Math.sqrt(2 * E) / (2 * SIGMA);
      ctx.fillStyle = isDark ? "rgba(251,191,36,0.35)" : "rgba(217,119,6,0.3)"; ctx.fillRect(pE - spread * pxPer, plotTop, 2 * spread * pxPer, plotH);
      ctx.fillStyle = C.energy; ctx.beginPath(); ctx.arc(pE, pT, Math.max(6, lw * 3), 0, Math.PI * 2); ctx.fill();
      if (sim && sim.key === `${params.a}|${params.b}|${params.c}` && sim.time >= sim.tEnd) {
        const r = regions(sim); ctx.strokeStyle = C.barrierLine; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.arc(pE, by + r.right * ay, Math.max(9, lw * 4.5), 0, Math.PI * 2); ctx.stroke();
      }
      const lines = [
        `E = ${E.toFixed(1)}   V₀ = ${V0.toFixed(1)}   w = ${w.toFixed(1)}`,
        kind,
        `${t("tn_t_single", "Exact transmission at this one energy")}: ${pct(transmission(E, V0, w))}`,
        `${t("tn_t_packet", "Averaged over the energies in the wave packet")}: ${pct(Tpack)}`,
        t("tn_legend_curve", "Blue curve: quantum. Dashed: classical (all or nothing). Yellow band: the packet's energies.")
      ];
      textPanel(ctx, lines, 12, Math.round(fs * 1.5), gap, isDark, C.text);
      ctx.textBaseline = "alphabetic";
      return;
    }

    // ================= the wave packet and the barrier =================
    view.scale = clamp(view.scale, 20 / aspect, 400 / aspect);
    view.centerX = clamp(view.centerX, -150, 150);
    const scaleX = view.scale * aspect, x0 = view.centerX - scaleX / 2, x1 = view.centerX + scaleX / 2;
    const pxPer = width / scaleX, bx = -x0 * pxPer;
    const X = (x) => x * pxPer + bx;
    const peak = 1 / (SIGMA * Math.sqrt(2 * Math.PI));
    const E_TOP = 8.6;                                                   // energy at the top of the plot
    const yE = (e) => plotBottom - (e / E_TOP) * plotH;

    ctx.lineWidth = 1; ctx.strokeStyle = C.grid; ctx.fillStyle = C.text; ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
    const stepX = niceStep(scaleX, 8);
    for (let x = Math.ceil(x0 / stepX) * stepX; x <= x1; x += stepX) {
      const px = Math.round(X(x)) + 0.5; ctx.beginPath(); ctx.moveTo(px, plotTop); ctx.lineTo(px, plotBottom); ctx.stroke(); ctx.fillText(fmtTick(x, stepX), px, plotBottom + fs + 4);
    }
    ctx.fillText(t("tn_axis_x", "Position x"), width / 2, plotBottom + 2 * fs + 10);
    ctx.strokeStyle = C.axis; ctx.beginPath(); ctx.moveTo(0, plotBottom + 0.5); ctx.lineTo(width, plotBottom + 0.5); ctx.stroke();

    // the barrier (its height is drawn on the energy scale), and the energy of the particle
    ctx.fillStyle = C.barrier; ctx.fillRect(X(-w / 2), yE(V0), X(w / 2) - X(-w / 2), plotBottom - yE(V0));
    ctx.strokeStyle = C.barrierLine; ctx.lineWidth = 2; ctx.strokeRect(X(-w / 2), yE(V0), X(w / 2) - X(-w / 2), plotBottom - yE(V0));
    ctx.setLineDash([9, 6]); ctx.strokeStyle = C.energy; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.moveTo(0, yE(E)); ctx.lineTo(width, yE(E)); ctx.stroke(); ctx.setLineDash([]);
    ctx.textAlign = "left"; ctx.fillStyle = C.energy; ctx.textBaseline = "bottom";
    ctx.fillText(`E = ${E.toFixed(1)}`, 8, yE(E) - 4);
    ctx.fillStyle = C.barrierLine; ctx.fillText(`V₀ = ${V0.toFixed(1)}`, Math.min(width - 90, X(w / 2) + 8), yE(V0) - 4);
    ctx.textBaseline = "alphabetic";

    // the wave packet, drawn above the bottom of the plot (its own scale)
    const s = sim;
    const base = plotBottom, amp = plotH * 0.20;
    if (params.d === 0) {
      ctx.beginPath(); ctx.moveTo(0, base);
      for (let px = 0; px <= width; px += 1) {
        const x = (px - bx) / pxPer, j = clamp(Math.round((x + L / 2) / DX), 0, N - 1);
        const p = s.re[j] * s.re[j] + s.im[j] * s.im[j];
        ctx.lineTo(px, base - (p / peak) * amp);
      }
      ctx.lineTo(width, base); ctx.closePath(); ctx.fillStyle = C.waveFill; ctx.fill();
      ctx.strokeStyle = C.wave; ctx.lineWidth = lw; ctx.stroke();
    } else {
      const mid = plotBottom - plotH * 0.20, a2 = plotH * 0.17 / Math.sqrt(peak);
      ctx.strokeStyle = C.env; ctx.lineWidth = 1.2; ctx.beginPath();
      for (let px = 0; px <= width; px += 2) { const x = (px - bx) / pxPer, j = clamp(Math.round((x + L / 2) / DX), 0, N - 1); const A = Math.hypot(s.re[j], s.im[j]); px ? ctx.lineTo(px, mid - A * a2) : ctx.moveTo(px, mid - A * a2); }
      ctx.stroke(); ctx.beginPath();
      for (let px = 0; px <= width; px += 2) { const x = (px - bx) / pxPer, j = clamp(Math.round((x + L / 2) / DX), 0, N - 1); const A = Math.hypot(s.re[j], s.im[j]); px ? ctx.lineTo(px, mid + A * a2) : ctx.moveTo(px, mid + A * a2); }
      ctx.stroke();
      ctx.beginPath(); ctx.strokeStyle = C.wave; ctx.lineWidth = lw;
      for (let px = 0; px <= width; px += 1) { const x = (px - bx) / pxPer, j = clamp(Math.round((x + L / 2) / DX), 0, N - 1); px ? ctx.lineTo(px, mid - s.re[j] * a2) : ctx.moveTo(px, mid - s.re[j] * a2); }
      ctx.stroke();
    }

    const r = regions(s);
    const done = s.time >= s.tEnd;
    const lines = [
      `E = ${E.toFixed(1)}   V₀ = ${V0.toFixed(1)}   w = ${w.toFixed(1)}`,
      kind,
      done
        ? `${t("tn_final_r", "Bounced back")}: ${pct(r.left)}    ${t("tn_final_t", "Passed through")}: ${pct(r.right)}`
        : `${t("tn_left_now", "Left of the barrier (incoming and reflected)")}: ${pct(r.left)}    ${t("tn_right_now", "Already beyond it")}: ${pct(r.right)}`,
      `${t("tn_t_theory", "Exact theory, averaged over the packet's energies")}: ${pct(Tpack)}`
    ];
    textPanel(ctx, lines, 12, Math.round(fs * 1.5), gap, isDark, C.text);
    ctx.textBaseline = "alphabetic";
  }

  function draw(canvas, view /*, subsampling */) {
    cleanup();
    fitCanvasToDisplay(canvas);
    lastView = view;
    const key = `${params.a}|${params.b}|${params.c}`;
    if (!sim || sim.key !== key) { sim = makeSim(params); clockStart = now(); }
    if (clockStart === null) clockStart = now();
    const live = !!global.requestAnimationFrame;
    const frame = () => {
      const tSec = (now() - clockStart) / 1000;
      advanceTo(sim, (tSec / PLAY_SECONDS) * sim.tEnd, live ? 40 : Infinity);   // catch up in small bites when animating
      renderFrame(canvas, lastView);
      rafId = live && sim.time < sim.tEnd ? global.requestAnimationFrame(frame) : null;
    };
    frame();
  }

  // ---------- interface expected by newtab.js ----------

  function getCurrentParams() { return { ...params }; }

  function setCustomParams(a, b, c, d, canvas) {
    params = normalize({ a, b, c, d });
    clockStart = now(); sim = null;
    return canvas ? calculateOptimalView(canvas, params) : undefined;
  }

  function randomize(canvas) {
    currentPresetIndex = presetRandomizer.next();
    params = normalize(PRESETS[currentPresetIndex]);
    randomizedParams = { ...params };
    clockStart = now(); sim = null;
    return calculateOptimalView(canvas, params);
  }

  function resetCustomParams() { params = { ...randomizedParams }; }
  function reset() { resetCustomParams(); clockStart = now(); sim = null; }

  global.MathWonderSets = {
    ...(global.MathWonderSets || {}),
    Tunnel: {
      id: "Tunnel",
      get defaultView() { return calculateOptimalView(document.getElementById("mandelbrotCanvas"), params); },
      get currentNameKey() { return PRESETS[currentPresetIndex].nameKey; },
      draw, cleanup, randomize, reset, getCurrentParams, setCustomParams, resetCustomParams,
      explanationUrl: "/tools/physics-wonder-box/quantum-tunnelling.html",
    }
  };
})(window);

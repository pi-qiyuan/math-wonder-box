(function registerParticleInBox(global) {
  // ---------------------------------------------------------------
  // A particle in a square box (infinite square well), side L = 1.
  //
  // Stationary states:   psi(x, y) = 2 sin(nx pi x) sin(ny pi y),   nx, ny = 1, 2, 3 ...
  // Energies:            E = nx^2 + ny^2   (in units of hbar^2 pi^2 / (2 m L^2))
  // Superposition of two states A and B (time evolution, relative phase only):
  //   psi(t) = ( psi_A + psi_B * exp(-i dE w0 t) ) / sqrt(2),    dE = E_B - E_A
  // so |psi|^2 = ( psi_A^2 + psi_B^2 + 2 psi_A psi_B cos(dE w0 t) ) / 2 sloshes back and forth.
  // The time axis is only illustrative: w0 is chosen so that one back-and-forth takes 5 seconds.
  //
  // Parameters (these map to the four inputs a / b / c / d on the page)
  //   a  nx       quantum number along x      (1 .. 40)
  //   b  ny       quantum number along y      (1 .. 40)
  //   c  mix      0 = a single state; otherwise superpose it with a partner state:
  //                 1 = (nx+1, ny)   2 = (nx, ny+1)   3 = (ny, nx), or (nx+1, ny+1) if they are equal
  //                 4 = (nx+1, ny+1)
  //   d  view     0 = wave function (colour = phase, brightness = size)
  //               1 = probability density |psi|^2
  //               2 = the plane of quantum numbers (which states have which energy)
  // ---------------------------------------------------------------
  const LIMITS = { nMin: 1, nMax: 40, mixMax: 4 };
  const BEAT_SECONDS = 5;
  const SCALE_DEFAULT = 1.25;     // visible height, in box sides
  const PLANE_MIN = 10, PLANE_MAX = 42;

  const PRESETS = [
    { a: 1,  b: 1, c: 0, d: 0, nameKey: "pib_preset_ground"     },
    { a: 3,  b: 2, c: 0, d: 0, nameKey: "pib_preset_standing"   },
    { a: 4,  b: 3, c: 0, d: 1, nameKey: "pib_preset_cloud"      },
    { a: 1,  b: 1, c: 1, d: 1, nameKey: "pib_preset_slosh"      },
    { a: 1,  b: 2, c: 3, d: 1, nameKey: "pib_preset_degenerate" },
    { a: 12, b: 9, c: 0, d: 1, nameKey: "pib_preset_high"       },
    { a: 5,  b: 5, c: 0, d: 2, nameKey: "pib_preset_plane"      },
    { a: 2,  b: 1, c: 4, d: 1, nameKey: "pib_preset_diagonal"   }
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
      a: clamp(Math.round(isNaN(a) ? 1 : a), LIMITS.nMin, LIMITS.nMax),
      b: clamp(Math.round(isNaN(b) ? 1 : b), LIMITS.nMin, LIMITS.nMax),
      c: clamp(Math.round(isNaN(c) ? 0 : c), 0, LIMITS.mixMax),
      d: clamp(Math.round(isNaN(d) ? 0 : d), 0, 2)
    };
  }

  function t(key, fallback) {
    try {
      const msg = global.chrome && global.chrome.i18n && global.chrome.i18n.getMessage(key);
      return msg || fallback;
    } catch (e) { return fallback; }
  }

  const energy = (nx, ny) => nx * nx + ny * ny;

  // the second state of a superposition, or null
  function partnerOf(p) {
    const nx = p.a, ny = p.b;
    switch (p.c) {
      case 1: return [nx + 1, ny];
      case 2: return [nx, ny + 1];
      case 3: return nx === ny ? [nx + 1, ny + 1] : [ny, nx];
      case 4: return [nx + 1, ny + 1];
      default: return null;
    }
  }

  // all states (i, j) with i^2 + j^2 = E, i, j >= 1
  function statesWithEnergy(E) {
    const out = [];
    for (let i = 1; i * i < E; i++) {
      const j2 = E - i * i, j = Math.round(Math.sqrt(j2));
      if (j >= 1 && j * j === j2) out.push([i, j]);
    }
    return out;
  }

  const countBelow = (E) => {
    let c = 0;
    for (let i = 1; i * i < E; i++) for (let j = 1; i * i + j * j < E; j++) c++;
    return c;
  };

  // ---------- colour ----------

  function hslToRgb(h, s, l, out, o) {
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const hp = h * 6;
    const x = c * (1 - Math.abs((hp % 2) - 1));
    let r = 0, g = 0, b = 0;
    if (hp < 1) { r = c; g = x; } else if (hp < 2) { r = x; g = c; } else if (hp < 3) { g = c; b = x; }
    else if (hp < 4) { g = x; b = c; } else if (hp < 5) { r = x; b = c; } else { r = c; b = x; }
    const m = l - c / 2;
    out[o] = (r + m) * 255; out[o + 1] = (g + m) * 255; out[o + 2] = (b + m) * 255; out[o + 3] = 255;
  }

  // a dark-to-bright palette for probability (black, indigo, magenta, orange, pale yellow)
  const STOPS = [[0, 0, 4], [40, 11, 84], [138, 34, 106], [237, 105, 37], [252, 255, 164]];
  const PALETTE = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const f = (i / 255) * (STOPS.length - 1), k = Math.min(STOPS.length - 2, Math.floor(f)), u = f - k;
    for (let c = 0; c < 3; c++) PALETTE[i * 3 + c] = STOPS[k][c] * (1 - u) + STOPS[k + 1][c] * u;
  }

  // ---------- sampling the wave function ----------

  function sinTable(n, R) {
    const tab = new Float64Array(R);
    for (let i = 0; i < R; i++) tab[i] = Math.sin((n * Math.PI * (i + 0.5)) / R);
    return tab;
  }

  // fills re, im (R*R) with psi at time tSec; returns the maximum possible |psi| for colour scaling
  function sampleWave(p, partner, R, tSec, re, im) {
    const sxA = sinTable(p.a, R), syA = sinTable(p.b, R);
    if (!partner) {
      for (let j = 0; j < R; j++) for (let i = 0; i < R; i++) { re[j * R + i] = 2 * sxA[i] * syA[j]; im[j * R + i] = 0; }
      return 2;
    }
    const sxB = sinTable(partner[0], R), syB = sinTable(partner[1], R);
    const dE = energy(partner[0], partner[1]) - energy(p.a, p.b);
    const phi = dE === 0 ? 0 : ((2 * Math.PI) / (BEAT_SECONDS * Math.abs(dE))) * dE * tSec;   // dE * w0 * t
    const cs = Math.cos(phi), sn = Math.sin(phi), k = Math.SQRT1_2;
    for (let j = 0; j < R; j++) {
      for (let i = 0; i < R; i++) {
        const a = 2 * sxA[i] * syA[j], b = 2 * sxB[i] * syB[j];
        re[j * R + i] = (a + b * cs) * k;
        im[j * R + i] = -b * sn * k;
      }
    }
    return 2 * Math.SQRT2;
  }

  // ---------- view ----------
  // The box has side 1 and is centred at the origin; view.scale is the visible height in box sides.

  function calculateOptimalView() { return { centerX: 0, centerY: 0, scale: SCALE_DEFAULT }; }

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
  let offscreen = null;
  let clockStart = null;
  let lastView = null;
  let lastKey = "";

  const now = () => (global.performance ? global.performance.now() : Date.now());

  function cleanup() {
    if (rafId !== null && global.cancelAnimationFrame) global.cancelAnimationFrame(rafId);
    rafId = null;
  }

  function outlineText(ctx, text, x, y, fill, stroke) {
    ctx.lineWidth = 3; ctx.strokeStyle = stroke; ctx.strokeText(text, x, y);
    ctx.fillStyle = fill; ctx.fillText(text, x, y);
  }

  function renderFrame(canvas, view, tSec) {
    const ctx = canvas.getContext("2d");
    const isDark = document.documentElement.classList.contains("theme-dark");
    const width = canvas.width, height = canvas.height, aspect = width / height;
    const bg = isDark ? "#121212" : "#ffffff";
    const text = isDark ? "rgba(255,255,255,0.7)" : "rgba(0,0,0,0.62)";
    const halo = isDark ? "rgba(0,0,0,0.65)" : "rgba(255,255,255,0.85)";
    ctx.setLineDash([]); ctx.globalAlpha = 1;
    ctx.fillStyle = bg; ctx.fillRect(0, 0, width, height);
    const fs = Math.round(clamp(width / 68, 11, 17));
    ctx.font = `${fs}px sans-serif`;
    ctx.lineJoin = "round";
    const gap = Math.round(fs * 1.55);
    const partner = partnerOf(params);
    const E_A = energy(params.a, params.b);
    const E_B = partner ? energy(partner[0], partner[1]) : null;

    const lines = [];
    if (params.d === 2) {
      // ================= the plane of quantum numbers =================
      const maxN = Math.max(params.a, params.b, partner ? partner[0] : 0, partner ? partner[1] : 0);
      const M = clamp(maxN + 3, PLANE_MIN, PLANE_MAX);
      const plotL = width * 0.10, plotB = height * 0.86, plotT = height * 0.08;
      const cell = Math.min((width * 0.85 - plotL) / (M + 1), (plotB - plotT) / (M + 1));
      const X = (n) => plotL + n * cell, Y = (n) => plotB - n * cell;
      ctx.lineWidth = 1; ctx.strokeStyle = isDark ? "rgba(255,255,255,0.3)" : "rgba(0,0,0,0.3)";
      ctx.beginPath(); ctx.moveTo(X(0), Y(0)); ctx.lineTo(X(M + 0.6), Y(0)); ctx.moveTo(X(0), Y(0)); ctx.lineTo(X(0), Y(M + 0.6)); ctx.stroke();
      ctx.fillStyle = text; ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
      const tickStep = M > 20 ? 5 : 2;
      for (let n = tickStep; n <= M; n += tickStep) { ctx.fillText(String(n), X(n), Y(0) + fs + 4); ctx.textAlign = "right"; ctx.fillText(String(n), X(0) - 8, Y(n) + fs * 0.35); ctx.textAlign = "center"; }
      ctx.fillText("nx", X(M + 0.6), Y(0) + fs + 4);
      ctx.textAlign = "right"; ctx.fillText("ny", X(0) - 8, Y(M + 0.6) + fs * 0.35);

      // the chosen energy: a quarter circle of radius sqrt(E)
      const same = statesWithEnergy(E_A);
      const lowerCount = countBelow(E_A);
      ctx.strokeStyle = isDark ? "#f472b6" : "#be185d"; ctx.lineWidth = 2; ctx.setLineDash([8, 6]);
      ctx.beginPath(); ctx.arc(X(0), Y(0), Math.sqrt(E_A) * cell, -Math.PI / 2, 0); ctx.stroke(); ctx.setLineDash([]);
      if (partner) {
        ctx.strokeStyle = isDark ? "#fbbf24" : "#d97706"; ctx.lineWidth = 1.6; ctx.setLineDash([3, 5]);
        ctx.beginPath(); ctx.arc(X(0), Y(0), Math.sqrt(E_B) * cell, -Math.PI / 2, 0); ctx.stroke(); ctx.setLineDash([]);
      }
      const r0 = Math.max(2.5, cell * 0.16);
      for (let i = 1; i <= M; i++) {
        for (let j = 1; j <= M; j++) {
          const e = energy(i, j);
          const isSame = e === E_A, isLower = e < E_A;
          ctx.fillStyle = isSame ? (isDark ? "#f472b6" : "#be185d") : isLower ? (isDark ? "#7dd3fc" : "#1e3a8a") : (isDark ? "rgba(255,255,255,0.2)" : "rgba(0,0,0,0.2)");
          ctx.beginPath(); ctx.arc(X(i), Y(j), isSame ? r0 * 1.7 : r0, 0, Math.PI * 2); ctx.fill();
        }
      }
      const mark = (n1, n2, color) => { ctx.strokeStyle = color; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.arc(X(n1), Y(n2), r0 * 3, 0, Math.PI * 2); ctx.stroke(); };
      mark(params.a, params.b, isDark ? "#ffffff" : "#000000");
      if (partner) mark(partner[0], partner[1], isDark ? "#fbbf24" : "#d97706");

      lines.push(`${t("pib_state", "State")} (nx, ny) = (${params.a}, ${params.b})`);
      lines.push(`E = ${params.a}² + ${params.b}² = ${E_A}`);
      lines.push(`${t("pib_same_energy", "States with the same energy")}: ${same.map(([i, j]) => `(${i},${j})`).join(" ")}  →  ${t("pib_degeneracy", "degeneracy")} ${same.length}`);
      lines.push(`${t("pib_lower", "States with lower energy")}: ${lowerCount}`);
      if (partner) lines.push(`${t("pib_partner", "Partner state")} (${partner[0]}, ${partner[1]}): E = ${E_B}`);
      ctx.textAlign = "left"; ctx.textBaseline = "middle";
      let boxW = 0; lines.forEach((l) => { boxW = Math.max(boxW, ctx.measureText(l).width); });
      const px0 = Math.min(width * 0.36, width - boxW - 30), py0 = plotT - 4;
      ctx.fillStyle = isDark ? "rgba(18,18,18,0.88)" : "rgba(255,255,255,0.9)";
      ctx.fillRect(px0 - 10, py0, boxW + 20, lines.length * gap + 14);
      ctx.strokeStyle = isDark ? "rgba(255,255,255,0.25)" : "rgba(0,0,0,0.2)"; ctx.lineWidth = 1;
      ctx.strokeRect(px0 - 10, py0, boxW + 20, lines.length * gap + 14);
      ctx.fillStyle = text;
      lines.forEach((l, i) => ctx.fillText(l, px0, py0 + 7 + gap * (i + 0.5)));
      ctx.textBaseline = "alphabetic";
      return;
    }

    // ================= wave function / probability in the box =================
    view.scale = clamp(view.scale, 0.3, 4);
    view.centerX = clamp(view.centerX, -2, 2);
    view.centerY = clamp(view.centerY, -2, 2);
    const scaleX = view.scale * aspect;
    const left = ((-0.5 - view.centerX) / scaleX) * width + width / 2, right = ((0.5 - view.centerX) / scaleX) * width + width / 2;
    const top = ((-0.5 - view.centerY) / view.scale) * height + height / 2, bottom = ((0.5 - view.centerY) / view.scale) * height + height / 2;

    const maxN = Math.max(params.a, params.b, partner ? partner[0] : 0, partner ? partner[1] : 0);
    const R = clamp(maxN * 12, 180, 420);
    const re = new Float64Array(R * R), im = new Float64Array(R * R);
    const peak = sampleWave(params, partner, R, tSec, re, im);

    if (!offscreen) offscreen = document.createElement("canvas");
    offscreen.width = R; offscreen.height = R;
    const octx = offscreen.getContext("2d");
    const img = octx.createImageData(R, R);
    const px = img.data;
    const peak2 = peak * peak;
    for (let k = 0; k < R * R; k++) {
      const o = k * 4;
      if (params.d === 0) {                                    // colour = phase, brightness = size
        const mag = Math.hypot(re[k], im[k]) / peak;
        let h = Math.atan2(im[k], re[k]) / (2 * Math.PI);
        if (h < 0) h += 1;
        hslToRgb(h, 0.9, 0.04 + 0.56 * Math.pow(Math.min(1, mag), 0.8), px, o);
      } else {                                                 // probability density
        const p = (re[k] * re[k] + im[k] * im[k]) / peak2;
        const idx = Math.round(255 * Math.pow(Math.min(1, p), 0.55)) * 3;
        px[o] = PALETTE[idx]; px[o + 1] = PALETTE[idx + 1]; px[o + 2] = PALETTE[idx + 2]; px[o + 3] = 255;
      }
    }
    octx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
    ctx.drawImage(offscreen, left, top, right - left, bottom - top);
    ctx.lineWidth = 2; ctx.strokeStyle = isDark ? "rgba(255,255,255,0.7)" : "rgba(0,0,0,0.6)";
    ctx.strokeRect(left, top, right - left, bottom - top);

    // a colour key (top right)
    ctx.textAlign = "center"; ctx.textBaseline = "top";
    if (params.d === 0) {
      const wr = Math.max(22, Math.min(width, height) * 0.04), wx = width - wr - 14, wy = wr + 16;
      const tmp = new Uint8ClampedArray(4);
      for (let a = 0; a < 90; a++) {
        hslToRgb(a / 90, 0.9, 0.5, tmp, 0);
        ctx.beginPath(); ctx.moveTo(wx, wy);
        ctx.arc(wx, wy, wr, (-a / 90) * 2 * Math.PI, (-(a + 1.3) / 90) * 2 * Math.PI, true);
        ctx.closePath(); ctx.fillStyle = `rgb(${tmp[0]},${tmp[1]},${tmp[2]})`; ctx.fill();
      }
      outlineText(ctx, t("pib_phase", "phase"), wx, wy + wr + 6, text, halo);
    } else {
      const bw = Math.max(90, width * 0.11), bh = Math.max(10, height * 0.014), bx0 = width - bw - 14, by0 = 18;
      for (let i = 0; i < bw; i++) {
        const idx = Math.round(255 * Math.pow(i / (bw - 1), 1)) * 3;
        ctx.fillStyle = `rgb(${PALETTE[idx]},${PALETTE[idx + 1]},${PALETTE[idx + 2]})`;
        ctx.fillRect(bx0 + i, by0, 1.5, bh);
      }
      ctx.textAlign = "right";
      outlineText(ctx, t("pib_prob_key", "low  ←  probability  →  high"), width - 14, by0 + bh + 6, text, halo);
    }

    // text, top left
    ctx.textAlign = "left"; ctx.textBaseline = "middle";
    if (!partner) {
      lines.push(`${t("pib_state", "State")} (nx, ny) = (${params.a}, ${params.b})`);
      lines.push(`E = ${params.a}² + ${params.b}² = ${E_A}   (${t("pib_unit", "unit ħ²π²/2mL²")})`);
      lines.push(`${t("pib_nodes", "Nodal lines, where the particle is never found")}: ${params.a - 1} ${t("pib_vertical", "vertical")}, ${params.b - 1} ${t("pib_horizontal", "horizontal")}`);
    } else {
      const dE = E_B - E_A;
      lines.push(`${t("pib_state_a", "State A")} (${params.a}, ${params.b}): E = ${E_A}    ${t("pib_state_b", "State B")} (${partner[0]}, ${partner[1]}): E = ${E_B}`);
      lines.push(dE === 0
        ? t("pib_degenerate_note", "Same energy (degenerate): the pattern does not change with time")
        : `ΔE = ${Math.abs(dE)}  →  ${t("pib_beat", "the probability sloshes to and fro, once every")} ${BEAT_SECONDS} ${t("pib_seconds", "s (illustrative)")}`);
      if (dE !== 0) lines.push(`t = ${(tSec % BEAT_SECONDS).toFixed(1)} s`);
    }
    lines.forEach((l, i) => outlineText(ctx, l, 12, Math.round(fs * 1.5) + i * gap, text, halo));
    ctx.textBaseline = "alphabetic";
  }

  function draw(canvas, view /*, subsampling */) {
    cleanup();
    fitCanvasToDisplay(canvas);
    lastView = view;
    const partner = partnerOf(params);
    const animated = params.d !== 2 && partner && energy(partner[0], partner[1]) !== energy(params.a, params.b);
    const key = `${params.a}|${params.b}|${params.c}|${params.d}`;
    if (key !== lastKey) { lastKey = key; clockStart = now(); }
    if (clockStart === null) clockStart = now();
    const frame = () => {
      const tSec = (now() - clockStart) / 1000;
      renderFrame(canvas, lastView, animated ? tSec : 0);
      if (animated && global.requestAnimationFrame) rafId = global.requestAnimationFrame(frame);
      else rafId = null;
    };
    frame();
  }

  // ---------- interface expected by newtab.js ----------

  function getCurrentParams() { return { ...params }; }

  function setCustomParams(a, b, c, d, canvas) {
    params = normalize({ a, b, c, d });
    clockStart = now();
    return canvas ? calculateOptimalView() : undefined;
  }

  function randomize() {
    currentPresetIndex = presetRandomizer.next();
    params = normalize(PRESETS[currentPresetIndex]);
    randomizedParams = { ...params };
    clockStart = now();
    return calculateOptimalView();
  }

  function resetCustomParams() { params = { ...randomizedParams }; }

  function reset() {
    resetCustomParams();
    clockStart = now();
  }

  global.MathWonderSets = {
    ...(global.MathWonderSets || {}),
    Box: {
      id: "Box",
      get defaultView() { return calculateOptimalView(); },
      get currentNameKey() { return PRESETS[currentPresetIndex].nameKey; },
      draw, cleanup, randomize, reset, getCurrentParams, setCustomParams, resetCustomParams,
      explanationUrl: "/tools/physics-wonder-box/particle-in-box.html",
    }
  };
})(window);

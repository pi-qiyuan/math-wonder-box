(function registerEField(global) {
  // ---------------------------------------------------------------
  // Electric field lines and equipotentials of a few charges.
  //
  // The charges are long straight wires that run perpendicular to the page, so the page shows a cross-section and the world
  // is two-dimensional: a charge q gives the field  E = q (r - r_i) / |r - r_i|^2  (it falls off like 1/r, not 1/r^2)
  // and the potential  phi = -q ln|r - r_i|.  The reason for this choice is that in two dimensions "the lines are denser where
  // the field is stronger" is exactly true: every charge q sends out N0 * |q| lines, each carrying the same share of flux.
  //
  // Field lines are followed with a 4th-order Runge-Kutta scheme from small circles around the charges, equally spaced in
  // angle. Equipotentials are contour lines of phi (marching squares) at equal steps of potential.
  // View 2 releases small positive test charges at rest: "blue" ones move in a very sticky medium (velocity = field), so
  // they follow the field lines; "orange" ones move freely (acceleration = field, mass 1), velocity Verlet with a softened core.
  //
  // Parameters (these map to the four inputs a / b / c / d on the page)
  //   a  setup   1 one positive charge        2 a positive and a negative charge (+1 and -Q)
  //              3 two positive charges (+1 and +Q)    4 three in a row (+1, -Q, +1)
  //              5 four on a square (+1, -Q, +1, -Q)   6 a +Q in the middle with four -1 around it
  //   b  d       distance between neighbouring charges (2 .. 10)
  //   c  Q       the size of one charge, see the list above (1 .. 4)
  //   d  view    0 = field lines and equipotentials    1 = strength of the field, and the points where it is zero
  //              2 = release small test charges
  // ---------------------------------------------------------------
  const N0 = 12;                 // field lines per unit of charge
  const R_FAR = 150, R_END = 0.1; // lines are followed out to R_FAR, and end when they come within R_END of an opposite charge
  const RHO0 = 0.03;             // lines start on a circle of this radius around a charge (the smaller, the more exactly each line carries the same flux)
  const JIGGLE = 0.0087;         // all start angles are turned by half a degree, so that no line runs exactly along a symmetry axis into a saddle point
  const DPHI = 0.25;             // potential step between neighbouring equipotentials, in units of the largest charge
  const NEAR = 0.25;             // equipotentials are not drawn closer than this to a charge (there they would pile up, and the grid is too coarse)
  const SOFT = 0.15;             // softening length of the force for the free test charges
  const T_END = 70, PLAY_RATE = 10, RING_R = 0.9, N_TEST = 12;

  const PRESETS = [
    { a: 1, b: 6, c: 1, d: 0, nameKey: "ef_preset_single"  },
    { a: 2, b: 6, c: 1, d: 0, nameKey: "ef_preset_dipole"  },
    { a: 2, b: 6, c: 2, d: 0, nameKey: "ef_preset_stronger" },
    { a: 3, b: 6, c: 1, d: 0, nameKey: "ef_preset_like"    },
    { a: 5, b: 6, c: 1, d: 0, nameKey: "ef_preset_square"  },
    { a: 6, b: 6, c: 4, d: 0, nameKey: "ef_preset_atom"    },
    { a: 3, b: 8, c: 2, d: 1, nameKey: "ef_preset_null"    },
    { a: 2, b: 6, c: 1, d: 2, nameKey: "ef_preset_release" }
  ];

  const presetRandomizer = new TaboowRandomizer(PRESETS.length, 3);
  let currentPresetIndex = presetRandomizer.next();
  let params = normalize(PRESETS[currentPresetIndex]);
  let randomizedParams = { ...params };

  // ---------- helpers (function declarations: normalize() runs while this file is still initialising) ----------

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function num(v, dflt) { const x = parseFloat(v); return isNaN(x) ? dflt : x; }
  function normalize(p) {
    return { a: clamp(Math.round(num(p.a, 2)), 1, 6), b: clamp(Math.round(num(p.b, 6)), 2, 10),
      c: clamp(Math.round(num(p.c, 1)), 1, 4), d: clamp(Math.round(num(p.d, 0)), 0, 2) };
  }
  function t(key, fallback) {
    try { const msg = global.chrome && global.chrome.i18n && global.chrome.i18n.getMessage(key); return msg || fallback; } catch (e) { return fallback; }
  }
  function fmt(s, args) { return s.replace(/\{(\d)\}/g, (m, i) => String(args[+i])); }
  function niceStep(range, target) {
    const rough = range / target, pow = Math.pow(10, Math.floor(Math.log10(rough))), f = rough / pow;
    return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * pow;
  }
  const now = () => (global.performance ? global.performance.now() : Date.now());

  // ---------- the physics ----------

  function chargesOf(p) {
    const b = p.b, c = p.c;
    switch (p.a) {
      case 1: return [{ x: 0, y: 0, q: 1 }];
      case 2: return [{ x: -b / 2, y: 0, q: 1 }, { x: b / 2, y: 0, q: -c }];
      case 3: return [{ x: -b / 2, y: 0, q: 1 }, { x: b / 2, y: 0, q: c }];
      case 4: return [{ x: -b, y: 0, q: 1 }, { x: 0, y: 0, q: -c }, { x: b, y: 0, q: 1 }];
      case 5: return [{ x: -b / 2, y: b / 2, q: 1 }, { x: b / 2, y: b / 2, q: -c }, { x: b / 2, y: -b / 2, q: 1 }, { x: -b / 2, y: -b / 2, q: -c }];
      default: return [{ x: 0, y: 0, q: c }, { x: b, y: 0, q: -1 }, { x: 0, y: b, q: -1 }, { x: -b, y: 0, q: -1 }, { x: 0, y: -b, q: -1 }];
    }
  }

  let FX = 0, FY = 0;
  function field(ch, x, y) {
    let ex = 0, ey = 0;
    for (let i = 0; i < ch.length; i++) { const c = ch[i], dx = x - c.x, dy = y - c.y, r2 = dx * dx + dy * dy; ex += (c.q * dx) / r2; ey += (c.q * dy) / r2; }
    FX = ex; FY = ey;
  }
  function potential(ch, x, y) {
    let s = 0;
    for (let i = 0; i < ch.length; i++) { const c = ch[i], dx = x - c.x, dy = y - c.y; s -= 0.5 * c.q * Math.log(dx * dx + dy * dy); }
    return s;
  }
  // force and potential energy of the free test charges (softened, so that nothing blows up at a charge)
  function softField(ch, x, y) {
    let ex = 0, ey = 0;
    for (let i = 0; i < ch.length; i++) { const c = ch[i], dx = x - c.x, dy = y - c.y, r2 = dx * dx + dy * dy + SOFT * SOFT; ex += (c.q * dx) / r2; ey += (c.q * dy) / r2; }
    FX = ex; FY = ey;
  }
  function softPotential(ch, x, y) {
    let s = 0;
    for (let i = 0; i < ch.length; i++) { const c = ch[i], dx = x - c.x, dy = y - c.y; s -= 0.5 * c.q * Math.log(dx * dx + dy * dy + SOFT * SOFT); }
    return s;
  }

  // ---------- field lines ----------

  let DX = 0, DY = 0;
  // follow a field line from (x0, y0); dir = +1 goes with the field (from a positive charge), -1 against it (from a negative one)
  function trace(ch, x0, y0, dir) {
    const pts = [x0, y0]; let x = x0, y = y0, end = "stuck", endIdx = -1;
    const unit = (px, py) => { field(ch, px, py); const m = Math.sqrt(FX * FX + FY * FY); if (m < 1e-12) return false; DX = (dir * FX) / m; DY = (dir * FY) / m; return true; };
    for (let it = 0; it < 20000; it++) {
      let dmin = Infinity;
      for (let j = 0; j < ch.length; j++) {
        const c = ch[j], d = Math.hypot(x - c.x, y - c.y);
        if (d < dmin) dmin = d;
        if (it > 0 && d < R_END && c.q * dir < 0) { end = dir > 0 ? "neg" : "pos"; endIdx = j; pts.push(c.x, c.y); return { pts, end, endIdx }; }
      }
      if (x * x + y * y > R_FAR * R_FAR) { end = "far"; break; }
      const h = clamp(0.25 * dmin, 0.01, 0.12);
      if (!unit(x, y)) break; const k1x = DX, k1y = DY;
      if (!unit(x + 0.5 * h * k1x, y + 0.5 * h * k1y)) break; const k2x = DX, k2y = DY;
      if (!unit(x + 0.5 * h * k2x, y + 0.5 * h * k2y)) break; const k3x = DX, k3y = DY;
      if (!unit(x + h * k3x, y + h * k3y)) break; const k4x = DX, k4y = DY;
      x += (h / 6) * (k1x + 2 * k2x + 2 * k3x + k4x); y += (h / 6) * (k1y + 2 * k2y + 2 * k3y + k4y);
      pts.push(x, y);
    }
    return { pts, end, endIdx };
  }

  function buildCache(p) {
    const ch = chargesOf(p), lines = [], st = { nOut: 0, toNeg: 0, toFar: 0, fromFar: 0, perNeg: ch.map(() => 0) };
    ch.forEach((c, i) => {
      if (c.q > 0) {
        const n = Math.round(N0 * c.q); st.nOut += n;
        for (let k = 0; k < n; k++) {
          const th = (2 * Math.PI * (k + 0.5)) / n + JIGGLE, L = trace(ch, c.x + RHO0 * Math.cos(th), c.y + RHO0 * Math.sin(th), 1);
          L.pts.unshift(c.x, c.y); L.src = i; L.kind = L.end === "neg" ? "conn" : "out"; lines.push(L);
          if (L.end === "neg") { st.toNeg++; st.perNeg[L.endIdx]++; } else if (L.end === "far") st.toFar++;
        }
      }
    });
    ch.forEach((c, j) => {
      if (c.q < 0) {
        const n = Math.round(N0 * -c.q);
        for (let k = 0; k < n; k++) {      // lines that come in from far away (those that come from a + charge are already drawn)
          const th = (2 * Math.PI * (k + 0.5)) / n + JIGGLE, L = trace(ch, c.x + RHO0 * Math.cos(th), c.y + RHO0 * Math.sin(th), -1);
          if (L.end !== "far") continue;
          const rev = []; for (let i = L.pts.length - 2; i >= 0; i -= 2) rev.push(L.pts[i], L.pts[i + 1]);
          rev.push(c.x, c.y); lines.push({ pts: rev, end: "neg", endIdx: j, kind: "in", src: -1 }); st.fromFar++;
        }
      }
    });
    return { key: `${p.a}|${p.b}|${p.c}`, ch, lines, st, qmax: Math.max(...ch.map((c) => Math.abs(c.q))), nulls: null };
  }

  let cache = null;
  function getCache() { const key = `${params.a}|${params.b}|${params.c}`; if (!cache || cache.key !== key) cache = buildCache(params); return cache; }

  // points where the field is zero: local minima of |E| on a grid, refined with Newton's method
  function findNulls(ch) {
    const M = 161, L = 20, h = (2 * L) / (M - 1), mag = new Float64Array(M * M);
    for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) { field(ch, -L + i * h + 1e-7, -L + j * h + 1e-7); mag[j * M + i] = Math.hypot(FX, FY); }
    const out = [];
    for (let j = 1; j < M - 1; j++) for (let i = 1; i < M - 1; i++) {
      const v = mag[j * M + i]; let isMin = v < 0.5;
      for (let dj = -1; dj <= 1 && isMin; dj++) for (let di = -1; di <= 1; di++) if ((di || dj) && mag[(j + dj) * M + i + di] < v) { isMin = false; break; }
      if (!isMin) continue;
      let x = -L + i * h, y = -L + j * h, ok = false;
      for (let it = 0; it < 40; it++) {
        let ex = 0, ey = 0, a = 0, b = 0, d = 0;
        for (const c of ch) { const dx = x - c.x, dy = y - c.y, r2 = dx * dx + dy * dy, r4 = r2 * r2; ex += (c.q * dx) / r2; ey += (c.q * dy) / r2; a += (c.q * (r2 - 2 * dx * dx)) / r4; b += (-2 * c.q * dx * dy) / r4; d += (c.q * (r2 - 2 * dy * dy)) / r4; }
        const det = a * d - b * b; if (Math.abs(det) < 1e-14) break;
        const sx = (d * ex - b * ey) / det, sy = (-b * ex + a * ey) / det; x -= sx; y -= sy;
        if (Math.hypot(sx, sy) < 1e-13) { ok = true; break; }
      }
      if (!ok || Math.abs(x) > 25 || Math.abs(y) > 25) continue;
      field(ch, x, y); if (Math.hypot(FX, FY) > 1e-8) continue;
      let near = Infinity; for (const c of ch) near = Math.min(near, Math.hypot(x - c.x, y - c.y)); if (near < 0.25) continue;
      if (out.every((q) => Math.hypot(q.x - x, q.y - y) > 0.05)) out.push({ x, y });
    }
    return out.sort((p, q) => p.x - q.x || p.y - q.y);
  }

  // ---------- equipotentials (marching squares, one pass over the cells) ----------

  function contours(ch, xmin, ymin, W, N, step) {
    const h = W / N, v = new Float64Array((N + 1) * (N + 1)), all = [], zero = [];
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) v[j * (N + 1) + i] = potential(ch, xmin + i * h + 1e-9, ymin + j * h + 1e-9);
    const px = [0, 0, 0, 0], py = [0, 0, 0, 0];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const v00 = v[j * (N + 1) + i], v10 = v[j * (N + 1) + i + 1], v11 = v[(j + 1) * (N + 1) + i + 1], v01 = v[(j + 1) * (N + 1) + i];
      const lo = Math.min(v00, v10, v11, v01), hi = Math.max(v00, v10, v11, v01);
      let skip = false; for (const c of ch) if (Math.hypot(xmin + (i + 0.5) * h - c.x, ymin + (j + 0.5) * h - c.y) < NEAR + h) { skip = true; break; }
      if (skip) continue;
      const m0 = Math.ceil(lo / step), m1 = Math.floor(hi / step), x0 = xmin + i * h, y0 = ymin + j * h;
      for (let m = m0; m <= m1; m++) {
        const L = m * step; let n = 0;
        const edge = (va, vb, ax, ay, bx, by) => { if ((va - L) * (vb - L) < 0) { const s = (L - va) / (vb - va); px[n] = ax + s * (bx - ax); py[n] = ay + s * (by - ay); n++; } };
        edge(v00, v10, x0, y0, x0 + h, y0); edge(v10, v11, x0 + h, y0, x0 + h, y0 + h); edge(v01, v11, x0, y0 + h, x0 + h, y0 + h); edge(v00, v01, x0, y0, x0, y0 + h);
        const dst = m === 0 ? zero : all;
        if (n === 2) dst.push(px[0], py[0], px[1], py[1]);
        else if (n === 4) { dst.push(px[0], py[0], px[1], py[1], px[2], py[2], px[3], py[3]); }
      }
    }
    return { all, zero };
  }

  // ---------- test charges ----------

  function distToPolyline(pts, x, y) {
    let best = Infinity;
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const ax = pts[i], ay = pts[i + 1], bx = pts[i + 2], by = pts[i + 3], vx = bx - ax, vy = by - ay, L2 = vx * vx + vy * vy;
      let s = L2 > 0 ? ((x - ax) * vx + (y - ay) * vy) / L2 : 0; s = clamp(s, 0, 1);
      const d = Math.hypot(x - (ax + s * vx), y - (ay + s * vy)); if (d < best) best = d;
    }
    return best;
  }

  function makeSim2(ch) {
    const c0 = ch[0], A = [], B = [];
    for (let k = 0; k < N_TEST; k++) {
      const th = (2 * Math.PI * (k + 0.5)) / N_TEST, x = c0.x + RING_R * Math.cos(th), y = c0.y + RING_R * Math.sin(th), ref = trace(ch, x, y, 1).pts;
      A.push({ x, y, t: 0, alive: true, trail: [x, y], lx: x, ly: y, dev: 0, ref });
      B.push({ x, y, vx: 0, vy: 0, t: 0, alive: true, trail: [x, y], lx: x, ly: y, dev: 0, ref, e0: softPotential(ch, x, y), drift: 0, ke: 0 });
    }
    return { A, B, time: 0, done: false };
  }
  function nearestNeg(ch, x, y) { let d = Infinity; for (const c of ch) if (c.q < 0) d = Math.min(d, Math.hypot(x - c.x, y - c.y)); return d; }
  function record(p, ch) {
    if (Math.hypot(p.x - p.lx, p.y - p.ly) >= 0.05) { p.trail.push(p.x, p.y); p.lx = p.x; p.ly = p.y; if (p.x * p.x + p.y * p.y < 144) p.dev = Math.max(p.dev, distToPolyline(p.ref, p.x, p.y)); }   // only what is in view (radius 12) counts
  }
  function advance2(s, ch, target) {
    for (const p of s.A) {
      while (p.alive && p.t < target) {
        field(ch, p.x, p.y); const sp = Math.hypot(FX, FY);
        let dmin = Infinity; for (const c of ch) dmin = Math.min(dmin, Math.hypot(p.x - c.x, p.y - c.y));
        const dt = Math.min(0.05, (0.15 * dmin) / Math.max(sp, 1e-9), target - p.t);
        const k1x = FX, k1y = FY; field(ch, p.x + 0.5 * dt * k1x, p.y + 0.5 * dt * k1y); const k2x = FX, k2y = FY;
        field(ch, p.x + 0.5 * dt * k2x, p.y + 0.5 * dt * k2y); const k3x = FX, k3y = FY; field(ch, p.x + dt * k3x, p.y + dt * k3y);
        p.x += (dt / 6) * (k1x + 2 * k2x + 2 * k3x + FX); p.y += (dt / 6) * (k1y + 2 * k2y + 2 * k3y + FY); p.t += dt;
        record(p, ch);
        if (nearestNeg(ch, p.x, p.y) < R_END || p.x * p.x + p.y * p.y > R_FAR * R_FAR) { p.alive = false; p.trail.push(p.x, p.y); }
      }
    }
    for (const p of s.B) {
      while (p.alive && p.t < target) {
        const dt = Math.min(0.002, target - p.t);
        softField(ch, p.x, p.y); const ax = FX, ay = FY;
        p.x += p.vx * dt + 0.5 * ax * dt * dt; p.y += p.vy * dt + 0.5 * ay * dt * dt;
        softField(ch, p.x, p.y); p.vx += 0.5 * (ax + FX) * dt; p.vy += 0.5 * (ay + FY) * dt; p.t += dt;
        const ke = 0.5 * (p.vx * p.vx + p.vy * p.vy); p.drift = Math.max(p.drift, Math.abs(ke + softPotential(ch, p.x, p.y) - p.e0)); p.ke = Math.max(p.ke, ke);
        record(p, ch);
        if (nearestNeg(ch, p.x, p.y) < 0.2 || p.x * p.x + p.y * p.y > R_FAR * R_FAR) { p.alive = false; p.trail.push(p.x, p.y); }
      }
    }
    s.time = target; if (target >= T_END || (s.A.every((p) => !p.alive) && s.B.every((p) => !p.alive))) s.done = true;
  }

  let sim2 = null, clockStart = null, rafId = null, lastView = null;
  function restart() { sim2 = null; clockStart = now(); }

  // ---------- view ----------

  function calculateOptimalView() { return { centerX: 0, centerY: 0, scale: 24 }; }

  function fitCanvasToDisplay(canvas) {
    const rect = canvas.getBoundingClientRect(), ratio = global.devicePixelRatio || 1;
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

  const LUT = (function () {
    const stops = [[0, 0, 0, 4], [0.22, 40, 11, 84], [0.45, 159, 42, 99], [0.7, 245, 125, 21], [1, 252, 255, 164]], out = new Uint8Array(256 * 3);
    for (let i = 0; i < 256; i++) {
      const u = i / 255; let k = 0; while (k < stops.length - 2 && u > stops[k + 1][0]) k++;
      const a = stops[k], b = stops[k + 1], f = (u - a[0]) / (b[0] - a[0]);
      for (let c = 0; c < 3; c++) out[3 * i + c] = Math.round(a[c + 1] + (b[c + 1] - a[c + 1]) * f);
    }
    return out;
  })();

  let offCanvas = null, offData = null;
  const HM = 256;
  function heatImage(ch, xmin, ymax, W) {
    if (!offCanvas) { offCanvas = global.document.createElement("canvas"); offCanvas.width = HM; offCanvas.height = HM; }
    const octx = offCanvas.getContext("2d"); if (!offData) offData = octx.createImageData(HM, HM);
    const px = offData.data;
    for (let j = 0; j < HM; j++) for (let i = 0; i < HM; i++) {
      field(ch, xmin + ((i + 0.5) / HM) * W + 1e-9, ymax - ((j + 0.5) / HM) * W + 1e-9);
      const u = clamp((Math.log10(Math.hypot(FX, FY) + 1e-9) + 1.3) / 2.2, 0, 1), c = 3 * Math.round(u * 255), o = 4 * (j * HM + i);
      px[o] = LUT[c]; px[o + 1] = LUT[c + 1]; px[o + 2] = LUT[c + 2]; px[o + 3] = 255;
    }
    octx.putImageData(offData, 0, 0);
    return offCanvas;
  }

  function renderFrame(canvas, view, subsampling) {
    const ctx = canvas.getContext("2d");
    const isDark = document.documentElement.classList.contains("theme-dark");
    const width = canvas.width, height = canvas.height;
    const C = isDark ? {
      bg: "#121212", grid: "rgba(255,255,255,0.08)", axis: "rgba(255,255,255,0.3)", text: "rgba(255,255,255,0.7)",
      line: "#7dd3fc", equi: "#fbbf24", plus: "#f472b6", minus: "#818cf8", dot: "#7dd3fc", free: "#fbbf24"
    } : {
      bg: "#ffffff", grid: "rgba(0,0,0,0.07)", axis: "rgba(0,0,0,0.3)", text: "rgba(0,0,0,0.62)",
      line: "#1e3a8a", equi: "#d97706", plus: "#be185d", minus: "#4338ca", dot: "#1e3a8a", free: "#d97706"
    };
    ctx.setLineDash([]); ctx.globalAlpha = 1; ctx.fillStyle = C.bg; ctx.fillRect(0, 0, width, height);
    const fs = Math.round(clamp(width / 68, 11, 17));
    ctx.font = `${fs}px sans-serif`; ctx.lineJoin = "round"; ctx.lineCap = "round";
    const gap = Math.round(fs * 1.55), lw = Math.max(1.6, width / 560);
    const plotTop = height * 0.07, plotBottom = height * 0.86;
    const p = params, ca = getCache(), ch = ca.ch, vw = p.d;
    const cfgName = t("ef_cfg" + p.a, ["", "One positive charge", "A positive and a negative charge", "Two positive charges", "Three in a row", "Four on a square", "One positive, four negative"][p.a]);
    const head = `${t("ef_lbl_cfg", "Setup")}: ${cfgName}    ${t("ef_lbl_d", "Spacing d")} = ${p.b}    ${t("ef_lbl_q", "Charge Q")} = ${p.c}`;
    const lines = [head];
    // the world window shown in the square map
    view.scale = clamp(view.scale, 2, 80); view.centerX = clamp(view.centerX, -60, 60); view.centerY = clamp(view.centerY, -60, 60);
    const Wd = view.scale, xmin = view.centerX - Wd / 2, ymin = view.centerY - Wd / 2, ymax = ymin + Wd;

    if (vw === 2) {
      if (!sim2) sim2 = makeSim2(ch);
      const target = Math.min(T_END, ((now() - clockStart) / 1000) * PLAY_RATE);
      if (!sim2.done) advance2(sim2, ch, target);
    }
    const s2 = vw === 2 ? sim2 : null;

    if (vw === 0) {
      lines.push(fmt(t("ef_fmt_lines", "{0} field lines: {1} join a negative charge, {2} run off, {3} come from far away"), [ca.st.nOut + ca.st.fromFar, ca.st.toNeg, ca.st.toFar, ca.st.fromFar]));
      lines.push(t("ef_legend0", "Blue: field lines (the arrow shows which way a positive charge is pushed). Orange: equipotentials, equal potential steps"));
    } else if (vw === 1) {
      if (!ca.nulls) ca.nulls = findNulls(ch);
      lines.push(ca.nulls.length ? `${t("ef_lbl_null", "Points where the field is zero")}: ${ca.nulls.slice(0, 3).map((q) => `(${q.x.toFixed(2)}, ${q.y.toFixed(2)})`).join("  ")}` : t("ef_lbl_nonull", "No point where the field is zero"));
      lines.push(t("ef_legend1", "Colour: strength of the field (brighter is stronger). Circles: points where the field is zero"));
    } else {
      let drift = 0, ke = 1e-12, dev = 0; for (const q of s2.B) { drift = Math.max(drift, q.drift); ke = Math.max(ke, q.ke); dev = Math.max(dev, q.dev); }
      const pc = (100 * drift) / ke;
      lines.push(`${t("ef_lbl_time", "Time")} t = ${s2.time.toFixed(0)} / ${T_END}    ${fmt(t("ef_fmt_energy", "Energy of the orange ones changes by at most {0} %"), [pc < 0.01 ? "<0.01" : pc.toFixed(2)])}`);
      lines.push(t("ef_legend2a", "Blue: a very sticky medium (speed = field), so they follow the field lines"));
      lines.push(fmt(t("ef_legend2b", "Orange: no friction, they speed up and leave the field lines (up to {0} away)"), [dev.toFixed(1)]));
    }
    const panelY = Math.round(fs * 1.5), curveTop = Math.max(plotTop, panelY + (lines.length - 0.4) * gap + fs * 0.6), plotH = plotBottom - curveTop;
    const S = Math.min(plotH, width - 16), mx = (width - S) / 2, my = curveTop + (plotH - S) / 2;
    const X = (x) => mx + ((x - xmin) / Wd) * S, Y = (y) => my + ((ymax - y) / Wd) * S, pxPerUnit = S / Wd;
    ctx.save(); ctx.beginPath(); ctx.rect(mx, my, S, S); ctx.clip();

    if (vw === 1) { ctx.imageSmoothingEnabled = true; ctx.drawImage(heatImage(ch, xmin, ymax, Wd), mx, my, S, S); }

    // equipotentials
    if (vw === 0) {
      const N = subsampling > 1 ? 110 : 220, cs = contours(ch, xmin, ymin, Wd, N, DPHI * ca.qmax);
      const stroke = (arr, w, alpha) => {
        ctx.beginPath(); for (let i = 0; i < arr.length; i += 4) { ctx.moveTo(X(arr[i]), Y(arr[i + 1])); ctx.lineTo(X(arr[i + 2]), Y(arr[i + 3])); }
        ctx.globalAlpha = alpha; ctx.strokeStyle = C.equi; ctx.lineWidth = w; ctx.stroke(); ctx.globalAlpha = 1;
      };
      stroke(cs.all, lw * 0.9, 0.85); stroke(cs.zero, lw * 2, 1);
    }
    // field lines
    if (vw !== 1 || true) {
      const col = vw === 1 ? "rgba(255,255,255,0.55)" : vw === 2 ? (isDark ? "rgba(125,211,252,0.28)" : "rgba(30,58,138,0.22)") : C.line;
      ctx.strokeStyle = col; ctx.lineWidth = vw === 0 ? lw * 1.2 : lw * 0.9;
      for (const L of ca.lines) { ctx.beginPath(); for (let i = 0; i < L.pts.length; i += 2) { const x = X(L.pts[i]), y = Y(L.pts[i + 1]); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.stroke(); }
      if (vw === 0) {
        ctx.fillStyle = C.line;
        for (const L of ca.lines) {                                       // an arrowhead on every line, near the charge it belongs to
          const n = L.pts.length / 2; let len = 0; const cum = [0];
          for (let i = 1; i < n; i++) { len += Math.hypot(L.pts[2 * i] - L.pts[2 * i - 2], L.pts[2 * i + 1] - L.pts[2 * i - 1]); cum.push(len); }
          const s = L.kind === "in" ? len - Math.min(len / 2, 4) : Math.min(len / 2, 4); let k = 1; while (k < n - 1 && cum[k] < s) k++;
          const ax = L.pts[2 * k], ay = L.pts[2 * k + 1], bx = L.pts[2 * k - 2], by = L.pts[2 * k - 1], ang = Math.atan2(-(ay - by), ax - bx), sz = lw * 6;
          const cx = X(ax), cy = Y(ay); ctx.beginPath(); ctx.moveTo(cx + sz * Math.cos(ang), cy + sz * Math.sin(ang));
          ctx.lineTo(cx + sz * 0.6 * Math.cos(ang + 2.5), cy + sz * 0.6 * Math.sin(ang + 2.5)); ctx.lineTo(cx + sz * 0.6 * Math.cos(ang - 2.5), cy + sz * 0.6 * Math.sin(ang - 2.5)); ctx.closePath(); ctx.fill();
        }
      }
    }
    // test charges
    if (vw === 2) {
      const drawTrail = (q, color) => {
        ctx.beginPath(); for (let i = 0; i < q.trail.length; i += 2) { const x = X(q.trail[i]), y = Y(q.trail[i + 1]); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
        ctx.globalAlpha = 0.85; ctx.strokeStyle = color; ctx.lineWidth = lw * 1.3; ctx.stroke(); ctx.globalAlpha = 1;
        ctx.fillStyle = color; ctx.beginPath(); ctx.arc(X(q.x), Y(q.y), Math.max(3.2, lw * 2.2), 0, 6.2832); ctx.fill();
      };
      s2.B.forEach((q) => drawTrail(q, C.free)); s2.A.forEach((q) => drawTrail(q, C.dot));
    }
    // null points
    if (vw === 1) {
      ctx.strokeStyle = "#fff"; ctx.lineWidth = lw * 1.5;
      for (const q of ca.nulls) { ctx.beginPath(); ctx.arc(X(q.x), Y(q.y), Math.max(6, 0.4 * pxPerUnit), 0, 6.2832); ctx.stroke(); }
    }
    // charges
    for (const c of ch) {
      const r = Math.max(fs * 0.6, 0.18 * pxPerUnit * (1 + 0.4 * (Math.abs(c.q) - 1)));
      ctx.fillStyle = c.q > 0 ? C.plus : C.minus; ctx.beginPath(); ctx.arc(X(c.x), Y(c.y), r, 0, 6.2832); ctx.fill();
      ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.font = `bold ${Math.round(r * 1.3)}px sans-serif`;
      ctx.fillText(c.q > 0 ? "+" : "\u2212", X(c.x), Y(c.y) + 0.5); ctx.font = `${fs}px sans-serif`;
      if (Math.abs(c.q) !== 1) { ctx.fillStyle = c.q > 0 ? C.plus : C.minus; ctx.textBaseline = "alphabetic"; ctx.textAlign = "left"; ctx.fillText(`${c.q > 0 ? "+" : "\u2212"}${Math.abs(c.q)}`, X(c.x) + r + 3, Y(c.y) - r); }
    }
    // axes ticks along the bottom edge
    const tickColor = vw === 1 ? "rgba(255,255,255,0.8)" : C.text, step = niceStep(Wd, Math.max(3, S / (fs * 6)));
    ctx.fillStyle = tickColor; ctx.textAlign = "center"; ctx.textBaseline = "alphabetic"; ctx.font = `${Math.max(10, fs - 2)}px sans-serif`;
    for (let x = Math.ceil(xmin / step) * step; x <= xmin + Wd; x += step) if (X(x) > mx + 14 && X(x) < mx + S - 14) ctx.fillText(Math.abs(x) < 1e-9 ? "0" : String(+x.toFixed(6)), X(x), my + S - 5);
    ctx.restore();
    ctx.strokeStyle = C.axis; ctx.lineWidth = 1; ctx.strokeRect(mx + 0.5, my + 0.5, S - 1, S - 1);
    textPanel(ctx, lines, 12, panelY, gap, isDark, C.text, fs, width - 24); ctx.textBaseline = "alphabetic"; ctx.font = `${fs}px sans-serif`;
    return vw === 2 && !s2.done ? "running" : "done";
  }

  function draw(canvas, view, subsampling) {
    cleanup(); fitCanvasToDisplay(canvas); lastView = view;
    if (clockStart === null) clockStart = now();
    const live = !!global.requestAnimationFrame;
    const frame = () => { const status = renderFrame(canvas, lastView, subsampling || 1); rafId = live && status === "running" ? global.requestAnimationFrame(frame) : null; };
    frame();
  }

  // ---------- interface expected by newtab.js ----------

  function getCurrentParams() { return { ...params }; }
  function setCustomParams(a, b, c, d, canvas) { params = normalize({ a, b, c, d }); restart(); return canvas ? calculateOptimalView() : undefined; }
  function randomize(canvas) {
    currentPresetIndex = presetRandomizer.next(); params = normalize(PRESETS[currentPresetIndex]); randomizedParams = { ...params }; restart();
    return calculateOptimalView();
  }
  function resetCustomParams() { params = { ...randomizedParams }; }
  function reset() { resetCustomParams(); restart(); }

  global.MathWonderSets = {
    ...(global.MathWonderSets || {}),
    EField: {
      id: "EField",
      get defaultView() { return calculateOptimalView(); },
      get currentNameKey() { return PRESETS[currentPresetIndex].nameKey; },
      draw, cleanup, randomize, reset, getCurrentParams, setCustomParams, resetCustomParams,
      explanationUrl: "/tools/physics-wonder-box/e-field.html",
    }
  };
})(window);

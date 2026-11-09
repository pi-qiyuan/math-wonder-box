(function registerPendulumWave(global) {
  // ---------------------------------------------------------------------------
  // 摆波 Pendulum Wave
  //
  // 第 i 个摆（i = 0 … N-1）在一个完整周期 T 内恰好摆动 (cycles + i) 次：
  //     ω_i = 2π (cycles + i) / T
  // 由单摆周期公式 T_i = 2π√(L/g) 反推，摆长 L_i = g / ω_i²。
  // 小角度下摆的位置有解析解 θ(t) = θmax · cos(ω_i t)，所以这里没有积分器，
  // 也不需要物理引擎：t = 0 时所有摆排成一线，t = T 时所有摆同时回到起点。
  // ---------------------------------------------------------------------------

  const PALETTES = {
    rainbow: ['#FF5D5D', '#FFB84D', '#F3E24B', '#4ADE80', '#38BDF8', '#818CF8', '#E879F9'],
    sunset:  ['#FFD166', '#FF9F1C', '#EF476F', '#B5179E', '#560BAD'],
    ocean:   ['#7DD3FC', '#38BDF8', '#0096C7', '#2563EB', '#4338CA'],
    neon:    ['#00F5D4', '#4CC9F0', '#7B2CBF', '#F72585', '#FFEE00'],
    aurora:  ['#5EEAD4', '#34D399', '#A3E635', '#22D3EE', '#A78BFA'],
    candy:   ['#FF9AA2', '#FFB7B2', '#FFD3A5', '#A8E6CF', '#B5C7F0'],
    ember:   ['#FDE68A', '#FB923C', '#EF4444', '#B91C1C'],
    mono:    ['#E2E8F0', '#94A3B8', '#64748B', '#475569']
  };

  // view: "wave" = 俯视（每个摆只剩一个点，波浪一目了然）
  //       "hang" = 斜视（真的挂在横梁上的一排摆，摆长按 1/ω² 缩放）
  const PRESETS = [
    { id: "classic",   nameKey: "pendulum_wave_preset_classic",   count: 15, period: 240,  cycles: 40, trail: 0.55, view: "wave", palette: "rainbow", view0: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "ribbon",    nameKey: "pendulum_wave_preset_ribbon",    count: 32, period: 240,  cycles: 30, trail: 0.85, view: "wave", palette: "sunset",  view0: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "hanging",   nameKey: "pendulum_wave_preset_hanging",   count: 15, period: 240,  cycles: 40, trail: 0.25, view: "hang", palette: "ocean",   view0: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "sparse",    nameKey: "pendulum_wave_preset_sparse",    count: 8,  period: 120,  cycles: 20, trail: 0.7,  view: "wave", palette: "candy",   view0: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "slow",      nameKey: "pendulum_wave_preset_slow",      count: 20, period: 480, cycles: 30, trail: 0.6,  view: "wave", palette: "neon",    view0: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "aurora",    nameKey: "pendulum_wave_preset_aurora",    count: 24, period: 180,  cycles: 30, trail: 0.35, view: "hang", palette: "aurora",  view0: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "dense",     nameKey: "pendulum_wave_preset_dense",     count: 160, period: 60,  cycles: 30, trail: 0.9,  view: "wave", palette: "ember",   view0: { centerX: 0, centerY: 0, scale: 1 } }
  ];

  const presetRandomizer = typeof TaboowRandomizer === "function"
    ? new TaboowRandomizer(PRESETS.length, 2)
    : { next: () => Math.floor(Math.random() * PRESETS.length) };
  let currentPresetIndex = presetRandomizer.next();
  let activePreset = PRESETS[currentPresetIndex];

  let activeCanvas = null;
  let animationId = null;
  let lastTs = null;
  let time = 0;                 // 已经过的秒数，reset 时归零
  let needsFullClear = true;    // 下一帧整屏清空（换参数 / 改尺寸后去掉旧拖尾）
  let layout = null;
  let bobColors = [];
  let visibilityListenerBound = false;

  // --- 自定义参数的取值范围 ---
  const MIN_COUNT = 3;
  const MAX_COUNT = 48;
  const MIN_PERIOD = 10;
  const MAX_PERIOD = 180;
  const MIN_CYCLES = 5;
  const MAX_CYCLES = 100;
  const MAX_TRAIL = 0.9;        // 拖尾再长，半透明叠加会在画布上留下洗不掉的残影
  // 最快的摆每秒摆动不超过 4 次，否则 60fps 下会出现“车轮倒转”式的采样假象，
  // 也就是说 T ≥ (cycles + count - 1) / 4。
  const MAX_FREQ = 4;

  function getCurrentParams() {
    return {
      count: activePreset.count,
      period: activePreset.period,
      cycles: activePreset.cycles,
      trail: activePreset.trail,
      view: activePreset.view,
      palette: activePreset.palette
    };
  }

  // opts: { count, period, cycles, trail, view, palette }
  // 缺省或无效的字段保持当前值。返回新的默认视图（用法与其他分形一致）。
  function setCustomParams(opts, canvas) {
    const base = activePreset;
    const o = opts || {};

    const num = (v, fallback, lo, hi, decimals) => {
      const x = parseFloat(v);
      const val = Math.min(hi, Math.max(lo, isFinite(x) ? x : fallback));
      const f = Math.pow(10, decimals);
      return Math.round(val * f) / f;
    };

    const count = num(o.count, base.count, MIN_COUNT, MAX_COUNT, 0);
    const cycles = num(o.cycles, base.cycles, MIN_CYCLES, MAX_CYCLES, 0);
    let period = num(o.period, base.period, MIN_PERIOD, MAX_PERIOD, 0);
    const minPeriod = Math.ceil((cycles + count - 1) / MAX_FREQ);
    if (period < minPeriod) period = minPeriod;

    const trail = num(o.trail, base.trail, 0, MAX_TRAIL, 2);
    const view = (o.view === "wave" || o.view === "hang") ? o.view : base.view;
    const palette = PALETTES[o.palette] ? o.palette : base.palette;

    activePreset = { ...base, count, cycles, period, trail, view, palette };

    rebuildColors();
    reset();
    if (canvas) computeLayout(canvas);
    return { ...activePreset.view0 };
  }

  // ---------------------------------------------------------------------------
  // 颜色
  // ---------------------------------------------------------------------------
  function hexToRgb(hex) {
    hex = hex.replace('#', '');
    if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
    const n = parseInt(hex, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function rgbToHex(r, g, b) {
    return '#' + [r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
  }

  function adjustBrightness(hex, percent) {
    const [r, g, b] = hexToRgb(hex);
    const c = v => Math.min(255, Math.max(0, v + percent));
    return `rgb(${c(r)}, ${c(g)}, ${c(b)})`;
  }

  // 沿调色板均匀取色，让 N 个摆连成一条平滑的渐变
  function paletteColor(colors, u) {
    if (colors.length === 1) return colors[0];
    const pos = Math.min(0.999999, Math.max(0, u)) * (colors.length - 1);
    const k = Math.floor(pos);
    const f = pos - k;
    const a = hexToRgb(colors[k]);
    const b = hexToRgb(colors[k + 1]);
    return rgbToHex(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f);
  }

  function rebuildColors() {
    const colors = PALETTES[activePreset.palette] || PALETTES.rainbow;
    const n = activePreset.count;
    bobColors = [];
    for (let i = 0; i < n; i++) {
      const base = paletteColor(colors, n > 1 ? i / (n - 1) : 0);
      bobColors.push({
        base,
        light: adjustBrightness(base, 65),
        dark: adjustBrightness(base, -60)
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 布局：地面高度沿用弹球的做法，让画面停在工具栏上方
  // ---------------------------------------------------------------------------
  function getGroundY(canvas) {
    const toolbarEl = document.getElementById("fractalToolbar");
    if (!toolbarEl || !canvas) return canvas.height;

    const canvasRect = canvas.getBoundingClientRect();
    const toolbarRect = toolbarEl.getBoundingClientRect();
    const scaleY = canvas.height / (canvasRect.height || 1);
    const toolbarTopOffset = toolbarRect.top - canvasRect.top;

    if (toolbarTopOffset > 0 && toolbarTopOffset < canvasRect.height) {
      const gap = 6 * scaleY;
      return Math.floor(toolbarTopOffset * scaleY - gap);
    }
    return canvas.height;
  }

  function computeLayout(canvas) {
    const w = canvas.width;
    const h = canvas.height;
    const bottom = Math.max(getGroundY(canvas), h * 0.5);
    layout = { w, h, top: h * 0.09, bottom, unit: w / 900 };
    needsFullClear = true;
  }

  // ---------------------------------------------------------------------------
  // 绘制
  // ---------------------------------------------------------------------------
  function drawBob(ctx, x, y, r, colors, isDark, unit) {
    ctx.save();
    ctx.translate(x, y);

    ctx.shadowColor = isDark ? "rgba(0,0,0,0.6)" : "rgba(0,0,0,0.18)";
    ctx.shadowBlur = 6 * unit;
    ctx.shadowOffsetY = 3 * unit;

    const grad = ctx.createRadialGradient(-r * 0.35, -r * 0.35, r * 0.05, 0, 0, r);
    grad.addColorStop(0, "#ffffff");
    grad.addColorStop(0.2, colors.light);
    grad.addColorStop(0.85, colors.base);
    grad.addColorStop(1, colors.dark);

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawProgress(ctx, isDark, marginX) {
    const { w, h, unit } = layout;
    const p = activePreset;
    const y = h * 0.04;
    const x0 = marginX;
    const x1 = w - marginX - 90 * unit;
    const phase = (time % p.period) / p.period;

    ctx.save();
    ctx.lineCap = "round";
    ctx.strokeStyle = isDark ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.12)";
    ctx.lineWidth = 3 * unit;
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.lineTo(x1, y);
    ctx.stroke();

    ctx.strokeStyle = isDark ? "rgba(255,255,255,0.5)" : "rgba(0,0,0,0.4)";
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.lineTo(x0 + (x1 - x0) * phase, y);
    ctx.stroke();

    ctx.fillStyle = isDark ? "rgba(255,255,255,0.4)" : "rgba(0,0,0,0.38)";
    ctx.font = `600 ${Math.max(10, Math.round(12 * unit))}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(`${Math.floor(time % p.period)} / ${p.period} s`, w - marginX, y);
    ctx.restore();
  }

  function drawScene(ctx) {
    const isDark = document.documentElement.classList.contains("theme-dark");
    const bg = isDark ? "#050607" : "#f8fafc";
    const p = activePreset;
    const { w, h, top, bottom, unit } = layout;

    // 拖尾：不是清屏，而是盖一层半透明背景，旧画面逐帧淡出
    ctx.globalAlpha = needsFullClear ? 1 : Math.max(0.08, 1 - p.trail);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1;
    needsFullClear = false;

    const n = p.count;
    const marginX = w * 0.09;
    const spacing = n > 1 ? (w - 2 * marginX) / (n - 1) : 0;
    const bobR = Math.max(4 * unit, Math.min(spacing * 0.36, 24 * unit));
    const twoPi = Math.PI * 2;
    const guide = isDark ? "rgba(255,255,255,0.10)" : "rgba(0,0,0,0.09)";

    drawProgress(ctx, isDark, marginX);

    if (p.view === "hang") {
      drawHang(ctx, isDark, { n, marginX, spacing, bobR, twoPi, guide });
    } else {
      drawWave(ctx, isDark, { n, marginX, spacing, bobR, twoPi, guide });
    }
  }

  // 俯视：横排的是各个摆的悬点，纵向偏移就是摆锤离开平衡位置的距离
  function drawWave(ctx, isDark, g) {
    const p = activePreset;
    const { top, bottom, unit } = layout;
    const cy = (top + bottom) / 2;
    const amp = (bottom - top) * 0.4 - g.bobR;
    const pts = [];

    for (let i = 0; i < g.n; i++) {
      const omega = g.twoPi * (p.cycles + i) / p.period;
      pts.push({
        x: g.marginX + i * g.spacing,
        y: cy + amp * Math.cos(omega * time)
      });
    }

    ctx.save();
    ctx.strokeStyle = g.guide;
    ctx.lineWidth = 1.5 * unit;
    ctx.setLineDash([8 * unit, 8 * unit]);
    ctx.beginPath();
    ctx.moveTo(g.marginX - 24 * unit, cy);
    ctx.lineTo(layout.w - g.marginX + 24 * unit, cy);
    ctx.stroke();
    ctx.setLineDash([]);

    // 每个摆的摆动范围（淡淡的竖线）
    ctx.lineWidth = 1 * unit;
    ctx.beginPath();
    for (let i = 0; i < g.n; i++) {
      ctx.moveTo(pts[i].x, cy - amp);
      ctx.lineTo(pts[i].x, cy + amp);
    }
    ctx.stroke();

    // 把摆锤连成一条线，波形就是这条线
    ctx.strokeStyle = isDark ? "rgba(255,255,255,0.28)" : "rgba(0,0,0,0.22)";
    ctx.lineWidth = 2 * unit;
    ctx.lineJoin = "round";
    ctx.beginPath();
    pts.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
    ctx.stroke();
    ctx.restore();

    for (let i = 0; i < g.n; i++) {
      drawBob(ctx, pts[i].x, pts[i].y, g.bobR, bobColors[i], isDark, unit);
    }
  }

  // 斜视：摆锤沿“进出屏幕”的方向摆动，用一个简单的斜投影画出来。
  // 摆长 L_i = Lmax · (cycles / (cycles + i))²，与 ω_i² 成反比。
  function drawHang(ctx, isDark, g) {
    const p = activePreset;
    const { top, bottom, unit, w } = layout;
    const pivotY = top + (bottom - top) * 0.05;
    const lMax = (bottom - pivotY) * 0.78;
    const thetaMax = 0.24;           // 约 13.7°，仍在小角度近似之内
    const sinMax = Math.sin(thetaMax);
    const items = [];

    for (let i = 0; i < g.n; i++) {
      const omega = g.twoPi * (p.cycles + i) / p.period;
      const len = lMax * Math.pow(p.cycles / (p.cycles + i), 2);
      const theta = thetaMax * Math.cos(omega * time);
      const depth = len * Math.sin(theta);           // 朝观察者为正
      const px = g.marginX + i * g.spacing;
      items.push({
        i, px, pivotY,
        x: px + 0.45 * depth,
        y: pivotY + len * Math.cos(theta) + 0.3 * depth,
        depth,
        scale: 1 + 0.18 * (Math.sin(theta) / sinMax)  // 近大远小
      });
    }

    ctx.save();
    // 横梁
    ctx.strokeStyle = isDark ? "rgba(255,255,255,0.35)" : "rgba(0,0,0,0.35)";
    ctx.lineWidth = 5 * unit;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(g.marginX - 24 * unit, pivotY);
    ctx.lineTo(w - g.marginX + 24 * unit, pivotY);
    ctx.stroke();

    // 摆线
    ctx.strokeStyle = g.guide;
    ctx.lineWidth = 1.5 * unit;
    ctx.beginPath();
    items.forEach(it => {
      ctx.moveTo(it.px, it.pivotY);
      ctx.lineTo(it.x, it.y);
    });
    ctx.stroke();
    ctx.restore();

    // 由远及近绘制，近处的摆锤盖住远处的
    items.sort((a, b) => a.depth - b.depth);
    items.forEach(it => {
      drawBob(ctx, it.x, it.y, g.bobR * it.scale, bobColors[it.i], isDark, unit);
    });
  }

  // ---------------------------------------------------------------------------
  // 动画循环与事件
  // ---------------------------------------------------------------------------
  function renderLoop(ts) {
    if (!activeCanvas) return;

    if (lastTs === null) lastTs = ts;
    // 限制单帧时间，从后台切回来时不会“跳”到很远的相位
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    time += dt;

    const ctx = activeCanvas.getContext("2d");
    if (ctx && layout) drawScene(ctx);

    animationId = requestAnimationFrame(renderLoop);
  }

  function handleVisibilityChange() {
    if (document.hidden) {
      if (animationId) {
        cancelAnimationFrame(animationId);
        animationId = null;
      }
    } else if (!animationId && activeCanvas) {
      lastTs = null;
      animationId = requestAnimationFrame(renderLoop);
    }
  }

  function bindEvents(canvas) {
    if (!visibilityListenerBound) {
      document.addEventListener("visibilitychange", handleVisibilityChange);
      visibilityListenerBound = true;
    }
  }

  function unbindEvents() {
    if (visibilityListenerBound) {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      visibilityListenerBound = false;
    }
  }

  function draw(canvas, view, subsampling = 1) {
    activeCanvas = canvas;
    if (!bobColors.length) rebuildColors();

    computeLayout(canvas);
    bindEvents(canvas);

    if (!animationId && !document.hidden) {
      lastTs = null;
      animationId = requestAnimationFrame(renderLoop);
    }
  }

  function reset() {
    time = 0;
    lastTs = null;
    needsFullClear = true;
  }

  function randomize(canvas) {
    currentPresetIndex = presetRandomizer.next();
    activePreset = PRESETS[currentPresetIndex];
    rebuildColors();
    reset();
    if (canvas) computeLayout(canvas);
    return { ...activePreset.view0 };
  }

  function cleanup() {
    if (animationId) {
      cancelAnimationFrame(animationId);
      animationId = null;
    }
    unbindEvents();
    activeCanvas = null;
    layout = null;
  }

  rebuildColors();

  global.MathWonderSets = {
    ...(global.MathWonderSets || {}),
    PendulumWave: {
      id: "PendulumWave",
      get defaultView() { return { ...activePreset.view0 }; },
      draw,
      cleanup,
      randomize,
      reset,
      getCurrentParams,
      setCustomParams,
      get currentNameKey() { return activePreset.nameKey; },
      formula: "ωᵢ = 2π(N + i) / T,  L = g / ω²",
      explanationUrl: "/tools/physics-wonder-box/pendulum-wave.html",
    },
  };
})(window);

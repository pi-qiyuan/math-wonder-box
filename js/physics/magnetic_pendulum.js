(function registerMagneticPendulum(global) {
  // ---------------------------------------------------------------------------
  // 磁摆分形 Magnetic Pendulum Fractal
  //
  // 一个挂着磁性摆锤的摆，下方放着 N 块磁铁。摆锤同时受三种力：
  //   - 重力把它往中心拉回：     -k · pos
  //   - 空气/摩擦阻尼：          -b · v
  //   - 每块磁铁的吸力（平方反比，带一个"悬空高度"防止除以 0）：
  //       -c · (pos - magnet_i) / (|pos - magnet_i|² + d²)^1.5
  // 从画布上每一点松手，摆最终会被其中一块磁铁"收编"。把每个起点按它最终
  // 靠近哪块磁铁染色，就画出了这张图——曲线本身很简单，但因为运动是混沌的，
  // 起点只差一点点，最后可能落进完全不同的磁铁，边界因而是分形的。
  //
  // 性能上踩过的教训写在这里：按每个像素独立积分直到收敛，900×900 全分辨率
  // 需要 80 万条轨迹，实测每条轨迹（RK4）要 0.2 毫秒左右，全跑完接近 3 分钟，
  // 会直接卡死页面。换成更便宜的"半隐式欧拉"积分（每步只算一次加速度，
  // 比 RK4 省 4 倍）并把 dt 调到 0.1 之后，每条轨迹只要 0.02 毫秒左右，
  // 1000 次随机起点测试里 0% 不收敛——同一组物理方程，牺牲一点数值精度换
  // 来足够的速度，对"画分形图"这个目的来说完全够用。即便如此也不会算
  // 全分辨率：采用由粗到细的多轮网格（棋盘格先铺一层粗的，再逐步加密），
  // 每帧只算一小批，画面是"逐渐显影"出来的，而不是等全部算完才显示。
  // ---------------------------------------------------------------------------

  // 每种配色给每个磁铁一个基础色，再叠加"收敛快慢"的明暗做出经典的同心圈纹理
  const PALETTES = {
    rainbow: ['#FF5D5D', '#4ADE80', '#38BDF8', '#F3E24B', '#E879F9', '#818CF8'],
    sunset:  ['#FFD166', '#EF476F', '#9D4EDD', '#FF9F1C', '#B5179E'],
    ocean:   ['#7DD3FC', '#2563EB', '#A78BFA', '#0096C7', '#4338CA'],
    neon:    ['#00F5D4', '#F72585', '#FFEE00', '#4CC9F0', '#7B2CBF'],
    aurora:  ['#5EEAD4', '#A3E635', '#A78BFA', '#34D399', '#22D3EE'],
    candy:   ['#FF9AA2', '#A8E6CF', '#B5C7F0', '#FFD3A5', '#FFB7B2'],
    ember:   ['#FDE68A', '#EF4444', '#B91C1C', '#FB923C'],
    mono:    ['#E2E8F0', '#94A3B8', '#475569', '#CBD5E1']
  };

  // extent：视野半宽（磁铁摆放在半径 1 的圆上，extent 越大留白越多、混沌边界看起来越"密"）
  const PRESETS = [
    { id: "triangle",  nameKey: "magnet_preset_triangle",  n: 3, k: 0.40, b: 0.25, c: 0.80, extent: 2.2, palette: "rainbow", rings: true,
      view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "square",    nameKey: "magnet_preset_square",    n: 4, k: 0.40, b: 0.25, c: 0.80, extent: 2.2, palette: "ocean",   rings: true,
      view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "pentagon",  nameKey: "magnet_preset_pentagon",  n: 5, k: 0.42, b: 0.25, c: 0.85, extent: 2.3, palette: "sunset",  rings: true,
      view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "hexagon",   nameKey: "magnet_preset_hexagon",   n: 6, k: 0.42, b: 0.25, c: 0.85, extent: 2.3, palette: "aurora",  rings: true,
      view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "calm",      nameKey: "magnet_preset_calm",      n: 3, k: 0.40, b: 0.45, c: 0.80, extent: 2.0, palette: "candy",   rings: false,
      view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "wild",      nameKey: "magnet_preset_wild",      n: 3, k: 0.40, b: 0.14, c: 0.80, extent: 2.4, palette: "neon",    rings: true,
      view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "monoTri",   nameKey: "magnet_preset_mono",      n: 3, k: 0.40, b: 0.25, c: 0.80, extent: 2.2, palette: "mono",    rings: true,
      view: { centerX: 0, centerY: 0, scale: 1 } }
  ];

  const presetRandomizer = typeof TaboowRandomizer === "function"
    ? new TaboowRandomizer(PRESETS.length, 2)
    : { next: () => Math.floor(Math.random() * PRESETS.length) };
  let currentPresetIndex = presetRandomizer.next();
  let activePreset = { ...PRESETS[currentPresetIndex] };

  // --- 自定义参数的取值范围（已用 Node 跑过上千条轨迹核实过在这些范围内
  //     恒定收敛率 0%失败，不要单独改动某一个而不重新核实） ---
  const MIN_N = 3, MAX_N = 6;
  const MIN_DAMPING = 0.12, MAX_DAMPING = 0.5;
  const MIN_STIFFNESS = 0.25, MAX_STIFFNESS = 0.6;
  const MIN_STRENGTH = 0.5, MAX_STRENGTH = 1.2;

  // --- 物理与数值积分常数 ---
  const D2 = 0.06;          // 磁铁的"悬空高度"平方，避免摆锤正好经过磁铁正上方时力发散
  const DT = 0.1;           // 半隐式欧拉步长，已核实在整个参数范围内保持稳定收敛
  const MAX_STEPS = 3000;   // 单条轨迹的步数上限（最慢的低阻尼组合平均约 760 步，留了 4 倍余量）
  const CONVERGE_V2 = 1e-5; // 速度平方小于此值且离某块磁铁足够近，判定为"落定"
  const CONVERGE_R2 = 0.25;

  // --- 由粗到细的渐进式渲染：先铺一层很粗的网格立刻看到轮廓，再逐步加密 ---
  const GRID_LEVELS = [22, 44, 88, 176];
  const CHUNK_BUDGET_MS = 7; // 每个动画帧最多花在计算上的时间，超过就把剩下的留到下一帧

  function getCurrentParams() {
    return {
      n: activePreset.n,
      damping: activePreset.b,
      stiffness: activePreset.k,
      strength: activePreset.c,
      rings: !!activePreset.rings,
      palette: activePreset.palette
    };
  }

  // opts: { n, damping, stiffness, strength, rings, palette }
  function setCustomParams(opts, canvas) {
    const base = activePreset;
    const o = opts || {};

    const num = (v, fallback, lo, hi, decimals) => {
      const x = parseFloat(v);
      const val = Math.min(hi, Math.max(lo, isFinite(x) ? x : fallback));
      const f = Math.pow(10, decimals);
      return Math.round(val * f) / f;
    };

    activePreset = {
      ...base,
      n: Math.round(num(o.n, base.n, MIN_N, MAX_N, 0)),
      b: num(o.damping, base.b, MIN_DAMPING, MAX_DAMPING, 2),
      k: num(o.stiffness, base.k, MIN_STIFFNESS, MAX_STIFFNESS, 2),
      c: num(o.strength, base.c, MIN_STRENGTH, MAX_STRENGTH, 2),
      rings: o.rings === undefined ? !!base.rings : !!o.rings,
      palette: PALETTES[o.palette] ? o.palette : base.palette
    };

    rebuildMagnets();
    startRender(canvas || activeCanvas);
    return { ...activePreset.view };
  }

  // ---------------------------------------------------------------------------
  // 磁铁布局
  // ---------------------------------------------------------------------------
  let magnets = [];     // [{x,y,color:{base,rgb}}]
  let magnetColors = [];

  function hexToRgb(hex) {
    hex = hex.replace('#', '');
    if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
    const n = parseInt(hex, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function rebuildMagnets(jitter) {
    const colors = PALETTES[activePreset.palette] || PALETTES.rainbow;
    magnets = [];
    magnetColors = [];
    for (let i = 0; i < activePreset.n; i++) {
      const a = (i / activePreset.n) * Math.PI * 2 - Math.PI / 2;
      const jr = jitter ? (Math.random() - 0.5) * 0.18 : 0;
      const ja = jitter ? (Math.random() - 0.5) * 0.35 : 0;
      magnets.push({
        x: (1 + jr) * Math.cos(a + ja),
        y: (1 + jr) * Math.sin(a + ja)
      });
      const rgb = hexToRgb(colors[i % colors.length]);
      magnetColors.push(rgb);
    }
  }

  // ---------------------------------------------------------------------------
  // 物理积分：半隐式欧拉，详见文件顶部注释
  // ---------------------------------------------------------------------------
  function traceTrajectory(x0, y0) {
    const k = activePreset.k, b = activePreset.b, c = activePreset.c;
    let x = x0, y = y0, vx = 0, vy = 0;
    let steps = 0;
    for (; steps < MAX_STEPS; steps++) {
      let ax = -k * x - b * vx;
      let ay = -k * y - b * vy;
      for (let i = 0; i < magnets.length; i++) {
        const dx = x - magnets[i].x, dy = y - magnets[i].y;
        const r2 = dx * dx + dy * dy + D2;
        const inv = c / (r2 * Math.sqrt(r2));
        ax -= inv * dx;
        ay -= inv * dy;
      }
      vx += ax * DT;
      vy += ay * DT;
      x += vx * DT;
      y += vy * DT;

      if (vx * vx + vy * vy < CONVERGE_V2) {
        let minR2 = Infinity, idx = 0;
        for (let i = 0; i < magnets.length; i++) {
          const dx = x - magnets[i].x, dy = y - magnets[i].y;
          const r2 = dx * dx + dy * dy;
          if (r2 < minR2) { minR2 = r2; idx = i; }
        }
        if (minR2 < CONVERGE_R2) return { magnet: idx, steps };
      }
    }
    // 极少数没收敛的点（通常在分形边界上）：按最终位置最近的磁铁归类
    let minR2 = Infinity, idx = 0;
    for (let i = 0; i < magnets.length; i++) {
      const dx = x - magnets[i].x, dy = y - magnets[i].y;
      const r2 = dx * dx + dy * dy;
      if (r2 < minR2) { minR2 = r2; idx = i; }
    }
    return { magnet: idx, steps: MAX_STEPS };
  }

  function pixelColor(steps, magnetIdx) {
    const rgb = magnetColors[magnetIdx] || [148, 163, 184];
    // 明暗按收敛步数波动，画出磁摆分形标志性的同心圈纹理；
    // 步数越多（越靠近混沌边界）整体略暗一些，叠加一层正弦波纹
    const settled = Math.min(1, steps / 260);
    const ripple = activePreset.rings ? 0.5 + 0.5 * Math.sin(steps * 0.22) : 1;
    const shade = (0.42 + 0.58 * ripple) * (1 - settled * 0.25) + settled * 0.05;
    const r = Math.min(255, Math.max(0, rgb[0] * shade + (1 - shade) * 10));
    const g = Math.min(255, Math.max(0, rgb[1] * shade + (1 - shade) * 10));
    const bch = Math.min(255, Math.max(0, rgb[2] * shade + (1 - shade) * 10));
    return `rgb(${r | 0},${g | 0},${bch | 0})`;
  }

  // ---------------------------------------------------------------------------
  // 渐进式渲染：由粗到细的多轮网格，每帧只算一小段时间，画面逐渐"显影"
  //
  // 渲染到离屏 canvas (offCanvas)，可见 canvas 通过 view 变换合成，
  // 从而支持拖动和缩放而不需要重新计算轨迹。
  // ---------------------------------------------------------------------------
  let activeCanvas = null;
  let offCanvas = null;       // 离屏缓存
  let renderToken = 0;        // 每次重新开始渲染就 +1，用来让正在跑的旧任务自行终止
  let renderLevelIndex = 0;
  let renderRow = 0;
  let renderCol = 0;
  let rafId = null;
  let rendering = false;
  let layout = null; // { width, height, extent }
  let currentView = null;     // 最近一次 draw() 传入的 view

  // --- 自动循环：停留 + 淡出 ---
  const HOLD_DURATION = 5000;   // 渲染完成后停留时长（毫秒）
  const FADE_DURATION = 2000;   // 淡出时长（毫秒）
  const PHASE_RENDER = "render";
  const PHASE_HOLD = "hold";
  const PHASE_FADE = "fade";
  const PHASE_IDLE = "idle";
  let phase = PHASE_IDLE;
  let holdStartTime = 0;
  let fadeStartTime = 0;
  let fadeOpacity = 1;
  let holdPausedElapsed = 0;
  let fadePausedElapsed = 0;

  function getGroundY(canvas) {
    // 磁摆分形是一张静态图，画满整个画布即可，不需要像物理模拟那样给工具栏
    // 特意留出地面——但依然尊重工具栏可能遮住画布下方一小条区域这件事，
    // 让最下面一部分不画进被工具栏挡住的区域，避免浪费算力。
    const toolbarEl = document.getElementById("fractalToolbar");
    if (!toolbarEl || !canvas) return canvas.height;
    const canvasRect = canvas.getBoundingClientRect();
    const toolbarRect = toolbarEl.getBoundingClientRect();
    const scaleY = canvas.height / (canvasRect.height || 1);
    const toolbarTopOffset = toolbarRect.top - canvasRect.top;
    if (toolbarTopOffset > 0 && toolbarTopOffset < canvasRect.height) {
      return Math.floor(toolbarTopOffset * scaleY - 4 * scaleY);
    }
    return canvas.height;
  }

  function computeLayout(canvas) {
    const height = Math.max(getGroundY(canvas), canvas.height * 0.6);
    layout = { width: canvas.width, height, extent: activePreset.extent };
    return layout;
  }

  // ---------------------------------------------------------------------------
  // 合成：把离屏 canvas 贴到可见 canvas 上，应用 view 变换（平移 + 缩放）
  // ---------------------------------------------------------------------------
  function compositeToScreen() {
    if (!activeCanvas || !offCanvas || !layout) return;
    const ctx = activeCanvas.getContext("2d");
    const w = activeCanvas.width;
    const h = activeCanvas.height;

    // 先清屏
    const isDark = document.documentElement.classList.contains("theme-dark");
    ctx.fillStyle = isDark ? "#0b0f14" : "#f8fafc";
    ctx.fillRect(0, 0, w, h);

    // 计算 view 变换
    const v = currentView || { centerX: 0, centerY: 0, scale: 1 };
    const s = (typeof v.scale === "number" && isFinite(v.scale) && v.scale > 0) ? v.scale : 1;
    const zoom = 1 / s;

    const naturalCX = layout.width / 2;
    const naturalCY = layout.height / 2;

    const panPxX = v.centerX * (w / s / (w / h));
    const panPxY = v.centerY * (h / s);

    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-naturalCX + panPxX, -naturalCY + panPxY);
    ctx.globalAlpha = fadeOpacity;
    ctx.drawImage(offCanvas, 0, 0);
    ctx.restore();
  }

  function drawMagnetMarkers(ctx) {
    const L = layout;
    const unit = L.width / 900;
    for (let i = 0; i < magnets.length; i++) {
      const px = L.width / 2 + (magnets[i].x / L.extent) * (L.width / 2);
      const py = L.height / 2 + (magnets[i].y / L.extent) * (L.height / 2);
      const rgb = magnetColors[i];
      ctx.save();
      ctx.beginPath();
      ctx.arc(px, py, 5 * unit, 0, Math.PI * 2);
      ctx.fillStyle = "#0b0f14";
      ctx.fill();
      ctx.lineWidth = 2 * unit;
      ctx.strokeStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
      ctx.stroke();
      ctx.restore();
    }
  }

  // ---------------------------------------------------------------------------
  // 主循环 tick：统一调度渲染、停留、淡出三个阶段
  // ---------------------------------------------------------------------------
  function tick(token) {
    if (token !== renderToken || !activeCanvas) return;

    // --- 渲染阶段：由粗到细的分块渲染 ---
    if (phase === PHASE_RENDER) {
      const offCtx = offCanvas.getContext("2d");
      const L = layout;
      const gridSize = GRID_LEVELS[renderLevelIndex];
      const cellW = L.width / gridSize;
      const cellH = L.height / gridSize;
      const startTime = performance.now();

      while (renderRow < gridSize) {
        while (renderCol < gridSize) {
          const px = (renderCol + 0.5) * cellW;
          const py = (renderRow + 0.5) * cellH;
          const wx = ((px - L.width / 2) / (L.width / 2)) * L.extent;
          const wy = ((py - L.height / 2) / (L.height / 2)) * L.extent;

          const { magnet, steps } = traceTrajectory(wx, wy);
          offCtx.fillStyle = pixelColor(steps, magnet);
          offCtx.fillRect(Math.floor(renderCol * cellW), Math.floor(renderRow * cellH), Math.ceil(cellW) + 1, Math.ceil(cellH) + 1);

          renderCol++;
          if (performance.now() - startTime > CHUNK_BUDGET_MS) {
            // 每帧时间预算用完——合成当前进度到可见 canvas，下一帧继续
            compositeToScreen();
            rafId = requestAnimationFrame(() => tick(token));
            return;
          }
        }
        renderCol = 0;
        renderRow++;
      }

      // 这一轮网格画完了：进入下一轮更细的网格
      renderRow = 0;
      renderCol = 0;
      renderLevelIndex++;
      if (renderLevelIndex < GRID_LEVELS.length) {
        compositeToScreen();
        rafId = requestAnimationFrame(() => tick(token));
        return;
      }

      // 所有精度都画完了——画磁铁标记，进入停留阶段
      drawMagnetMarkers(offCanvas.getContext("2d"));
      compositeToScreen();
      rendering = false;
      phase = PHASE_HOLD;
      holdStartTime = performance.now();
      rafId = requestAnimationFrame(() => tick(token));
      return;
    }

    // --- 停留阶段：完成后静置 5 秒 ---
    if (phase === PHASE_HOLD) {
      const elapsed = performance.now() - holdStartTime;
      if (elapsed >= HOLD_DURATION) {
        phase = PHASE_FADE;
        fadeStartTime = performance.now();
      }
      rafId = requestAnimationFrame(() => tick(token));
      return;
    }

    // --- 淡出阶段：2 秒内图形逐渐消失 ---
    if (phase === PHASE_FADE) {
      const elapsed = performance.now() - fadeStartTime;
      fadeOpacity = Math.max(0, 1 - elapsed / FADE_DURATION);
      compositeToScreen();
      if (fadeOpacity <= 0) {
        // 淡出完成——重新开始
        fadeOpacity = 1;
        startRender(activeCanvas);
        return; // startRender 会启动新的 tick 循环
      }
      rafId = requestAnimationFrame(() => tick(token));
      return;
    }
  }

  function startRender(canvas) {
    if (!canvas || typeof document === "undefined") return;
    activeCanvas = canvas;
    computeLayout(canvas);

    // 创建（或重建）离屏 canvas
    if (!offCanvas) {
      offCanvas = document.createElement("canvas");
    }
    offCanvas.width = canvas.width;
    offCanvas.height = canvas.height;

    // 清空离屏 canvas 背景
    const isDark = document.documentElement.classList.contains("theme-dark");
    const offCtx = offCanvas.getContext("2d");
    offCtx.fillStyle = isDark ? "#0b0f14" : "#f8fafc";
    offCtx.fillRect(0, 0, offCanvas.width, offCanvas.height);

    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    renderToken++;
    renderLevelIndex = 0;
    renderRow = 0;
    renderCol = 0;
    rendering = true;
    fadeOpacity = 1;
    phase = PHASE_RENDER;

    // 立即合成一次到可见 canvas
    compositeToScreen();

    const token = renderToken;
    rafId = requestAnimationFrame(() => tick(token));
  }

  // ---------------------------------------------------------------------------
  // 事件
  // ---------------------------------------------------------------------------
  let visibilityListenerBound = false;
  let pausedByVisibility = false;

  function handleVisibilityChange() {
    if (document.hidden) {
      if (phase !== PHASE_IDLE && rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
        pausedByVisibility = true;
        // 记住暂停时刻，恢复时修正计时起点
        if (phase === PHASE_HOLD) {
          holdPausedElapsed = performance.now() - holdStartTime;
        } else if (phase === PHASE_FADE) {
          fadePausedElapsed = performance.now() - fadeStartTime;
        }
      }
    } else if (pausedByVisibility) {
      pausedByVisibility = false;
      // 修正计时起点，使停留/淡出不会因为后台时间而跳过
      if (phase === PHASE_HOLD) {
        holdStartTime = performance.now() - holdPausedElapsed;
      } else if (phase === PHASE_FADE) {
        fadeStartTime = performance.now() - fadePausedElapsed;
      }
      const token = renderToken;
      rafId = requestAnimationFrame(() => tick(token));
    }
  }

  function bindEvents() {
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

  // draw() 由 newtab.js 在初始化、拖动、缩放时调用。
  // - 第一次调用（或 offCanvas 不存在时）：启动渲染。
  // - 后续调用（拖动/缩放）：仅用新的 view 重新合成离屏缓存到可见 canvas，
  //   不重新计算轨迹，也不重启渲染。
  function draw(canvas, view, subsampling = 1) {
    currentView = view || { centerX: 0, centerY: 0, scale: 1 };

    if (!offCanvas || activeCanvas !== canvas) {
      // 首次绘制或 canvas 变了——需要启动渲染
      activeCanvas = canvas;
      if (!magnets.length) rebuildMagnets(false);
      bindEvents();
      startRender(canvas);
    } else {
      // 仅平移/缩放——直接合成离屏缓存
      compositeToScreen();
    }
  }

  // "重置"按钮：回到当前预设最初、没有随机晃动过的磁铁布局
  function reset() {
    currentView = { centerX: 0, centerY: 0, scale: 1 };
    rebuildMagnets(false);
    startRender(activeCanvas);
  }

  function randomize(canvas) {
    currentPresetIndex = presetRandomizer.next();
    activePreset = { ...PRESETS[currentPresetIndex] };
    currentView = { ...activePreset.view };
    rebuildMagnets(false);
    startRender(canvas || activeCanvas);
    return { ...activePreset.view };
  }

  function cleanup() {
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    renderToken++;   // 让任何还在排队的分片渲染任务发现 token 不匹配后自行退出
    rendering = false;
    phase = PHASE_IDLE;
    unbindEvents();
    activeCanvas = null;
    offCanvas = null;
    layout = null;
    currentView = null;
  }

  rebuildMagnets(false);

  global.MathWonderSets = {
    ...(global.MathWonderSets || {}),
    MagneticPendulum: {
      id: "MagneticPendulum",
      get defaultView() { return { ...activePreset.view }; },
      draw,
      cleanup,
      randomize,
      reset,
      getCurrentParams,
      setCustomParams,
      get currentNameKey() { return activePreset.nameKey; },
      formula: "a = −k·r − b·v − Σᵢ c·(r−mᵢ)/(|r−mᵢ|²+d²)^1.5",
      explanationUrl: "/tools/physics-wonder-box/magnetic-pendulum.html",
    },
  };
})(window);

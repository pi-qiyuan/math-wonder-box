(function registerDLAGrowth(global) {
  // ---------------------------------------------------------------------------
  // DLA 结晶生长 Diffusion-Limited Aggregation
  //
  // 规则简单到不能再简单:粒子一个个从远处放出来,做布朗运动式的随机游走,
  // 一旦挨到已经"长"出来的结构就粘上去,变成结构的一部分。重复几千次,
  // 长出来的就是那种珊瑚状/霜花状、带着无数分叉的图案——电解沉积、
  // 霜花结晶、放电留下的枝状痕迹,机制都是这个。
  //
  // 性能上和高尔顿板、磁摆分形是同一类坑:粒子离结构越远，随机游走要走的
  // 步数越多。用 Node 提前测过：不做任何优化、粒子在整张网格上随便走，
  // 4000 个粒子要走 1400 多万步；但只要做两件事——① 粒子只在"刚好比当前
  // 结构半径大一点"的圆上出生（而不是从网格边缘），② 走出这个生成圈
  // 太远就直接判定"跑丢了"、放弃重新生成一个——总步数和用时都很稳定，
  // 4000 个粒子在 Node 里 1 秒多就能长完。即便如此依然按小块分帧计算,
  // 画面是一点点"长出来"的，不是等长完了才显示。
  // ---------------------------------------------------------------------------

  const PALETTES = {
    frost:   ['#7DD3FC', '#38BDF8', '#2563EB', '#4338CA', '#818CF8'],
    coral:   ['#FFD166', '#FF9F1C', '#EF476F', '#B5179E', '#560BAD'],
    embers:  ['#FDE68A', '#FB923C', '#EF4444', '#B91C1C', '#7F1D1D'],
    forest:  ['#D9F99D', '#A3E635', '#65A30D', '#365314'],
    aurora:  ['#5EEAD4', '#34D399', '#22D3EE', '#A78BFA', '#818CF8'],
    mono:    ['#E2E8F0', '#94A3B8', '#64748B', '#334155'],
    neon:    ['#00F5D4', '#4CC9F0', '#7B2CBF', '#F72585']
  };

  // mode: "radial"(种子在中心，粒子从周围的圆上出生，长成雪花/珊瑚状)
  //       "frost"(种子是底边一整条线，粒子从顶部往下带一点漂移地游走，
  //       长成霜花/珊瑚礁那种从底往上长的样子)
  const PRESETS = [
    { id: "snowflake", nameKey: "dla_preset_snowflake", mode: "radial", particles: 2600, stickiness: 1.0,  gridSize: 220, palette: "frost",  view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "coral",     nameKey: "dla_preset_coral",     mode: "radial", particles: 3200, stickiness: 0.5,  gridSize: 220, palette: "coral",  view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "lightning", nameKey: "dla_preset_lightning", mode: "radial", particles: 1800, stickiness: 1.0,  gridSize: 220, palette: "embers", view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "moss",      nameKey: "dla_preset_moss",      mode: "radial", particles: 3600, stickiness: 0.35, gridSize: 220, palette: "forest", view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "windowFrost", nameKey: "dla_preset_windowfrost", mode: "frost", particles: 2600, stickiness: 1.0, driftBias: 0.35, gridSize: 220, palette: "aurora", view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "reef",      nameKey: "dla_preset_reef",      mode: "frost", particles: 3200, stickiness: 0.45, driftBias: 0.5,  gridSize: 220, palette: "neon",  view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "inkSnow",   nameKey: "dla_preset_ink",       mode: "radial", particles: 2600, stickiness: 1.0,  gridSize: 220, palette: "mono",  view: { centerX: 0, centerY: 0, scale: 1 } }
  ];

  const presetRandomizer = typeof TaboowRandomizer === "function"
    ? new TaboowRandomizer(PRESETS.length, 2)
    : { next: () => Math.floor(Math.random() * PRESETS.length) };
  let currentPresetIndex = presetRandomizer.next();
  let activePreset = { ...PRESETS[currentPresetIndex] };

  // --- 自定义参数的取值范围 ---
  const MIN_PARTICLES = 500, MAX_PARTICLES = 6000;
  const MIN_STICKINESS = 0.15, MAX_STICKINESS = 1.0;

  // --- 数值与性能常数(已用 Node 核实过在这个组合下总步数和用时都很稳定) ---
  const MAX_STEPS_PER_PARTICLE = 20000;
  const MAX_ATTEMPTS_FACTOR = 30;   // 尝试次数(粘上+跑丢)超过 粒子数×此系数 就停止生长,防止网格饱和后死循环
  const CHUNK_BUDGET_MS = 7;        // 每个动画帧最多花在计算上的时间
  const DIRS8 = [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];

  function getCurrentParams() {
    return {
      mode: activePreset.mode,
      particles: activePreset.particles,
      stickiness: activePreset.stickiness,
      palette: activePreset.palette
    };
  }

  // opts: { mode, particles, stickiness, palette }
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
      mode: (o.mode === "radial" || o.mode === "frost") ? o.mode : base.mode,
      particles: Math.round(num(o.particles, base.particles, MIN_PARTICLES, MAX_PARTICLES, 0)),
      stickiness: num(o.stickiness, base.stickiness, MIN_STICKINESS, MAX_STICKINESS, 2),
      palette: PALETTES[o.palette] ? o.palette : base.palette
    };

    startGrowth(canvas || activeCanvas);
    return { ...activePreset.view };
  }

  // ---------------------------------------------------------------------------
  // 生长状态
  // ---------------------------------------------------------------------------
  let grid = null;          // Uint32Array:0=空，否则是"第几个粒子粘在这里"(从 1 开始,用来按到达顺序上色)
  let gridSize = 220;
  let cx = 0, cy = 0;       // 网格坐标系里的中心(radial 模式用)
  let maxR = 1;             // radial 模式:当前结构离中心最远的距离,决定生成圈/淘汰圈
  let stuckCount = 0;
  let attemptCount = 0;
  let growthDone = false;
  let renderToken = 0;

  function idx(x, y) { return y * gridSize + x; }

  function initGridRadial() {
    gridSize = activePreset.gridSize;
    grid = new Uint32Array(gridSize * gridSize);
    cx = gridSize >> 1;
    cy = gridSize >> 1;
    grid[idx(cx, cy)] = 1; // 种子,算作第 1 个
    maxR = 1;
    stuckCount = 1;
  }

  function initGridFrost() {
    gridSize = activePreset.gridSize;
    grid = new Uint32Array(gridSize * gridSize);
    for (let x = 0; x < gridSize; x++) grid[idx(x, gridSize - 1)] = 1; // 底边整行是种子
    stuckCount = 1; // 种子行统一算第 1 组颜色,不逐格计数
  }

  function occupiedNeighbor(x, y) {
    for (const [dx, dy] of DIRS8) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && nx < gridSize && ny >= 0 && ny < gridSize && grid[idx(nx, ny)]) return true;
    }
    return false;
  }

  // 放一个粒子、走到粘上或者跑丢为止。返回 true 表示成功粘上(并已经写入
  // grid,坐标记在 lastStickX / lastStickY,供 growChunk 立即画出这一格)。
  let lastStickX = 0, lastStickY = 0;

  function releaseOneParticle() {
    const stickiness = activePreset.stickiness;
    let x, y;

    if (activePreset.mode === "radial") {
      const spawnR = Math.min(gridSize / 2 - 3, maxR + 6);
      const killR = Math.min(gridSize / 2 - 1, spawnR * 2.2);
      const a = Math.random() * Math.PI * 2;
      x = Math.round(cx + spawnR * Math.cos(a));
      y = Math.round(cy + spawnR * Math.sin(a));
      x = Math.max(1, Math.min(gridSize - 2, x));
      y = Math.max(1, Math.min(gridSize - 2, y));

      for (let step = 0; step < MAX_STEPS_PER_PARTICLE; step++) {
        const d = DIRS8[(Math.random() * 8) | 0];
        x += d[0]; y += d[1];
        if (x < 1 || x >= gridSize - 1 || y < 1 || y >= gridSize - 1) return false;

        if (occupiedNeighbor(x, y) && Math.random() < stickiness) {
          stuckCount++;
          grid[idx(x, y)] = stuckCount;
          lastStickX = x; lastStickY = y;
          const r = Math.hypot(x - cx, y - cy);
          if (r > maxR) maxR = r;
          return true;
        }
        if (Math.hypot(x - cx, y - cy) > killR) return false;
      }
      return false;
    }

    // frost 模式:从顶部随机 x 出生，带下坠偏移的随机游走
    x = 1 + ((Math.random() * (gridSize - 2)) | 0);
    y = 0;
    const driftBias = activePreset.driftBias || 0.35;

    for (let step = 0; step < MAX_STEPS_PER_PARTICLE; step++) {
      let dx, dy;
      if (Math.random() < driftBias) { dx = 0; dy = 1; }
      else { const d = DIRS8[(Math.random() * 8) | 0]; dx = d[0]; dy = d[1]; }
      x += dx; y += dy;
      if (x < 1) x = 1;
      if (x > gridSize - 2) x = gridSize - 2;
      if (y < 0) return false;
      if (y >= gridSize) return false;

      if (occupiedNeighbor(x, y) && Math.random() < stickiness) {
        stuckCount++;
        grid[idx(x, y)] = stuckCount;
        lastStickX = x; lastStickY = y;
        return true;
      }
    }
    return false;
  }

  // ---------------------------------------------------------------------------
  // 布局与绘制
  // ---------------------------------------------------------------------------
  let activeCanvas = null;
  let layout = null;
  let rafId = null;
  let growing = false;

  const HOLD_DURATION_MS = 5000;
  const FADE_DURATION_MS = 2000;

  let holdTimerId = null;
  let fadeRafId = null;
  let fadeStartTime = 0;
  let fadeAlpha = 1.0;
  let phase = "idle"; // "growing", "holding", "fading", "idle"
  let currentView = null;

  let holdStartTime = 0;
  let holdRemainingMs = HOLD_DURATION_MS;
  let pausedPhase = null;
  let pauseStartTime = 0;

  function clearTimers() {
    if (holdTimerId) { clearTimeout(holdTimerId); holdTimerId = null; }
    if (fadeRafId) { cancelAnimationFrame(fadeRafId); fadeRafId = null; }
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
  }

  function getGroundY(canvas) {
    const toolbarEl = document.getElementById("fractalToolbar");
    if (!toolbarEl || !canvas) return canvas.height;
    const canvasRect = canvas.getBoundingClientRect();
    const toolbarRect = toolbarEl.getBoundingClientRect();
    const scaleY = canvas.height / (canvasRect.height || 1);
    const toolbarTopOffset = toolbarRect.top - canvasRect.top;
    if (toolbarTopOffset > 0 && toolbarTopOffset < canvasRect.height) {
      return Math.floor(toolbarTopOffset * scaleY - 6 * scaleY);
    }
    return canvas.height;
  }

  function computeLayout(canvas, view) {
    if (view) currentView = view;
    const canvasWidth = canvas.width;
    const canvasHeight = canvas.height;
    const height = Math.max(getGroundY(canvas), canvasHeight * 0.6);
    const side = Math.min(canvasWidth, height);
    const v = view || currentView || activePreset.view;
    const scale = (v && typeof v.scale === "number") ? v.scale : 1;
    const cell = side / (gridSize * scale);

    const vcx = (v && typeof v.centerX === "number") ? v.centerX : 0;
    const vcy = (v && typeof v.centerY === "number") ? v.centerY : 0;

    const baseCenterX = canvasWidth / 2;
    const baseCenterY = canvasHeight / 2;

    const panOffsetX = - (vcx * canvasWidth / scale);
    const panOffsetY = - (vcy * canvasHeight / scale);

    layout = {
      canvasWidth,
      canvasHeight,
      sideWidth: canvasWidth,
      sideHeight: height,
      cell,
      gridCenterX: baseCenterX + panOffsetX,
      gridCenterY: baseCenterY + panOffsetY
    };
    return layout;
  }

  function colorForArrival(order) {
    const colors = PALETTES[activePreset.palette] || PALETTES.frost;
    const t = Math.min(1, order / Math.max(1, activePreset.particles));
    const pos = t * (colors.length - 1);
    const k = Math.min(colors.length - 2, Math.floor(pos));
    return colors[k];
  }

  function drawBackground(ctx) {
    const isDark = document.documentElement.classList.contains("theme-dark");
    ctx.fillStyle = isDark ? "#050607" : "#f8fafc";
    ctx.fillRect(0, 0, layout.canvasWidth, layout.canvasHeight);
  }

  function drawCell(ctx, x, y, order) {
    const L = layout;
    if (!L) return;
    const cellX = L.gridCenterX + (x - (gridSize / 2)) * L.cell;
    const cellY = L.gridCenterY + (y - (gridSize / 2)) * L.cell;

    if (cellX + L.cell < 0 || cellX > L.canvasWidth || cellY + L.cell < 0 || cellY > L.canvasHeight) {
      return;
    }

    ctx.fillStyle = colorForArrival(order);
    ctx.fillRect(
      cellX,
      cellY,
      Math.ceil(L.cell) + 1,
      Math.ceil(L.cell) + 1
    );
  }

  function drawSeed(ctx) {
    const seedColor = colorForArrival(0);
    ctx.fillStyle = seedColor;
    if (activePreset.mode === "radial") {
      drawCell(ctx, cx, cy, 0);
    } else {
      for (let x = 0; x < gridSize; x++) drawCell(ctx, x, gridSize - 1, 0);
    }
  }

  function redrawGrid(canvas, view) {
    if (!canvas || !grid) return;
    computeLayout(canvas, view);
    const ctx = canvas.getContext("2d");
    drawBackground(ctx);

    if (fadeAlpha <= 0) return;

    ctx.save();
    ctx.globalAlpha = fadeAlpha;
    drawSeed(ctx);

    const len = gridSize * gridSize;
    for (let i = 0; i < len; i++) {
      const order = grid[i];
      if (order > 0) {
        const gx = i % gridSize;
        const gy = (i / gridSize) | 0;
        drawCell(ctx, gx, gy, order);
      }
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // 分块渐进生长:每帧只放一小段时间的粒子,画面一点点"长出来"
  // ---------------------------------------------------------------------------
  function startFade(token) {
    if (token !== renderToken || !activeCanvas) return;
    phase = "fading";
    fadeStartTime = (typeof performance !== "undefined" ? performance.now() : Date.now());
    animateFade(token);
  }

  function animateFade(token) {
    if (token !== renderToken || !activeCanvas) return;
    const now = (typeof performance !== "undefined" ? performance.now() : Date.now());
    const elapsed = now - fadeStartTime;
    const progress = Math.min(1, elapsed / FADE_DURATION_MS);

    fadeAlpha = 1.0 - progress;
    redrawGrid(activeCanvas, currentView);

    if (progress < 1) {
      fadeRafId = requestAnimationFrame(() => animateFade(token));
    } else {
      fadeAlpha = 0.0;
      phase = "idle";
      fadeRafId = null;
      startGrowth(activeCanvas, currentView);
    }
  }

  function growChunk(token) {
    if (token !== renderToken || !activeCanvas) return;
    const ctx = activeCanvas.getContext("2d");
    const startTime = (typeof performance !== "undefined" ? performance.now() : Date.now());
    const maxAttempts = activePreset.particles * MAX_ATTEMPTS_FACTOR;

    while (stuckCount < activePreset.particles && attemptCount < maxAttempts) {
      attemptCount++;
      const ok = releaseOneParticle();
      if (ok) {
        drawCell(ctx, lastStickX, lastStickY, stuckCount);
      }

      const now = (typeof performance !== "undefined" ? performance.now() : Date.now());
      if (now - startTime > CHUNK_BUDGET_MS) {
        rafId = requestAnimationFrame(() => growChunk(token));
        return;
      }
    }

    growthDone = true;
    growing = false;
    rafId = null;
    phase = "holding";
    holdStartTime = (typeof performance !== "undefined" ? performance.now() : Date.now());
    holdRemainingMs = HOLD_DURATION_MS;

    holdTimerId = setTimeout(() => {
      holdTimerId = null;
      startFade(token);
    }, HOLD_DURATION_MS);
  }

  function startGrowth(canvas, view) {
    if (!canvas || typeof document === "undefined") return;
    activeCanvas = canvas;
    clearTimers();

    if (activePreset.mode === "radial") initGridRadial();
    else initGridFrost();

    computeLayout(canvas, view);
    const ctx = canvas.getContext("2d");
    drawBackground(ctx);
    drawSeed(ctx);

    attemptCount = 0;
    growthDone = false;
    growing = true;
    phase = "growing";
    fadeAlpha = 1.0;

    renderToken++;
    const token = renderToken;
    rafId = requestAnimationFrame(() => growChunk(token));
  }

  // ---------------------------------------------------------------------------
  // 事件
  // ---------------------------------------------------------------------------
  let visibilityListenerBound = false;

  function handleVisibilityChange() {
    if (document.hidden) {
      pausedPhase = phase;
      pauseStartTime = (typeof performance !== "undefined" ? performance.now() : Date.now());

      if (phase === "growing" && rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      } else if (phase === "holding" && holdTimerId) {
        clearTimeout(holdTimerId);
        holdTimerId = null;
        const elapsed = pauseStartTime - holdStartTime;
        holdRemainingMs = Math.max(0, holdRemainingMs - elapsed);
      } else if (phase === "fading" && fadeRafId) {
        cancelAnimationFrame(fadeRafId);
        fadeRafId = null;
      }
    } else if (pausedPhase) {
      const token = renderToken;
      const now = (typeof performance !== "undefined" ? performance.now() : Date.now());

      if (pausedPhase === "growing") {
        rafId = requestAnimationFrame(() => growChunk(token));
      } else if (pausedPhase === "holding") {
        holdStartTime = now;
        holdTimerId = setTimeout(() => {
          holdTimerId = null;
          startFade(token);
        }, holdRemainingMs);
      } else if (pausedPhase === "fading") {
        const elapsedBeforePause = pauseStartTime - fadeStartTime;
        fadeStartTime = now - elapsedBeforePause;
        fadeRafId = requestAnimationFrame(() => animateFade(token));
      }
      pausedPhase = null;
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
    bindEvents(canvas);

    if (!grid || activeCanvas !== canvas) {
      startGrowth(canvas, view);
      return;
    }

    redrawGrid(canvas, view);
  }

  function reset() {
    startGrowth(activeCanvas, activePreset.view);
  }

  function randomize(canvas) {
    currentPresetIndex = presetRandomizer.next();
    activePreset = { ...PRESETS[currentPresetIndex] };
    startGrowth(canvas || activeCanvas, activePreset.view);
    return { ...activePreset.view };
  }

  function cleanup() {
    clearTimers();
    renderToken++;
    growing = false;
    growthDone = false;
    phase = "idle";
    unbindEvents();
    activeCanvas = null;
    layout = null;
    grid = null;
  }

  global.MathWonderSets = {
    ...(global.MathWonderSets || {}),
    DLAGrowth: {
      id: "DLAGrowth",
      get defaultView() { return { ...activePreset.view }; },
      draw,
      cleanup,
      randomize,
      reset,
      getCurrentParams,
      setCustomParams,
      get currentNameKey() { return activePreset.nameKey; },
      explanationUrl: "/tools/physics-wonder-box/dla-growth.html",
      //formula: "粒子随机游走,碰到结构就粘住(扩散限制聚集)",
    },
  };
})(window);

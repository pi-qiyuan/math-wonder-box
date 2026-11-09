(function registerLichtenberg(global) {
  // ---------------------------------------------------------------------------
  // 利希滕贝格图形 Lichtenberg Figure ——介电击穿模型（Dielectric Breakdown Model）
  //
  // 这不是简单的随机游走（那是 DLA）。真正决定放电往哪里走的是电场：已经
  // 放电到的地方电势为 0（"接地"），最外圈电势为 1（"高压端"），中间的电势
  // 场满足拉普拉斯方程 ∇²φ=0。结构边界每个候选格子下一步被选中的概率
  // ∝ φ_i^η —— η 越大，放电越集中在场强最大的尖端，分支越细越舎不得分叉
  // （更接近真实的利希滕贝格纹路）；η 小则更接近 DLA 那种粗壮的珊瑚状。
  //
  // 每长一批新格子，电场就要重新用逐次超松弛（SOR）解一遍——这一步远比
  // DLA 的随机游走贵。踩过一个真正的坑：一开始为了追求速度，把每次解场
  // 的迭代次数上限压得很低（十几到二十几次），图案却完全不对——不是从
  // 中心放射状生长，而是诡异地贴着网格上边界长成一条横线。原因是场根本
  // 没收敛，Gauss-Seidel 迭代在没收敛时会带上"先扫到的格子先占便宜"这种
  // 扫描方向偏差。用 Node 验证：对 90×90 网格从零解一次场，用最优松弛
  // 系数 ω=2/(1+sin(π/N)) 也需要约 190 次迭代才能真正收敛，绝不是十几次
  // 就够——所以正式实现里，"解场"这一步本身也按小块拆到多帧里去做，
  // 而不是随手给个迭代上限了事。
  // ---------------------------------------------------------------------------

  const PALETTES = {
    scorch: ['#FDE68A', '#FB923C', '#B45309', '#451A03'],   // 木头上烧出来的焦痕
    plasma: ['#E0F2FE', '#7DD3FC', '#38BDF8', '#4338CA'],   // 蓝白色电弧
    violet: ['#F5D0FE', '#E879F9', '#A855F7', '#581C87'],
    ember:  ['#FEF3C7', '#FDBA74', '#EF4444', '#7F1D1D'],
    mint:   ['#ECFDF5', '#6EE7B7', '#10B981', '#064E3B'],
    mono:   ['#F1F5F9', '#CBD5E1', '#64748B', '#0F172A']
  };

  // mode: "starburst"（点电极在正中心，四周接地，向四面八方放电，经典的
  //       "木头上冻结的闪电"雪花状）
  //       "strike"（点电极在上边缘中点，下边缘接地，像一道贯穿整块材料的
  //       闪电，更接近教科书里那种"从一端劈到另一端"的照片）
  const PRESETS = [
    { id: "starburstFine",  nameKey: "licht_preset_starburst_fine",  mode: "starburst", gridSize: 140, particles: 420, eta: 2.6, palette: "plasma", view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "starburstThick", nameKey: "licht_preset_starburst_thick", mode: "starburst", gridSize: 140, particles: 420, eta: 1.4, palette: "scorch", view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "strikeFine",     nameKey: "licht_preset_strike_fine",     mode: "strike",     gridSize: 140, particles: 380, eta: 2.8, palette: "violet", view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "strikeThick",    nameKey: "licht_preset_strike_thick",    mode: "strike",     gridSize: 140, particles: 380, eta: 1.6, palette: "ember",  view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "mossy",          nameKey: "licht_preset_mossy",           mode: "starburst", gridSize: 140, particles: 460, eta: 1.1, palette: "mint",   view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "ink",            nameKey: "licht_preset_ink",             mode: "starburst", gridSize: 140, particles: 400, eta: 2.2, palette: "mono",   view: { centerX: 0, centerY: 0, scale: 1 } }
  ];

  const presetRandomizer = typeof TaboowRandomizer === "function"
    ? new TaboowRandomizer(PRESETS.length, 2)
    : { next: () => Math.floor(Math.random() * PRESETS.length) };
  let currentPresetIndex = presetRandomizer.next();
  let activePreset = { ...PRESETS[currentPresetIndex] };

  // --- 自定义参数的取值范围 ---
  const MIN_PARTICLES = 150, MAX_PARTICLES = 700;
  const MIN_ETA = 0.8, MAX_ETA = 4.0;

  // --- 数值与性能常数（已用 Node 核实：140 见方的网格，用最优松弛系数，
  //     真正收敛通常要 80~150 次迭代，不能再往下压了） ---
  const RELAX_TOL = 1e-3;
  const RELAX_HARD_CAP = 600;      // 万一某次异常难收敛，也有个绝对上限
  const RELAX_CHUNK_ITERS = 24;    // 每个动画帧最多做这么多次 SOR 迭代，不够就留到下一帧继续
  const GROWTH_PER_RELAX = 12;     // 每解一次场，批量放这么多个新点（用同一个场快照，略微近似但已验证不影响形状）
  const DIRS4 = [[-1, 0], [1, 0], [0, -1], [0, 1]];

  function optimalOmega(n) {
    return 2 / (1 + Math.sin(Math.PI / n));
  }

  function getCurrentParams() {
    return {
      mode: activePreset.mode,
      particles: activePreset.particles,
      eta: activePreset.eta,
      palette: activePreset.palette
    };
  }

  // opts: { mode, particles, eta, palette }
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
      mode: (o.mode === "starburst" || o.mode === "strike") ? o.mode : base.mode,
      particles: Math.round(num(o.particles, base.particles, MIN_PARTICLES, MAX_PARTICLES, 0)),
      eta: num(o.eta, base.eta, MIN_ETA, MAX_ETA, 2),
      palette: PALETTES[o.palette] ? o.palette : base.palette
    };

    startGrowth(canvas || activeCanvas);
    return { ...activePreset.view };
  }

  // ---------------------------------------------------------------------------
  // 场与结构的状态
  // ---------------------------------------------------------------------------
  let gridSize = 140;
  let phi = null;
  let isCluster = null;
  let omega = 1.9;
  let candidateSet = null;
  let stuckCount = 0;
  let lastGrown = []; // 本次批量生长里新增的 [x,y,order] 列表，供立即绘制

  function idx(x, y) { return y * gridSize + x; }

  function initField() {
    gridSize = activePreset.gridSize;
    phi = new Float64Array(gridSize * gridSize);
    isCluster = new Uint8Array(gridSize * gridSize);
    omega = optimalOmega(gridSize);
    candidateSet = new Set();
    stuckCount = 0;

    if (activePreset.mode === "starburst") {
      // 最外圈接高压（φ=1），中心一点先放电（φ=0），结构固定在 φ=0（接地端）
      for (let x = 0; x < gridSize; x++) { phi[idx(x, 0)] = 1; phi[idx(x, gridSize - 1)] = 1; }
      for (let y = 0; y < gridSize; y++) { phi[idx(0, y)] = 1; phi[idx(gridSize - 1, y)] = 1; }
      const cx = gridSize >> 1, cy = gridSize >> 1;
      isCluster[idx(cx, cy)] = 1;
      stuckCount = 1;
      addCandidatesAround(cx, cy);
    } else {
      // strike 模式最早的写法把整条上边缘都钉成高压（φ=1），结果不管结构
      // 已经往下长了多远，紧挨着"电极"（上边缘）的候选点因为直接感受到
      // 那一整条边的高电势，φ 值天然偏高，按 φ^η 加权抽选时会一直被
      // 优先选中——于是结构反复横向消耗第 1 行，长成一条贴着顶部的横线，
      // 而不是真正往下劈。这是电极几何本身选错了，不是边界判断的小笔误。
      //
      // 正确做法：顶部电极应该只是一个点，不是一整条边；结构（放电通道）
      // 应当延续电极本身的电势 φ=1（而不是像 starburst 那样钉在 0），
      // 下边缘才是真正的接地目标 φ=0；上边缘其余部分和左右两侧都不该是
      // 固定电势，而是"开放"边界（诺伊曼条件：边界值直接取相邻内部格子的
      // 值，表示没有电流从那里流出），这样场在结构还没扰动的地方近似
      // 纯竖直，候选点的生长概率看它离接地端有多近（∝ (1-φ)^η），
      // 而不是看它离电极有多近——这样生长才会有"往下"的方向性。
      for (let x = 0; x < gridSize; x++) phi[idx(x, gridSize - 1)] = 0; // 下边缘接地，真正的目标
      const topX = gridSize >> 1;
      isCluster[idx(topX, 0)] = 1;
      phi[idx(topX, 0)] = 1; // 点电极，结构延续它的电势
      stuckCount = 1;
      addCandidatesAround(topX, 0);
    }
  }

  // strike 模式下，上边缘（除电极点外）和左右两侧都是开放（诺伊曼）边界：
  // 每次迭代前把边界值设成相邻内部格子的值，相当于"没有电流从这里流出"。
  // starburst 模式四条边都是真正钉死的电势，不需要这一步。
  function applyOpenBoundaries() {
    if (activePreset.mode !== "strike") return;
    const topX = gridSize >> 1;
    for (let x = 0; x < gridSize; x++) {
      if (x !== topX) phi[idx(x, 0)] = phi[idx(x, 1)];
    }
    for (let y = 0; y < gridSize; y++) {
      phi[idx(0, y)] = phi[idx(1, y)];
      phi[idx(gridSize - 1, y)] = phi[idx(gridSize - 2, y)];
    }
  }

  // 结构（已放电的格子）在 starburst 模式下代表接地端，电势固定在 0；
  // 在 strike 模式下代表延续电极的放电通道，电势固定在 1。
  function clusterPotential() {
    return activePreset.mode === "strike" ? 1 : 0;
  }

  // 这里真正出过一次 bug：y 方向的边界判断原来写的是 `ny >= 0 && ny < gridSize`，
  // 只排除了左右边界（x），没有对称地排除上下边界（y）。后果是：在 strike 模式里，
  // 种子就放在顶部那一整排"高压电极"上，它左右两侧的邻居虽然还在第 0 行，
  // 却会被当成合法候选点——而这一整行的电势被固定钉死在 1（全场最大值，
  // 从来不参与松弛迭代），按 φ^η 加权抽选时几乎每次都选中它们，于是结构
  // 一格格沿着顶部电极"横着爬"，而不是真正往下劈。用户在实际使用中观察到
  // "图形贴着顶部长成一条线"就是这个问题，和之前"场没收敛"是两个不同的
  // bug——当时只用 ASCII 图核实过 starburst（种子在中心）模式，没有同样
  // 核实种子正好落在边界行上的 strike 模式，这个漏洞就这样被漏掉了。
  // 修法是让 y 方向也严格排除边界行，和 x 方向的处理方式保持一致：候选点
  // 必须是真正的"介质"内部格子，不能是电极本身。
  function addCandidatesAround(x, y) {
    for (const [dx, dy] of DIRS4) {
      const nx = x + dx, ny = y + dy;
      if (nx > 0 && nx < gridSize - 1 && ny > 0 && ny < gridSize - 1 && !isCluster[idx(nx, ny)]) {
        candidateSet.add(idx(nx, ny));
      }
    }
  }

  function relaxStep(maxIters) {
    // 做最多 maxIters 次 SOR 迭代；提前收敛就提前返回。
    // isCluster 格子的电势钉死在 clusterPotential()（starburst 是 0，strike 是 1）。
    const cp = clusterPotential();
    let iters = 0;
    for (; iters < maxIters; iters++) {
      applyOpenBoundaries();
      let maxDelta = 0;
      for (let y = 1; y < gridSize - 1; y++) {
        const rowBase = y * gridSize;
        for (let x = 1; x < gridSize - 1; x++) {
          const i = rowBase + x;
          if (isCluster[i]) { phi[i] = cp; continue; }
          const avg = (phi[i - 1] + phi[i + 1] + phi[i - gridSize] + phi[i + gridSize]) * 0.25;
          const newVal = phi[i] + omega * (avg - phi[i]);
          const d = Math.abs(newVal - phi[i]);
          if (d > maxDelta) maxDelta = d;
          phi[i] = newVal;
        }
      }
      if (maxDelta < RELAX_TOL) { iters++; break; }
    }
    return iters;
  }

  // 用当前（可能还没完全重新收敛，但足够接近的）场，按场强加权随机选
  // GROWTH_PER_RELAX 个候选格子粘上去。场强怎么算取决于结构代表哪一端：
  // starburst 结构是接地端（φ=0），候选点离"远处高压"越近（φ 越大）场越强，
  // 权重 ∝ φ^η；strike 结构延续电极电势（φ=1），候选点离"下方接地"越近
  // （φ 越小）场越强，权重 ∝ (1-φ)^η。
  function growBatch() {
    lastGrown = [];
    const eta = activePreset.eta;
    const cp = clusterPotential();
    for (let b = 0; b < GROWTH_PER_RELAX && stuckCount < activePreset.particles; b++) {
      if (candidateSet.size === 0) break;
      const arr = [...candidateSet];
      const weights = arr.map(i => Math.pow(Math.max(0, cp === 0 ? phi[i] : 1 - phi[i]), eta));
      const totalW = weights.reduce((a, v) => a + v, 0);
      if (totalW <= 0) break;

      let r = Math.random() * totalW;
      let chosen = arr[arr.length - 1];
      for (let k = 0; k < arr.length; k++) {
        r -= weights[k];
        if (r <= 0) { chosen = arr[k]; break; }
      }
      isCluster[chosen] = 1;
      phi[chosen] = cp;
      candidateSet.delete(chosen);
      const cy = Math.floor(chosen / gridSize), cx = chosen % gridSize;
      stuckCount++;
      lastGrown.push([cx, cy, stuckCount]);
      addCandidatesAround(cx, cy);

      if (activePreset.mode === "strike" && cy >= gridSize - 2) {
        // 打穿到底边了：直接结束生长，不必再长满 particles 个点
        stuckCount = activePreset.particles;
        break;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 布局与绘制
  //
  // 生长过程在离屏 canvas (offCanvas) 上逐步绘制；可见 canvas 通过 canvas
  // 2D 变换（translate + scale）把离屏缓存合成上去，从而支持拖动和缩放，
  // 而不需要重新计算物理场。
  // ---------------------------------------------------------------------------
  let activeCanvas = null;
  let offCanvas = null;   // 离屏缓存，生长过程在这上面画
  let layout = null;
  let rafId = null;
  let renderToken = 0;
  let relaxIterAccum = 0; // 当前这一次"解到收敛"已经累计做了多少次迭代，用来判断是否该放弃（触发 RELAX_HARD_CAP）
  let currentView = null; // 最近一次 draw() 传入的 view，用于合成到可见 canvas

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

  function computeLayout(canvas) {
    const width = canvas.width;
    const height = Math.max(getGroundY(canvas), canvas.height * 0.6);
    const side = Math.min(width, height);
    const cell = side / gridSize;
    layout = {
      width, height, cell,
      offsetX: (width - gridSize * cell) / 2,
      offsetY: (height - gridSize * cell) / 2
    };
    return layout;
  }

  function colorForOrder(order) {
    const colors = PALETTES[activePreset.palette] || PALETTES.plasma;
    const t = Math.min(1, order / Math.max(1, activePreset.particles));
    const pos = t * (colors.length - 1);
    const k = Math.min(colors.length - 2, Math.floor(pos));
    return colors[k];
  }

  function drawBackground(ctx) {
    const isDark = document.documentElement.classList.contains("theme-dark");
    ctx.fillStyle = isDark ? "#0b0f14" : "#f8fafc";
    ctx.fillRect(0, 0, layout.width, layout.height);
  }

  function drawCell(ctx, x, y, order) {
    const L = layout;
    ctx.fillStyle = colorForOrder(order);
    ctx.fillRect(
      L.offsetX + x * L.cell,
      L.offsetY + y * L.cell,
      Math.ceil(L.cell) + 1,
      Math.ceil(L.cell) + 1
    );
  }

  function drawSeed(ctx) {
    if (activePreset.mode === "starburst") {
      drawCell(ctx, gridSize >> 1, gridSize >> 1, 0);
    } else {
      drawCell(ctx, gridSize >> 1, 0, 0);
    }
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

    // 图形的"自然中心"（离屏 canvas 上的中心点）
    const naturalCX = layout.width / 2;
    const naturalCY = layout.height / 2;

    // view.centerX/Y 的单位与 newtab.js 里对 Harmonograph 等模块一致：
    // 乘以 aspect 和 scale 再除以 rect 尺寸后得到的无量纲偏移。这里我们
    // 需要把它转回像素偏移。newtab.js 在 mousemove 里做的是：
    //   view.centerX += (dx / rect.width) * view.scale * aspect
    // 所以 view.centerX 的量纲是 "scale * aspect * 像素比"。为了抵消，
    // 把 panPx 定义为 centerX * (displayWidth / scale / aspect)。
    // 但由于 Lichtenberg 的离屏 canvas 与可见 canvas 尺寸相同，
    // 而且 invertY=true 已在 newtab.js 里取反了 dy 符号，这里只需：
    const panPxX = v.centerX * (w / s / (w / h));
    const panPxY = v.centerY * (h / s);

    ctx.save();
    // 先把坐标原点移到画面中心，缩放，再移回并加上平移
    ctx.translate(w / 2, h / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-naturalCX + panPxX, -naturalCY + panPxY);
    ctx.globalAlpha = fadeOpacity;
    ctx.drawImage(offCanvas, 0, 0);
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // 分块状态机：
  //   PHASE_RELAX → PHASE_GROW → (循环) → PHASE_HOLD(停留 5 秒) →
  //   PHASE_FADE(2 秒淡出) → 自动重新生长
  // ---------------------------------------------------------------------------
  const PHASE_RELAX = "relax", PHASE_GROW = "grow";
  const PHASE_HOLD = "hold", PHASE_FADE = "fade", PHASE_DONE = "done";
  const HOLD_DURATION = 5000;  // 停留时长（毫秒）
  const FADE_DURATION = 2000;  // 淡出时长（毫秒）
  let phase = PHASE_DONE;
  let holdStartTime = 0;       // PHASE_HOLD 开始时的 timestamp
  let fadeStartTime = 0;       // PHASE_FADE 开始时的 timestamp
  let fadeOpacity = 1;         // 当前淡出透明度 1→0

  function tick(token) {
    if (token !== renderToken || !activeCanvas) return;

    if (phase === PHASE_RELAX) {
      const iters = relaxStep(RELAX_CHUNK_ITERS);
      relaxIterAccum += iters;
      const convergedEarly = iters < RELAX_CHUNK_ITERS;
      if (convergedEarly || relaxIterAccum >= RELAX_HARD_CAP) {
        relaxIterAccum = 0;
        phase = PHASE_GROW;
      }
      rafId = requestAnimationFrame(() => tick(token));
      return;
    }

    if (phase === PHASE_GROW) {
      const offCtx = offCanvas.getContext("2d");
      growBatch();
      // 新生长的格子画到离屏 canvas
      for (const [x, y, order] of lastGrown) drawCell(offCtx, x, y, order);
      // 合成到可见 canvas
      compositeToScreen();
      if (stuckCount >= activePreset.particles || candidateSet.size === 0) {
        // 生长完成——进入停留阶段
        phase = PHASE_HOLD;
        holdStartTime = performance.now();
        rafId = requestAnimationFrame(() => tick(token));
        return;
      }
      phase = PHASE_RELAX;
      rafId = requestAnimationFrame(() => tick(token));
      return;
    }

    if (phase === PHASE_HOLD) {
      // 停留 5 秒，期间保持显示（可正常拖动/缩放，由 draw() 处理）
      const elapsed = performance.now() - holdStartTime;
      if (elapsed >= HOLD_DURATION) {
        // 进入淡出阶段
        phase = PHASE_FADE;
        fadeStartTime = performance.now();
      }
      rafId = requestAnimationFrame(() => tick(token));
      return;
    }

    if (phase === PHASE_FADE) {
      const elapsed = performance.now() - fadeStartTime;
      fadeOpacity = Math.max(0, 1 - elapsed / FADE_DURATION);
      compositeToScreen();
      if (fadeOpacity <= 0) {
        // 淡出完成——重置透明度，重新开始生长
        fadeOpacity = 1;
        startGrowth(activeCanvas);
        return; // startGrowth 会启动新的 tick 循环
      }
      rafId = requestAnimationFrame(() => tick(token));
      return;
    }
  }

  function startGrowth(canvas) {
    if (!canvas || typeof document === "undefined") return;
    activeCanvas = canvas;
    initField();
    fadeOpacity = 1;
    computeLayout(canvas);

    // 创建（或重建）离屏 canvas，尺寸与可见 canvas 一致
    if (!offCanvas) {
      offCanvas = document.createElement("canvas");
    }
    offCanvas.width = canvas.width;
    offCanvas.height = canvas.height;

    const offCtx = offCanvas.getContext("2d");
    drawBackground(offCtx);
    drawSeed(offCtx);

    // 立即合成一次到可见 canvas
    compositeToScreen();

    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    renderToken++;
    relaxIterAccum = 0;
    phase = PHASE_RELAX;
    const token = renderToken;
    rafId = requestAnimationFrame(() => tick(token));
  }

  // ---------------------------------------------------------------------------
  // 事件
  // ---------------------------------------------------------------------------
  let visibilityListenerBound = false;
  let pausedByVisibility = false;
  let holdPausedElapsed = 0;   // 暂停时 HOLD 阶段已经过的时间
  let fadePausedElapsed = 0;   // 暂停时 FADE 阶段已经过的时间

  function handleVisibilityChange() {
    if (document.hidden) {
      if (phase !== PHASE_DONE && rafId) {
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
  // - 第一次调用（或 offCanvas 不存在时）：启动生长。
  // - 后续调用（拖动/缩放）：仅用新的 view 重新合成离屏缓存到可见 canvas，
  //   不重新计算物理场，也不重启生长。
  function draw(canvas, view, subsampling = 1) {
    currentView = view || { centerX: 0, centerY: 0, scale: 1 };

    if (!offCanvas || activeCanvas !== canvas) {
      // 首次绘制或 canvas 变了——需要启动生长
      activeCanvas = canvas;
      bindEvents();
      startGrowth(canvas);
    } else {
      // 仅平移/缩放——直接合成离屏缓存
      compositeToScreen();
    }
  }

  function reset() {
    currentView = { centerX: 0, centerY: 0, scale: 1 };
    startGrowth(activeCanvas);
  }

  function randomize(canvas) {
    currentPresetIndex = presetRandomizer.next();
    activePreset = { ...PRESETS[currentPresetIndex] };
    currentView = { ...activePreset.view };
    startGrowth(canvas || activeCanvas);
    return { ...activePreset.view };
  }

  function cleanup() {
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    renderToken++;
    phase = PHASE_DONE;
    unbindEvents();
    activeCanvas = null;
    offCanvas = null;
    layout = null;
    phi = null;
    isCluster = null;
    candidateSet = null;
    currentView = null;
  }

  global.MathWonderSets = {
    ...(global.MathWonderSets || {}),
    Lichtenberg: {
      id: "Lichtenberg",
      get defaultView() { return { ...activePreset.view }; },
      draw,
      cleanup,
      randomize,
      reset,
      getCurrentParams,
      setCustomParams,
      get currentNameKey() { return activePreset.nameKey; },
      formula: "∇²φ=0,  P(候选点) ∝ φ^η",
      explanationUrl: "/tools/physics-wonder-box/lichtenberg.html",
    },
  };
})(window);

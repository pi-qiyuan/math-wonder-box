(function registerGaltonBoard(global) {
  // ---------------------------------------------------------------------------
  // 高尔顿板 Galton Board
  //
  // 球从正上方落下,每经过一排钉子就有大约一半的机会被拨向左边或右边,
  // 连续 N 排钉子之后,球会落进 N+1 个格口中的一个。单个球的落点完全是运气,
  // 但落点在哪个格口服从二项分布 B(N, 0.5) —— 这就是中心极限定理最直观的
  // 演示:格口中间高、两边低,球越多,堆出来的形状越接近钟形曲线。
  //
  // 实现上踩过一个坑,记录在这里避免以后重蹈覆辙:
  // 最早按"帕斯卡三角"那样让钉子逐行变宽,结果球一旦在中途越过某一排最外侧
  // 的钉子,后面就再也碰不到任何钉子,一路滑到边缘格口——这会让两端格口
  // 被不成比例地灌满,曲线变成两头翘的“兔耳朵”而不是钟形。
  // 换成"棋盘状固定宽度钉阵 + 两侧从头到尾都有实体墙"之后,球永远不会
  // 越过钉阵边界,分布就恢复正常了。另外每次球碰到钉子时会给一个很小的
  // 随机侧推(远小于碰撞本身的力),用来打破"球总是卡在同一条钉缝里"的
  // 完美格点效应;这个推力必须很轻,推力太大反而会把分布拉平成均匀分布,
  // 推力太小又会让两端偶尔被"卡死"的球灌爆——用头文件里的 KICK_* 常数控制。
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

  // bias：让重力带一点点水平分量,模拟"板子没放平"——球会更容易被推向一侧,
  // 曲线的峰值也会跟着偏移,是个很直观的"如果这个假设不成立会怎样"的演示。
  const PRESETS = [
    { id: "classic",  nameKey: "galton_preset_classic",  rows: 12, speed: 650, bias: 0,     restitution: 0.35, palette: "rainbow", showCurve: true,
      view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "dense",    nameKey: "galton_preset_dense",     rows: 16, speed: 420, bias: 0,     restitution: 0.32, palette: "ocean",   showCurve: true,
      view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "coarse",   nameKey: "galton_preset_coarse",    rows: 8,  speed: 550, bias: 0,     restitution: 0.4,  palette: "sunset",  showCurve: true,
      view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "skewLeft", nameKey: "galton_preset_skew_left", rows: 12, speed: 550, bias: -0.22, restitution: 0.35, palette: "candy",   showCurve: true,
      view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "skewRight",nameKey: "galton_preset_skew_right",rows: 12, speed: 550, bias: 0.22,  restitution: 0.35, palette: "ember",   showCurve: true,
      view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "confetti", nameKey: "galton_preset_confetti",  rows: 10, speed: 260, bias: 0,     restitution: 0.5,  palette: "neon",    showCurve: false,
      view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "slow",     nameKey: "galton_preset_slow",      rows: 14, speed: 900, bias: 0,     restitution: 0.3,  palette: "aurora",  showCurve: true,
      view: { centerX: 0, centerY: 0, scale: 1 } }
  ];

  const presetRandomizer = typeof TaboowRandomizer === "function"
    ? new TaboowRandomizer(PRESETS.length, 2)
    : { next: () => Math.floor(Math.random() * PRESETS.length) };
  let currentPresetIndex = presetRandomizer.next();
  let activePreset = { ...PRESETS[currentPresetIndex] };

  // --- 自定义参数的取值范围 ---
  const MIN_ROWS = 6, MAX_ROWS = 18;
  const MIN_SPEED = 150, MAX_SPEED = 1500;   // 两次投球之间的间隔(毫秒)
  const MAX_BIAS = 0.3;
  const MIN_RESTITUTION = 0.15, MAX_RESTITUTION = 0.6;

  // --- 物理与阵型常数(已用 Matter.js 单独跑过上千个球核实过分布形状,
  //     不要单独改动其中一个而不重新核实,几个数字是互相牵制的) ---
  const GRAVITY_Y = 4;
  const PEG_RESTITUTION_FIXED = 0.35; // 钉子恢复系数单独固定,activePreset.restitution 只影响球与地面/隔板
  const PEG_R_RATIO = 0.16;    // 钉子半径 = 格口宽度 × 此系数
  const BALL_R_RATIO = 0.20;   // 球半径 = 格口宽度 × 此系数(必须小于钉间空隙,否则球会被两颗钉子夹死)
  const PEG_JITTER_RATIO = 0.08; // 建板时每颗钉子的位置随机抖动,打破完美格点的"滑轨"效应
  const KICK_CAP = 0.35;       // 每次球碰到钉子时的最大侧推速度
  const KICK_VY_FACTOR = 0.12; // 侧推大小正比于当前下落速度,球越慢推得越轻
  const MAX_BALLS = 240;       // 达到上限后暂停投球,方便看清堆出来的直方图；点击画布重新开始

  function getCurrentParams() {
    return {
      rows: activePreset.rows,
      speed: activePreset.speed,
      bias: activePreset.bias,
      restitution: activePreset.restitution,
      showCurve: !!activePreset.showCurve,
      palette: activePreset.palette
    };
  }

  // opts: { rows, speed, bias, restitution, showCurve, palette }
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
      rows: Math.round(num(o.rows, base.rows, MIN_ROWS, MAX_ROWS, 0)),
      speed: Math.round(num(o.speed, base.speed, MIN_SPEED, MAX_SPEED, 0)),
      bias: num(o.bias, base.bias, -MAX_BIAS, MAX_BIAS, 2),
      restitution: num(o.restitution, base.restitution, MIN_RESTITUTION, MAX_RESTITUTION, 2),
      showCurve: o.showCurve === undefined ? !!base.showCurve : !!o.showCurve,
      palette: PALETTES[o.palette] ? o.palette : base.palette
    };

    rebuildColors();
    reset();
    if (canvas) computeLayout(canvas);
    return { ...activePreset.view };
  }

  // ---------------------------------------------------------------------------
  // Matter.js 世界
  // ---------------------------------------------------------------------------
  let engine = null;
  let pegBodies = [];
  let dividerBodies = [];
  let guideBodies = [];
  let groundBody = null, leftWallBody = null, rightWallBody = null;

  let activeCanvas = null;
  let animationId = null;
  let spawnTimer = null;
  let visibilityListenerBound = false;
  let collisionHandlerBound = false;

  let animState = "RUNNING"; // "RUNNING", "HOLDING", "FADING"
  let stateTimer = 0;        // 状态计时器(秒)
  let fadeOpacity = 1.0;     // 渐隐透明度 1.0 -> 0.0
  let lastTs = null;

  let layout = null;   // { width, height, spacing, binCount, leftEdge, rightEdge, pegR, ballR, topPegY, rowSpacing, binTop, groundY }
  let binColors = [];
  let ballColorOf = new Map(); // Matter body id -> {light, base, dark}
  let totalDropped = 0;
  let paused = false;   // 达到 MAX_BALLS 后为 true,直到 reset

  function rebuildColors() {
    binColors = PALETTES[activePreset.palette] || PALETTES.rainbow;
  }

  function hexToRgb(hex) {
    hex = hex.replace('#', '');
    if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
    const n = parseInt(hex, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function adjustBrightness(hex, percent) {
    const [r, g, b] = hexToRgb(hex);
    const c = v => Math.min(255, Math.max(0, v + percent));
    return `rgb(${c(r)}, ${c(g)}, ${c(b)})`;
  }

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
    const width = canvas.width;
    const height = canvas.height;
    const groundY = Math.max(getGroundY(canvas), height * 0.55);
    const rows = activePreset.rows;

    const topPegY = height * 0.14;
    const bottomPegY = groundY * 0.62;
    const rowSpacing = (bottomPegY - topPegY) / Math.max(1, rows - 1);
    const binCount = rows + 1;
    const spacing = width / (binCount + 2);
    const centerX = width / 2;
    const leftEdge = centerX - (binCount / 2) * spacing;
    const rightEdge = centerX + (binCount / 2) * spacing;
    const binTop = bottomPegY + rowSpacing * 0.9;

    layout = {
      width, height, rows, binCount, spacing, centerX, leftEdge, rightEdge,
      topPegY, bottomPegY, rowSpacing, binTop, groundY,
      pegR: spacing * PEG_R_RATIO,
      ballR: spacing * BALL_R_RATIO
    };
    return layout;
  }

  function clearWorldBodies() {
    if (!engine) return;
    const toRemove = [...pegBodies, ...dividerBodies, ...guideBodies];
    if (groundBody) toRemove.push(groundBody);
    if (leftWallBody) toRemove.push(leftWallBody);
    if (rightWallBody) toRemove.push(rightWallBody);
    if (toRemove.length) Matter.Composite.remove(engine.world, toRemove);
    pegBodies = [];
    dividerBodies = [];
    guideBodies = [];
    groundBody = leftWallBody = rightWallBody = null;
  }

  // 固定宽度的棋盘状钉阵:偶数行的钉子对准格口边界,奇数行错开半个格口宽度,
  // 两侧从钉阵顶部到格口顶部都有实体墙——这两点是分布能呈钟形的关键(见头部注释)。
  function buildBoard(canvas) {
    if (!engine || typeof Matter === "undefined") return;
    const { Bodies, Composite } = Matter;
    const L = computeLayout(canvas);

    clearWorldBodies();

    for (let r = 0; r < L.rows; r++) {
      const y = L.topPegY + r * L.rowSpacing;
      const evenRow = r % 2 === 0;
      const offset = evenRow ? 0 : 0.5;
      const count = evenRow ? L.binCount + 1 : L.binCount;
      for (let k = 0; k < count; k++) {
        const jitter = (Math.random() - 0.5) * L.spacing * PEG_JITTER_RATIO;
        const x = L.leftEdge + (k + offset) * L.spacing + jitter;
        pegBodies.push(Bodies.circle(x, y, L.pegR, {
          isStatic: true, restitution: PEG_RESTITUTION_FIXED, label: "peg"
        }));
      }
    }

    const guideThickness = L.spacing * 0.3;
    const guideTop = L.topPegY - L.rowSpacing;
    guideBodies = [
      Bodies.rectangle(L.leftEdge - guideThickness / 2, (guideTop + L.binTop) / 2, guideThickness, L.binTop - guideTop, { isStatic: true, label: "guide" }),
      Bodies.rectangle(L.rightEdge + guideThickness / 2, (guideTop + L.binTop) / 2, guideThickness, L.binTop - guideTop, { isStatic: true, label: "guide" })
    ];

    for (let i = 0; i <= L.binCount; i++) {
      const x = L.leftEdge + i * L.spacing;
      dividerBodies.push(Bodies.rectangle(x, (L.binTop + L.groundY) / 2, Math.max(2, L.spacing * 0.06), L.groundY - L.binTop, {
        isStatic: true, restitution: 0.1, label: "divider"
      }));
    }

    groundBody = Bodies.rectangle(L.width / 2, L.groundY + 50, L.width * 2, 100, { isStatic: true, restitution: 0.15 });
    leftWallBody = Bodies.rectangle(-50, L.height / 2, 100, L.height * 2, { isStatic: true });
    rightWallBody = Bodies.rectangle(L.width + 50, L.height / 2, 100, L.height * 2, { isStatic: true });

    Composite.add(engine.world, [...pegBodies, ...guideBodies, ...dividerBodies, groundBody, leftWallBody, rightWallBody]);
  }

  function initEngine(canvas) {
    if (typeof Matter === "undefined") return;
    if (!engine) engine = Matter.Engine.create();
    engine.gravity.y = GRAVITY_Y;
    engine.gravity.x = GRAVITY_Y * activePreset.bias;
    buildBoard(canvas);
    bindCollisionHandler();
  }

  // 球碰到钉子时的一点点随机侧推,详见文件顶部注释——只用来打破完美格点的
  // "滑轨"效应,力度必须远小于碰撞本身,否则会把钟形分布拉平成均匀分布。
  function bindCollisionHandler() {
    if (collisionHandlerBound || !engine || typeof Matter === "undefined") return;
    Matter.Events.on(engine, "collisionStart", (ev) => {
      for (const pair of ev.pairs) {
        const isPegA = pair.bodyA.label === "peg";
        const isPegB = pair.bodyB.label === "peg";
        if (!isPegA && !isPegB) continue;
        const ball = isPegA ? pair.bodyB : pair.bodyA;
        if (ball.isStatic) continue;
        const kick = (Math.random() - 0.5) * Math.min(KICK_CAP, Math.abs(ball.velocity.y) * KICK_VY_FACTOR);
        Matter.Body.setVelocity(ball, { x: ball.velocity.x + kick, y: ball.velocity.y });
      }
    });
    collisionHandlerBound = true;
  }

  function spawnBall() {
    if (!engine || typeof Matter === "undefined" || !layout || paused) return;
    const { Bodies, Composite } = Matter;

    const jitter = (Math.random() - 0.5) * layout.spacing * 0.05;
    const color = binColors[Math.floor(Math.random() * binColors.length)];
    const ball = Bodies.circle(layout.centerX + jitter, layout.height * 0.03, layout.ballR, {
      restitution: activePreset.restitution,
      friction: 0.05,
      frictionAir: 0.001
    });
    ballColorOf.set(ball.id, {
      base: color,
      light: adjustBrightness(color, 65),
      dark: adjustBrightness(color, -60)
    });
    Composite.add(engine.world, ball);
    totalDropped++;

    if (totalDropped >= MAX_BALLS) {
      paused = true;
      if (spawnTimer) { clearTimeout(spawnTimer); spawnTimer = null; }
    }
  }

  function autoSpawnLoop() {
    if (document.hidden || paused) return;
    spawnBall();
    spawnTimer = setTimeout(autoSpawnLoop, activePreset.speed * (0.7 + Math.random() * 0.6));
  }

  // ---------------------------------------------------------------------------
  // 理论曲线:二项分布 B(rows, p),p 由 bias 决定(bias=0 时 p=0.5)。
  // 只是用来对照,不参与物理模拟。
  // ---------------------------------------------------------------------------
  function binomialPmf(n, p) {
    const logC = new Array(n + 1);
    logC[0] = 0;
    for (let k = 1; k <= n; k++) logC[k] = logC[k - 1] + Math.log((n - k + 1) / k);
    const out = new Array(n + 1);
    for (let k = 0; k <= n; k++) {
      out[k] = Math.exp(logC[k] + k * Math.log(p) + (n - k) * Math.log(1 - p));
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // 绘制
  // ---------------------------------------------------------------------------
  function drawBall(ctx, x, y, r, colors, isDark, unit) {
    ctx.save();
    ctx.translate(x, y);
    ctx.shadowColor = isDark ? "rgba(0,0,0,0.5)" : "rgba(0,0,0,0.15)";
    ctx.shadowBlur = 4 * unit;
    ctx.shadowOffsetY = 2 * unit;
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

  function drawScene(ctx) {
    const isDark = document.documentElement.classList.contains("theme-dark");
    const L = layout;
    const unit = L.width / 900;

    ctx.fillStyle = isDark ? "#050607" : "#f8fafc";
    ctx.fillRect(0, 0, L.width, L.height);

    ctx.save();
    ctx.globalAlpha = fadeOpacity;

    // 钉子
    ctx.fillStyle = isDark ? "rgba(255,255,255,0.55)" : "rgba(30,41,59,0.55)";
    for (const peg of pegBodies) {
      ctx.beginPath();
      ctx.arc(peg.position.x, peg.position.y, L.pegR, 0, Math.PI * 2);
      ctx.fill();
    }

    // 格口隔板(细线,只画到地面,不画进钉阵区)
    ctx.strokeStyle = isDark ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.1)";
    ctx.lineWidth = Math.max(1, L.spacing * 0.03);
    ctx.beginPath();
    for (const d of dividerBodies) {
      ctx.moveTo(d.position.x, L.binTop);
      ctx.lineTo(d.position.x, L.groundY);
    }
    ctx.stroke();

    // 理论二项分布曲线(对照用,不代表物理模拟本身)
    if (activePreset.showCurve) {
      const p = 0.5 - Math.max(-1, Math.min(1, activePreset.bias)) * 0.5;
      const pmf = binomialPmf(L.rows, Math.min(0.95, Math.max(0.05, p)));
      const maxP = Math.max(...pmf);
      const curveH = (L.groundY - L.binTop) * 0.92;
      ctx.save();
      ctx.strokeStyle = isDark ? "rgba(129,140,248,0.55)" : "rgba(79,70,229,0.45)";
      ctx.lineWidth = Math.max(1.5, L.spacing * 0.045);
      ctx.setLineDash([L.spacing * 0.12, L.spacing * 0.12]);
      ctx.beginPath();
      for (let i = 0; i < L.binCount; i++) {
        const x = L.leftEdge + (i + 0.5) * L.spacing;
        const h = (pmf[i] / maxP) * curveH;
        const y = L.groundY - h;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // 球:按 y 排序,近处(y 大)的画在上面,视觉上更接近真实堆叠
    const balls = engine.world.bodies.filter(b => !b.isStatic);
    balls.sort((a, b) => a.position.y - b.position.y);
    for (const b of balls) {
      const colors = ballColorOf.get(b.id) || { base: "#94A3B8", light: "#E2E8F0", dark: "#334155" };
      drawBall(ctx, b.position.x, b.position.y, L.ballR, colors, isDark, unit);
    }

    // 顶部提示与计数
    ctx.save();
    ctx.fillStyle = isDark ? "rgba(255,255,255,0.4)" : "rgba(0,0,0,0.38)";
    ctx.font = `600 ${Math.max(10, Math.round(12 * unit))}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(`${totalDropped} / ${MAX_BALLS}`, L.width * 0.04, L.height * 0.04);
    ctx.restore();

    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // 动画循环与事件
  // ---------------------------------------------------------------------------
  function renderLoop(ts) {
    if (!activeCanvas || !engine) return;

    if (lastTs === null) lastTs = ts;
    const dt = Math.min(0.1, (ts - lastTs) / 1000);
    lastTs = ts;

    Matter.Engine.update(engine, 1000 / 60);

    if (animState === "RUNNING") {
      fadeOpacity = 1.0;
      if (totalDropped >= MAX_BALLS) {
        const balls = engine.world.bodies.filter(b => !b.isStatic);
        const allSettled = balls.length > 0 && balls.every(b => b.speed < 0.25 || b.position.y >= layout.groundY - layout.ballR * 2.5);
        stateTimer += dt;
        if (allSettled || stateTimer >= 4.0) {
          animState = "HOLDING";
          stateTimer = 0;
        }
      } else {
        stateTimer = 0;
      }
    } else if (animState === "HOLDING") {
      fadeOpacity = 1.0;
      stateTimer += dt;
      if (stateTimer >= 5.0) {
        animState = "FADING";
        stateTimer = 0;
      }
    } else if (animState === "FADING") {
      stateTimer += dt;
      fadeOpacity = Math.max(0, 1.0 - stateTimer / 2.0);
      if (stateTimer >= 2.0) {
        reset();
        animationId = requestAnimationFrame(renderLoop);
        return;
      }
    }

    const ctx = activeCanvas.getContext("2d");
    if (ctx && layout) drawScene(ctx);

    animationId = requestAnimationFrame(renderLoop);
  }

  function handleVisibilityChange() {
    if (document.hidden) {
      if (spawnTimer) { clearTimeout(spawnTimer); spawnTimer = null; }
      if (animationId) { cancelAnimationFrame(animationId); animationId = null; }
    } else {
      lastTs = null;
      if (!spawnTimer && !paused) autoSpawnLoop();
      if (!animationId && activeCanvas) animationId = requestAnimationFrame(renderLoop);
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
    if (typeof Matter === "undefined") return;
    if (!binColors.length) rebuildColors();

    initEngine(canvas);
    bindEvents(canvas);

    lastTs = null;
    if (!spawnTimer && !document.hidden && !paused) autoSpawnLoop();
    if (!animationId && !document.hidden) animationId = requestAnimationFrame(renderLoop);
  }

  function reset() {
    totalDropped = 0;
    paused = false;
    animState = "RUNNING";
    stateTimer = 0;
    fadeOpacity = 1.0;
    lastTs = null;
    ballColorOf.clear();

    if (engine) {
      const balls = engine.world.bodies.filter(b => !b.isStatic);
      Matter.Composite.remove(engine.world, balls);
      if (activeCanvas) buildBoard(activeCanvas);
    }

    if (spawnTimer) { clearTimeout(spawnTimer); spawnTimer = null; }
    if (activeCanvas && !document.hidden) autoSpawnLoop();
  }

  function randomize(canvas) {
    currentPresetIndex = presetRandomizer.next();
    activePreset = { ...PRESETS[currentPresetIndex] };
    rebuildColors();

    if (engine) {
      engine.gravity.y = GRAVITY_Y;
      engine.gravity.x = GRAVITY_Y * activePreset.bias;
    }
    reset();
    if (canvas) computeLayout(canvas);
    return { ...activePreset.view };
  }

  function cleanup() {
    if (animationId) { cancelAnimationFrame(animationId); animationId = null; }
    if (spawnTimer) { clearTimeout(spawnTimer); spawnTimer = null; }
    unbindEvents();

    if (engine && typeof Matter !== "undefined") {
      Matter.Composite.clear(engine.world, false);
      Matter.Engine.clear(engine);
      engine = null;
    }
    pegBodies = []; dividerBodies = []; guideBodies = [];
    groundBody = leftWallBody = rightWallBody = null;
    collisionHandlerBound = false;
    ballColorOf.clear();
    activeCanvas = null;
    layout = null;
    animState = "RUNNING";
    stateTimer = 0;
    fadeOpacity = 1.0;
    lastTs = null;
  }

  rebuildColors();

  global.MathWonderSets = {
    ...(global.MathWonderSets || {}),
    GaltonBoard: {
      id: "GaltonBoard",
      get defaultView() { return { ...activePreset.view }; },
      draw,
      cleanup,
      randomize,
      reset,
      getCurrentParams,
      setCustomParams,
      get currentNameKey() { return activePreset.nameKey; },
      formula: "P(k) = C(N,k) · 0.5ᴺ",
      explanationUrl: "/tools/physics-wonder-box/galton-board.html",
    },
  };
})(window);

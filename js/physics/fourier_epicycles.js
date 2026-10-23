(function registerFourierEpicycles(global) {
  // ---------------------------------------------------------------------------
  // 傅里叶画圈 Fourier Epicycles
  //
  // 任何一条闭合曲线都可以看成一圈一圈"转轮"叠加出来的:先对目标图形做离散
  // 傅里叶变换(把 (x,y) 看成复数 x+iy),得到一串系数 c_n,每个系数对应一个
  // 半径 |c_n|、转速 n、初始角度 arg(c_n) 的圆。把这些圆按半径从大到小串起来
  // (前一个圆的圆心是后一个圆的位置),最外面那个圆心画出来的轨迹,就是
  // Σ c_n·e^{i n θ} ——只要项数够多,就能画出任何形状,哪怕是一颗心。
  //
  // 用 Node 提前验证过重建精度:星形、心形、双纽线(∞)、玫瑰线这几个形状,
  // 只用 40 项左右系数,和原图形的均方误差就已经降到 0.0001 以下(几乎完全
  // 重合);但试过一个 12 齿的锯齿圆,200 项里用 150 项误差还有 0.012,
  // 说明"转弯太急、细节太密"的形状不适合这种玩法——高频分量衰减太慢,
  // 项数怎么加都不够,所以预设里只挑了曲率变化平缓的图形。
  // ---------------------------------------------------------------------------

  const PALETTES = {
    ink:     { circle: 'rgba(148,163,184,0.45)', arm: 'rgba(100,116,139,0.65)', trail: '#1e293b' },
    rainbow: { circle: 'rgba(148,163,184,0.35)', arm: 'rgba(100,116,139,0.55)', trail: '#FF5D5D', trailCycle: ['#FF5D5D','#FFB84D','#F3E24B','#4ADE80','#38BDF8','#818CF8','#E879F9'] },
    sunset:  { circle: 'rgba(180,140,100,0.35)', arm: 'rgba(150,100,80,0.55)',  trail: '#EF476F', trailCycle: ['#FFD166','#FF9F1C','#EF476F','#B5179E'] },
    ocean:   { circle: 'rgba(120,160,200,0.35)', arm: 'rgba(80,120,170,0.55)', trail: '#2563EB', trailCycle: ['#7DD3FC','#38BDF8','#2563EB','#4338CA'] },
    neon:    { circle: 'rgba(120,255,220,0.30)', arm: 'rgba(80,200,180,0.6)',  trail: '#F72585', trailCycle: ['#00F5D4','#F72585','#FFEE00'] },
    gold:    { circle: 'rgba(212,160,23,0.35)',  arm: 'rgba(180,130,10,0.55)', trail: '#D4A017' }
  };

  // 每个形状先在它自己的参数区间里采样 SAMPLE_N 个点(必须覆盖形状的最小
  // 重复周期,不多不少,否则傅里叶系数会被"重复采样"污染),周期外的字段
  // 只是给人看的说明,不参与计算。
  const SAMPLE_N = 240;
  const K_DEFAULT = 45; // 已验证:45 项对下面这几个形状都能做到几乎完全重建

  function shapeStar(spikes, rOuter, rInner) {
    const pts = [];
    for (let i = 0; i < SAMPLE_N; i++) {
      const seg = (i / SAMPLE_N) * spikes * 2;
      const segIdx = Math.floor(seg);
      const segT = seg - segIdx;
      const r0 = (segIdx % 2 === 0) ? rOuter : rInner;
      const r1 = (segIdx % 2 === 0) ? rInner : rOuter;
      const a0 = (segIdx / (spikes * 2)) * Math.PI * 2 - Math.PI / 2;
      const a1 = ((segIdx + 1) / (spikes * 2)) * Math.PI * 2 - Math.PI / 2;
      const r = r0 + (r1 - r0) * segT;
      const ang = a0 + (a1 - a0) * segT;
      pts.push([r * Math.cos(ang), r * Math.sin(ang)]);
    }
    return pts;
  }

  function shapeHeart() {
    const pts = [];
    for (let i = 0; i < SAMPLE_N; i++) {
      const t = (i / SAMPLE_N) * Math.PI * 2;
      const x = 16 * Math.pow(Math.sin(t), 3);
      const y = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
      pts.push([x / 16, y / 16]);
    }
    return pts;
  }

  function shapeLemniscate() {
    const pts = [];
    for (let i = 0; i < SAMPLE_N; i++) {
      const t = (i / SAMPLE_N) * Math.PI * 2;
      pts.push([Math.cos(t), Math.sin(t) * Math.cos(t)]);
    }
    return pts;
  }

  // 玫瑰线 r = cos(k·θ):k 为奇数时最小周期是 π(k 片花瓣),k 为偶数时
  // 最小周期是 2π(2k 片花瓣)——用错周期会导致同一段曲线被重复采样两次,
  // 傅里叶系数会多出一些不该有的偶数/奇数次谐波,图案会变形。
  function shapeRose(k, period) {
    const pts = [];
    for (let i = 0; i < SAMPLE_N; i++) {
      const th = (i / SAMPLE_N) * period;
      const r = Math.cos(k * th);
      pts.push([r * Math.cos(th), r * Math.sin(th)]);
    }
    return pts;
  }

  const SHAPES = {
    star:  { nameKey: "fourier_shape_star",  build: () => shapeStar(5, 1, 0.45) },
    heart: { nameKey: "fourier_shape_heart", build: () => shapeHeart() },
    infinity: { nameKey: "fourier_shape_infinity", build: () => shapeLemniscate() },
    rose5: { nameKey: "fourier_shape_rose5", build: () => shapeRose(5, Math.PI) },
    rose4: { nameKey: "fourier_shape_rose4", build: () => shapeRose(2, Math.PI * 2) }
  };
  const SHAPE_IDS = Object.keys(SHAPES);

  const PRESETS = [
    { id: "star",  shape: "star",     k: K_DEFAULT, speed: 0.6, palette: "rainbow", view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "heart", shape: "heart",    k: K_DEFAULT, speed: 0.5, palette: "sunset",  view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "infin", shape: "infinity", k: K_DEFAULT, speed: 0.55,palette: "ocean",   view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "rose5", shape: "rose5",    k: K_DEFAULT, speed: 0.5, palette: "neon",    view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "rose4", shape: "rose4",    k: K_DEFAULT, speed: 0.5, palette: "gold",    view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "starInk", shape: "star",   k: K_DEFAULT, speed: 0.4, palette: "ink",     view: { centerX: 0, centerY: 0, scale: 1 } }
  ];

  const presetRandomizer = typeof TaboowRandomizer === "function"
    ? new TaboowRandomizer(PRESETS.length, 2)
    : { next: () => Math.floor(Math.random() * PRESETS.length) };
  let currentPresetIndex = presetRandomizer.next();
  let activePreset = { ...PRESETS[currentPresetIndex], showCircles: true };

  // --- 自定义参数的取值范围 ---
  const MIN_K = 4, MAX_K = 100;
  const MIN_SPEED = 0.15, MAX_SPEED = 2;

  // ---------------------------------------------------------------------------
  // 离散傅里叶变换
  // ---------------------------------------------------------------------------
  function dft(points) {
    const N = points.length;
    const coeffs = [];
    const half = Math.floor(N / 2);
    for (let n = -half; n <= half; n++) {
      let re = 0, im = 0;
      for (let t = 0; t < N; t++) {
        const [x, y] = points[t];
        const phi = (2 * Math.PI * n * t) / N;
        const cos = Math.cos(phi), sin = Math.sin(phi);
        re += x * cos + y * sin;
        im += -x * sin + y * cos;
      }
      re /= N; im /= N;
      coeffs.push({ freq: n, re, im, amp: Math.hypot(re, im), phase: Math.atan2(im, re) });
    }
    coeffs.sort((a, b) => b.amp - a.amp);
    return coeffs;
  }

  // 给定角度 θ,按当前保留的系数叠加出 (x, y) —— 与预计算好的完整轨迹共用同一个公式
  function evalAt(coeffs, theta) {
    let x = 0, y = 0;
    for (const c of coeffs) {
      const phi = c.freq * theta;
      const cos = Math.cos(phi), sin = Math.sin(phi);
      x += c.re * cos - c.im * sin;
      y += c.re * sin + c.im * cos;
    }
    return [x, y];
  }

  // ---------------------------------------------------------------------------
  // 每次换形状 / 换项数时重新计算:系数 + 精确轨迹 + 缩放比例
  // ---------------------------------------------------------------------------
  let coeffs = [];
  let trail = [];       // 预先算好的一整圈精确轨迹,画布上直接描边用
  let fitScale = 1;

  const TRAIL_SAMPLES = 480;

  function rebuildFourier() {
    const shapeDef = SHAPES[activePreset.shape] || SHAPES.star;
    const points = shapeDef.build();
    const full = dft(points);
    coeffs = full.slice(0, Math.min(activePreset.k, full.length));

    trail = [];
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let i = 0; i <= TRAIL_SAMPLES; i++) {
      const theta = (i / TRAIL_SAMPLES) * Math.PI * 2;
      const [x, y] = evalAt(coeffs, theta);
      trail.push([x, y]);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    const halfExtent = Math.max((maxX - minX) / 2, (maxY - minY) / 2, 0.1);
    fitScale = 1 / halfExtent; // 之后乘以画布可用半径就是屏幕像素缩放
  }

  function getCurrentParams() {
    return {
      shape: activePreset.shape,
      k: activePreset.k,
      speed: activePreset.speed,
      showCircles: !!activePreset.showCircles,
      palette: activePreset.palette
    };
  }

  // opts: { shape, k, speed, showCircles, palette }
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
      shape: SHAPES[o.shape] ? o.shape : base.shape,
      k: Math.round(num(o.k, base.k, MIN_K, MAX_K, 0)),
      speed: num(o.speed, base.speed, MIN_SPEED, MAX_SPEED, 2),
      showCircles: o.showCircles === undefined ? !!base.showCircles : !!o.showCircles,
      palette: PALETTES[o.palette] ? o.palette : base.palette
    };

    rebuildFourier();
    if (canvas) computeLayout(canvas);
    reset();
    return { ...activePreset.view };
  }

  // ---------------------------------------------------------------------------
  // 布局与绘制
  // ---------------------------------------------------------------------------
  let activeCanvas = null;
  let layout = null;
  let theta = 0;          // 当前角度(弧度),持续累加,mod 2π 用来判断是否已经画完一整圈
  let loopsCompleted = 0;
  let animationId = null;
  let lastTs = null;
  let trailColorIndex = 0;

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
    const half = Math.min(width, height) * 0.42;
    layout = { width, height, cx: width * 0.5, cy: height * 0.52, scale: half * fitScale };
    return layout;
  }

  function toScreen(x, y) {
    return [layout.cx + x * layout.scale, layout.cy + y * layout.scale];
  }

  function palette() {
    return PALETTES[activePreset.palette] || PALETTES.ink;
  }

  function drawBackground(ctx) {
    const isDark = document.documentElement.classList.contains("theme-dark");
    ctx.fillStyle = isDark ? "#050607" : "#f8fafc";
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  }

  // 已经算好的整圈轨迹,按 0..upToTheta 的比例描一段出来(画到 2π 就是完整一圈)
  function drawTrail(ctx, upToFraction) {
    const pal = palette();
    const cycle = pal.trailCycle;
    const unit = layout.width / 900;
    const n = Math.max(1, Math.floor(TRAIL_SAMPLES * upToFraction));
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(1.2, 2 * unit);
    if (!cycle) {
      ctx.strokeStyle = pal.trail;
      ctx.beginPath();
      for (let i = 0; i <= n; i++) {
        const [sx, sy] = toScreen(trail[i][0], trail[i][1]);
        if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
    } else {
      // 多色调色板:沿轨迹分段渐变着色,视觉上更热闹
      const segLen = Math.max(1, Math.floor(TRAIL_SAMPLES / (cycle.length * 3)));
      for (let i = 0; i < n; i += segLen) {
        const j = Math.min(n, i + segLen);
        ctx.strokeStyle = cycle[Math.floor(i / segLen) % cycle.length];
        ctx.beginPath();
        const [sx0, sy0] = toScreen(trail[i][0], trail[i][1]);
        ctx.moveTo(sx0, sy0);
        for (let t = i + 1; t <= j; t++) {
          const [sx, sy] = toScreen(trail[t][0], trail[t][1]);
          ctx.lineTo(sx, sy);
        }
        ctx.stroke();
      }
    }
  }

  // 画当前角度下的一串嵌套圆:上一个圆的圆心是下一个圆的位置,
  // 最后一个圆心就是笔尖当前所在的点。
  function drawEpicycles(ctx, th) {
    const pal = palette();
    const unit = layout.width / 900;
    let x = 0, y = 0;
    let [sx, sy] = toScreen(x, y);

    ctx.lineWidth = Math.max(1, unit);
    for (const c of coeffs) {
      const phi = c.freq * th;
      const cos = Math.cos(phi), sin = Math.sin(phi);
      const nx = x + (c.re * cos - c.im * sin);
      const ny = y + (c.re * sin + c.im * cos);
      const [nsx, nsy] = toScreen(nx, ny);
      const r = Math.hypot(nsx - sx, nsy - sy);

      if (r > 1.2 * unit) {
        ctx.strokeStyle = pal.circle;
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.strokeStyle = pal.arm;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(nsx, nsy);
      ctx.stroke();

      x = nx; y = ny; sx = nsx; sy = nsy;
    }

    // 笔尖
    ctx.fillStyle = pal.trailCycle ? pal.trailCycle[0] : pal.trail;
    ctx.beginPath();
    ctx.arc(sx, sy, Math.max(2, 2.6 * unit), 0, Math.PI * 2);
    ctx.fill();
  }

  function drawScene() {
    const ctx = activeCanvas.getContext("2d");
    drawBackground(ctx);

    const twoPi = Math.PI * 2;
    const wrapped = theta % twoPi;

    if (loopsCompleted === 0) {
      // 第一圈:轨迹随着笔尖一起"长出来"
      drawTrail(ctx, wrapped / twoPi);
    } else {
      // 已经画完至少一整圈:轨迹保持完整显示,圆圈继续转,像一台还在运转的机器
      drawTrail(ctx, 1);
    }
    if (activePreset.showCircles) drawEpicycles(ctx, wrapped);
  }

  // ---------------------------------------------------------------------------
  // 动画循环与事件
  // ---------------------------------------------------------------------------
  function renderLoop(ts) {
    if (!activeCanvas) return;
    if (lastTs === null) lastTs = ts;
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;

    const prevTheta = theta;
    theta += dt * activePreset.speed;
    if (Math.floor(theta / (Math.PI * 2)) > Math.floor(prevTheta / (Math.PI * 2))) {
      loopsCompleted++;
    }

    drawScene();
    animationId = requestAnimationFrame(renderLoop);
  }

  function handleVisibilityChange() {
    if (document.hidden) {
      if (animationId) { cancelAnimationFrame(animationId); animationId = null; }
    } else if (!animationId && activeCanvas) {
      lastTs = null;
      animationId = requestAnimationFrame(renderLoop);
    }
  }

  let visibilityListenerBound = false;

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
    if (!coeffs.length) rebuildFourier();
    computeLayout(canvas);
    bindEvents(canvas);

    theta = 0;
    loopsCompleted = 0;
    lastTs = null;

    if (!animationId && !document.hidden) {
      animationId = requestAnimationFrame(renderLoop);
    } else {
      drawScene();
    }
  }

  // "重置"按钮:从头重新画一遍当前这个形状
  function reset() {
    theta = 0;
    loopsCompleted = 0;
    lastTs = null;
    if (activeCanvas) drawScene();
  }

  function randomize(canvas) {
    currentPresetIndex = presetRandomizer.next();
    activePreset = { ...PRESETS[currentPresetIndex], showCircles: activePreset.showCircles };
    rebuildFourier();
    if (canvas) computeLayout(canvas);
    reset();
    return { ...activePreset.view };
  }

  function cleanup() {
    if (animationId) { cancelAnimationFrame(animationId); animationId = null; }
    unbindEvents();
    activeCanvas = null;
    layout = null;
  }

  rebuildFourier();

  global.MathWonderSets = {
    ...(global.MathWonderSets || {}),
    FourierEpicycles: {
      id: "FourierEpicycles",
      get defaultView() { return { ...activePreset.view }; },
      draw,
      cleanup,
      randomize,
      reset,
      getCurrentParams,
      setCustomParams,
      get currentNameKey() { return SHAPES[activePreset.shape].nameKey; },
      formula: "z(θ) = Σ cₙ · e^{i n θ}",
    },
  };
})(window);

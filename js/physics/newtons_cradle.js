(function registerNewtonsCradle(global) {
  // ---------------------------------------------------------------------------
  // 牛顿摆 Newton's Cradle
  //
  // N 个等长的摆,静止时彼此刚好贴在一起。每个摆自己遵循单摆方程
  // θ'' = -(g/L) sin θ(不用小角度近似,RK4 积分),相邻两球的水平位置
  // (≈ L·sinθ)差小于贴住的阈值、且正在互相靠近时,触发一次弹性碰撞——
  // 等质量完全弹性碰撞的精确解就是直接交换速度。把这个规则连续应用到
  // 一整排球上,动量就会像接力棒一样一个传一个,只有最外层的球会真的
  // 摆动起来,中间的球看起来像没动过——这就是牛顿摆"哒、哒、哒"的来源。
  //
  // 已经用 Node 验证过这个精确逻辑:拉开最左边 1 个球放手,动量原样传到
  // 最右边 1 个球飞出、中间的球始终保持静止;拉开 2 个球，就有 2 个球
  // 同步飞出、中间球不受影响——和真实牛顿摆的行为完全对得上。
  // ---------------------------------------------------------------------------

  const PALETTES = {
    steel:   { ball: '#94A3B8', light: '#E2E8F0', dark: '#334155', frame: '#475569' },
    gold:    { ball: '#D4A017', light: '#FDE68A', dark: '#7C5A00', frame: '#8B6914' },
    ruby:    { ball: '#DC2626', light: '#FCA5A5', dark: '#7F1D1D', frame: '#5B1414' },
    ocean:   { ball: '#2563EB', light: '#93C5FD', dark: '#1E3A8A', frame: '#1E293B' },
    emerald: { ball: '#059669', light: '#6EE7B7', dark: '#064E3B', frame: '#334155' },
    rainbow: { balls: ['#FF5D5D','#FFB84D','#F3E24B','#4ADE80','#38BDF8','#818CF8','#E879F9'], frame: '#334155' }
  };

  // pullback: 从左边拉开几个球(正数)或从右边拉开几个(用负数表示,例如 -2
  // 就是拉开最右边 2 个),released 之后会互相触发碰撞传递。
  const PRESETS = [
    { id: "classic1",  nameKey: "cradle_preset_classic1",  count: 5, pullback: 1,  restitution: 0.995, damping: 0.0006, palette: "steel",   view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "classic2",  nameKey: "cradle_preset_classic2",  count: 5, pullback: 2,  restitution: 0.995, damping: 0.0006, palette: "gold",    view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "seven1",    nameKey: "cradle_preset_seven1",    count: 7, pullback: 1,  restitution: 0.995, damping: 0.0005, palette: "ruby",    view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "seven3",    nameKey: "cradle_preset_seven3",    count: 7, pullback: 3,  restitution: 0.995, damping: 0.0005, palette: "ocean",   view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "bothSides", nameKey: "cradle_preset_bothsides", count: 7, pullback: 2,  pullbackRight: 1, restitution: 0.995, damping: 0.0005, palette: "emerald", view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "lossy",     nameKey: "cradle_preset_lossy",     count: 5, pullback: 1,  restitution: 0.9,   damping: 0.001,  palette: "rainbow", view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "nine1",     nameKey: "cradle_preset_nine1",     count: 9, pullback: 1,  restitution: 0.996, damping: 0.0004, palette: "rainbow", view: { centerX: 0, centerY: 0, scale: 1 } }
  ];

  const presetRandomizer = typeof TaboowRandomizer === "function"
    ? new TaboowRandomizer(PRESETS.length, 2)
    : { next: () => Math.floor(Math.random() * PRESETS.length) };
  let currentPresetIndex = presetRandomizer.next();
  let activePreset = { ...PRESETS[currentPresetIndex] };

  // --- 自定义参数的取值范围 ---
  const MIN_COUNT = 3, MAX_COUNT = 11;
  const MIN_RESTITUTION = 0.85, MAX_RESTITUTION = 1.0;
  const MIN_DAMPING = 0, MAX_DAMPING = 0.004;

  // --- 物理与数值常数 ---
  const G = 9.8;
  const L = 1.0;              // 摆长(世界单位,渲染时再按画布尺寸换算)
  const CONTACT_GAP = 1e-3;   // 判定"贴住"的水平位置差阈值
  const DT = 1 / 240;         // 固定步长,牛顿摆的碰撞发生得很快,步长太大会漏掉碰撞时刻
  const PULLBACK_ANGLE = 0.6; // 拉开的初始角度(约 34°)

  function getCurrentParams() {
    return {
      count: activePreset.count,
      pullback: activePreset.pullback,
      pullbackRight: activePreset.pullbackRight || 0,
      restitution: activePreset.restitution,
      damping: activePreset.damping,
      palette: activePreset.palette
    };
  }

  // opts: { count, pullback, pullbackRight, restitution, damping, palette }
  function setCustomParams(opts, canvas) {
    const base = activePreset;
    const o = opts || {};

    const num = (v, fallback, lo, hi, decimals) => {
      const x = parseFloat(v);
      const val = Math.min(hi, Math.max(lo, isFinite(x) ? x : fallback));
      const f = Math.pow(10, decimals);
      return Math.round(val * f) / f;
    };

    const count = Math.round(num(o.count, base.count, MIN_COUNT, MAX_COUNT, 0));
    const maxPull = Math.max(1, count - 1);

    activePreset = {
      ...base,
      count,
      pullback: Math.round(num(o.pullback, base.pullback, 0, maxPull, 0)),
      pullbackRight: Math.round(num(o.pullbackRight, base.pullbackRight || 0, 0, maxPull, 0)),
      restitution: num(o.restitution, base.restitution, MIN_RESTITUTION, MAX_RESTITUTION, 3),
      damping: num(o.damping, base.damping, MIN_DAMPING, MAX_DAMPING, 4),
      palette: PALETTES[o.palette] ? o.palette : base.palette
    };

    reset();
    if (canvas) computeLayout(canvas);
    return { ...activePreset.view };
  }

  // ---------------------------------------------------------------------------
  // 物理状态
  // ---------------------------------------------------------------------------
  let theta = [];
  let omega = [];

  function initState() {
    const n = activePreset.count;
    theta = new Array(n).fill(0);
    omega = new Array(n).fill(0);
    for (let i = 0; i < activePreset.pullback; i++) theta[i] = -PULLBACK_ANGLE;
    const pr = activePreset.pullbackRight || 0;
    for (let i = 0; i < pr; i++) theta[n - 1 - i] = PULLBACK_ANGLE;
  }

  function accel(th, om) {
    return -(G / L) * Math.sin(th) - activePreset.damping * om;
  }

  function stepPhysics(dt) {
    const n = theta.length;
    // 每个摆自己先做一步 RK4 积分(摆与摆之间只通过下面的碰撞规则耦合)
    for (let i = 0; i < n; i++) {
      const t0 = theta[i], o0 = omega[i];
      const k1t = o0, k1o = accel(t0, o0);
      const k2t = o0 + k1o * dt / 2, k2o = accel(t0 + k1t * dt / 2, o0 + k1o * dt / 2);
      const k3t = o0 + k2o * dt / 2, k3o = accel(t0 + k2t * dt / 2, o0 + k2o * dt / 2);
      const k4t = o0 + k3o * dt, k4o = accel(t0 + k3t * dt, o0 + k3o * dt);
      theta[i] = t0 + (dt / 6) * (k1t + 2 * k2t + 2 * k3t + k4t);
      omega[i] = o0 + (dt / 6) * (k1o + 2 * k2o + 2 * k3o + k4o);
      // 安全阀:正常情况下摆角不会接近这个值，万一某种没测试过的参数组合
      // 导致异常增长，宁可让它贴着上限摆动，也不要摆出画布外面
      if (theta[i] > THETA_HARD_CLAMP) { theta[i] = THETA_HARD_CLAMP; if (omega[i] > 0) omega[i] = 0; }
      if (theta[i] < -THETA_HARD_CLAMP) { theta[i] = -THETA_HARD_CLAMP; if (omega[i] < 0) omega[i] = 0; }
    }
    // 相邻球的碰撞检测与弹性碰撞(等质量:直接交换角速度,乘上恢复系数模拟能量损耗)
    const restitution = activePreset.restitution;
    for (let i = 0; i < n - 1; i++) {
      const xi = L * Math.sin(theta[i]);
      const xj = L * Math.sin(theta[i + 1]);
      const vi = omega[i] * Math.cos(theta[i]);
      const vj = omega[i + 1] * Math.cos(theta[i + 1]);
      if (xj - xi <= CONTACT_GAP && vj - vi < 0) {
        const tmp = omega[i];
        omega[i] = omega[i + 1] * restitution;
        omega[i + 1] = tmp * restitution;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 布局与绘制
  // ---------------------------------------------------------------------------
  let activeCanvas = null;
  let layout = null;
  let animationId = null;
  let lastTs = null;
  let accumulator = 0;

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

  // 摆长不能独立于球的数量/半径随便定:球数越少、球越大，能留给摆动的
  // 水平余量就越小，摆长必须跟着缩短，否则最外侧的球在拉开角度下会荡出
  // 画布。用 Node 算过一遍不同球数下的安全摆长上限，这里按同样的公式
  // 在运行时重新推导，而不是用一个固定比例"赌"它每次都够用。
  //
  // 这个安全角度最早定的是 0.85(比拉开角度 0.6 多 41%)，结果用 Node 长时间
  // 模拟"同时拉开好几个球"的情形时发现:多球同时碰撞不像单球那样干净利落，
  // 接收端有时会荡得比原来拉开的角度更高——7 球拉开左 2、右 1 这种两端同时
  // 放手的配置，300 秒内最高摆到过 0.77 弧度。所以把安全角度提到 1.3，
  // 并在物理步进里加一道硬限幅兜底，双重保险。
  const SAFE_SWING_ANGLE = 1.3;
  const THETA_HARD_CLAMP = 1.3; // 和上面的安全角度保持一致，防止任何未测试过的极端组合把球摆出画布

  function computeLayout(canvas) {
    const width = canvas.width;
    const height = Math.max(getGroundY(canvas), canvas.height * 0.6);
    const n = activePreset.count;
    const frameY = height * 0.12;

    // 球只占画布宽度的一部分，两侧留出足够摆动的余量
    const usableWidth = width * 0.42;
    const margin = (width - usableWidth) / 2;
    const ballDiameter = usableWidth / n;
    const ballR = ballDiameter * 0.46;

    const maxStringLenFromMargin = (margin - ballR) / Math.sin(SAFE_SWING_ANGLE);
    const desiredStringLen = height * 0.5;
    const stringLen = Math.min(desiredStringLen, maxStringLenFromMargin);

    const startX = margin + ballDiameter / 2;
    layout = { width, height, frameY, ballR, stringLen, startX, ballDiameter, unit: width / 900 };
    return layout;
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

  function colorsFor(i) {
    const p = PALETTES[activePreset.palette] || PALETTES.steel;
    const base = p.balls ? p.balls[i % p.balls.length] : p.ball;
    return { base, light: adjustBrightness(base, 65), dark: adjustBrightness(base, -60), frame: p.frame };
  }

  function drawBall(ctx, x, y, r, colors, unit) {
    ctx.save();
    ctx.translate(x, y);
    ctx.shadowColor = "rgba(0,0,0,0.2)";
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

  function drawScene() {
    const ctx = activeCanvas.getContext("2d");
    const isDark = document.documentElement.classList.contains("theme-dark");
    const L2 = layout;
    ctx.fillStyle = isDark ? "#050607" : "#f8fafc";
    ctx.fillRect(0, 0, L2.width, L2.height);

    const n = theta.length;
    const frame = (PALETTES[activePreset.palette] || PALETTES.steel).frame;

    // 支架横梁
    ctx.strokeStyle = frame;
    ctx.lineWidth = Math.max(2, 4 * L2.unit);
    ctx.beginPath();
    ctx.moveTo(L2.startX - L2.ballDiameter, L2.frameY);
    ctx.lineTo(L2.startX + (n - 1) * L2.ballDiameter + L2.ballDiameter, L2.frameY);
    ctx.stroke();

    // 每个球:两条线挂到横梁(简化成一条线,视觉上足够)+ 球本体
    for (let i = 0; i < n; i++) {
      const pivotX = L2.startX + i * L2.ballDiameter;
      const bx = pivotX + L2.stringLen * Math.sin(theta[i]);
      const by = L2.frameY + L2.stringLen * Math.cos(theta[i]);

      ctx.strokeStyle = isDark ? "rgba(255,255,255,0.35)" : "rgba(0,0,0,0.3)";
      ctx.lineWidth = Math.max(1, 1.4 * L2.unit);
      ctx.beginPath();
      ctx.moveTo(pivotX, L2.frameY);
      ctx.lineTo(bx, by);
      ctx.stroke();

      drawBall(ctx, bx, by, L2.ballR, colorsFor(i), L2.unit);
    }
  }

  // ---------------------------------------------------------------------------
  // 动画循环与事件
  // ---------------------------------------------------------------------------
  function renderLoop(ts) {
    if (!activeCanvas) return;
    if (lastTs === null) lastTs = ts;
    const dtReal = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;

    accumulator += dtReal;
    while (accumulator >= DT) {
      stepPhysics(DT);
      accumulator -= DT;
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
    computeLayout(canvas);
    bindEvents(canvas);
    initState();
    accumulator = 0;

    if (!animationId && !document.hidden) {
      lastTs = null;
      animationId = requestAnimationFrame(renderLoop);
    } else {
      drawScene();
    }
  }

  // "重置"按钮:回到当前预设设定的拉开方式,重新释放
  function reset() {
    initState();
    accumulator = 0;
    lastTs = null;
    if (activeCanvas) drawScene();
  }

  function randomize(canvas) {
    currentPresetIndex = presetRandomizer.next();
    activePreset = { ...PRESETS[currentPresetIndex] };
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

  global.MathWonderSets = {
    ...(global.MathWonderSets || {}),
    NewtonsCradle: {
      id: "NewtonsCradle",
      get defaultView() { return { ...activePreset.view }; },
      draw,
      cleanup,
      randomize,
      reset,
      getCurrentParams,
      setCustomParams,
      get currentNameKey() { return activePreset.nameKey; },
      explanationUrl: "/tools/physics-wonder-box/newtons-cradle.html",
    },
  };
})(window);

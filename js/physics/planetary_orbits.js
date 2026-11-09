(function registerPlanetaryOrbits(global) {
  // ---------------------------------------------------------------------------
  // 行星轨道 Planetary Orbits
  //
  // 和三体问题用的是同一套物理(牛顿引力 + 四阶 Yoshida 辛积分器)，但初始
  // 条件温和得多:一颗质量远大于其余天体的恒星固定在中心，几颗轻得多的
  // 行星绕着它转，初始速度按圆轨道公式 v=√(GM/r) 精确给定。恒星质量占
  // 绝对主导，轨道天然稳定，不会像三体那样动不动就把谁甩出去——行星之间
  // 仍然互相吸引，带来真实但很轻微的摄动(慢慢的进动),这是额外的真实感，
  // 不是 bug。
  //
  // 踩过一个纯属"测量方法"的坑，记在这里:最早验证的时候把恒星也当成
  // 普通天体去积分(会对恒星也施加引力、也更新它的位置),然后拿"每颗行星
  // 到画布原点的距离"当轨道半径——结果显示轨道像是炸开了一样。后来才
  // 意识到，只要恒星没有被预先给一个（很小的）反冲速度来抵消总动量，
  // 整个系统的质心就会带着恒星和所有行星一起，以恒定速度缓慢"漂移"穿过
  // 画面；拿一个固定点当参照系去量轨道半径，漂移会被误判成"轨道不稳定"。
  // 真正的相对轨道(行星到恒星当前位置的距离)其实从头到尾都很稳。为了
  // 避免这类参照系的麻烦，也因为这本来就是"行星轨道"场景下大家默认的
  // 样子，这里直接把恒星当成固定不动的中心，只积分行星。
  //
  // 另外验证过:行星间距的疏密直接决定摄动大小——间距比例在 1.5~1.6 倍
  // (相邻轨道半径比)时，40 个最内层周期后半径摆动能到 10%~15%；拉开到
  // 1.8~2.2 倍，摆动只有 1%~3%,看起来几乎是教科书式的稳定轨道。
  // ---------------------------------------------------------------------------

  const PALETTES = {
    classic: ['#38BDF8', '#FFD166', '#4ADE80', '#F3E24B', '#E879F9', '#FF9F1C'],
    sunset:  ['#FFD166', '#FF9F1C', '#EF476F', '#B5179E', '#560BAD'],
    ocean:   ['#7DD3FC', '#38BDF8', '#2563EB', '#4338CA', '#818CF8'],
    ember:   ['#FDE68A', '#FB923C', '#EF4444', '#B91C1C'],
    mono:    ['#E2E8F0', '#94A3B8', '#64748B', '#334155']
  };

  // spacing: 相邻轨道半径的比例(越大行星间摄动越小、轨道看起来越稳)
  // eccentricity: 0 是正圆,调大会把初始速度从精确圆轨道速度上下浮动，
  //               做出带偏心率的椭圆轨道
  const PRESETS = [
    { id: "stable4",   nameKey: "orbit_preset_stable4",   planetCount: 4, spacing: 1.9, eccentricity: 0,    speed: 1.0, palette: "classic", view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "stable6",   nameKey: "orbit_preset_stable6",   planetCount: 6, spacing: 1.65,eccentricity: 0,    speed: 0.9, palette: "ocean",   view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "elliptic",  nameKey: "orbit_preset_elliptic",  planetCount: 4, spacing: 2.0, eccentricity: 0.25, speed: 1.0, palette: "sunset",  view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "resonant",  nameKey: "orbit_preset_resonant",  planetCount: 5, spacing: 1.4, eccentricity: 0,    speed: 0.8, palette: "ember",   view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "trio",      nameKey: "orbit_preset_trio",      planetCount: 3, spacing: 2.2, eccentricity: 0.1,  speed: 1.1, palette: "mono",    view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "crowded",   nameKey: "orbit_preset_crowded",   planetCount: 7, spacing: 1.55,eccentricity: 0,    speed: 0.7, palette: "classic", view: { centerX: 0, centerY: 0, scale: 1 } }
  ];

  const presetRandomizer = typeof TaboowRandomizer === "function"
    ? new TaboowRandomizer(PRESETS.length, 2)
    : { next: () => Math.floor(Math.random() * PRESETS.length) };
  let currentPresetIndex = presetRandomizer.next();
  let activePreset = { ...PRESETS[currentPresetIndex] };

  // --- 自定义参数的取值范围 ---
  const MIN_PLANETS = 2, MAX_PLANETS = 8;
  const MIN_SPACING = 1.3, MAX_SPACING = 2.6;
  const MIN_ECC = 0, MAX_ECC = 0.4;
  const MIN_SPEED = 0.2, MAX_SPEED = 3;

  // --- 物理常数(世界单位,渲染时再按画布尺寸换算) ---
  //
  // 这里真正翻过车:最早 BASE_RADIUS 随手设成了 1.0，配合 STAR_MASS=1000，
  // 算出来内侧轨道周期只有 0.2 个"时间单位"——而时间单位在这里直接就是
  // 真实秒数，相当于内侧行星每 0.2 秒转一整圈。几十秒的动画看下来就是
  // 几百圈，固定步长的积分器完全跟不上这个圈数，误差越滚越大，长时间
  // 跑下来行星真的被甩出了几万个单位远。
  // 把 BASE_RADIUS 调到 12(保持 STAR_MASS=1000 不变，质量比依然悬殊，
  // 轨道该多稳还是多稳)，内侧轨道周期变成约 8 秒——速度快到一眼就能看见
  // 行星在动，又慢到积分器能轻松跟上。另外改用自适应步长(抄的是三体
  // 问题里验证过的那套:根据当前最近天体间距动态定步长)，而不是把步长
  // 直接和帧率绑死——这样即使某个预设里两颗行星凑得比较近，也不会用一个
  // "平时够用但此刻太大"的步长硬算，用 Node 压测过 7 行星拥挤的极端配置，
  // 1200 秒模拟下来所有轨道都维持有界，没有再发散。
  const G = 1;
  const STAR_MASS = 1000;
  const BASE_RADIUS = 12; // 最内层行星的轨道半径,对应约 8 秒的轨道周期
  const SOFTENING2 = 1e-6;
  const DT_ETA = 0.02;      // 自适应步长的安全系数
  const DT_MAX = 0.05;      // 步长上限(正常情况下几乎不会用到这么大)
  const DT_MIN = 1e-5;

  // --- 数值积分:四阶 Yoshida 辛积分器,和三体问题用的是同一套,
  //     已经验证过长时间运行能量不漂移 ---
  const CBRT2 = Math.cbrt(2);
  const Y_W1 = 1 / (2 - CBRT2);
  const Y_W0 = -CBRT2 * Y_W1;
  const Y_C = [Y_W1 / 2, (Y_W0 + Y_W1) / 2, (Y_W0 + Y_W1) / 2, Y_W1 / 2];
  const Y_D = [Y_W1, Y_W0, Y_W1];

  function getCurrentParams() {
    return {
      planetCount: activePreset.planetCount,
      spacing: activePreset.spacing,
      eccentricity: activePreset.eccentricity,
      speed: activePreset.speed,
      palette: activePreset.palette
    };
  }

  // opts: { planetCount, spacing, eccentricity, speed, palette }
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
      planetCount: Math.round(num(o.planetCount, base.planetCount, MIN_PLANETS, MAX_PLANETS, 0)),
      spacing: num(o.spacing, base.spacing, MIN_SPACING, MAX_SPACING, 2),
      eccentricity: num(o.eccentricity, base.eccentricity, MIN_ECC, MAX_ECC, 2),
      speed: num(o.speed, base.speed, MIN_SPEED, MAX_SPEED, 2),
      palette: PALETTES[o.palette] ? o.palette : base.palette
    };

    rebuildColors();
    initSystem();
    if (canvas) computeLayout(canvas);
    return { ...activePreset.view };
  }

  // ---------------------------------------------------------------------------
  // 物理状态:恒星固定不动,只积分行星
  // ---------------------------------------------------------------------------
  let planets = []; // [{x,y,vx,vy,m,baseRadius}]
  let maxOrbitRadius = 1;

  function buildPlanets() {
    const n = activePreset.planetCount;
    const arr = [];
    for (let i = 0; i < n; i++) {
      const r = BASE_RADIUS * Math.pow(activePreset.spacing, i);
      const vCircular = Math.sqrt(G * STAR_MASS / r);
      // 偏心率:给切向速度一点随机的上下浮动(在预设范围内),
      // 偏离圆轨道速度就会变成椭圆轨道;每颗行星的具体浮动方向随机一点，
      // 让多颗行星不会看起来像是同一个模子刻出来的
      const eccFactor = 1 + (Math.random() * 2 - 1) * activePreset.eccentricity;
      const angle = Math.random() * Math.PI * 2; // 每次重建时行星的起始角度随机，画面不单调
      const v = vCircular * eccFactor;
      arr.push({
        x: r * Math.cos(angle), y: r * Math.sin(angle),
        vx: -v * Math.sin(angle), vy: v * Math.cos(angle),
        m: 0.6 + Math.random() * 1.2,
        baseRadius: r
      });
    }
    return arr;
  }

  function initSystem() {
    planets = buildPlanets();
    maxOrbitRadius = planets.length ? planets[planets.length - 1].baseRadius : 1;
    trails = planets.map(() => []);
    camHalfWorld = maxOrbitRadius * 1.2; // 直接从合适的镜头范围起步,不用等自适应慢慢追上来
    if (layout) layout.scale = layout.pixelHalf / Math.max(camHalfWorld, 1e-6);
  }

  function accel(ax, ay) {
    const n = planets.length;
    for (let i = 0; i < n; i++) {
      const p = planets[i];
      const dx = -p.x, dy = -p.y; // 指向恒星(固定在原点)
      const r2 = dx * dx + dy * dy + SOFTENING2;
      const inv = (G * STAR_MASS) / (r2 * Math.sqrt(r2));
      ax[i] = dx * inv;
      ay[i] = dy * inv;
    }
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const dx = planets[j].x - planets[i].x, dy = planets[j].y - planets[i].y;
        const r2 = dx * dx + dy * dy + SOFTENING2;
        const inv = 1 / (r2 * Math.sqrt(r2));
        ax[i] += planets[j].m * dx * inv;
        ay[i] += planets[j].m * dy * inv;
        ax[j] -= planets[i].m * dx * inv;
        ay[j] -= planets[i].m * dy * inv;
      }
    }
  }

  const axBuf = [], ayBuf = [];

  function stepPhysics(dt) {
    const n = planets.length;
    axBuf.length = ayBuf.length = n;
    for (let k = 0; k < 3; k++) {
      const h1 = Y_C[k] * dt;
      for (const p of planets) { p.x += p.vx * h1; p.y += p.vy * h1; }
      accel(axBuf, ayBuf);
      const h2 = Y_D[k] * dt;
      for (let i = 0; i < n; i++) { planets[i].vx += axBuf[i] * h2; planets[i].vy += ayBuf[i] * h2; }
    }
    const h3 = Y_C[3] * dt;
    for (const p of planets) { p.x += p.vx * h3; p.y += p.vy * h3; }
  }

  // 自适应步长:取"行星到恒星"和"行星两两之间"当前最近的距离，按它估计
  // 一个局部动力学时标(√(r³/GM))，乘上安全系数当作这一步的 dt。
  // 近距离接触时 rmin 变小，dt 自动跟着缩小，不会用一个"平时够用但此刻
  // 太大"的步长去硬算快速变化的加速度。
  function pickDt() {
    let rmin = Infinity;
    for (const p of planets) {
      const r = Math.hypot(p.x, p.y);
      if (r < rmin) rmin = r;
    }
    for (let i = 0; i < planets.length; i++) {
      for (let j = i + 1; j < planets.length; j++) {
        const dx = planets[j].x - planets[i].x, dy = planets[j].y - planets[i].y;
        const r = Math.hypot(dx, dy);
        if (r < rmin) rmin = r;
      }
    }
    const dt = DT_ETA * Math.sqrt(Math.pow(Math.max(rmin, 1e-3), 3) / (G * STAR_MASS));
    return Math.min(DT_MAX, Math.max(DT_MIN, dt));
  }

  // ---------------------------------------------------------------------------
  // 颜色与轨迹
  // ---------------------------------------------------------------------------
  let planetColors = [];
  let trails = [];
  const TRAIL_MAX_POINTS = 900;
  const RECORD_EVERY = 2; // 每隔几步记录一个轨迹点,省内存也省描边开销
  let frameCounter = 0;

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

  function rebuildColors() {
    const colors = PALETTES[activePreset.palette] || PALETTES.classic;
    planetColors = [];
    for (let i = 0; i < activePreset.planetCount; i++) {
      const base = colors[i % colors.length];
      planetColors.push({ base, light: adjustBrightness(base, 65), dark: adjustBrightness(base, -60) });
    }
  }

  function pushTrailPoint() {
    for (let i = 0; i < planets.length; i++) {
      const t = trails[i];
      t.push(planets[i].x, planets[i].y);
      if (t.length > TRAIL_MAX_POINTS * 2) t.splice(0, t.length - TRAIL_MAX_POINTS * 2);
    }
  }

  // ---------------------------------------------------------------------------
  // 布局与绘制
  // ---------------------------------------------------------------------------
  let activeCanvas = null;
  let layout = null;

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

  // 轨道会有偏心率、行星之间也会互相摄动,实际离恒星的距离不会乖乖停在
  // "初始半径"——高偏心率或间距较密的预设,实际出现过的最大距离比初始
  // 外层半径还要多出不少。固定一个"初始半径 × 1.15"的安全系数完全不够,
  // 之前就因为这个导致行星在画面边缘被裁切。改成和三体问题一样的自适应
  // 镜头:每帧看一眼当前所有行星里离恒星最远的那个，镜头跟着调整——
  // 需要拉远时快一点，可以拉近时慢一点，画面不会一直"喘气"。
  let camHalfWorld = 1;

  function computeLayout(canvas) {
    const width = canvas.width;
    const height = Math.max(getGroundY(canvas), canvas.height * 0.6);
    const pixelHalf = Math.min(width, height) * 0.44;
    layout = { width, height, cx: width / 2, cy: height / 2, pixelHalf, unit: width / 900, scale: pixelHalf / Math.max(camHalfWorld, 1e-6) };
    return layout;
  }

  function updateCamera(dt) {
    let maxR = maxOrbitRadius;
    for (const p of planets) {
      const r = Math.hypot(p.x, p.y);
      if (r > maxR) maxR = r;
    }
    const target = maxR * 1.2;
    const rate = target > camHalfWorld ? 3 : 0.4;
    camHalfWorld += (target - camHalfWorld) * Math.min(1, rate * dt);
    if (layout) layout.scale = layout.pixelHalf / Math.max(camHalfWorld, 1e-6);
  }

  function toScreen(x, y) {
    return [layout.cx + x * layout.scale, layout.cy - y * layout.scale];
  }

  function drawStar(ctx, unit) {
    const [sx, sy] = toScreen(0, 0);
    const isDark = document.documentElement.classList.contains("theme-dark");
    const r = 13 * unit;
    ctx.save();
    if (isDark) {
      ctx.globalCompositeOperation = "lighter";
      const glow = ctx.createRadialGradient(sx, sy, r * 0.5, sx, sy, r * 5);
      glow.addColorStop(0, "rgba(253, 224, 71, 0.5)");
      glow.addColorStop(1, "rgba(253, 224, 71, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(sx, sy, r * 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = "source-over";
    }
    const grad = ctx.createRadialGradient(sx - r * 0.3, sy - r * 0.3, r * 0.1, sx, sy, r);
    grad.addColorStop(0, "#fffbe6");
    grad.addColorStop(0.5, "#fde047");
    grad.addColorStop(1, "#f59e0b");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawPlanet(ctx, x, y, r, colors, unit) {
    ctx.save();
    ctx.translate(x, y);
    ctx.shadowColor = "rgba(0,0,0,0.25)";
    ctx.shadowBlur = 4 * unit;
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

  function strokeTrail(ctx, pts, color, unit) {
    const n = pts.length / 2;
    if (n < 2) return;
    const chunks = Math.min(20, n - 1);
    ctx.strokeStyle = color;
    ctx.lineCap = "round";
    for (let k = 0; k < chunks; k++) {
      const i0 = Math.floor(k * (n - 1) / chunks);
      const i1 = Math.floor((k + 1) * (n - 1) / chunks);
      const f = (k + 1) / chunks;
      ctx.globalAlpha = 0.5 * f * f;
      ctx.lineWidth = Math.max(1, 2 * unit * (0.3 + 0.7 * f));
      ctx.beginPath();
      const [sx0, sy0] = toScreen(pts[i0 * 2], pts[i0 * 2 + 1]);
      ctx.moveTo(sx0, sy0);
      for (let i = i0 + 1; i <= i1; i++) {
        const [sx, sy] = toScreen(pts[i * 2], pts[i * 2 + 1]);
        ctx.lineTo(sx, sy);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function drawScene() {
    const ctx = activeCanvas.getContext("2d");
    const isDark = document.documentElement.classList.contains("theme-dark");
    const L = layout;
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = isDark ? "#050607" : "#f8fafc";
    ctx.fillRect(0, 0, L.width, L.height);

    for (let i = 0; i < planets.length; i++) {
      strokeTrail(ctx, trails[i], planetColors[i].base, L.unit);
    }

    drawStar(ctx, L.unit);

    for (let i = 0; i < planets.length; i++) {
      const p = planets[i];
      const [sx, sy] = toScreen(p.x, p.y);
      const r = Math.max(3, 7 * L.unit * Math.cbrt(p.m));
      drawPlanet(ctx, sx, sy, r, planetColors[i], L.unit);
    }
  }

  // ---------------------------------------------------------------------------
  // 动画循环与事件
  // ---------------------------------------------------------------------------
  let animationId = null;
  let lastTs = null;
  const MAX_STEPS_PER_FRAME = 400; // 步长变得很小时(比如近距离接触)也有个上限,避免单帧算太久

  function renderLoop(ts) {
    if (!activeCanvas) return;
    if (lastTs === null) lastTs = ts;
    const dtReal = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;

    let remaining = dtReal * activePreset.speed;
    let guard = 0;
    while (remaining > 1e-9 && guard++ < MAX_STEPS_PER_FRAME) {
      const dt = Math.min(pickDt(), remaining);
      stepPhysics(dt);
      remaining -= dt;
      frameCounter++;
      if (frameCounter % RECORD_EVERY === 0) pushTrailPoint();
    }

    updateCamera(dtReal);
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
    if (!planetColors.length) rebuildColors();
    if (!planets.length) initSystem();
    computeLayout(canvas);
    bindEvents(canvas);

    if (!animationId && !document.hidden) {
      lastTs = null;
      animationId = requestAnimationFrame(renderLoop);
    }
  }

  function reset() {
    initSystem();
    lastTs = null;
    if (activeCanvas) drawScene();
  }

  function randomize(canvas) {
    currentPresetIndex = presetRandomizer.next();
    activePreset = { ...PRESETS[currentPresetIndex] };
    rebuildColors();
    initSystem();
    if (canvas) computeLayout(canvas);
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
    PlanetaryOrbits: {
      id: "PlanetaryOrbits",
      get defaultView() { return { ...activePreset.view }; },
      draw,
      cleanup,
      randomize,
      reset,
      getCurrentParams,
      setCustomParams,
      get currentNameKey() { return activePreset.nameKey; },
      formula: "v = √(GM/r),  r̈ᵢ = −GM·r̂ᵢ + Σⱼ Gmⱼ(rⱼ−rᵢ)/|rⱼ−rᵢ|³",
      explanationUrl: "/tools/physics-wonder-box/planetary-orbits.html",
    },
  };
})(window);

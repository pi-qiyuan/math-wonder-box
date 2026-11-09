(function registerThreeBody(global) {
  // ---------------------------------------------------------------------------
  // 三体问题 Three-Body Problem
  //
  // 三颗星只受彼此的万有引力（牛顿引力，G = 1）：
  //     r̈ᵢ = Σⱼ G mⱼ (rⱼ − rᵢ) / |rⱼ − rᵢ|³
  // 没有解析解，这里用 4 阶辛积分器（Yoshida）数值积分，步长随最近两颗星的距离自动缩小，
  // 近距离擦肩而过时不会“炸”。质心固定在原点、总动量为 0。
  //
  // “对照组”：同时积分第二个系统，初值只在第一颗星的 x 坐标上差 10⁻ⁿ，
  // 用空心圆和淡色轨迹画出来，可以看到两套轨迹什么时候分道扬镳（蝴蝶效应）。
  // ---------------------------------------------------------------------------

  const PALETTES = {
    rainbow: ['#FF5D5D', '#4ADE80', '#38BDF8'],
    sunset:  ['#FFD166', '#EF476F', '#9D4EDD'],
    ocean:   ['#7DD3FC', '#2563EB', '#A78BFA'],
    neon:    ['#00F5D4', '#F72585', '#FFEE00'],
    aurora:  ['#5EEAD4', '#A3E635', '#A78BFA'],
    candy:   ['#FF9AA2', '#FFD3A5', '#A8E6CF'],
    ember:   ['#FDE68A', '#FB923C', '#EF4444'],
    mono:    ['#CBD5E1', '#94A3B8', '#64748B']
  };

  // 周期轨道的初值来自 Chenciner–Montgomery（八字形）和 Šuvakov–Dmitrašinović 的数值搜索，
  // 已用高精度积分器核对过：积分一个周期后回到起点（相空间距离 < 1e-3）。
  // 这类“对称”初值：三颗星等质量，1、2 号在 (∓1, 0)，3 号在原点，v1 = v2 = (vx, vy)，v3 = −2·v1。
  const SYM_X = [-1, 1, 0], SYM_Y = [0, 0, 0];
  const symV = (vx, vy) => ({ vx: [vx, vx, -2 * vx], vy: [vy, vy, -2 * vy] });

  // half：画面里“半边宽度”对应的世界长度，取轨道最大半径的 1.25 倍左右
  // speed：每秒推进多少单位模拟时间；trail：拖尾覆盖多少单位模拟时间
  const PRESETS = [
    { id: "figure8", nameKey: "three_body_preset_figure8",
      m: [1, 1, 1], x: [0.97000436, -0.97000436, 0], y: [-0.24308753, 0.24308753, 0],
      vx: [0.466203685, 0.466203685, -0.93240737], vy: [0.43236573, 0.43236573, -0.86473146],
      half: 1.35, speed: 1.0, trail: 6.3, palette: "rainbow", twin: false,
      view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "butterfly", nameKey: "three_body_preset_butterfly",
      m: [1, 1, 1], x: SYM_X, y: SYM_Y, ...symV(0.30689, 0.12551),
      half: 1.3, speed: 1.0, trail: 6.2, palette: "sunset", twin: false,
      view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "moth", nameKey: "three_body_preset_moth",
      m: [1, 1, 1], x: SYM_X, y: SYM_Y, ...symV(0.46444, 0.39606),
      half: 1.56, speed: 1.6, trail: 14.9, palette: "aurora", twin: false,
      view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "yinyang", nameKey: "three_body_preset_yinyang",
      m: [1, 1, 1], x: SYM_X, y: SYM_Y, ...symV(0.51394, 0.30474),
      half: 1.76, speed: 1.8, trail: 17.3, palette: "ocean", twin: false,
      view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "dragonfly", nameKey: "three_body_preset_dragonfly",
      m: [1, 1, 1], x: SYM_X, y: SYM_Y, ...symV(0.08058, 0.58884),
      half: 1.32, speed: 2.0, trail: 21.3, palette: "neon", twin: false,
      view: { centerX: 0, centerY: 0, scale: 1 } },
    // 等质量的拉格朗日等边三角形：一个刚性旋转的三角形，但它是不稳定的，
    // 数值误差（哪怕是 1e-15）会被指数放大，转几圈之后就会散架。
    { id: "lagrange", nameKey: "three_body_preset_lagrange",
      m: [1, 1, 1],
      x: [1, -0.5, -0.5], y: [0, Math.sqrt(3) / 2, -Math.sqrt(3) / 2],
      // 角速度 ω² = G·M / s³，s = √3 为边长
      vx: [0, 0, 0].map((_, i) => -Math.sin([0, 2 * Math.PI / 3, 4 * Math.PI / 3][i]) * Math.sqrt(3 / Math.pow(Math.sqrt(3), 3))),
      vy: [0, 0, 0].map((_, i) => Math.cos([0, 2 * Math.PI / 3, 4 * Math.PI / 3][i]) * Math.sqrt(3 / Math.pow(Math.sqrt(3), 3))),
      half: 1.3, speed: 1.2, trail: 5, palette: "candy", twin: true,
      view: { centerX: 0, centerY: 0, scale: 1 } },
    // 毕达哥拉斯三体：质量 3、4、5，放在 3-4-5 直角三角形的顶点上，从静止开始。
    // 经典的混沌例子：一阵纠缠之后，最轻的那颗被甩出去。
    { id: "pythagorean", nameKey: "three_body_preset_pythagorean",
      m: [3, 4, 5], x: [1, -2, 1], y: [3, -1, -1], vx: [0, 0, 0], vy: [0, 0, 0],
      half: 3.95, speed: 1.6, trail: 10, palette: "ember", twin: true,
      view: { centerX: 0, centerY: 0, scale: 1 } },
    // 随机初值：每次都不一样，大多数会以一颗星被甩出收场
    { id: "chaos", nameKey: "three_body_preset_chaos", random: true,
      half: 1.7, speed: 1.0, trail: 8, palette: "rainbow", twin: true,
      view: { centerX: 0, centerY: 0, scale: 1 } }
  ];

  const presetRandomizer = typeof TaboowRandomizer === "function"
    ? new TaboowRandomizer(PRESETS.length, 2)
    : { next: () => Math.floor(Math.random() * PRESETS.length) };
  let currentPresetIndex = presetRandomizer.next();
  // ratio：第三颗星的质量倍数；twin/twinExp：对照组开关与初值偏差 10^-twinExp
  let activePreset = { ...PRESETS[currentPresetIndex], ratio: 1, twinExp: 6 };

  // --- 自定义参数的取值范围 ---
  const MIN_SPEED = 0.2, MAX_SPEED = 4;
  const MIN_TRAIL = 0.5, MAX_TRAIL = 30;
  const MIN_RATIO = 0.2, MAX_RATIO = 3;
  const MIN_EXP = 2, MAX_EXP = 9;

  // --- 数值积分参数 ---
  const SOFTENING2 = 1e-6;      // 软化长度 1e-3：只为避免两颗星正好重合时除以 0，对轨道几乎没有影响
  const DT_MAX = 0.004;
  const DT_MIN = 1e-6;
  const ETA = 0.03;             // 步长 ≈ ETA × 近距离处的动力学时间
  const MAX_STEPS_PER_FRAME = 4000;  // 极近的擦肩而过会让步长很小，超出上限就当作“慢动作”
  const RECORD_DT = 0.008;      // 每隔这么多模拟时间记录一个轨迹点
  const MAX_TRAIL_POINTS = 4200;
  const ESCAPE_FACTOR = 4;      // 有星飞出到初始画面 4 倍远时，重新开始

  const CBRT2 = Math.cbrt(2);
  const Y_W1 = 1 / (2 - CBRT2);
  const Y_W0 = -CBRT2 * Y_W1;
  const Y_C = [Y_W1 / 2, (Y_W0 + Y_W1) / 2, (Y_W0 + Y_W1) / 2, Y_W1 / 2];
  const Y_D = [Y_W1, Y_W0, Y_W1];

  let activeCanvas = null;
  let animationId = null;
  let lastTs = null;
  let layout = null;
  let bodyColors = [];
  let visibilityListenerBound = false;

  let activeIC = null;          // 当前使用的初值（随机预设会在重新开始时换一组）
  let sys = null;               // 主系统
  let twinSys = null;           // 对照组
  let simTime = 0;
  let nextRecord = 0;
  let camHalf = 1.5;
  let energy0 = 0;
  const trails = [[], [], []];      // 每颗星的轨迹 [x0, y0, x1, y1, ...]
  const twinTrails = [[], [], []];
  const axBuf = new Float64Array(3);
  const ayBuf = new Float64Array(3);

  // ---------------------------------------------------------------------------
  // 物理
  // ---------------------------------------------------------------------------
  function accel(s, ax, ay) {
    const { x, y, m } = s;
    ax[0] = ax[1] = ax[2] = 0;
    ay[0] = ay[1] = ay[2] = 0;
    for (let i = 0; i < 3; i++) {
      for (let j = i + 1; j < 3; j++) {
        const dx = x[j] - x[i];
        const dy = y[j] - y[i];
        const r2 = dx * dx + dy * dy + SOFTENING2;
        const inv = 1 / (r2 * Math.sqrt(r2));
        ax[i] += m[j] * dx * inv;
        ay[i] += m[j] * dy * inv;
        ax[j] -= m[i] * dx * inv;
        ay[j] -= m[i] * dy * inv;
      }
    }
  }

  function drift(s, h) {
    for (let i = 0; i < 3; i++) {
      s.x[i] += s.vx[i] * h;
      s.y[i] += s.vy[i] * h;
    }
  }

  // 4 阶 Yoshida 辛积分：三次“漂移-踢”组合
  function step(s, dt) {
    for (let k = 0; k < 3; k++) {
      drift(s, Y_C[k] * dt);
      accel(s, axBuf, ayBuf);
      const h = Y_D[k] * dt;
      for (let i = 0; i < 3; i++) {
        s.vx[i] += axBuf[i] * h;
        s.vy[i] += ayBuf[i] * h;
      }
    }
    drift(s, Y_C[3] * dt);
  }

  function pickDt(s) {
    let rmin = Infinity;
    for (let i = 0; i < 3; i++) {
      for (let j = i + 1; j < 3; j++) {
        const dx = s.x[j] - s.x[i];
        const dy = s.y[j] - s.y[i];
        rmin = Math.min(rmin, Math.sqrt(dx * dx + dy * dy));
      }
    }
    let vmax = 1e-9;
    for (let i = 0; i < 3; i++) vmax = Math.max(vmax, Math.hypot(s.vx[i], s.vy[i]));
    const mTot = s.m[0] + s.m[1] + s.m[2];
    const dt = ETA * Math.min(Math.pow(rmin, 1.5) / Math.sqrt(mTot), rmin / vmax);
    return Math.min(DT_MAX, Math.max(DT_MIN, dt));
  }

  function totalEnergy(s) {
    let ke = 0, pe = 0;
    for (let i = 0; i < 3; i++) {
      ke += 0.5 * s.m[i] * (s.vx[i] * s.vx[i] + s.vy[i] * s.vy[i]);
      for (let j = i + 1; j < 3; j++) {
        const dx = s.x[j] - s.x[i];
        const dy = s.y[j] - s.y[i];
        pe -= s.m[i] * s.m[j] / Math.sqrt(dx * dx + dy * dy + SOFTENING2);
      }
    }
    return ke + pe;
  }

  function maxRadius(s) {
    let r = 0;
    for (let i = 0; i < 3; i++) r = Math.max(r, Math.hypot(s.x[i], s.y[i]));
    return r;
  }

  function twinDelta() {
    if (!sys || !twinSys) return 0;
    let d = 0;
    for (let i = 0; i < 3; i++) {
      d = Math.max(d, Math.hypot(sys.x[i] - twinSys.x[i], sys.y[i] - twinSys.y[i]));
    }
    return d;
  }

  // 随机初值：三颗等质量的星落在一个圆盘里（彼此不能靠得太近），
  // 总动量为 0，动能取势能绝对值的 25%–45%，所以整体是束缚的。
  function randomInitial() {
    const x = [], y = [];
    let guard = 0;
    while (x.length < 3 && guard++ < 1000) {
      const r = 1.3 * Math.sqrt(Math.random());
      const a = Math.random() * Math.PI * 2;
      const px = r * Math.cos(a), py = r * Math.sin(a);
      if (x.every((qx, k) => Math.hypot(qx - px, y[k] - py) > 0.6)) {
        x.push(px);
        y.push(py);
      }
    }
    while (x.length < 3) { x.push(x.length - 1); y.push(0); }

    const vx = [0, 0, 0], vy = [0, 0, 0];
    for (let i = 0; i < 3; i++) { vx[i] = Math.random() - 0.5; vy[i] = Math.random() - 0.5; }
    const mvx = (vx[0] + vx[1] + vx[2]) / 3, mvy = (vy[0] + vy[1] + vy[2]) / 3;
    for (let i = 0; i < 3; i++) { vx[i] -= mvx; vy[i] -= mvy; }

    const m = [1, 1, 1];
    const probe = { x, y, vx, vy, m };
    const pe = -(totalEnergy({ ...probe, vx: [0, 0, 0], vy: [0, 0, 0] }));
    let ke = 0;
    for (let i = 0; i < 3; i++) ke += 0.5 * (vx[i] * vx[i] + vy[i] * vy[i]);
    const target = pe * (0.25 + 0.2 * Math.random());
    const k = ke > 1e-12 ? Math.sqrt(target / ke) : 1;
    for (let i = 0; i < 3; i++) { vx[i] *= k; vy[i] *= k; }
    return { m, x, y, vx, vy };
  }

  function icFromPreset(p) {
    if (p.random) return randomInitial();
    return { m: p.m.slice(), x: p.x.slice(), y: p.y.slice(), vx: p.vx.slice(), vy: p.vy.slice() };
  }

  // 由初值建立系统：第三颗星质量乘以 ratio，并把质心和总动量都归零
  function buildSystem(ic, ratio) {
    const m = ic.m.slice();
    m[2] *= ratio;
    const s = {
      m: Float64Array.from(m),
      x: Float64Array.from(ic.x), y: Float64Array.from(ic.y),
      vx: Float64Array.from(ic.vx), vy: Float64Array.from(ic.vy)
    };
    const mt = m[0] + m[1] + m[2];
    let cx = 0, cy = 0, cvx = 0, cvy = 0;
    for (let i = 0; i < 3; i++) {
      cx += m[i] * s.x[i]; cy += m[i] * s.y[i];
      cvx += m[i] * s.vx[i]; cvy += m[i] * s.vy[i];
    }
    for (let i = 0; i < 3; i++) {
      s.x[i] -= cx / mt; s.y[i] -= cy / mt;
      s.vx[i] -= cvx / mt; s.vy[i] -= cvy / mt;
    }
    return s;
  }

  function cloneSystem(s) {
    return { m: s.m.slice(), x: s.x.slice(), y: s.y.slice(), vx: s.vx.slice(), vy: s.vy.slice() };
  }

  function pushTrailPoint() {
    const maxPts = trailPointLimit();
    for (let b = 0; b < 3; b++) {
      trails[b].push(sys.x[b], sys.y[b]);
      if (trails[b].length > (maxPts + 512) * 2) trails[b].splice(0, trails[b].length - maxPts * 2);
      if (twinSys) {
        twinTrails[b].push(twinSys.x[b], twinSys.y[b]);
        if (twinTrails[b].length > (maxPts + 512) * 2) twinTrails[b].splice(0, twinTrails[b].length - maxPts * 2);
      }
    }
  }

  function trailPointLimit() {
    return Math.min(MAX_TRAIL_POINTS, Math.ceil(activePreset.trail / RECORD_DT));
  }

  function initSystem() {
    if (!activeIC) activeIC = icFromPreset(activePreset);
    sys = buildSystem(activeIC, activePreset.ratio);

    twinSys = null;
    if (activePreset.twin) {
      twinSys = cloneSystem(sys);
      twinSys.x[0] += Math.pow(10, -activePreset.twinExp);
    }

    for (let b = 0; b < 3; b++) { trails[b].length = 0; twinTrails[b].length = 0; }
    simTime = 0;
    nextRecord = 0;
    energy0 = totalEnergy(sys);
    camHalf = activePreset.half;
    pushTrailPoint();
    nextRecord = RECORD_DT;
  }

  // 把模拟推进 target 个单位时间
  function advance(target) {
    let remaining = target;
    let steps = 0;
    while (remaining > 1e-12 && steps++ < MAX_STEPS_PER_FRAME) {
      const dt = Math.min(pickDt(sys), remaining);
      step(sys, dt);
      if (twinSys) step(twinSys, dt);   // 两个系统用同样的步长，差别只来自初值
      remaining -= dt;
      simTime += dt;
      if (simTime >= nextRecord) {
        pushTrailPoint();
        nextRecord = simTime + RECORD_DT;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 参数
  // ---------------------------------------------------------------------------
  function getCurrentParams() {
    return {
      speed: activePreset.speed,
      trail: activePreset.trail,
      ratio: activePreset.ratio,
      twin: !!activePreset.twin,
      twinExp: activePreset.twinExp,
      palette: activePreset.palette
    };
  }

  // opts: { speed, trail, ratio, twin, twinExp, palette }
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

    activePreset = {
      ...base,
      speed: num(o.speed, base.speed, MIN_SPEED, MAX_SPEED, 2),
      trail: num(o.trail, base.trail, MIN_TRAIL, MAX_TRAIL, 1),
      ratio: num(o.ratio, base.ratio, MIN_RATIO, MAX_RATIO, 2),
      twin: o.twin === undefined ? !!base.twin : !!o.twin,
      twinExp: num(o.twinExp, base.twinExp, MIN_EXP, MAX_EXP, 0),
      palette: PALETTES[o.palette] ? o.palette : base.palette
    };

    rebuildColors();
    reset();           // 质量、偏差都是初值的一部分，所以让新参数从头生效
    if (canvas) computeLayout(canvas);
    return { ...activePreset.view };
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

  function adjustBrightness(hex, percent) {
    const [r, g, b] = hexToRgb(hex);
    const c = v => Math.min(255, Math.max(0, v + percent));
    return `rgb(${c(r)}, ${c(g)}, ${c(b)})`;
  }

  function rebuildColors() {
    const colors = PALETTES[activePreset.palette] || PALETTES.rainbow;
    bodyColors = colors.map(base => {
      const [r, g, b] = hexToRgb(base);
      return {
        base,
        rgb: [r, g, b],
        light: adjustBrightness(base, 65),
        dark: adjustBrightness(base, -60),
        lineLight: adjustBrightness(base, -35)   // 浅色背景下轨迹颜色略深一点，粉彩也看得清
      };
    });
  }

  // ---------------------------------------------------------------------------
  // 布局与绘制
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
  }

  function bodyRadius(i, unit) {
    return Math.min(40 * unit, Math.max(4 * unit, 13 * unit * Math.cbrt(sys.m[i])));
  }

  function strokeTrail(ctx, pts, color, alphaMax, widthMax, sx, sy, scale, limit) {
    const n = pts.length / 2;
    const start = Math.max(0, n - limit);
    const cnt = n - start;
    if (cnt < 2) return;

    const chunks = Math.min(24, cnt - 1);
    ctx.strokeStyle = color;
    for (let k = 0; k < chunks; k++) {
      const i0 = start + Math.floor(k * (cnt - 1) / chunks);
      const i1 = start + Math.floor((k + 1) * (cnt - 1) / chunks);
      const f = (k + 1) / chunks;
      ctx.globalAlpha = alphaMax * f * f;
      ctx.lineWidth = widthMax * (0.3 + 0.7 * f);
      ctx.beginPath();
      ctx.moveTo(sx + pts[i0 * 2] * scale, sy - pts[i0 * 2 + 1] * scale);
      for (let i = i0 + 1; i <= i1; i++) {
        ctx.lineTo(sx + pts[i * 2] * scale, sy - pts[i * 2 + 1] * scale);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function drawStar(ctx, x, y, r, c, isDark, unit) {
    ctx.save();
    ctx.translate(x, y);

    if (isDark) {
      // 深色背景：一圈叠加发光
      ctx.globalCompositeOperation = "lighter";
      const glow = ctx.createRadialGradient(0, 0, r * 0.4, 0, 0, r * 4);
      glow.addColorStop(0, `rgba(${c.rgb[0]}, ${c.rgb[1]}, ${c.rgb[2]}, 0.35)`);
      glow.addColorStop(1, `rgba(${c.rgb[0]}, ${c.rgb[1]}, ${c.rgb[2]}, 0)`);
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, r * 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = "source-over";
    } else {
      ctx.shadowColor = "rgba(0,0,0,0.18)";
      ctx.shadowBlur = 8 * unit;
      ctx.shadowOffsetY = 4 * unit;
    }

    const grad = ctx.createRadialGradient(-r * 0.35, -r * 0.35, r * 0.05, 0, 0, r);
    grad.addColorStop(0, "#ffffff");
    grad.addColorStop(0.2, c.light);
    grad.addColorStop(0.85, c.base);
    grad.addColorStop(1, c.dark);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function formatDelta(d) {
    return d >= 0.1 ? d.toFixed(2) : d.toExponential(1);
  }

  function drawScene(ctx) {
    const isDark = document.documentElement.classList.contains("theme-dark");
    const { w, h, top, bottom, unit } = layout;
    const limit = trailPointLimit();

    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = isDark ? "#050607" : "#f8fafc";
    ctx.fillRect(0, 0, w, h);

    // 世界坐标 → 屏幕：质心在画面中央，y 向上
    const cx = w / 2;
    const cy = (top + bottom) / 2;
    const scale = 0.5 * Math.min(w, bottom - top) / camHalf;

    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const lineW = 3.2 * unit;
    const blend = isDark ? "lighter" : "source-over";

    // 轨迹：对照组在下、主系统在上
    ctx.globalCompositeOperation = blend;
    if (twinSys) {
      for (let b = 0; b < 3; b++) {
        const c = bodyColors[b];
        strokeTrail(ctx, twinTrails[b], isDark ? c.base : c.lineLight, 0.5, lineW * 0.7, cx, cy, scale, limit);
      }
    }
    for (let b = 0; b < 3; b++) {
      const c = bodyColors[b];
      strokeTrail(ctx, trails[b], isDark ? c.base : c.lineLight, isDark ? 0.85 : 0.8, lineW, cx, cy, scale, limit);
    }
    ctx.globalCompositeOperation = "source-over";

    // 对照组的星：空心圆
    if (twinSys) {
      for (let b = 0; b < 3; b++) {
        const c = bodyColors[b];
        ctx.strokeStyle = isDark ? c.base : c.lineLight;
        ctx.globalAlpha = 0.85;
        ctx.lineWidth = 2 * unit;
        ctx.beginPath();
        ctx.arc(cx + twinSys.x[b] * scale, cy - twinSys.y[b] * scale, bodyRadius(b, unit) + 3 * unit, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // 主系统的星，质量大的画在上面
    const order = [0, 1, 2].sort((a, b) => sys.m[a] - sys.m[b]);
    for (const b of order) {
      drawStar(ctx, cx + sys.x[b] * scale, cy - sys.y[b] * scale, bodyRadius(b, unit), bodyColors[b], isDark, unit);
    }

    // 左上角读数：模拟时间，以及对照组与主系统的最大位置差 Δ
    ctx.save();
    ctx.fillStyle = isDark ? "rgba(255,255,255,0.45)" : "rgba(0,0,0,0.4)";
    ctx.font = `600 ${Math.max(10, Math.round(12 * unit))}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const label = twinSys
      ? `t = ${simTime.toFixed(1)}    Δ = ${formatDelta(twinDelta())}`
      : `t = ${simTime.toFixed(1)}`;
    ctx.fillText(label, w * 0.05, h * 0.04);
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // 动画循环与事件
  // ---------------------------------------------------------------------------
  function updateCamera(dt) {
    const half0 = activePreset.half;
    const target = Math.min(1.25 * ESCAPE_FACTOR * half0, Math.max(0.35 * half0, 1.25 * maxRadius(sys)));
    // 放大（拉远）要快，缩小（拉近）要慢，周期轨道的画面就不会一直“呼吸”
    const rate = target > camHalf ? 4 : 0.15;
    camHalf += (target - camHalf) * Math.min(1, rate * dt);
  }

  function renderLoop(ts) {
    if (!activeCanvas || !sys) return;

    if (lastTs === null) lastTs = ts;
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;

    advance(dt * activePreset.speed);
    updateCamera(dt);

    // 有星飞得太远（被甩出去了）：随机预设换一组新初值，其他预设原样重播
    if (maxRadius(sys) > ESCAPE_FACTOR * activePreset.half) {
      restart(true);
    }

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

  function restart(newRandom) {
    if (activePreset.random && (newRandom || !activeIC)) activeIC = randomInitial();
    initSystem();
    lastTs = null;
  }

  function draw(canvas, view, subsampling = 1) {
    activeCanvas = canvas;
    if (!bodyColors.length) rebuildColors();
    if (!sys) restart(false);

    computeLayout(canvas);
    bindEvents(canvas);

    if (!animationId && !document.hidden) {
      lastTs = null;
      animationId = requestAnimationFrame(renderLoop);
    }
  }

  // “重置”按钮：同一组初值重播（随机预设也一样，方便再看一遍）
  function reset() {
    restart(false);
  }

  function randomize(canvas) {
    currentPresetIndex = presetRandomizer.next();
    activePreset = { ...PRESETS[currentPresetIndex], ratio: 1, twinExp: 6 };
    activeIC = icFromPreset(activePreset);
    rebuildColors();
    initSystem();
    lastTs = null;
    if (canvas) computeLayout(canvas);
    return { ...activePreset.view };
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

  // 诊断信息：能量相对漂移（应当很小）、对照组偏差、最大半径。写文章或调试时用。
  function getDiagnostics() {
    if (!sys) return null;
    return {
      t: simTime,
      energyDrift: Math.abs(energy0) > 0 ? (totalEnergy(sys) - energy0) / Math.abs(energy0) : 0,
      delta: twinDelta(),
      maxRadius: maxRadius(sys)
    };
  }

  rebuildColors();
  activeIC = icFromPreset(activePreset);

  global.MathWonderSets = {
    ...(global.MathWonderSets || {}),
    ThreeBody: {
      id: "ThreeBody",
      get defaultView() { return { ...activePreset.view }; },
      draw,
      cleanup,
      randomize,
      reset,
      getCurrentParams,
      setCustomParams,
      getDiagnostics,
      get currentNameKey() { return activePreset.nameKey; },
      formula: "r̈ᵢ = Σⱼ G mⱼ (rⱼ − rᵢ) / |rⱼ − rᵢ|³",
      explanationUrl: "/tools/physics-wonder-box/three-body.html",
    },
  };
})(window);

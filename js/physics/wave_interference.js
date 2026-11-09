(function registerWaveInterference(global) {
  // ---------------------------------------------------------------------------
  // 波的干涉 Wave Interference
  //
  // 几个波源各自往外发圆形波(像水面上的涟漪),在空间里直接叠加:
  //   A(x,y,t) = Σᵢ sin(k·rᵢ − ωt + φᵢ) / √(rᵢ+1)
  // rᵢ 是这一点到第 i 个波源的距离,1/√r 让波纹传得越远越弱(模拟真实水波的
  // 能量衰减)。这是这批效果里数学最便宜的一个——每个像素就是几次
  // sin/sqrt,不用积分、不用随机游走、不用解方程。
  //
  // 真正的坑在"怎么画":这是连续播放的动画,每一帧都要给几十万个像素
  // 重算一遍,用之前那种一格一次 fillRect 的笨办法(DLA、磁摆分形、
  // 利希滕贝格都是这么画的)帧率肯定扛不住——用 Node 测过，900×900
  // 全分辨率一帧要 34 毫秒，远超 60fps 的 16.7 毫秒预算。解决办法是只在一张
  // 低分辨率的离屏 canvas 上算(几十万像素降到几万像素)，用 ImageData
  // 一次性整块写进去，再用 drawImage 整体放大贴到主画布——这是处理
  // "每帧都要重算一遍的像素场"动画的标准做法，300×300 的量级一帧只要
  // 5~9 毫秒，很从容。
  // ---------------------------------------------------------------------------

  // 渲染方式(俯视 + 斜光照浮雕):
  //   不再按"高度"上色(那样只是一条条明暗色带,像条纹布),而是把水面
  //   当成一面起伏的镜子——算出每一点的"坡度"(高度场的梯度),当作水面
  //   法线,再用一盏斜射的光做漫反射 + 高光。光只在朝向合适的斜坡上反射,
  //   所以看到的是细而亮的波纹线,线与线之间是暗的,这就是照片里水波
  //   "有起伏"的来源。两列波反相抵消的节线处水面是平的,自然成为平静的暗带。
  //   高度场的梯度有解析式(对 sin 求导得 cos),所以每个像素每个波源
  //   只需要一次 cos,比原来的 sin 版本还省。
  //
  // 配色:neg = 背光的阴影色,mid = 平静水面的底色,pos = 高光色。
  // 实际用的水面底色是 neg 和 mid 的中间色,让画面整体偏深、高光线更突出。
  const PALETTES = {
    ripple:    { neg: [8, 47, 73], mid: [14, 116, 144], pos: [224, 242, 254] },
    ink:       { neg: [15, 23, 42], mid: [100, 116, 139], pos: [241, 245, 249] },
    sunset:    { neg: [88, 28, 135], mid: [219, 39, 119], pos: [254, 240, 138] },
    ember:     { neg: [69, 10, 10],  mid: [220, 38, 38],  pos: [254, 240, 138] },
    aurora:    { neg: [6, 78, 59],   mid: [16, 185, 129], pos: [209, 250, 229] },
    diverging: { neg: [37, 99, 235], mid: [15, 23, 42],   pos: [239, 68, 68] }
  };

  // style: 渲染方式。不写或 "flat" = 按高度上色的色块场(原版);
  //        "relief" = 斜光照浮雕(俯视的真实水面感);
  //        "side"   = 侧视(透视相机斜看水面,倒映天空和阳光)。
  // layout: 波源的摆放方式。"pair" 是经典双缝干涉的那种左右两个点源；
  // "triangle"/"square" 是 3、4 个点源的多源干涉，花纹更密更复杂。
  const PRESETS = [
    { id: "classicPair", nameKey: "wave_preset_pair",     sources: 2, layout: "pair",     wavelength: 36, speed: 1.0, palette: "ripple",    gridSize: 300, view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "widePair",    nameKey: "wave_preset_widepair", sources: 2, layout: "pair",     wavelength: 50, speed: 0.8, palette: "ink",       gridSize: 300, view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "trio",        nameKey: "wave_preset_trio",     sources: 3, layout: "triangle", wavelength: 40, speed: 0.9, palette: "sunset",    gridSize: 260, view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "quad",        nameKey: "wave_preset_quad",     sources: 4, layout: "square",   wavelength: 44, speed: 0.8, palette: "aurora",    gridSize: 230, view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "ember2",      nameKey: "wave_preset_ember",    sources: 2, layout: "pair",     wavelength: 28, speed: 1.2, palette: "ember",     gridSize: 300, view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "diverging2",  nameKey: "wave_preset_diverging",sources: 2, layout: "pair",     wavelength: 40, speed: 1.0, palette: "diverging", gridSize: 300, view: { centerX: 0, centerY: 0, scale: 1 } },
    // ---- 浮雕风格(style: "relief"):斜光照 + 高光,看起来像真实水面 ----
    { id: "reliefPair",  nameKey: "wave_preset_relief_pair",  style: "relief", sources: 2, layout: "pair",     wavelength: 22, speed: 1.0, palette: "ripple", gridSize: 300, view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "reliefDense", nameKey: "wave_preset_relief_dense", style: "relief", sources: 2, layout: "pair",     wavelength: 16, speed: 1.1, palette: "ink",    gridSize: 300, view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "reliefTrio",  nameKey: "wave_preset_relief_trio",  style: "relief", sources: 3, layout: "triangle", wavelength: 24, speed: 0.9, palette: "aurora", gridSize: 260, view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "reliefQuad",  nameKey: "wave_preset_relief_quad",  style: "relief", sources: 4, layout: "square",   wavelength: 26, speed: 0.8, palette: "sunset", gridSize: 230, view: { centerX: 0, centerY: 0, scale: 1 } },
    // ---- 侧视风格(style: "side"):斜着看水面,近大远小,倒映天空 + 太阳的碎光 ----
    { id: "sidePair",    nameKey: "wave_preset_side_pair",    style: "side", sources: 2, layout: "pair",     wavelength: 24, speed: 1.0, palette: "ripple", gridSize: 300, view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "sideDense",   nameKey: "wave_preset_side_dense",   style: "side", sources: 2, layout: "pair",     wavelength: 18, speed: 1.1, palette: "ink",    gridSize: 300, view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "sideTrio",    nameKey: "wave_preset_side_trio",    style: "side", sources: 3, layout: "triangle", wavelength: 26, speed: 0.9, palette: "aurora", gridSize: 260, view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "sideSunset",  nameKey: "wave_preset_side_sunset",  style: "side", sources: 2, layout: "pair",     wavelength: 30, speed: 0.9, palette: "sunset", gridSize: 300, view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "slowTrio",    nameKey: "wave_preset_slowtrio", sources: 3, layout: "triangle", wavelength: 55, speed: 0.5, palette: "ink",       gridSize: 260, view: { centerX: 0, centerY: 0, scale: 1 } }
  ];

  const presetRandomizer = typeof TaboowRandomizer === "function"
    ? new TaboowRandomizer(PRESETS.length, 2)
    : { next: () => Math.floor(Math.random() * PRESETS.length) };
  let currentPresetIndex = presetRandomizer.next();
  let activePreset = { ...PRESETS[currentPresetIndex] };

  // --- 自定义参数的取值范围 ---
  const MIN_SOURCES = 2, MAX_SOURCES = 4;
  const MIN_WAVELENGTH = 16, MAX_WAVELENGTH = 70;
  const MIN_SPEED = 0.2, MAX_SPEED = 2.5;
  // strength: 浮雕/侧视的"起伏强度"(坡度放大倍数,1 = 默认);pitch: 侧视的相机俯角(度)
  const MIN_STRENGTH = 0.3, MAX_STRENGTH = 2.5;
  const MIN_PITCH = 20, MAX_PITCH = 55, DEFAULT_PITCH = 27;

  // 波源越多，每个像素要叠加的项越多，为了保证帧时间仍在预算内，
  // 网格分辨率跟着波源数量反向调整(已用 Node 核实过这几组组合的帧耗时)。
  const GRID_SIZE_BY_SOURCES = { 2: 300, 3: 260, 4: 230 };

  function getCurrentParams() {
    return {
      sources: activePreset.sources,
      layout: activePreset.layout,
      wavelength: activePreset.wavelength,
      speed: activePreset.speed,
      palette: activePreset.palette,
      style: activePreset.style || "flat",
      strength: activePreset.strength !== undefined ? activePreset.strength : 1,
      pitch: activePreset.pitch !== undefined ? activePreset.pitch : DEFAULT_PITCH
    };
  }

  // opts: { sources, layout, wavelength, speed, palette, style: "flat" | "relief" | "side", strength, pitch }
  function setCustomParams(opts, canvas) {
    const base = activePreset;
    const o = opts || {};

    const num = (v, fallback, lo, hi, decimals) => {
      const x = parseFloat(v);
      const val = Math.min(hi, Math.max(lo, isFinite(x) ? x : fallback));
      const f = Math.pow(10, decimals);
      return Math.round(val * f) / f;
    };

    const sources = Math.round(num(o.sources, base.sources, MIN_SOURCES, MAX_SOURCES, 0));
    activePreset = {
      ...base,
      sources,
      layout: (o.layout === "pair" || o.layout === "triangle" || o.layout === "square") ? o.layout : base.layout,
      wavelength: num(o.wavelength, base.wavelength, MIN_WAVELENGTH, MAX_WAVELENGTH, 0),
      speed: num(o.speed, base.speed, MIN_SPEED, MAX_SPEED, 2),
      palette: PALETTES[o.palette] ? o.palette : base.palette,
      style: (o.style === "flat" || o.style === "relief" || o.style === "side") ? o.style : (base.style || "flat"),
      strength: num(o.strength, base.strength !== undefined ? base.strength : 1, MIN_STRENGTH, MAX_STRENGTH, 2),
      pitch: num(o.pitch, base.pitch !== undefined ? base.pitch : DEFAULT_PITCH, MIN_PITCH, MAX_PITCH, 0),
      gridSize: GRID_SIZE_BY_SOURCES[sources] || 260
    };

    rebuildSources();
    if (canvas) computeLayout(canvas);
    return { ...activePreset.view };
  }

  // ---------------------------------------------------------------------------
  // 波源布局
  // ---------------------------------------------------------------------------
  let sources = []; // [{x, y}] 坐标用网格坐标系(0..gridSize)

  function rebuildSources() {
    const g = activePreset.gridSize;
    const cx = g / 2, cy = g / 2;
    const n = activePreset.sources;
    sources = [];

    if (activePreset.layout === "pair" || n === 2) {
      const d = g * 0.16;
      sources.push({ x: cx - d, y: cy }, { x: cx + d, y: cy });
    } else if (activePreset.layout === "triangle" || n === 3) {
      const r = g * 0.17;
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 - Math.PI / 2;
        sources.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
      }
    } else {
      const r = g * 0.17;
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        sources.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 布局:离屏低分辨率画布 + 主画布整体放大
  // ---------------------------------------------------------------------------
  let activeCanvas = null;
  let offscreen = null;   // 离屏 canvas,按 gridSize 渲染
  let offCtx = null;
  let imageData = null;
  let pixelBuf = null;    // Uint8ClampedArray,直接写进 imageData.data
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

  function computeLayout(canvas) {
    const width = canvas.width;
    const height = Math.max(getGroundY(canvas), canvas.height * 0.6);
    const side = Math.min(width, height);
    layout = {
      width, height,
      destX: (width - side) / 2,
      destY: (height - side) / 2,
      destSize: side
    };

    ensureBuffers();
    return layout;
  }

  // 离屏画布:俯视风格是 g×g 的方形;侧视风格是和主画布同比例的矩形。
  // 风格、网格或画布比例变了就重建(侧视还要重建相机查表)。
  const SIDE_GRID_W = 340;
  let buffersKey = "";
  let cam = null;

  function ensureBuffers() {
    if (!layout) return;
    const g = activePreset.gridSize;
    const isSide = activePreset.style === "side";
    let ow = g, oh = g;
    if (isSide) {
      ow = SIDE_GRID_W;
      oh = Math.max(160, Math.min(360, Math.round(ow * layout.height / layout.width)));
    }
    const pitchDeg = activePreset.pitch !== undefined ? activePreset.pitch : DEFAULT_PITCH;
    const key = (isSide ? "s" + pitchDeg : "f") + ow + "x" + oh + ":" + g;
    if (offscreen && buffersKey === key) return;
    offscreen = document.createElement("canvas");
    offscreen.width = ow;
    offscreen.height = oh;
    offCtx = offscreen.getContext("2d");
    imageData = offCtx.createImageData(ow, oh);
    pixelBuf = imageData.data;
    buffersKey = key;
    cam = isSide ? buildSideCamera(ow, oh, g, pitchDeg) : null;
  }

  // ---------------------------------------------------------------------------
  // 风格二:斜光照浮雕——每帧计算水面坡度,打光,写入离屏画布
  // ---------------------------------------------------------------------------
  let simTime = 0;

  // 光照参数:光从左上方斜射下来,观察方向是正上方(俯视)
  const LIGHT = (() => {
    const lx = -0.45, ly = -0.55, lz = 0.75;
    const ll = Math.sqrt(lx * lx + ly * ly + lz * lz);
    const L = [lx / ll, ly / ll, lz / ll];
    // 半角向量 H = normalize(L + V), V = (0,0,1)
    const hx = L[0], hy = L[1], hz = L[2] + 1;
    const hl = Math.sqrt(hx * hx + hy * hy + hz * hz);
    return { L, H: [hx / hl, hy / hl, hz / hl] };
  })();

  const SLOPE_GAIN = 4.5;      // 坡度放大倍数,越大起伏越"陡",高光线越多
  const DIFFUSE_CONTRAST = 1.6; // 漫反射明暗对比度
  const SPECULAR_STRENGTH = 0.95;

  // 振幅随距离的衰减表:6 · e^(−r/R) / √(r+1)。查表代替每像素的 exp/sqrt。
  // 在 1/√r 的基础上再加一层指数衰减,让远处水面逐渐平静(照片里的波
  // 也只有靠近波源的那几圈最清晰)。
  const AMP_STEPS_PER_UNIT = 4;
  let ampTable = null;
  let ampTableKey = "";

  function ensureAmpTable() {
    const g = activePreset.gridSize;
    const key = g + ":" + activePreset.wavelength;
    if (ampTable && ampTableKey === key) return;
    const maxR = g * 1.5;
    const decayR = g * 1.1;
    ampTable = new Float32Array(Math.ceil(maxR * AMP_STEPS_PER_UNIT) + 2);
    for (let i = 0; i < ampTable.length; i++) {
      const r = i / AMP_STEPS_PER_UNIT;
      ampTable[i] = 6 * Math.exp(-r / decayR) / Math.sqrt(r + 1);
    }
    ampTableKey = key;
  }

  function renderFieldRelief() {
    const g = activePreset.gridSize;
    const k = (Math.PI * 2) / activePreset.wavelength;
    const omega = k * 6; // 波速固定为 6(网格单位/秒)，这样 wavelength 直接决定视觉上的条纹密度
    const palette = PALETTES[activePreset.palette] || PALETTES.ripple;
    ensureAmpTable();

    const phase = omega * simTime;
    const tbl = ampTable;
    const nSrc = sources.length;
    const lx = LIGHT.L[0], ly = LIGHT.L[1], lz = LIGHT.L[2];
    const hx = LIGHT.H[0], hy = LIGHT.H[1], hz = LIGHT.H[2];

    // 平静水面底色(neg 与 mid 的中间色)、阴影色、高光色
    const nc = palette.neg, mc = palette.mid, pc = palette.pos;
    const fr = (nc[0] + mc[0]) * 0.5, fg = (nc[1] + mc[1]) * 0.5, fb = (nc[2] + mc[2]) * 0.5;
    const flatDiffuse = lz; // 水面完全平时 n=(0,0,1),漫反射 = L.z
    const gain = SLOPE_GAIN * (activePreset.strength !== undefined ? activePreset.strength : 1);

    let p = 0;
    for (let y = 0; y < g; y++) {
      for (let x = 0; x < g; x++) {
        // 高度场 h = Σ A(r)·sin(k·r − ωt);坡度 ∇h = Σ A(r)·k·cos(k·r − ωt)·(dx, dy)/r
        // (A(r) 本身的变化比 k 慢得多,求导时忽略)
        let sx = 0, sy = 0;
        for (let i = 0; i < nSrc; i++) {
          const s = sources[i];
          const dx = x - s.x, dy = y - s.y;
          const r = Math.sqrt(dx * dx + dy * dy) + 1e-6;
          const slope = tbl[(r * AMP_STEPS_PER_UNIT) | 0] * k * Math.cos(k * r - phase) / r;
          sx += slope * dx;
          sy += slope * dy;
        }
        sx *= gain;
        sy *= gain;

        // 法线 n = normalize(−∇h, 1)
        const inv = 1 / Math.sqrt(sx * sx + sy * sy + 1);
        const nx = -sx * inv, ny = -sy * inv, nz = inv;

        // 漫反射:相对"平水面"的明暗偏移,>0 偏亮(朝光),<0 偏暗(背光)
        let shade = (nx * lx + ny * ly + nz * lz - flatDiffuse) * DIFFUSE_CONTRAST;
        if (shade > 1) shade = 1; else if (shade < -1) shade = -1;

        // 高光:Blinn-Phong,指数 64(连续平方 6 次),值越大线越细
        let spec = nx * hx + ny * hy + nz * hz;
        if (spec < 0) spec = 0;
        spec *= spec; spec *= spec; spec *= spec; spec *= spec; spec *= spec; spec *= spec;
        spec *= SPECULAR_STRENGTH;

        let cr, cg, cb;
        if (shade >= 0) {
          cr = fr + (pc[0] - fr) * shade * 0.5;
          cg = fg + (pc[1] - fg) * shade * 0.5;
          cb = fb + (pc[2] - fb) * shade * 0.5;
        } else {
          cr = fr + (nc[0] - fr) * -shade;
          cg = fg + (nc[1] - fg) * -shade;
          cb = fb + (nc[2] - fb) * -shade;
        }
        cr += (pc[0] - cr) * spec;
        cg += (pc[1] - cg) * spec;
        cb += (pc[2] - cb) * spec;

        pixelBuf[p++] = cr;
        pixelBuf[p++] = cg;
        pixelBuf[p++] = cb;
        pixelBuf[p++] = 255;
      }
    }
    offCtx.putImageData(imageData, 0, 0);
  }

  // ---------------------------------------------------------------------------
  // 风格一:色块场(原版)——按振幅高度直接上色,波峰亮、波谷暗
  // ---------------------------------------------------------------------------
  function lerpColor(c0, c1, t) {
    return [
      c0[0] + (c1[0] - c0[0]) * t,
      c0[1] + (c1[1] - c0[1]) * t,
      c0[2] + (c1[2] - c0[2]) * t
    ];
  }

  function colorForAmplitude(value, palette, maxAmp) {
    // value 范围大致在 [-maxAmp, maxAmp]，归一化到 [-1, 1] 再映射颜色
    const t = Math.max(-1, Math.min(1, value / maxAmp));
    if (t >= 0) return lerpColor(palette.mid, palette.pos, t);
    return lerpColor(palette.mid, palette.neg, -t);
  }

  function renderFieldFlat() {
    const g = activePreset.gridSize;
    const k = (Math.PI * 2) / activePreset.wavelength;
    const omega = k * 6; // 波速固定为 6(网格单位/秒)，这样 wavelength 直接决定视觉上的条纹密度
    const palette = PALETTES[activePreset.palette] || PALETTES.ripple;

    // 用于归一化颜色的理论最大振幅(波源数的平方根量级即可，不必精确)
    const maxAmp = Math.sqrt(sources.length) * 0.9;

    let p = 0;
    for (let y = 0; y < g; y++) {
      for (let x = 0; x < g; x++) {
        let a = 0;
        for (const s of sources) {
          const dx = x - s.x, dy = y - s.y;
          const r = Math.sqrt(dx * dx + dy * dy);
          a += Math.sin(k * r - omega * simTime) / Math.sqrt(r + 1) * 6;
        }
        const [r8, g8, b8] = colorForAmplitude(a, palette, maxAmp);
        pixelBuf[p++] = r8 | 0;
        pixelBuf[p++] = g8 | 0;
        pixelBuf[p++] = b8 | 0;
        pixelBuf[p++] = 255;
      }
    }
    offCtx.putImageData(imageData, 0, 0);
  }

  // ---------------------------------------------------------------------------
  // 风格三:侧视——透视相机斜着看水面
  //
  // 相机固定不动,所以"屏幕上每个像素对应水面上哪一点"只需算一次:
  // 从相机发一条射线,和水平面求交,得到水面坐标 (gx, gy)、射线方向、
  // 以及这个像素在水面上覆盖多大范围(foot,越远越大)。这些在 buildSideCamera
  // 里预先算好存成数组,每帧只剩下"算坡度 + 反射"。
  //
  // 着色:水面是镜子。法线算出来后,把视线对法线做镜面反射,看反射方向
  // 指向天空的哪个高度,从"地平线色 → 天顶色"的渐变里取色;反射多少由菲涅尔
  // 决定(越斜着看越像镜子);再加一个朝向太阳的高光,形成碎光。
  // 远处一个像素盖住好几个波长时,波纹会混叠成摩尔纹,所以按 foot 把坡度淡出,
  // 远处自然变成平静的天空倒影。
  // ---------------------------------------------------------------------------
  function buildSideCamera(ow, oh, g, pitchDeg) {
    const n = ow * oh;
    const f = ow * 0.78;                 // 焦距(像素),决定视野宽度
    const pitch = (pitchDeg * Math.PI) / 180; // 相机俯角(用户可调)
    const sp = Math.sin(pitch), cp = Math.cos(pitch);
    // 画面中心到相机的距离固定为 0.66g:改俯角时只改"看的角度",取景大小不变
    const Hc = g * 0.66 * sp;            // 相机离水面的高度
    const camX = g / 2;
    const camY = g / 2 - Hc / Math.tan(pitch); // 让画面中心正好看向波源区域
    const cx = ow / 2, cy = oh / 2;

    const c = {
      gx: new Float32Array(n), gy: new Float32Array(n), foot: new Float32Array(n),
      dX: new Float32Array(n), dY: new Float32Array(n), dZ: new Float32Array(n)
    };
    let i = 0;
    for (let v = 0; v < oh; v++) {
      const ay = -(v + 0.5 - cy) / f;
      const fwd = ay * sp + cp;     // 朝向水面"远处"的分量
      const up = ay * cp - sp;      // 向上的分量(负 = 朝下)
      for (let u = 0; u < ow; u++, i++) {
        const ax = (u + 0.5 - cx) / f;
        const len = Math.sqrt(ax * ax + fwd * fwd + up * up);
        c.dX[i] = ax / len; c.dY[i] = fwd / len; c.dZ[i] = up / len;
        if (up > -0.025) { c.foot[i] = -1; continue; } // 射线打不到水面 → 天空
        const t = Hc / -up;
        c.gx[i] = camX + t * ax;
        c.gy[i] = camY + t * fwd;
        c.foot[i] = (t * t) / (Hc * f);
      }
    }
    return c;
  }

  const SIDE_GAIN = 3.2;
  const SIDE_GLINT = 1.0;
  const SUN = (() => {
    const x = -0.25, y = 0.9, z = 0.38;
    const l = Math.sqrt(x * x + y * y + z * z);
    return [x / l, y / l, z / l];
  })();

  function renderFieldSide() {
    const k = (Math.PI * 2) / activePreset.wavelength;
    const omega = k * 6;
    const palette = PALETTES[activePreset.palette] || PALETTES.ripple;
    ensureAmpTable();

    const phase = omega * simTime;
    const sideGain = SIDE_GAIN * (activePreset.strength !== undefined ? activePreset.strength : 1);
    const tbl = ampTable, tblMax = ampTable.length - 1;
    const nSrc = sources.length;
    const invL = 1 / activePreset.wavelength;
    const n = offscreen.width * offscreen.height;
    const { gx: GX, gy: GY, foot: FT, dX: DX, dY: DY, dZ: DZ } = cam;
    const sunX = SUN[0], sunY = SUN[1], sunZ = SUN[2];

    // 深水色、天顶色、地平线色(同时是阳光色)
    const nc = palette.neg, mc = palette.mid, pc = palette.pos;
    const dr = nc[0] * 0.75, dg = nc[1] * 0.75, db = nc[2] * 0.75;

    for (let i = 0, p = 0; i < n; i++, p += 4) {
      const dx = DX[i], dy = DY[i], dz = DZ[i];
      const foot = FT[i];

      if (foot < 0) { // 天空
        let su = dz * 3; if (su > 1) su = 1; else if (su < 0) su = 0;
        pixelBuf[p]     = pc[0] + (mc[0] - pc[0]) * su;
        pixelBuf[p + 1] = pc[1] + (mc[1] - pc[1]) * su;
        pixelBuf[p + 2] = pc[2] + (mc[2] - pc[2]) * su;
        pixelBuf[p + 3] = 255;
        continue;
      }

      const x = GX[i], y = GY[i];
      let sx = 0, sy = 0;
      for (let j = 0; j < nSrc; j++) {
        const s = sources[j];
        const ex = x - s.x, ey = y - s.y;
        const r = Math.sqrt(ex * ex + ey * ey) + 1e-6;
        let ti = (r * AMP_STEPS_PER_UNIT) | 0;
        if (ti > tblMax) ti = tblMax;
        const slope = tbl[ti] * k * Math.cos(k * r - phase) / r;
        sx += slope * ex;
        sy += slope * ey;
      }
      const q = foot * invL * 2.8;
      const gain = sideGain / (1 + q * q); // 远处波纹淡出,避免混叠
      sx *= gain; sy *= gain;

      const inv = 1 / Math.sqrt(sx * sx + sy * sy + 1);
      const nx = -sx * inv, ny = -sy * inv, nz = inv;

      // 视线对法线做镜面反射 R = d − 2(d·n)n
      const dn = dx * nx + dy * ny + dz * nz;
      const rx = dx - 2 * dn * nx, ry = dy - 2 * dn * ny, rz = dz - 2 * dn * nz;

      // 菲涅尔:越斜着看,反射越强
      let c1 = 1 + dn; if (c1 < 0) c1 = 0; else if (c1 > 1) c1 = 1;
      const F = 0.04 + 0.96 * c1 * c1 * c1;

      // 反射方向指向天空的哪个高度 → 天空渐变取色
      let su = rz * 3; if (su > 1) su = 1; else if (su < 0) su = 0;
      const skr = pc[0] + (mc[0] - pc[0]) * su;
      const skg = pc[1] + (mc[1] - pc[1]) * su;
      const skb = pc[2] + (mc[2] - pc[2]) * su;

      // 太阳高光:指数 128(连续平方 7 次)
      let gl = rx * sunX + ry * sunY + rz * sunZ;
      if (gl < 0) gl = 0;
      gl *= gl; gl *= gl; gl *= gl; gl *= gl; gl *= gl; gl *= gl; gl *= gl;
      gl *= SIDE_GLINT;

      const w = 1 - F;
      pixelBuf[p]     = dr * w + skr * F + pc[0] * gl;
      pixelBuf[p + 1] = dg * w + skg * F + pc[1] * gl;
      pixelBuf[p + 2] = db * w + skb * F + pc[2] * gl;
      pixelBuf[p + 3] = 255;
    }
    offCtx.putImageData(imageData, 0, 0);
  }

  function renderField() {
    if (activePreset.style === "side") renderFieldSide();
    else if (activePreset.style === "relief") renderFieldRelief();
    else renderFieldFlat();
  }

  function drawSourceMarkers(ctx) {
    const L = layout;
    const g = activePreset.gridSize;
    const scale = L.destSize / g;
    const unit = L.width / 900;
    for (const s of sources) {
      const px = L.destX + s.x * scale;
      const py = L.destY + s.y * scale;
      ctx.beginPath();
      ctx.arc(px, py, Math.max(3, 4 * unit), 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      ctx.fill();
      ctx.lineWidth = Math.max(1, 1.4 * unit);
      ctx.strokeStyle = "rgba(0,0,0,0.35)";
      ctx.stroke();
    }
  }

  function drawScene() {
    if (!activeCanvas || !layout) return;
    const ctx = activeCanvas.getContext("2d");
    ensureBuffers();
    renderField();

    const isDark = document.documentElement.classList.contains("theme-dark");
    ctx.fillStyle = isDark ? "#050607" : "#f8fafc";
    ctx.fillRect(0, 0, layout.width, layout.height);

    ctx.imageSmoothingEnabled = true;
    if (activePreset.style === "side") {
      // 侧视:铺满整个绘图区,不画波源标记(波源就是波纹的中心)
      ctx.drawImage(offscreen, 0, 0, offscreen.width, offscreen.height,
        0, 0, layout.width, layout.height);
      return;
    }
    ctx.drawImage(offscreen, 0, 0, activePreset.gridSize, activePreset.gridSize,
      layout.destX, layout.destY, layout.destSize, layout.destSize);

    drawSourceMarkers(ctx);
  }

  // ---------------------------------------------------------------------------
  // 动画循环与事件
  // ---------------------------------------------------------------------------
  let animationId = null;
  let lastTs = null;

  function renderLoop(ts) {
    if (!activeCanvas) return;
    if (lastTs === null) lastTs = ts;
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;

    simTime += dt * activePreset.speed;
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
    if (!sources.length) rebuildSources();
    computeLayout(canvas);
    bindEvents(canvas);

    if (!animationId && !document.hidden) {
      lastTs = null;
      animationId = requestAnimationFrame(renderLoop);
    }
  }

  // "重置"按钮:波源回到当前预设的规整布局，时间归零
  function reset() {
    rebuildSources();
    simTime = 0;
    lastTs = null;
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
    offscreen = null;
    offCtx = null;
    imageData = null;
    pixelBuf = null;
    buffersKey = "";
    cam = null;
  }

  global.MathWonderSets = {
    ...(global.MathWonderSets || {}),
    WaveInterference: {
      id: "WaveInterference",
      get defaultView() { return { ...activePreset.view }; },
      draw,
      cleanup,
      randomize,
      reset,
      getCurrentParams,
      setCustomParams,
      get currentNameKey() { return activePreset.nameKey; },
      formula: "A(x,y,t) = Σᵢ sin(k·rᵢ − ωt) / √rᵢ",
      explanationUrl: "/tools/physics-wonder-box/wave-interference.html",
    },
  };
})(window);

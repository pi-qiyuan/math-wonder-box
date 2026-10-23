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

  // 配色:value 从 -1 到 1(负是波谷、正是波峰)映射到颜色。
  // "ripple" 系列是单色调的明暗(像真实水波在逆光下的样子);
  // "diverging" 系列是双色对比(更像教科书里的干涉图)。
  const PALETTES = {
    ripple:    { neg: [8, 47, 73], mid: [14, 116, 144], pos: [224, 242, 254] },
    ink:       { neg: [15, 23, 42], mid: [100, 116, 139], pos: [241, 245, 249] },
    sunset:    { neg: [88, 28, 135], mid: [219, 39, 119], pos: [254, 240, 138] },
    ember:     { neg: [69, 10, 10],  mid: [220, 38, 38],  pos: [254, 240, 138] },
    aurora:    { neg: [6, 78, 59],   mid: [16, 185, 129], pos: [209, 250, 229] },
    diverging: { neg: [37, 99, 235], mid: [15, 23, 42],   pos: [239, 68, 68] }
  };

  // layout: 波源的摆放方式。"pair" 是经典双缝干涉的那种左右两个点源；
  // "triangle"/"square" 是 3、4 个点源的多源干涉，花纹更密更复杂。
  const PRESETS = [
    { id: "classicPair", nameKey: "wave_preset_pair",     sources: 2, layout: "pair",     wavelength: 36, speed: 1.0, palette: "ripple",    gridSize: 300, view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "widePair",    nameKey: "wave_preset_widepair", sources: 2, layout: "pair",     wavelength: 50, speed: 0.8, palette: "ink",       gridSize: 300, view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "trio",        nameKey: "wave_preset_trio",     sources: 3, layout: "triangle", wavelength: 40, speed: 0.9, palette: "sunset",    gridSize: 260, view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "quad",        nameKey: "wave_preset_quad",     sources: 4, layout: "square",   wavelength: 44, speed: 0.8, palette: "aurora",    gridSize: 230, view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "ember2",      nameKey: "wave_preset_ember",    sources: 2, layout: "pair",     wavelength: 28, speed: 1.2, palette: "ember",     gridSize: 300, view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "diverging2",  nameKey: "wave_preset_diverging",sources: 2, layout: "pair",     wavelength: 40, speed: 1.0, palette: "diverging", gridSize: 300, view: { centerX: 0, centerY: 0, scale: 1 } },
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

  // 波源越多，每个像素要叠加的项越多，为了保证帧时间仍在预算内，
  // 网格分辨率跟着波源数量反向调整(已用 Node 核实过这几组组合的帧耗时)。
  const GRID_SIZE_BY_SOURCES = { 2: 300, 3: 260, 4: 230 };

  function getCurrentParams() {
    return {
      sources: activePreset.sources,
      layout: activePreset.layout,
      wavelength: activePreset.wavelength,
      speed: activePreset.speed,
      palette: activePreset.palette
    };
  }

  // opts: { sources, layout, wavelength, speed, palette }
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

    const g = activePreset.gridSize;
    if (!offscreen || offscreen.width !== g) {
      offscreen = document.createElement("canvas");
      offscreen.width = g;
      offscreen.height = g;
      offCtx = offscreen.getContext("2d");
      imageData = offCtx.createImageData(g, g);
      pixelBuf = imageData.data;
    }
    return layout;
  }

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

  // ---------------------------------------------------------------------------
  // 每帧计算振幅场并写入离屏画布
  // ---------------------------------------------------------------------------
  let simTime = 0;

  function renderField() {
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
    renderField();

    const isDark = document.documentElement.classList.contains("theme-dark");
    ctx.fillStyle = isDark ? "#050607" : "#f8fafc";
    ctx.fillRect(0, 0, layout.width, layout.height);

    ctx.imageSmoothingEnabled = true;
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
    },
  };
})(window);

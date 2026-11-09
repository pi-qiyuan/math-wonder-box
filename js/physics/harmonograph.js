(function registerHarmonograph(global) {
  // ---------------------------------------------------------------------------
  // 谐波仪 Harmonograph
  //
  // 经典的"双摆谐波仪"：两个互相垂直的摆各自带一点阻尼地摆动，把它们的位移
  // 合成一支笔的 x、y 坐标，纸就在下面慢慢转——画出来的是逐渐向中心收缩的
  // 玫瑰花样曲线。这是解析解，不需要积分器也不需要物理引擎：
  //   x(t) = A·sin(f1 t + p1)·e^(-d t) + A·sin(f2 t + p2)·e^(-d t)
  //   y(t) = A·sin(f1 t + p3)·e^(-d t) + A·sin(f2 t + p4)·e^(-d t)
  // x 和 y 用同一对频率 (f1, f2)，只是各自的第二个分量做了一点点"失谐"
  // (f1+detune, f2+detune)——这一点点频率差就是玫瑰花样会缓慢转动的原因，
  // 也是真实谐波仪里两个摆没有严格同步时自然出现的效果。
  // ---------------------------------------------------------------------------

  const PALETTES = {
    ink:     ['#1e293b'],
    rainbow: ['#FF5D5D', '#FFB84D', '#F3E24B', '#4ADE80', '#38BDF8', '#818CF8', '#E879F9'],
    sunset:  ['#FFD166', '#FF9F1C', '#EF476F', '#B5179E'],
    ocean:   ['#7DD3FC', '#38BDF8', '#2563EB', '#4338CA'],
    neon:    ['#00F5D4', '#F72585', '#FFEE00'],
    aurora:  ['#5EEAD4', '#34D399', '#A3E635', '#A78BFA'],
    ember:   ['#FDE68A', '#FB923C', '#EF4444'],
    gold:    ['#D4A017']
  };

  const PRESETS = [
    { id: "rose32",   nameKey: "harmono_preset_rose32",   f1: 3, f2: 2, phase: 0.0,  detune: 0.0018, damping: 0.15, palette: "ink",     view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "rose53",   nameKey: "harmono_preset_rose53",   f1: 5, f2: 3, phase: 0.4,  detune: 0.0022, damping: 0.12, palette: "rainbow", view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "rose75",   nameKey: "harmono_preset_rose75",   f1: 7, f2: 5, phase: 0.9,  detune: 0.0026, damping: 0.16, palette: "sunset",  view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "rose85",   nameKey: "harmono_preset_rose85",   f1: 8, f2: 5, phase: 1.2,  detune: 0.0030, damping: 0.14, palette: "ocean",   view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "spiroLace",nameKey: "harmono_preset_lace",     f1: 9, f2: 7, phase: 1.7,  detune: 0.0035, damping: 0.10, palette: "aurora",  view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "gold",     nameKey: "harmono_preset_gold",     f1: 5, f2: 4, phase: 0.6,  detune: 0.0020, damping: 0.13, palette: "gold",    view: { centerX: 0, centerY: 0, scale: 1 } },
    { id: "wild",     nameKey: "harmono_preset_wild",     f1: 11,f2: 6, phase: 2.3,  detune: 0.0045, damping: 0.20, palette: "neon",    view: { centerX: 0, centerY: 0, scale: 1 } }
  ];

  const presetRandomizer = typeof TaboowRandomizer === "function"
    ? new TaboowRandomizer(PRESETS.length, 2)
    : { next: () => Math.floor(Math.random() * PRESETS.length) };
  let currentPresetIndex = presetRandomizer.next();
  let activePreset = { ...PRESETS[currentPresetIndex], speed: 1.0 };

  // --- 自定义参数的取值范围 ---
  const MIN_F = 1, MAX_F = 14;
  const MIN_PHASE = 0, MAX_PHASE = Math.PI;
  const MIN_DAMPING = 0.05, MAX_DAMPING = 0.4;   // 衰减到 2% 大约需要 ln(50)/damping 秒
  const MIN_SPEED = 0.3, MAX_SPEED = 3;

  // --- 数值常数 ---
  const DT = 0.02;              // 每步推进的模拟秒数
  const DECAY_FLOOR = 0.02;     // 振幅衰减到初始值的这个比例以下，视为"画完了"
  const MAX_SIM_SECONDS = 140;  // 保险上限，避免极端参数组合导致画个没完
  const MAX_COMBINED_AMPLITUDE = 2.0;

  function getCurrentParams() {
    return {
      f1: activePreset.f1,
      f2: activePreset.f2,
      phase: activePreset.phase,
      damping: activePreset.damping,
      speed: activePreset.speed,
      palette: activePreset.palette
    };
  }

  // opts: { f1, f2, phase, damping, speed, palette }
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
      f1: num(o.f1, base.f1, MIN_F, MAX_F, 2),
      f2: num(o.f2, base.f2, MIN_F, MAX_F, 2),
      phase: num(o.phase, base.phase, MIN_PHASE, MAX_PHASE, 2),
      damping: num(o.damping, base.damping, MIN_DAMPING, MAX_DAMPING, 2),
      speed: num(o.speed, base.speed, MIN_SPEED, MAX_SPEED, 2),
      palette: PALETTES[o.palette] ? o.palette : base.palette
    };

    reset();
    if (canvas) computeLayout(canvas);
    return { ...activePreset.view };
  }

  // ---------------------------------------------------------------------------
  // 解析解
  // ---------------------------------------------------------------------------
  function position(t) {
    const p = activePreset;
    const d = p.damping;
    const e1 = Math.exp(-d * t);
    const x = Math.sin(p.f1 * t) * e1 + Math.sin(p.f2 * t + p.phase) * e1;
    const y = Math.sin((p.f1 + p.detune) * t + Math.PI / 2) * e1 +
              Math.sin((p.f2 + p.detune) * t + p.phase + Math.PI / 2) * e1;
    return [x, y];
  }

  // ---------------------------------------------------------------------------
  // 布局与绘制
  // ---------------------------------------------------------------------------
  let activeCanvas = null;
  let layout = null; // { width, height, cx, cy, scale }
  let simTime = 0;
  let strokeColors = [];
  let animationId = null;
  let lastTs = null;
  let finished = false;

  let animState = "RUNNING"; // "RUNNING", "HOLDING", "FADING"
  let stateTimer = 0;
  let fadeOpacity = 1.0;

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
    const width = canvas.width;
    const height = Math.max(getGroundY(canvas), canvas.height * 0.6);
    const half = Math.min(width, height) * 0.46;

    const v = view || { centerX: 0, centerY: 0, scale: 1 };
    const s = typeof v.scale === "number" && isFinite(v.scale) && v.scale > 0 ? v.scale : 1;
    const cxOffset = typeof v.centerX === "number" && isFinite(v.centerX) ? v.centerX : 0;
    const cyOffset = typeof v.centerY === "number" && isFinite(v.centerY) ? v.centerY : 0;

    const unitScale = half / MAX_COMBINED_AMPLITUDE;
    const baseScale = unitScale / s;
    const cx = width / 2 + cxOffset * unitScale;
    const cy = height / 2 + cyOffset * unitScale;

    layout = {
      width, height,
      cx, cy,
      scale: baseScale
    };
    return layout;
  }

  function rebuildStrokeColors() {
    strokeColors = PALETTES[activePreset.palette] || PALETTES.ink;
  }

  function worldToScreen(x, y) {
    return [layout.cx + x * layout.scale, layout.cy + y * layout.scale];
  }

  function drawScene(ctx) {
    const isDark = document.documentElement.classList.contains("theme-dark");
    ctx.fillStyle = isDark ? "#050607" : "#f8fafc";
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);

    ctx.save();
    ctx.globalAlpha = fadeOpacity;

    // 纸张微弱参考十字线
    ctx.strokeStyle = isDark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.05)";
    ctx.lineWidth = Math.max(1, layout.width / 900);
    ctx.beginPath();
    ctx.moveTo(layout.cx, layout.cy - layout.scale * 1.1);
    ctx.lineTo(layout.cx, layout.cy + layout.scale * 1.1);
    ctx.moveTo(layout.cx - layout.scale * 1.1, layout.cy);
    ctx.lineTo(layout.cx + layout.scale * 1.1, layout.cy);
    ctx.stroke();

    if (simTime <= 0) {
      ctx.restore();
      return;
    }

    const unit = layout.width / 900;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(1, 1.6 * unit);

    const steps = Math.floor(simTime / DT);
    const palLen = strokeColors.length;

    if (palLen <= 1) {
      ctx.strokeStyle = strokeColors[0] || "#1e293b";
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const t = i * DT;
        const [x, y] = position(t);
        const [sx, sy] = worldToScreen(x, y);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);

        if (Math.exp(-activePreset.damping * t) < DECAY_FLOOR) break;
      }
      ctx.stroke();
    } else {
      let lastX = null, lastY = null;
      let cIdx = 0;
      for (let i = 0; i <= steps; i++) {
        const t = i * DT;
        const [x, y] = position(t);
        const [sx, sy] = worldToScreen(x, y);

        if (lastX !== null) {
          ctx.strokeStyle = strokeColors[cIdx % palLen];
          ctx.beginPath();
          ctx.moveTo(lastX, lastY);
          ctx.lineTo(sx, sy);
          ctx.stroke();
          cIdx++;
        }
        lastX = sx;
        lastY = sy;

        if (Math.exp(-activePreset.damping * t) < DECAY_FLOOR) break;
      }
    }

    ctx.restore();
  }

  function advanceTime(simSeconds) {
    let t = simTime + simSeconds;
    if (t >= MAX_SIM_SECONDS) {
      t = MAX_SIM_SECONDS;
      finished = true;
    } else {
      const envelope = Math.exp(-activePreset.damping * t);
      if (envelope < DECAY_FLOOR) finished = true;
    }
    simTime = t;
  }

  // ---------------------------------------------------------------------------
  // 动画循环与事件
  // ---------------------------------------------------------------------------
  function renderLoop(ts) {
    if (!activeCanvas) return;
    if (lastTs === null) lastTs = ts;
    const dtReal = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;

    if (animState === "RUNNING") {
      fadeOpacity = 1.0;
      if (!finished) {
        advanceTime(dtReal * activePreset.speed);
      } else {
        animState = "HOLDING";
        stateTimer = 0;
      }
    } else if (animState === "HOLDING") {
      fadeOpacity = 1.0;
      stateTimer += dtReal;
      if (stateTimer >= 5.0) {
        animState = "FADING";
        stateTimer = 0;
      }
    } else if (animState === "FADING") {
      stateTimer += dtReal;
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
    const isNewCanvas = activeCanvas !== canvas;
    activeCanvas = canvas;
    if (!strokeColors.length) rebuildStrokeColors();
    computeLayout(canvas, view);
    bindEvents(canvas);

    if (isNewCanvas) {
      simTime = 0;
      finished = false;
      animState = "RUNNING";
      stateTimer = 0;
      fadeOpacity = 1.0;
    }

    const ctx = canvas.getContext("2d");
    if (ctx) drawScene(ctx);

    if (!animationId && !document.hidden) {
      lastTs = null;
      animationId = requestAnimationFrame(renderLoop);
    }
  }

  // "重置"按钮:清纸,用当前参数从头重新画一遍
  function reset() {
    rebuildStrokeColors();
    simTime = 0;
    finished = false;
    animState = "RUNNING";
    stateTimer = 0;
    fadeOpacity = 1.0;
    lastTs = null;
    if (activeCanvas && layout) {
      const ctx = activeCanvas.getContext("2d");
      if (ctx) drawScene(ctx);
    }
  }

  function randomize(canvas) {
    currentPresetIndex = presetRandomizer.next();
    activePreset = { ...PRESETS[currentPresetIndex], speed: activePreset.speed };
    const newView = { ...activePreset.view };
    if (canvas) computeLayout(canvas, newView);
    reset();
    return newView;
  }

  function cleanup() {
    if (animationId) { cancelAnimationFrame(animationId); animationId = null; }
    unbindEvents();
    activeCanvas = null;
    layout = null;
    animState = "RUNNING";
    stateTimer = 0;
    fadeOpacity = 1.0;
    lastTs = null;
  }

  rebuildStrokeColors();

  global.MathWonderSets = {
    ...(global.MathWonderSets || {}),
    Harmonograph: {
      id: "Harmonograph",
      get defaultView() { return { ...activePreset.view }; },
      draw,
      cleanup,
      randomize,
      reset,
      getCurrentParams,
      setCustomParams,
      get currentNameKey() { return activePreset.nameKey; },
      formula: "x=Σ sin(fᵢt+pᵢ)e^-dt,  y=Σ sin(fᵢ′t+pᵢ′)e^-dt",
      explanationUrl: "/tools/physics-wonder-box/harmonograph.html",
    },
  };
})(window);

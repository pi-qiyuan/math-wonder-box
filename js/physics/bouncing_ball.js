(function registerBouncingBall(global) {
  const PRESETS = [
    {
      id: "classic",
      nameKey: "bouncing_ball_preset_classic",
      gravityY: 1,
      gravityX: 0,
      restitution: 0.78,
      friction: 0.005,
      hasCeiling: false,
      palette: ['#FF5733', '#33FF57', '#3357FF', '#F3FF33', '#FF33F3', '#33FFF0', '#FF8C00', '#9932CC'],
      minR: 16,
      maxR: 32,
      view: { centerX: 0, centerY: 0, scale: 1 }
    },
    {
      id: "moon",
      nameKey: "bouncing_ball_preset_moon",
      gravityY: 0.17,
      gravityX: 0,
      restitution: 0.88,
      friction: 0.002,
      hasCeiling: false,
      palette: ['#E0E7FF', '#C7D2FE', '#A5B4FC', '#818CF8', '#FBCFE8', '#BAE6FD', '#DDD6FE'],
      minR: 20,
      maxR: 38,
      view: { centerX: 0, centerY: 0, scale: 1 }
    },
    {
      id: "mars",
      nameKey: "bouncing_ball_preset_mars",
      gravityY: 0.38, // Mars surface gravity ~3.72 m/s² (0.3794g of Earth's 9.81 m/s²)
      gravityX: 0,
      restitution: 0.82,
      friction: 0.003,
      hasCeiling: false,
      palette: ['#C1440E', '#E77D22', '#D1603D', '#E27B58', '#8B2500', '#A0522D', '#CD853F', '#F4A460'],
      minR: 18,
      maxR: 36,
      view: { centerX: 0, centerY: 0, scale: 1 }
    },
    {
      id: "bouncy",
      nameKey: "bouncing_ball_preset_bouncy",
      gravityY: 0.8,
      gravityX: 0,
      restitution: 0.97,
      friction: 0.001,
      hasCeiling: true,
      palette: ['#00F5D4', '#7B2CBF', '#F72585', '#4CC9F0', '#FFEE00', '#FF0054'],
      minR: 14,
      maxR: 26,
      view: { centerX: 0, centerY: 0, scale: 1 }
    },
    {
      id: "zerog",
      nameKey: "bouncing_ball_preset_zerog",
      gravityY: 0,
      gravityX: 0,
      restitution: 0.98,
      friction: 0,
      hasCeiling: true,
      palette: ['#06D6A0', '#118AB2', '#EF476F', '#FFD166', '#3A86FF', '#8338EC'],
      minR: 18,
      maxR: 34,
      view: { centerX: 0, centerY: 0, scale: 1 }
    },
    {
      id: "heavy",
      nameKey: "bouncing_ball_preset_heavy",
      gravityY: 1.8,
      gravityX: 0,
      restitution: 0.42,
      friction: 0.03,
      hasCeiling: false,
      palette: ['#F3F4F6', '#9CA3AF', '#D97706', '#B45309', '#6B7280', '#F59E0B'],
      minR: 22,
      maxR: 44,
      view: { centerX: 0, centerY: 0, scale: 1 }
    },
    // ---- 太阳系天体：重力按 NASA Planetary Fact Sheet 的“与地球之比”取值（地球 = 1）----
    // 只有 gravityY 来自实测数据；弹性 / 摩擦 / 半径 / 配色是为了让每个星球看起来各有特色而设定的。
    // 气态 / 冰巨星没有固体表面，NASA 给出的是 1 巴大气压处的重力。
    {
      // classic 的完整拷贝（classic 本身保持不变），标准重力 9.80665 m/s²
      id: "earth",
      nameKey: "bouncing_ball_preset_earth",
      paletteId: "classic", // 与 classic 共用同一套配色，这样参数栏的配色下拉框不需要重复的选项
      gravityY: 1,
      gravityX: 0,
      restitution: 0.78,
      friction: 0.005,
      hasCeiling: false,
      palette: ['#FF5733', '#33FF57', '#3357FF', '#F3FF33', '#FF33F3', '#33FFF0', '#FF8C00', '#9932CC'],
      minR: 16,
      maxR: 32,
      view: { centerX: 0, centerY: 0, scale: 1 }
    },
    {
      id: "mercury",
      nameKey: "bouncing_ball_preset_mercury",
      gravityY: 0.378, // 3.7 m/s²
      gravityX: 0,
      restitution: 0.8,
      friction: 0.004,
      hasCeiling: false,
      palette: ['#8C8C8C', '#A9A9A9', '#6E6E6E', '#B5A79A', '#7A6F66', '#C4B5A5'],
      minR: 18,
      maxR: 34,
      view: { centerX: 0, centerY: 0, scale: 1 }
    },
    {
      id: "venus",
      nameKey: "bouncing_ball_preset_venus",
      gravityY: 0.907, // 8.9 m/s²
      gravityX: 0,
      restitution: 0.68,
      friction: 0.012,
      hasCeiling: false,
      palette: ['#E8C36A', '#D9A441', '#F0D58C', '#C98B2B', '#E6B85C', '#B9741E'],
      minR: 18,
      maxR: 36,
      view: { centerX: 0, centerY: 0, scale: 1 }
    },
    {
      id: "jupiter",
      nameKey: "bouncing_ball_preset_jupiter",
      gravityY: 2.36, // 23.1 m/s²（1 巴处）
      gravityX: 0,
      restitution: 0.38,
      friction: 0.035,
      hasCeiling: false,
      palette: ['#C99B6D', '#E3C9A2', '#A66B4B', '#F2E2C4', '#8C5A3C', '#D8B48A'],
      minR: 24,
      maxR: 46,
      view: { centerX: 0, centerY: 0, scale: 1 }
    },
    {
      id: "saturn",
      nameKey: "bouncing_ball_preset_saturn",
      gravityY: 0.916, // 9.0 m/s²（1 巴处）
      gravityX: 0,
      restitution: 0.66,
      friction: 0.008,
      hasCeiling: false,
      palette: ['#E9D8A6', '#D4B96A', '#C2A25A', '#F5E6B8', '#B8945A', '#A98B4E'],
      minR: 22,
      maxR: 42,
      view: { centerX: 0, centerY: 0, scale: 1 }
    },
    {
      id: "uranus",
      nameKey: "bouncing_ball_preset_uranus",
      gravityY: 0.889, // 8.7 m/s²（1 巴处）
      gravityX: 0,
      restitution: 0.74,
      friction: 0.005,
      hasCeiling: false,
      palette: ['#AFEEEE', '#7FDBDA', '#5FC9CC', '#B8F2F0', '#4AB3B8', '#9BE3E1'],
      minR: 18,
      maxR: 34,
      view: { centerX: 0, centerY: 0, scale: 1 }
    },
    {
      id: "neptune",
      nameKey: "bouncing_ball_preset_neptune",
      gravityY: 1.12, // 11.0 m/s²（1 巴处）
      gravityX: 0,
      restitution: 0.72,
      friction: 0.006,
      hasCeiling: false,
      palette: ['#4169E1', '#3157C8', '#5B8DEF', '#1F3FA8', '#6FA8FF', '#274690'],
      minR: 18,
      maxR: 34,
      view: { centerX: 0, centerY: 0, scale: 1 }
    },
    {
      id: "pluto",
      nameKey: "bouncing_ball_preset_pluto",
      gravityY: 0.063, // 0.62 m/s²（NASA 现行数据表；旧版为 0.7）
      gravityX: 0,
      restitution: 0.9,
      friction: 0.002,
      hasCeiling: false,
      palette: ['#D8C3A5', '#C8AD8E', '#EAD9C0', '#A68A6D', '#BFA88F', '#F1E4D0'],
      minR: 20,
      maxR: 38,
      view: { centerX: 0, centerY: 0, scale: 1 }
    },
    // ---- 卫星 / 矮行星：重力数值是凭记忆填写的（未逐一核对），请自行核对后再使用 ----
    // gravityY = 表面重力加速度 / 9.80665 m/s²；其余字段同样只是视觉设定。
    {
      id: "io", // 木卫一 Io
      nameKey: "bouncing_ball_preset_io",
      gravityY: 0.1831, // 1.796 m/s²
      gravityX: 0,
      restitution: 0.85,
      friction: 0.003,
      hasCeiling: false,
      palette: ['#F2D13B', '#E8A317', '#C9791E', '#F5E79E', '#B5651D', '#E9C46A'],
      minR: 16,
      maxR: 32,
      view: { centerX: 0, centerY: 0, scale: 1 }
    },
    {
      id: "europa", // 木卫二 Europa
      nameKey: "bouncing_ball_preset_europa",
      gravityY: 0.134, // 1.314 m/s²
      gravityX: 0,
      restitution: 0.9,
      friction: 0.001,
      hasCeiling: false,
      palette: ['#F1EBDD', '#D9CBB0', '#B58B6F', '#E8DCC6', '#A0694B', '#FAF5EA'],
      minR: 18,
      maxR: 34,
      view: { centerX: 0, centerY: 0, scale: 1 }
    },
    {
      id: "ganymede", // 木卫三 Ganymede
      nameKey: "bouncing_ball_preset_ganymede",
      gravityY: 0.1456, // 1.428 m/s²
      gravityX: 0,
      restitution: 0.85,
      friction: 0.004,
      hasCeiling: false,
      palette: ['#8E8479', '#A69B8D', '#6F675E', '#B8AD9E', '#5E564E', '#9C9082'],
      minR: 20,
      maxR: 36,
      view: { centerX: 0, centerY: 0, scale: 1 }
    },
    {
      id: "callisto", // 木卫四 Callisto
      nameKey: "bouncing_ball_preset_callisto",
      gravityY: 0.1259, // 1.235 m/s²
      gravityX: 0,
      restitution: 0.8,
      friction: 0.005,
      hasCeiling: false,
      palette: ['#5C5248', '#7A6E62', '#463E36', '#8C8073', '#3B342D', '#6B5F53'],
      minR: 20,
      maxR: 36,
      view: { centerX: 0, centerY: 0, scale: 1 }
    },
    {
      id: "titan", // 土卫六 Titan
      nameKey: "bouncing_ball_preset_titan",
      gravityY: 0.1379, // 1.352 m/s²
      gravityX: 0,
      restitution: 0.72,
      friction: 0.008,
      hasCeiling: false,
      palette: ['#D9902F', '#E3A857', '#C27C22', '#F0C27A', '#A8651A', '#E8B06A'],
      minR: 18,
      maxR: 34,
      view: { centerX: 0, centerY: 0, scale: 1 }
    },
    {
      id: "triton", // 海卫一 Triton
      nameKey: "bouncing_ball_preset_triton",
      gravityY: 0.0794, // 0.779 m/s²
      gravityX: 0,
      restitution: 0.88,
      friction: 0.001,
      hasCeiling: false,
      palette: ['#F4DDE0', '#E8C4CB', '#D9A7B4', '#F8EDEF', '#C98FA0', '#EBD3D8'],
      minR: 16,
      maxR: 30,
      view: { centerX: 0, centerY: 0, scale: 1 }
    },
    {
      id: "ceres", // 谷神星 Ceres
      nameKey: "bouncing_ball_preset_ceres",
      gravityY: 0.0275, // 0.27 m/s²
      gravityX: 0,
      restitution: 0.85,
      friction: 0.003,
      hasCeiling: false,
      palette: ['#7D7A78', '#9C9995', '#5F5C5A', '#B8B4AE', '#4A4745', '#D8D5D0'],
      minR: 14,
      maxR: 28,
      view: { centerX: 0, centerY: 0, scale: 1 }
    },
    {
      id: "enceladus", // 土卫二 Enceladus
      nameKey: "bouncing_ball_preset_enceladus",
      gravityY: 0.0115, // 0.113 m/s²
      gravityX: 0,
      restitution: 0.92,
      friction: 0.0005,
      hasCeiling: false,
      palette: ['#DDEFFA', '#C3E3F6', '#A9D8EE', '#EAF6FF', '#8FCBE8', '#F4FBFF'],
      minR: 14,
      maxR: 28,
      view: { centerX: 0, centerY: 0, scale: 1 }
    }
  ];

  const presetRandomizer = new TaboowRandomizer(PRESETS.length, 2);
  let currentPresetIndex = presetRandomizer.next();
  let activePreset = PRESETS[currentPresetIndex];

  let engine = null;
  let ground = null;
  let leftWall = null;
  let rightWall = null;
  let ceiling = null;
  let mouseConstraint = null;

  let activeCanvas = null;
  let animationId = null;
  let spawnTimer = null;
  let visibilityListenerBound = false;
  let mouseListenersBound = false;

  // --- 自定义参数 ---
  // 取值范围仅用于让输入保持在物理上合理、动画不会失控的区间。
  const MIN_GRAVITY_Y = 0;   // 不允许负的竖直重力：没有天花板时球会飞出画面再也回不来
  const MAX_GRAVITY_Y = 3;
  const MAX_GRAVITY_X = 1;
  const MAX_FRICTION = 0.2;
  const MIN_RADIUS = 5;
  const MAX_RADIUS = 80;     // 场上最多 100 个球，半径再大会严重堆叠、拖慢物理计算

  function getCurrentParams() {
    return {
      gravityY: activePreset.gravityY,
      gravityX: activePreset.gravityX,
      restitution: activePreset.restitution,
      friction: activePreset.friction,
      hasCeiling: !!activePreset.hasCeiling,
      minR: activePreset.minR,
      maxR: activePreset.maxR,
      // 配色沿用某个内置预设的调色板；内置预设自身的配色就是它自己的 id
      palette: activePreset.paletteId ?? activePreset.id
    };
  }

  // opts: { gravityY, gravityX, restitution, friction, hasCeiling, minR, maxR, palette }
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

    const gravityY = num(o.gravityY, base.gravityY, MIN_GRAVITY_Y, MAX_GRAVITY_Y, 3);
    const gravityX = num(o.gravityX, base.gravityX, -MAX_GRAVITY_X, MAX_GRAVITY_X, 3);
    const restitution = num(o.restitution, base.restitution, 0, 1, 2);
    const friction = num(o.friction, base.friction, 0, MAX_FRICTION, 3);

    let minR = num(o.minR, base.minR, MIN_RADIUS, MAX_RADIUS, 0);
    let maxR = num(o.maxR, base.maxR, MIN_RADIUS, MAX_RADIUS, 0);
    if (minR > maxR) [minR, maxR] = [maxR, minR];

    let hasCeiling = o.hasCeiling === undefined ? !!base.hasCeiling : !!o.hasCeiling;
    // 竖直重力为 0 时球一旦向上弹起就再也不会落回，没有天花板的话会全部飘出画面，
    // 所以此时强制开启天花板（内置的“零重力”预设也是这样设计的）。
    if (gravityY === 0) hasCeiling = true;

    const paletteSource =
      PRESETS.find(p => p.id === o.palette) ||
      PRESETS.find(p => p.id === (base.paletteId ?? base.id)) ||
      PRESETS[0];

    activePreset = {
      ...base,
      gravityY, gravityX, restitution, friction, hasCeiling, minR, maxR,
      palette: paletteSource.palette,
      paletteId: paletteSource.id
    };

    if (engine) {
      engine.gravity.y = activePreset.gravityY;
      engine.gravity.x = activePreset.gravityX;
    }

    // 摩擦、弹性、半径、配色都是在球生成时确定的，已有的球不会改变，
    // 所以直接重置场景（清空球、按新参数重建围墙、重新投球），让新参数立即整体生效。
    reset();
    return { ...activePreset.view };
  }

  const WALL_THICKNESS = 100;
  const MAX_BALLS = 100;

  function hexToRgba(hex, alpha) {
    hex = hex.replace('#', '');
    if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
    const num = parseInt(hex, 16);
    return `rgba(${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}, ${alpha})`;
  }

  function adjustBrightness(hex, percent) {
    hex = hex.replace('#', '');
    if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
    let num = parseInt(hex, 16);
    let r = Math.min(255, Math.max(0, ((num >> 16) & 255) + percent));
    let g = Math.min(255, Math.max(0, ((num >> 8) & 255) + percent));
    let b = Math.min(255, Math.max(0, (num & 255) + percent));
    return `rgb(${r}, ${g}, ${b})`;
  }

  function initEngine(canvas) {
    if (typeof Matter === "undefined") return;

    if (!engine) {
      engine = Matter.Engine.create();
    }

    engine.gravity.y = activePreset.gravityY;
    engine.gravity.x = activePreset.gravityX;

    updateWalls(canvas);
    initMouse(canvas);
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

  function updateWalls(canvas) {
    if (!engine || typeof Matter === "undefined") return;

    const width = canvas.width;
    const height = canvas.height;
    const groundY = getGroundY(canvas);
    const { Bodies, Composite } = Matter;

    const existingWalls = [ground, leftWall, rightWall, ceiling].filter(Boolean);
    if (existingWalls.length > 0) {
      Composite.remove(engine.world, existingWalls);
    }

    ground = Bodies.rectangle(width / 2, groundY + WALL_THICKNESS / 2, width * 2, WALL_THICKNESS, {
      isStatic: true,
      restitution: activePreset.restitution
    });

    leftWall = Bodies.rectangle(-WALL_THICKNESS / 2, height / 2, WALL_THICKNESS, height * 2, {
      isStatic: true,
      restitution: activePreset.restitution
    });

    rightWall = Bodies.rectangle(width + WALL_THICKNESS / 2, height / 2, WALL_THICKNESS, height * 2, {
      isStatic: true,
      restitution: activePreset.restitution
    });

    const wallsToAdd = [ground, leftWall, rightWall];

    if (activePreset.hasCeiling) {
      ceiling = Bodies.rectangle(width / 2, -WALL_THICKNESS / 2, width * 2, WALL_THICKNESS, {
        isStatic: true,
        restitution: activePreset.restitution
      });
      wallsToAdd.push(ceiling);
    } else {
      ceiling = null;
    }

    Composite.add(engine.world, wallsToAdd);

    // If any existing balls are trapped below the new ground line, smoothly reposition them above
    const balls = engine.world.bodies.filter(body => !body.isStatic);
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i];
      const r = b.render?.radius || 20;
      if (b.position.y > groundY - r) {
        Matter.Body.setPosition(b, { x: b.position.x, y: groundY - r });
        if (b.velocity.y > 0) {
          Matter.Body.setVelocity(b, { x: b.velocity.x, y: -Math.abs(b.velocity.y) * 0.4 });
        }
      }
    }
  }

  function cleanupMouse() {
    if (mouseConstraint) {
      if (mouseConstraint.mouse?.element) {
        const el = mouseConstraint.mouse.element;
        const m = mouseConstraint.mouse;
        el.removeEventListener("mousemove", m.mousemove);
        el.removeEventListener("mousedown", m.mousedown);
        el.removeEventListener("mouseup", m.mouseup);
        el.removeEventListener("mousewheel", m.mousewheel);
        el.removeEventListener("DOMMouseScroll", m.mousewheel);
        el.removeEventListener("touchmove", m.mousemove);
        el.removeEventListener("touchstart", m.mousedown);
        el.removeEventListener("touchend", m.mouseup);
      }
      if (engine) {
        Matter.Composite.remove(engine.world, mouseConstraint);
      }
      mouseConstraint = null;
    }
  }

  function initMouse(canvas) {
    if (!engine || typeof Matter === "undefined") return;

    cleanupMouse();

    const mouse = Matter.Mouse.create(canvas);
    mouseConstraint = Matter.MouseConstraint.create(engine, {
      mouse: mouse,
      constraint: {
        stiffness: 0.25,
        render: { visible: false }
      }
    });

    syncMouseScale(canvas);
    Matter.Composite.add(engine.world, mouseConstraint);
  }

  function syncMouseScale(canvas) {
    if (!mouseConstraint?.mouse || !canvas) return;
    // Matter.Mouse automatically scales coordinates using element.clientWidth / canvas.width,
    // which accurately maps CSS pixels to canvas backing pixels.
    // Keeping scale at {1, 1} ensures accurate positioning on high-DPI (Retina) displays.
    Matter.Mouse.setScale(mouseConstraint.mouse, { x: 1, y: 1 });
  }

  function spawnBall(x, y, initialVx = 0, initialVy = 0) {
    if (!engine || typeof Matter === "undefined" || !activeCanvas) return;

    const { Bodies, Composite } = Matter;
    const allBalls = engine.world.bodies.filter(body => !body.isStatic);

    // Keep max balls capped to 100 as in test.html
    if (allBalls.length >= MAX_BALLS) {
      Composite.remove(engine.world, allBalls[0]);
    }

    const radius = Math.random() * (activePreset.maxR - activePreset.minR) + activePreset.minR;
    const color = activePreset.palette[Math.floor(Math.random() * activePreset.palette.length)];
    const lightColor = adjustBrightness(color, 65);
    const darkColor = adjustBrightness(color, -60);

    const ball = Bodies.circle(x, y, radius, {
      restitution: activePreset.restitution,
      friction: activePreset.friction,
      render: {
        fillStyle: color,
        lightColor: lightColor,
        darkColor: darkColor,
        radius: radius
      }
    });

    if (initialVx !== 0 || initialVy !== 0) {
      Matter.Body.setVelocity(ball, { x: initialVx, y: initialVy });
    }

    Composite.add(engine.world, ball);
  }

  function autoSpawnLoop() {
    if (document.hidden) return;
    if (!activeCanvas || !engine) return;

    const randomX = Math.random() * (activeCanvas.width - 160) + 80;
    const startY = -activePreset.maxR;

    let initVx = 0;
    let initVy = 0;
    if (activePreset.gravityY === 0) {
      initVx = (Math.random() - 0.5) * 6;
      initVy = Math.random() * 4 + 2;
    }

    spawnBall(randomX, startY, initVx, initVy);

    const nextDelay = Math.random() * 1800 + 600;
    spawnTimer = setTimeout(autoSpawnLoop, nextDelay);
  }

  function handleVisibilityChange() {
    if (document.hidden) {
      if (spawnTimer) {
        clearTimeout(spawnTimer);
        spawnTimer = null;
      }
      if (animationId) {
        cancelAnimationFrame(animationId);
        animationId = null;
      }
    } else {
      if (!spawnTimer) {
        autoSpawnLoop();
      }
      if (!animationId && activeCanvas) {
        animationId = requestAnimationFrame(renderLoop);
      }
    }
  }

  function handleCanvasClick(event) {
    if (!activeCanvas || !mouseConstraint) return;

    const rect = activeCanvas.getBoundingClientRect();
    const scaleX = activeCanvas.width / (rect.width || 1);
    const scaleY = activeCanvas.height / (rect.height || 1);
    const clickX = (event.clientX - rect.left) * scaleX;
    const clickY = (event.clientY - rect.top) * scaleY;
    const topZoneBoundary = activeCanvas.height / 5;

    // Click top 1/5 zone to drop a ball
    if (clickY < topZoneBoundary && !mouseConstraint.body) {
      spawnBall(clickX, clickY);
    }
  }

  function handleMouseDownCapture(event) {
    if (event.button === 0) {
      syncMouseScale(activeCanvas);
    }
  }

  function bindEvents(canvas) {
    if (!visibilityListenerBound) {
      document.addEventListener("visibilitychange", handleVisibilityChange);
      visibilityListenerBound = true;
    }

    if (!mouseListenersBound && canvas) {
      canvas.addEventListener("click", handleCanvasClick);
      canvas.addEventListener("mousedown", handleMouseDownCapture, true);
      mouseListenersBound = true;
    }
  }

  function unbindEvents() {
    if (visibilityListenerBound) {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      visibilityListenerBound = false;
    }

    if (mouseListenersBound && activeCanvas) {
      activeCanvas.removeEventListener("click", handleCanvasClick);
      activeCanvas.removeEventListener("mousedown", handleMouseDownCapture, true);
      mouseListenersBound = false;
    }
  }

  function renderLoop() {
    if (!activeCanvas || !engine) return;

    Matter.Engine.update(engine, 1000 / 60);

    const ctx = activeCanvas.getContext("2d");
    if (ctx) {
      drawScene(ctx, activeCanvas);
    }

    animationId = requestAnimationFrame(renderLoop);
  }

  function drawScene(ctx, canvas) {
    const isDark = document.documentElement.classList.contains("theme-dark");
    const bgColor = isDark ? "#050607" : "#f8fafc";
    const topZoneH = canvas.height / 5;

    // Clear background
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Top drop zone guide line and subtle indicator
    ctx.save();
    ctx.strokeStyle = isDark ? "rgba(255, 255, 255, 0.08)" : "rgba(0, 0, 0, 0.06)";
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.moveTo(0, topZoneH);
    ctx.lineTo(canvas.width, topZoneH);
    ctx.stroke();
    ctx.setLineDash([]);

    // Subtle drop hint text in top zone
    const dropHint = (typeof chrome !== "undefined" && chrome.i18n?.getMessage("bouncing_ball_drop")) || "✦ 点击上方投球 · 拖拽甩动 ✦";
    ctx.fillStyle = isDark ? "rgba(255, 255, 255, 0.22)" : "rgba(0, 0, 0, 0.2)";
    ctx.font = `600 ${Math.max(12, Math.round(canvas.width * 0.016))}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(dropHint, canvas.width / 2, topZoneH / 2);
    ctx.restore();

    // Render balls
    const bodies = engine.world.bodies.filter(body => !body.isStatic);
    for (let i = 0; i < bodies.length; i++) {
      const body = bodies[i];
      const r = body.render?.radius || 20;
      const x = body.position.x;
      const y = body.position.y;
      const angle = body.angle;

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);

      // Soft shadow
      ctx.shadowColor = isDark ? "rgba(0,0,0,0.6)" : "rgba(0,0,0,0.18)";
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 4;

      // 3D Spherical Radial Gradient
      const grad = ctx.createRadialGradient(-r * 0.35, -r * 0.35, r * 0.05, 0, 0, r);
      grad.addColorStop(0, "#ffffff");
      grad.addColorStop(0.2, body.render.lightColor || "#fff");
      grad.addColorStop(0.85, body.render.fillStyle || "#FF5733");
      grad.addColorStop(1, body.render.darkColor || "#990000");

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();

      // Clear shadow for surface details
      ctx.shadowColor = "transparent";

      // Subtle rotation indicator dot/cross
      ctx.fillStyle = "rgba(255, 255, 255, 0.4)";
      ctx.beginPath();
      ctx.arc(r * 0.45, 0, Math.max(2, r * 0.12), 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }

    // Render mouse drag tether constraint line
    if (mouseConstraint?.body) {
      const mPos = mouseConstraint.mouse.position;
      const bPos = mouseConstraint.body.position;

      ctx.save();
      ctx.strokeStyle = isDark ? "rgba(53, 198, 164, 0.85)" : "rgba(5, 150, 105, 0.85)";
      ctx.lineWidth = 3;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(bPos.x, bPos.y);
      ctx.lineTo(mPos.x, mPos.y);
      ctx.stroke();

      // Small cursor handle dot
      ctx.fillStyle = isDark ? "#35c6a4" : "#059669";
      ctx.beginPath();
      ctx.arc(mPos.x, mPos.y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function draw(canvas, view, subsampling = 1) {
    activeCanvas = canvas;

    if (typeof Matter === "undefined") {
      return;
    }

    initEngine(canvas);
    bindEvents(canvas);

    // Initial drop of a few balls if world is empty
    const existingBalls = engine.world.bodies.filter(b => !b.isStatic);
    if (existingBalls.length === 0) {
      for (let i = 0; i < 5; i++) {
        const rx = (canvas.width / 6) * (i + 1);
        const ry = (canvas.height / 8) * (i % 3 + 1);
        spawnBall(rx, ry);
      }
    }

    if (!spawnTimer && !document.hidden) {
      autoSpawnLoop();
    }

    if (!animationId && !document.hidden) {
      animationId = requestAnimationFrame(renderLoop);
    }
  }

  function reset() {
    if (engine && typeof Matter !== "undefined") {
      const allBalls = engine.world.bodies.filter(b => !b.isStatic);
      Matter.Composite.remove(engine.world, allBalls);
      if (activeCanvas) {
        updateWalls(activeCanvas);
      }
    }

    if (spawnTimer) {
      clearTimeout(spawnTimer);
      spawnTimer = null;
    }

    if (activeCanvas && !document.hidden) {
      for (let i = 0; i < 5; i++) {
        const rx = (activeCanvas.width / 6) * (i + 1);
        const ry = (activeCanvas.height / 8) * (i % 3 + 1);
        spawnBall(rx, ry);
      }
      autoSpawnLoop();
    }
  }

  function randomize(canvas) {
    currentPresetIndex = presetRandomizer.next();
    activePreset = PRESETS[currentPresetIndex];

    if (engine) {
      engine.gravity.y = activePreset.gravityY;
      engine.gravity.x = activePreset.gravityX;
    }

    reset();
    return { ...activePreset.view };
  }

  function cleanup() {
    if (animationId) {
      cancelAnimationFrame(animationId);
      animationId = null;
    }

    if (spawnTimer) {
      clearTimeout(spawnTimer);
      spawnTimer = null;
    }

    unbindEvents();
    cleanupMouse();

    if (engine && typeof Matter !== "undefined") {
      Matter.Composite.clear(engine.world, false);
      Matter.Engine.clear(engine);
      engine = null;
      ground = null;
      leftWall = null;
      rightWall = null;
      ceiling = null;
    }

    activeCanvas = null;
  }

  global.MathWonderSets = {
    ...(global.MathWonderSets || {}),
    BouncingBall: {
      id: "BouncingBall",
      get defaultView() { return { ...activePreset.view }; },
      draw,
      cleanup,
      randomize,
      reset,
      getCurrentParams,
      setCustomParams,
      get currentNameKey() { return activePreset.nameKey; },
      formula: "F = m · g,  e = v' / v",
      explanationUrl: "/tools/physics-wonder-box/bouncing-ball.html",
    },
  };
})(window);

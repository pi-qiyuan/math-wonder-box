(function registerMandelbrotSet(global) {
  // ── 常量 ─────────────────────────────────────────────────────────
  const BASE_SCALE = 3.05;          // 迭代次数随缩放增长的参考 scale
  const ITER_PER_ZOOM_LEVEL = 180;  // 每放大 10 倍增加的迭代次数
  const LUT_N = 1024;               // 调色板查找表分辨率
  const STRIP_ROWS = 16;            // CPU 渲染时每个任务的行数（越小取消越快、越大消息越少）
  const GL_MAX_ITER = 2048;         // 着色器循环上限（GLSL ES 1.0 要求常量上界）
  // float32 的相对精度约 1.2e-7。当"一个像素对应的复平面距离"小于
  // 约 8 个 ulp 时，GPU 版会出现色块，此时自动切换到 double 精度的 CPU 版。
  const GL_MIN_PIXEL_STEP = 1e-6;
  // double 精度的极限：再放大只会得到色块，所以限制最小 scale（newtab.js 会读取）
  const MIN_SCALE = 2e-12;
  const INSIDE_RGB = [2, 3, 5];

  // ── 可调参数 ─────────────────────────────────────────────────────
  const DEFAULT_PARAMS = { power: 2, iterBase: 150, colorSpeed: 0.06, colorOffset: 0 };
  const PARAM_LIMITS = {
    power:       [2, 8],
    iterBase:    [50, 1000],
    colorSpeed:  [0.01, 0.3],
    colorOffset: [0, 1]
  };
  let currentParams = { ...DEFAULT_PARAMS };

  // ── 调色板（首尾相同，保证循环无缝）────────────────────────────────
  const PALETTES = [
    { id: "classic", stops: [[0, 7, 100], [32, 107, 203], [237, 255, 255], [255, 170, 0], [0, 2, 0], [0, 7, 100]] },
    { id: "fire",    stops: [[10, 0, 0], [128, 17, 0], [255, 69, 0], [255, 200, 0], [255, 255, 224], [10, 0, 0]] },
    { id: "ocean",   stops: [[0, 20, 40], [0, 90, 120], [0, 180, 170], [200, 255, 230], [0, 90, 120], [0, 20, 40]] },
    { id: "violet",  stops: [[20, 0, 40], [90, 30, 140], [220, 90, 160], [255, 200, 120], [90, 30, 140], [20, 0, 40]] },
    { id: "mono",    stops: [[0, 0, 0], [255, 255, 255], [0, 0, 0]] }
  ];
  const paletteRandomizer = new TaboowRandomizer(PALETTES.length, 2);
  let paletteIndex = 0;

  // 每个调色板预先展开成 LUT_N+1 项的 RGB 表（最后一项等于第一项）。
  // CPU 与 GPU 共用这一张表，所以两种渲染方式的颜色完全一致。
  const lutCache = [];
  function getLut(index) {
    if (lutCache[index]) return lutCache[index];
    const stops = PALETTES[index].stops;
    const segs = stops.length - 1;
    const lut = new Uint8ClampedArray((LUT_N + 1) * 3);
    for (let i = 0; i <= LUT_N; i++) {
      const p = (i / LUT_N) * segs;
      const s = Math.min(Math.floor(p), segs - 1);
      const f = p - s;
      for (let ch = 0; ch < 3; ch++) {
        lut[i * 3 + ch] = stops[s][ch] + (stops[s + 1][ch] - stops[s][ch]) * f;
      }
    }
    lutCache[index] = lut;
    return lut;
  }

  // ── 视图 ─────────────────────────────────────────────────────────
  // d=2 沿用经典构图；d>=3 时集合关于原点对称，半径约为 2^(1/(d-1))。
  function defaultViewFor(power) {
    if (power === 2) return { centerX: -0.62, centerY: 0, scale: BASE_SCALE };
    return { centerX: 0, centerY: 0, scale: 2.16 * Math.pow(2, 1 / (power - 1)) };
  }
  let lastView = null;

  // ── 渲染参数 ─────────────────────────────────────────────────────
  // 逃逸半径取大一些，平滑着色才准确；但 d 越大 |z|^d 越容易溢出 float32，
  // 所以按 d 缩小半径，保证 bail^d 始终约为 1e12 以内。
  function bailoutFor(power) {
    return Math.max(8, Math.min(256, Math.pow(1e12, 1 / power)));
  }

  function renderParams(view) {
    const p = currentParams;
    const zoomLevel = Math.max(1, -Math.log10(view.scale / BASE_SCALE));
    const bail = bailoutFor(p.power);
    return {
      maxIterations: Math.floor(p.iterBase + zoomLevel * ITER_PER_ZOOM_LEVEL),
      power: p.power,
      bail2: bail * bail,
      logPower: Math.log(p.power),
      colorSpeed: p.colorSpeed,
      colorOffset: p.colorOffset
    };
  }

  function fitCanvasToDisplay(canvas) {
    const rect = canvas.getBoundingClientRect();
    const ratio = global.devicePixelRatio || 1;
    const width = Math.max(320, Math.floor(rect.width * ratio));
    const height = Math.max(320, Math.floor(rect.height * ratio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
  }

  // ══════════════════════════════════════════════════════════════════
  //  CPU 渲染（double 精度，常驻 Worker 池，按行带分块、边算边显示）
  // ══════════════════════════════════════════════════════════════════

  // 这个函数会被 toString() 后放进 Worker，所以必须完全自包含。
  function workerMain() {
    self.onmessage = function (e) {
      const {
        jobId, startY, endY, width, height, aspect, view,
        maxIterations, power, bail2, logPower, lut, colorSpeed, colorOffset
      } = e.data;

      const lutN = lut.length / 3 - 1;
      const scaleX = view.scale * aspect;
      const scaleY = view.scale;
      const rows = endY - startY;
      const buf = new Uint8ClampedArray(rows * width * 4);

      for (let y = startY; y < endY; y++) {
        const cY = view.centerY + (y / height - 0.5) * scaleY;
        for (let x = 0; x < width; x++) {
          const cX = view.centerX + (x / width - 0.5) * scaleX;

          let zX = 0, zY = 0, iter = 0, r2 = 0, escaped = false;

          // d=2 时先排除主心形线和周期 2 球，这两块占默认视图的大部分面积
          let skip = false;
          if (power === 2) {
            const xq = cX - 0.25;
            const q = xq * xq + cY * cY;
            if (q * (q + xq) < 0.25 * cY * cY) skip = true;
            const xp = cX + 1;
            if (xp * xp + cY * cY < 0.0625) skip = true;
          }

          if (!skip) {
            while (iter < maxIterations) {
              let nX, nY;
              if (power === 2) {
                nX = zX * zX - zY * zY + cX;
                nY = 2 * zX * zY + cY;
              } else {
                let wX = zX, wY = zY;
                for (let j = 1; j < power; j++) {
                  const t = wX * zX - wY * zY;
                  wY = wX * zY + wY * zX;
                  wX = t;
                }
                nX = wX + cX;
                nY = wY + cY;
              }
              zX = nX; zY = nY;
              iter++;
              r2 = zX * zX + zY * zY;
              if (r2 > bail2) { escaped = true; break; }
            }
          }

          let red, green, blue;
          if (!escaped) {
            red = 2; green = 3; blue = 5;
          } else {
            let sm = iter + 1 - Math.log(0.5 * Math.log(r2)) / logPower;
            if (sm < 0) sm = 0;
            let t = sm * colorSpeed + colorOffset;
            t -= Math.floor(t);
            const f = t * lutN;
            const i0 = Math.min(f | 0, lutN - 1);
            const fr = f - i0;
            const a = i0 * 3, b = a + 3;
            red   = lut[a]     + (lut[b]     - lut[a])     * fr;
            green = lut[a + 1] + (lut[b + 1] - lut[a + 1]) * fr;
            blue  = lut[a + 2] + (lut[b + 2] - lut[a + 2]) * fr;
          }

          const o = ((y - startY) * width + x) * 4;
          buf[o] = red; buf[o + 1] = green; buf[o + 2] = blue; buf[o + 3] = 255;
        }
      }

      self.postMessage({ jobId, startY, endY, buf }, [buf.buffer]);
    };
  }

  let pool = [];            // [{ worker, busy }]
  let workerUrl = null;
  let queue = [];           // 待处理的行带 [{ startY, endY }]
  let currentJob = null;
  let jobCounter = 0;
  let previewCanvas = null; // 低分辨率预览用的缓冲画布

  function ensurePool() {
    if (pool.length) return;
    const blob = new Blob(["(" + workerMain.toString() + ")()"], { type: "application/javascript" });
    workerUrl = URL.createObjectURL(blob);
    // 留一个核心给界面线程
    const count = Math.max(1, Math.min((navigator.hardwareConcurrency || 4) - 1, 16));
    for (let i = 0; i < count; i++) {
      const slot = { worker: new Worker(workerUrl), busy: false };
      slot.worker.onmessage = (e) => onWorkerResult(slot, e.data);
      slot.worker.onerror = (err) => {
        console.error("Mandelbrot worker error:", err.message || err);
        slot.busy = false;
        pump();
      };
      pool.push(slot);
    }
  }

  function pump() {
    if (!currentJob) return;
    for (const slot of pool) {
      if (slot.busy) continue;
      const task = queue.shift();
      if (!task) break;
      slot.busy = true;
      slot.worker.postMessage({
        ...currentJob.common,
        jobId: currentJob.id,
        startY: task.startY,
        endY: task.endY
      });
    }
  }

  function onWorkerResult(slot, msg) {
    slot.busy = false;
    const job = currentJob;
    // 旧任务（已被新的 draw 取代）的结果直接丢弃
    if (job && msg.jobId === job.id) paintStrip(job, msg);
    pump();
  }

  function paintStrip(job, msg) {
    const rows = msg.endY - msg.startY;
    const image = new ImageData(msg.buf, job.lowW, rows);
    if (job.step === 1) {
      job.ctx.putImageData(image, 0, msg.startY);
      return;
    }
    // 低分辨率预览：先写入缓冲画布，再放大绘制到主画布
    job.bufCtx.putImageData(image, 0, msg.startY);
    job.ctx.imageSmoothingEnabled = false;
    job.ctx.drawImage(
      job.bufCanvas, 0, msg.startY, job.lowW, rows,
      0, msg.startY * job.step, job.lowW * job.step, rows * job.step
    );
    job.ctx.imageSmoothingEnabled = true;
  }

  function cancelCpuJob() {
    queue = [];
    currentJob = null;
  }

  function renderCPU(ctx, canvas, view, step, rp) {
    ensurePool();
    const width = canvas.width, height = canvas.height;
    const lowW = Math.ceil(width / step);
    const lowH = Math.ceil(height / step);

    const job = {
      id: ++jobCounter, ctx, step, lowW, lowH,
      common: {
        width: lowW, height: lowH, aspect: width / height, view,
        maxIterations: rp.maxIterations, power: rp.power, bail2: rp.bail2,
        logPower: rp.logPower, lut: getLut(paletteIndex),
        colorSpeed: rp.colorSpeed, colorOffset: rp.colorOffset
      }
    };

    if (step > 1) {
      if (!previewCanvas) previewCanvas = document.createElement("canvas");
      previewCanvas.width = lowW;
      previewCanvas.height = lowH;
      job.bufCanvas = previewCanvas;
      job.bufCtx = previewCanvas.getContext("2d");
    }

    queue = [];
    for (let y = 0; y < lowH; y += STRIP_ROWS) {
      queue.push({ startY: y, endY: Math.min(y + STRIP_ROWS, lowH) });
    }
    currentJob = job;
    pump();
  }

  // ══════════════════════════════════════════════════════════════════
  //  GPU 渲染（float32 精度，用离屏 WebGL 画布渲染后拷贝到可见的 2D 画布）
  //  这样可见画布始终是 2D，截图、清屏、两种渲染方式之间切换都不用换 canvas。
  // ══════════════════════════════════════════════════════════════════

  const VERT_SRC = `
    attribute vec2 a_pos;
    varying vec2 v_uv;
    void main() {
      v_uv = a_pos * 0.5 + 0.5;
      gl_Position = vec4(a_pos, 0.0, 1.0);
    }
  `;

  // 迭代、平滑着色、心形线排除与 workerMain 保持一一对应。
  // y 方向与 CPU 版一致：画面顶部对应较小的虚部。
  const FRAG_SRC = `
    precision highp float;

    uniform vec2  u_center;
    uniform float u_scale;
    uniform float u_aspect;
    uniform int   u_maxIter;
    uniform int   u_power;
    uniform float u_bail2;
    uniform float u_logPower;
    uniform float u_colorSpeed;
    uniform float u_colorOffset;
    uniform float u_lutN;
    uniform sampler2D u_palette;
    varying vec2 v_uv;

    void main() {
      vec2 c = vec2((v_uv.x - 0.5) * u_scale * u_aspect,
                    (0.5 - v_uv.y) * u_scale) + u_center;

      float zx = 0.0, zy = 0.0, r2 = 0.0, iter = 0.0;
      bool escaped = false;
      bool skip = false;

      if (u_power == 2) {
        float xq = c.x - 0.25;
        float q = xq * xq + c.y * c.y;
        if (q * (q + xq) < 0.25 * c.y * c.y) skip = true;
        float xp = c.x + 1.0;
        if (xp * xp + c.y * c.y < 0.0625) skip = true;
      }

      if (!skip) {
        for (int n = 0; n < ${GL_MAX_ITER}; n++) {
          if (n >= u_maxIter) break;
          float nx, ny;
          if (u_power == 2) {
            nx = zx * zx - zy * zy + c.x;
            ny = 2.0 * zx * zy + c.y;
          } else {
            float wx = zx, wy = zy;
            for (int j = 1; j < 8; j++) {
              if (j >= u_power) break;
              float tmp = wx * zx - wy * zy;
              wy = wx * zy + wy * zx;
              wx = tmp;
            }
            nx = wx + c.x;
            ny = wy + c.y;
          }
          zx = nx; zy = ny;
          iter += 1.0;
          r2 = zx * zx + zy * zy;
          if (r2 > u_bail2) { escaped = true; break; }
        }
      }

      if (!escaped) {
        gl_FragColor = vec4(2.0 / 255.0, 3.0 / 255.0, 5.0 / 255.0, 1.0);
        return;
      }

      float sm = max(iter + 1.0 - log(0.5 * log(r2)) / u_logPower, 0.0);
      float t = fract(sm * u_colorSpeed + u_colorOffset);
      // LUT 共 N+1 个纹素，纹素 i 对应 t = i/N
      float u = (t * u_lutN + 0.5) / (u_lutN + 1.0);
      gl_FragColor = vec4(texture2D(u_palette, vec2(u, 0.5)).rgb, 1.0);
    }
  `;

  let G = null;          // { gl, canvas, program, buffer, paletteTex, uloc, paletteIndex }
  let glFailed = false;  // 初始化失败后不再重试，一律走 CPU

  function compileShader(gl, type, src) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error("shader compile failed: " + gl.getShaderInfoLog(shader));
    }
    return shader;
  }

  function initGL() {
    if (G) return true;
    if (glFailed) return false;
    try {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 1;
      const opts = { antialias: false, alpha: false, depth: false, stencil: false, preserveDrawingBuffer: true };
      const gl = canvas.getContext("webgl", opts) || canvas.getContext("experimental-webgl", opts);
      if (!gl) throw new Error("WebGL unavailable");

      // 没有 highp 的设备（部分老手机）精度不够，直接放弃 GPU 路径
      const prec = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
      if (!prec || prec.precision < 23) throw new Error("highp float not supported in fragment shaders");

      const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
      const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
      const program = gl.createProgram();
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        throw new Error("program link failed: " + gl.getProgramInfoLog(program));
      }
      gl.detachShader(program, vs);
      gl.detachShader(program, fs);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      gl.useProgram(program);

      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);
      const aPos = gl.getAttribLocation(program, "a_pos");
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

      const paletteTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, paletteTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

      const uloc = {};
      ["u_center", "u_scale", "u_aspect", "u_maxIter", "u_power", "u_bail2", "u_logPower",
       "u_colorSpeed", "u_colorOffset", "u_lutN", "u_palette"].forEach((name) => {
        uloc[name] = gl.getUniformLocation(program, name);
      });

      // 上下文丢失（显卡驱动重置、标签页被回收等）时丢弃引用，下次 draw 重新初始化
      canvas.addEventListener("webglcontextlost", (event) => {
        event.preventDefault();
        if (G && G.canvas === canvas) G = null;
      });

      G = { gl, canvas, program, buffer, paletteTex, uloc, paletteIndex: -1 };
      return true;
    } catch (err) {
      console.warn("Mandelbrot: GPU 渲染不可用，改用 CPU 渲染：", err.message);
      glFailed = true;
      G = null;
      return false;
    }
  }

  function uploadPalette(index) {
    const { gl, paletteTex } = G;
    const rgb = getLut(index);
    const rgba = new Uint8Array((LUT_N + 1) * 4);
    for (let i = 0; i <= LUT_N; i++) {
      rgba[i * 4]     = rgb[i * 3];
      rgba[i * 4 + 1] = rgb[i * 3 + 1];
      rgba[i * 4 + 2] = rgb[i * 3 + 2];
      rgba[i * 4 + 3] = 255;
    }
    gl.bindTexture(gl.TEXTURE_2D, paletteTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, LUT_N + 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    G.paletteIndex = index;
  }

  function shouldUseGL(view, canvas) {
    // 用满分辨率的像素间距判断，避免拖动预览（降采样）与松手后的完整渲染使用不同引擎而闪烁
    const pixelStep = view.scale / canvas.height;
    const mag = Math.max(1, Math.abs(view.centerX), Math.abs(view.centerY));
    if (pixelStep < GL_MIN_PIXEL_STEP * mag) return false;
    return initGL();
  }

  function renderGL(ctx, canvas, view, step, rp) {
    if (!G) return false;
    const { gl, uloc } = G;
    if (gl.isContextLost()) { G = null; return false; }

    const width = canvas.width, height = canvas.height;
    const w = Math.max(1, Math.ceil(width / step));
    const h = Math.max(1, Math.ceil(height / step));
    if (G.canvas.width !== w || G.canvas.height !== h) {
      G.canvas.width = w;
      G.canvas.height = h;
    }
    gl.viewport(0, 0, w, h);

    if (G.paletteIndex !== paletteIndex) uploadPalette(paletteIndex);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, G.paletteTex);

    gl.uniform2f(uloc.u_center, view.centerX, view.centerY);
    gl.uniform1f(uloc.u_scale, view.scale);
    gl.uniform1f(uloc.u_aspect, width / height);
    gl.uniform1i(uloc.u_maxIter, Math.min(rp.maxIterations, GL_MAX_ITER));
    gl.uniform1i(uloc.u_power, rp.power);
    gl.uniform1f(uloc.u_bail2, rp.bail2);
    gl.uniform1f(uloc.u_logPower, rp.logPower);
    gl.uniform1f(uloc.u_colorSpeed, rp.colorSpeed);
    gl.uniform1f(uloc.u_colorOffset, rp.colorOffset);
    gl.uniform1f(uloc.u_lutN, LUT_N);
    gl.uniform1i(uloc.u_palette, 0);

    gl.drawArrays(gl.TRIANGLES, 0, 6);

    if (step === 1) {
      ctx.drawImage(G.canvas, 0, 0);
    } else {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(G.canvas, 0, 0, w, h, 0, 0, w * step, h * step);
      ctx.imageSmoothingEnabled = true;
    }
    return true;
  }

  function disposeGL() {
    if (!G) return;
    const { gl, program, buffer, paletteTex } = G;
    try {
      gl.deleteProgram(program);
      gl.deleteBuffer(buffer);
      gl.deleteTexture(paletteTex);
    } catch (_) { /* 上下文已失效时忽略 */ }
    G = null;
  }

  // ══════════════════════════════════════════════════════════════════
  //  对外接口
  // ══════════════════════════════════════════════════════════════════

  function draw(canvas, view, subsampling = 1) {
    lastView = { ...view };
    fitCanvasToDisplay(canvas);
    const ctx = canvas.getContext("2d");
    const step = Math.max(1, Math.floor(subsampling) || 1);
    const rp = renderParams(view);

    cancelCpuJob();
    if (shouldUseGL(view, canvas) && renderGL(ctx, canvas, view, step, rp)) return;
    renderCPU(ctx, canvas, view, step, rp);
  }

  function cleanup() {
    cancelCpuJob();
    jobCounter++;
    pool.forEach((slot) => slot.worker.terminate());
    pool = [];
    if (workerUrl) {
      URL.revokeObjectURL(workerUrl);
      workerUrl = null;
    }
    disposeGL();
  }

  function pointToComplex(canvas, view, event) {
    const rect = canvas.getBoundingClientRect();
    const aspect = canvas.width / canvas.height;
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;

    return {
      x: view.centerX + (x - 0.5) * view.scale * aspect,
      y: view.centerY + (y - 0.5) * view.scale,
    };
  }

  function getCurrentParams() {
    return { ...currentParams };
  }

  function clamp(v, [lo, hi]) {
    return Math.min(hi, Math.max(lo, v));
  }

  // 成功时返回应使用的视图；输入不是有效数字时返回 null（什么都不改）。
  // 幂次改变会改变集合的位置和大小，所以此时返回新幂次的默认视图；
  // 其余参数只影响着色，保持当前视图不动。
  function setCustomParams(powerRaw, iterRaw, speedRaw, offsetRaw) {
    const values = [powerRaw, iterRaw, speedRaw, offsetRaw].map(parseFloat);
    if (values.some((v) => !isFinite(v))) return null;
    const [power, iterBase, colorSpeed, colorOffset] = values;

    const next = {
      power:       Math.round(clamp(power, PARAM_LIMITS.power)),
      iterBase:    Math.round(clamp(iterBase, PARAM_LIMITS.iterBase)),
      colorSpeed:  clamp(colorSpeed, PARAM_LIMITS.colorSpeed),
      colorOffset: clamp(colorOffset, PARAM_LIMITS.colorOffset)
    };

    const powerChanged = next.power !== currentParams.power;
    currentParams = next;
    if (powerChanged || !lastView) return defaultViewFor(next.power);
    return { ...lastView };
  }

  function reset() {
    currentParams = { ...DEFAULT_PARAMS };
    paletteIndex = 0;
  }

  // "下一个"：只切换调色板，不动视图和参数（返回 null 表示保持当前视图）
  function randomize() {
    paletteIndex = paletteRandomizer.next();
    return null;
  }

  const SUPERSCRIPTS = { 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸" };

  global.MathWonderSets = {
    ...(global.MathWonderSets || {}),
    Mandelbrot: {
      get defaultView() { return defaultViewFor(currentParams.power); },
      get formula() { return "zₙ₊₁ = zₙ" + SUPERSCRIPTS[currentParams.power] + " + c"; },
      minScale: MIN_SCALE,
      draw,
      cleanup,
      pointToComplex,
      getCurrentParams,
      setCustomParams,
      reset,
      randomize,
      explanationUrl: "/tools/math-wonder-box/mandelbrot-set.html",
    },
  };
})(window);

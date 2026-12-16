(function registerUlamSpiral(global) {
  // ---------------------------------------------------------------
  // Parameters (these map to the four inputs a / b / c / d on the page)
  //   a  start number   the number placed at the centre of the spiral
  //   b  count (K)      how many numbers to lay out, in thousands
  //   c  shape          0 = Ulam square spiral, 1 = Sacks circular spiral
  //   d  colour         0 = single colour, 1 = gradient by size
  // ---------------------------------------------------------------
  const LIMITS = {
    startMin: 0,
    startMax: 1e12,   // the segmented sieve handles huge starts cheaply
    countMin: 1,      // thousands
    countMax: 1000
  };

  // View fitting: the whole spiral occupies about 1 / FIT_MARGIN of the canvas
  // height. Increase it if the bottom toolbar covers part of the picture.
  const FIT_MARGIN = 1.25;
  const MIN_SCALE = 6;  // closest zoom, in grid cells across the canvas height

  const PRESETS = [
    { a: 1,       b: 90,  c: 0, d: 0, nameKey: "ulam_preset_classic" },
    { a: 41,      b: 90,  c: 0, d: 0, nameKey: "ulam_preset_euler"   },
    { a: 1,       b: 160, c: 0, d: 1, nameKey: "ulam_preset_rainbow" },
    { a: 1,       b: 20,  c: 1, d: 0, nameKey: "ulam_preset_sacks"   },
    { a: 0,       b: 30,  c: 1, d: 1, nameKey: "ulam_preset_bloom"   },
    { a: 1000000, b: 90,  c: 0, d: 0, nameKey: "ulam_preset_far"     },
    { a: 1,       b: 400, c: 0, d: 1, nameKey: "ulam_preset_galaxy"  }
  ];

  const presetRandomizer = new TaboowRandomizer(PRESETS.length, 3);
  let currentPresetIndex = presetRandomizer.next();
  let params = normalize(PRESETS[currentPresetIndex]);
  let randomizedParams = { ...params };

  // ---------- helpers ----------

  function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
  }

  // Turn anything the user typed into a safe, integer parameter set.
  function normalize(p) {
    const a = parseFloat(p.a), b = parseFloat(p.b), c = parseFloat(p.c), d = parseFloat(p.d);
    return {
      a: clamp(Math.round(isNaN(a) ? 1 : a), LIMITS.startMin, LIMITS.startMax),
      b: clamp(Math.round(isNaN(b) ? 90 : b), LIMITS.countMin, LIMITS.countMax),
      c: clamp(Math.round(isNaN(c) ? 0 : c), 0, 1),
      d: clamp(Math.round(isNaN(d) ? 0 : d), 0, 1)
    };
  }

  // ---------- number crunching (cached) ----------

  // Segmented sieve: which of start, start+1, ... start+count-1 are prime?
  function sievePrimes(start, count) {
    const end = start + count;
    const flags = new Uint8Array(count).fill(1);
    for (let n = start; n < 2 && n < end; n++) flags[n - start] = 0;

    const limit = Math.floor(Math.sqrt(end - 1));
    const small = new Uint8Array(limit + 1).fill(1);
    for (let p = 2; p <= limit; p++) {
      if (!small[p]) continue;
      for (let m = p * p; m <= limit; m += p) small[m] = 0;
      const rem = start % p;
      let m = Math.max(p * p, rem === 0 ? start : start + (p - rem));
      for (; m < end; m += p) flags[m - start] = 0;
    }
    return flags;
  }

  // Square spiral: counter-clockwise on screen, y grows downward.
  // Right 1, up 1, left 2, down 2, right 3, up 3 ...
  function squarePositions(count, xs, ys) {
    const dx = [1, 0, -1, 0];
    const dy = [0, -1, 0, 1];
    let x = 0, y = 0, dir = 0, segLen = 1, left = 1, segDone = 0;
    for (let k = 0; k < count; k++) {
      xs[k] = x; ys[k] = y;
      x += dx[dir]; y += dy[dir];
      if (--left === 0) {
        dir = (dir + 1) & 3;
        if (++segDone % 2 === 0) segLen++;
        left = segLen;
      }
    }
  }

  // Sacks spiral: radius sqrt(n), angle 2*pi*sqrt(n), one perfect square per turn.
  function sacksPositions(start, count, xs, ys) {
    for (let k = 0; k < count; k++) {
      const r = Math.sqrt(start + k);
      const t = 2 * Math.PI * r;
      xs[k] = r * Math.cos(t);
      ys[k] = -r * Math.sin(t);
    }
  }

  let cache = null;

  function getData(p) {
    const count = p.b * 1000;
    if (cache && cache.a === p.a && cache.b === p.b && cache.c === p.c) return cache;

    const flags = sievePrimes(p.a, count);
    const xs = new Float32Array(count);
    const ys = new Float32Array(count);
    if (p.c === 1) sacksPositions(p.a, count, xs, ys);
    else squarePositions(count, xs, ys);

    let primeTotal = 0;
    for (let k = 0; k < count; k++) primeTotal += flags[k];
    const primeIdx = new Int32Array(primeTotal);
    for (let k = 0, j = 0; k < count; k++) if (flags[k]) primeIdx[j++] = k;

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let k = 0; k < count; k++) {
      if (xs[k] < minX) minX = xs[k];
      if (xs[k] > maxX) maxX = xs[k];
      if (ys[k] < minY) minY = ys[k];
      if (ys[k] > maxY) maxY = ys[k];
    }

    cache = { a: p.a, b: p.b, c: p.c, count, xs, ys, primeIdx, minX, maxX, minY, maxY };
    return cache;
  }

  // ---------- view ----------

  function calculateOptimalView(canvas, p) {
    const data = getData(p);
    const rect = canvas.getBoundingClientRect();
    const aspect = rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 1;
    let cx = (data.minX + data.maxX) / 2;
    let cy = (data.minY + data.maxY) / 2;
    let w = data.maxX - data.minX + 1;
    let h = data.maxY - data.minY + 1;
    if (p.c === 1) {  // Sacks spiral is round: centre on the origin
      cx = 0; cy = 0;
      w = h = 2 * Math.max(Math.abs(data.minX), Math.abs(data.maxX), Math.abs(data.minY), Math.abs(data.maxY)) + 1;
    }
    return {
      centerX: cx,
      centerY: cy,
      scale: Math.max(Math.max(w / aspect, h) * FIT_MARGIN, MIN_SCALE)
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
      return true;
    }
    return false;
  }

  // ---------- drawing ----------

  function cleanup() {
    // Static picture: nothing is animating. Kept for interface parity.
  }

  function draw(canvas, view /*, subsampling */) {
    fitCanvasToDisplay(canvas);
    const ctx = canvas.getContext("2d");
    const isDark = document.documentElement.classList.contains("theme-dark");
    const width = canvas.width;
    const height = canvas.height;

    ctx.fillStyle = isDark ? "#121212" : "#ffffff";
    ctx.fillRect(0, 0, width, height);

    const data = getData(params);
    view.scale = Math.max(view.scale, MIN_SCALE);

    const aspect = width / height;
    const scaleX = view.scale * aspect;
    const scaleY = view.scale;
    const cell = height / scaleY;                      // pixels per grid unit
    const dotSize = params.c === 1 ? 0.8 : 1;          // fraction of a unit
    const useCircles = cell * dotSize >= 9;
    // Sacks dots are sparse, so keep them at least 2px; square cells tile edge to edge
    const side = Math.max(params.c === 1 ? 2 : 1, cell * dotSize);
    const radius = (cell * dotSize) / 2;

    // Bucket visible primes by colour so each colour is set only once.
    const BUCKETS = params.d === 1 ? 32 : 1;
    const buckets = Array.from({ length: BUCKETS }, () => []);
    const { xs, ys, primeIdx, count } = data;
    const margin = side + radius;

    for (let j = 0; j < primeIdx.length; j++) {
      const k = primeIdx[j];
      const px = (xs[k] - view.centerX) / scaleX * width + width / 2;
      const py = (ys[k] - view.centerY) / scaleY * height + height / 2;
      if (px < -margin || px > width + margin || py < -margin || py > height + margin) continue;
      const bi = BUCKETS === 1 ? 0 : Math.min(BUCKETS - 1, Math.floor(k / count * BUCKETS));
      buckets[bi].push(px, py);
    }

    for (let bi = 0; bi < BUCKETS; bi++) {
      const pts = buckets[bi];
      if (!pts.length) continue;

      if (params.d === 1) {
        const hue = 190 + 170 * (bi / (BUCKETS - 1));
        ctx.fillStyle = isDark ? `hsl(${hue}, 85%, 68%)` : `hsl(${hue}, 80%, 38%)`;
      } else {
        ctx.fillStyle = isDark ? "#7dd3fc" : "#1e3a8a";
      }

      if (useCircles) {
        ctx.beginPath();
        for (let i = 0; i < pts.length; i += 2) {
          ctx.moveTo(pts[i] + radius, pts[i + 1]);
          ctx.arc(pts[i], pts[i + 1], radius, 0, Math.PI * 2);
        }
        ctx.fill();
      } else {
        const half = side / 2;
        for (let i = 0; i < pts.length; i += 2) {
          ctx.fillRect(pts[i] - half, pts[i + 1] - half, side, side);
        }
      }
    }
  }

  // ---------- interface expected by newtab.js ----------

  function getCurrentParams() {
    return { ...params };
  }

  function setCustomParams(a, b, c, d, canvas) {
    params = normalize({ a, b, c, d });
    return canvas ? calculateOptimalView(canvas, params) : undefined;
  }

  function randomize(canvas) {
    currentPresetIndex = presetRandomizer.next();
    params = normalize(PRESETS[currentPresetIndex]);
    randomizedParams = { ...params };
    return calculateOptimalView(canvas, params);
  }

  function resetCustomParams() {
    params = { ...randomizedParams };
  }

  function reset() {
    resetCustomParams();
  }

  global.MathWonderSets = {
    ...(global.MathWonderSets || {}),
    Ulam: {
      id: "Ulam",
      get defaultView() {
        return calculateOptimalView(document.getElementById("mandelbrotCanvas"), params);
      },
      get currentNameKey() { return PRESETS[currentPresetIndex].nameKey; },
      draw,
      cleanup,
      randomize,
      reset,
      getCurrentParams,
      setCustomParams,
      resetCustomParams,
      explanationUrl: "/tools/math-wonder-box/ulam.html",
    }
  };
})(window);

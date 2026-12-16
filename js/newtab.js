const TOP_SITE_LIMIT = 12;
const STORAGE_KEY = "useChromeNewTab";
const THEME_KEY = "theme";
const DEFAULT_THEME = "light";
const CATEGORIES_KEY = "enabledCategories";
const DEFAULT_CATEGORIES = { math: true, physics: true };
const CHROME_NATIVE_NEW_TAB_URL = "chrome://new-tab-page/";
const FRACTALS = {
  // 数学盲盒
  math: [
    { id: "Aizawa",             eyebrowKey: "aizawa_eyebrow",         titleKey: "aizawa_title",         invertY: false },
    { id: "ApollonianGasket",   eyebrowKey: "apollonian_eyebrow",     titleKey: "apollonian_title",     invertY: true  },
    { id: "BarnsleyFern",       eyebrowKey: "barnsley_eyebrow",       titleKey: "barnsley_title",       invertY: true  },
    { id: "Bifurcation",        eyebrowKey: "bifurcation_eyebrow",    titleKey: "bifurcation_title",    invertY: true  },
    { id: "ChladniFigure",      eyebrowKey: "chladni_eyebrow",        titleKey: "chladni_title",        invertY: false },
    { id: "Clifford",           eyebrowKey: "clifford_eyebrow",       titleKey: "clifford_title",       invertY: false },
    { id: "Critical",           eyebrowKey: "crit_eyebrow",           titleKey: "crit_title",           invertY: false },
    { id: "DeJong",             eyebrowKey: "de_jong_eyebrow",        titleKey: "de_jong_title",        invertY: false },
    { id: "DragonCurve",        eyebrowKey: "dragon_eyebrow",         titleKey: "dragon_title",         invertY: false },
    { id: "Epicycloid",         eyebrowKey: "epicycloid_eyebrow",     titleKey: "epicycloid_title",     invertY: false },
    { id: "Euler",              eyebrowKey: "zeros_eyebrow",          titleKey: "zeros_title",          invertY: false },
    { id: "Fibonacci",          eyebrowKey: "fibonacci_eyebrow",      titleKey: "fibonacci_title",      invertY: false },
    { id: "FibonacciTree",      eyebrowKey: "fibonacci_tree_eyebrow", titleKey: "fibonacci_tree_title", invertY: false },
    { id: "GumowskiMira",       eyebrowKey: "gumowski_mira_eyebrow",  titleKey: "gumowski_mira_title",  invertY: false },
    { id: "HilbertCurve",       eyebrowKey: "hilbert_eyebrow",        titleKey: "hilbert_title",        invertY: false },
    { id: "Hopalong",           eyebrowKey: "hopalong_eyebrow",       titleKey: "hopalong_title",       invertY: false },
    { id: "Ikeda",              eyebrowKey: "ikeda_eyebrow",          titleKey: "ikeda_title",          invertY: false },
    { id: "Julia",              eyebrowKey: "julia_eyebrow",          titleKey: "julia_title",          invertY: true, renderer: "webgl" },
    { id: "KochSnowflake",      eyebrowKey: "koch_eyebrow",           titleKey: "koch_title",           invertY: false },
    { id: "LangtonsAnt",        eyebrowKey: "langtons_ant_eyebrow",   titleKey: "langtons_ant_title",   invertY: false },
    { id: "LevyCurve",          eyebrowKey: "levy_eyebrow",           titleKey: "levy_title",           invertY: false },
    { id: "Lissajous",          eyebrowKey: "lissajous_eyebrow",      titleKey: "lissajous_title",      invertY: false },
    { id: "Lorenz",             eyebrowKey: "lorenz_eyebrow",         titleKey: "lorenz_title",         invertY: false },
    { id: "Mandelbrot",         eyebrowKey: "mandelbrot_eyebrow",     titleKey: "mandelbrot_title",     invertY: false },
    { id: "Mertens",            eyebrowKey: "mertens_eyebrow",        titleKey: "mertens_title",        invertY: false },
    { id: "Newton",             eyebrowKey: "newton_eyebrow",         titleKey: "newton_title",         invertY: true,  renderer: "webgl" },
    { id: "NoiseFlow",          eyebrowKey: "noise_eyebrow",          titleKey: "noise_title",          invertY: true  },
    { id: "PenroseTiling",      eyebrowKey: "penrose_eyebrow",        titleKey: "penrose_title",        invertY: false },
    { id: "Phyllotaxis",        eyebrowKey: "phyllotaxis_eyebrow",    titleKey: "phyllotaxis_title",    invertY: false },
    { id: "Pnt",                eyebrowKey: "pnt_eyebrow",            titleKey: "pnt_title",            invertY: false },
    { id: "PythagorasTree",     eyebrowKey: "pythagoras_eyebrow",     titleKey: "pythagoras_title",     invertY: false },
    { id: "ReactionDiffusion",  eyebrowKey: "rd_eyebrow",             titleKey: "rd_title",             invertY: false, renderer: "webgl" },
    { id: "Robin",              eyebrowKey: "rb_eyebrow",             titleKey: "rb_title",             invertY: false },
    { id: "Rose",               eyebrowKey: "rose_eyebrow",           titleKey: "rose_title",           invertY: false },
    { id: "SierpinskiCarpet",   eyebrowKey: "sierpinski_eyebrow",     titleKey: "sierpinski_title",     invertY: false },
    { id: "SierpinskiTriangle", eyebrowKey: "sierpinski_tri_eyebrow", titleKey: "sierpinski_tri_title", invertY: true  },
    { id: "Spirograph",         eyebrowKey: "spirograph_eyebrow",     titleKey: "spirograph_title",     invertY: false },
    { id: "Ulam",               eyebrowKey: "ulam_eyebrow",           titleKey: "ulam_title",           invertY: false },
    { id: "Voronoi",            eyebrowKey: "voronoi_eyebrow",        titleKey: "voronoi_title",        invertY: true,  renderer: "webgl" },
    { id: "Levels",             eyebrowKey: "zero_spacings_eyebrow",  titleKey: "zero_spacings_title",  invertY: false },
    { id: "Zeros",              eyebrowKey: "zeros_eyebrow",          titleKey: "zeros_title",          invertY: false },
    { id: "ZetaMap",            eyebrowKey: "zeta_eyebrow",           titleKey: "zeta_title",           invertY: false }
  ],
  // 物理盲盒
  physics: [
    { id: "BouncingBall",     eyebrowKey: "bouncing_ball_eyebrow",   titleKey: "bouncing_ball_title",          invertY: false, zoom: false, pan: false },
    { id: "Billiard",         eyebrowKey: "qb_eyebrow",              titleKey: "qb_title",                     invertY: false },
    { id: "Box",              eyebrowKey: "pib_eyebrow",             titleKey: "pib_title",                    invertY: false },
    { id: "DLAGrowth",        eyebrowKey: "dla_eyebrow",             titleKey: "dla_title",                    invertY: false },
    { id: "DoublePendulum",   eyebrowKey: "double_pendulum_eyebrow", titleKey: "double_pendulum_title",        invertY: false, zoom: false, pan: false },
    { id: "DoubleSlit",       eyebrowKey: "ds_eyebrow",              titleKey: "ds_title",                     invertY: true },
    { id: "EField",           eyebrowKey: "ef_eyebrow",              titleKey: "ef_title",                     invertY: true },
    { id: "FourierEpicycles", eyebrowKey: "fourier_shape_eyebrow",   titleKey: "fourier_shape_title",          invertY: false, zoom: false, pan: false },
    { id: "GaltonBoard",      eyebrowKey: "galton_eyebrow",          titleKey: "galton_title",                 invertY: false, zoom: false, pan: false },
    { id: "Harmonograph",     eyebrowKey: "harmono_eyebrow",         titleKey: "harmono_title", invertX: true, invertY: true,  zoom: true,  pan: true  },
    { id: "Hydrogen",         eyebrowKey: "h_eyebrow",               titleKey: "h_title",                      invertY: false },
    { id: "Lichtenberg",      eyebrowKey: "licht_eyebrow",           titleKey: "licht_title",   invertX: true, invertY: true,  zoom: true,  pan: true  },
    { id: "MagneticPendulum", eyebrowKey: "magnet_eyebrow",          titleKey: "magnet_title",  invertX: true, invertY: true,  zoom: false, pan: false },
    { id: "NewtonsCradle",    eyebrowKey: "cradle_eyebrow",          titleKey: "cradle_title",                                 zoom: false, pan: false },
    { id: "Oscillator",       eyebrowKey: "ho_eyebrow",              titleKey: "ho_title",                     invertY: false },
    { id: "PendulumWave",     eyebrowKey: "pendulum_wave_eyebrow",   titleKey: "pendulum_wave_title",          invertY: false, zoom: false, pan: false },
    { id: "PlanetaryOrbits",  eyebrowKey: "orbit_eyebrow",           titleKey: "orbit_title",                  invertY: false, zoom: false, pan: false },
    { id: "RandomMatrix",     eyebrowKey: "rm_eyebrow",              titleKey: "rm_title",                     invertY: false },
    { id: "ThreeBody",        eyebrowKey: "three_body_eyebrow",      titleKey: "three_body_title",             invertY: false, zoom: false, pan: false },
    { id: "Tunnel",           eyebrowKey: "tn_eyebrow",              titleKey: "tn_title",                     invertY: false },
    { id: "WaveInterference", eyebrowKey: "wave_eyebrow",            titleKey: "wave_title",                   invertY: false, zoom: false, pan: false },
  ],
};

const ALL_FRACTALS = [...FRACTALS.math, ...FRACTALS.physics];
FRACTALS.all = ALL_FRACTALS;
FRACTALS.find = (...args) => ALL_FRACTALS.find(...args);

const canvas2d = document.getElementById("mandelbrotCanvas");
const canvasWebgl = document.getElementById("webglCanvas");
let activeCanvas = canvas2d;

const topSitesEl = document.getElementById("topSites");
const siteCountEl = document.getElementById("siteCount");
const searchBox = document.getElementById("searchBox");
const clockEl = document.getElementById("clock");
const useChromeButton = document.getElementById("useChromeNewTab");
const themeButton = document.getElementById("toggleTheme");
const chromeModeDialog = document.getElementById("chromeModeDialog");
const confirmChromeButton = document.getElementById("confirmChromeNewTab");

// Toolbar elements
const fractalEyebrowEl = document.getElementById("fractal-eyebrow");
const fractalTitleEl = document.getElementById("fractal-title");
const fractalFormulaEl = document.getElementById("fractalFormula");
const switchButton = document.getElementById("switchFractal");
const saveImageButton = document.getElementById("saveImage");
const viewExplanationButton = document.getElementById("viewExplanation");
const zoomInButton = document.getElementById("zoomIn");
const zoomOutButton = document.getElementById("zoomOut");
const resetButton = document.getElementById("resetView");
const nextButton = document.getElementById("nextParams");

let activeSet;
let currentSetName;
let view;
let resizeHandle = 0;
let isDragging = false;
let renderRequested = false;
let lastMousePos = { x: 0, y: 0 };

function getStorageValue(key, defaultValue = false) {
  return new Promise((resolve) => {
    if (typeof chrome === "undefined" || !chrome.storage?.local) {
      resolve(defaultValue);
      return;
    }

    chrome.storage.local.get({ [key]: defaultValue }, (items) => resolve(items[key]));
  });
}

function setStorageValue(key, value) {
  return new Promise((resolve) => {
    if (typeof chrome === "undefined" || !chrome.storage?.local) {
      resolve();
      return;
    }

    chrome.storage.local.set({ [key]: value }, resolve);
  });
}

function localize() {
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    const message = chrome.i18n.getMessage(key);
    if (message) {
      if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
        el.placeholder = message;
      } else {
        el.textContent = message;
      }
    }
  });

  document.title = chrome.i18n.getMessage("extension_name");
}

async function applyTheme() {
  const theme = await getStorageValue(THEME_KEY, DEFAULT_THEME);
  if (theme === "dark") {
    document.documentElement.classList.add("theme-dark");
    themeButton.textContent = chrome.i18n.getMessage("theme_toggle_to_light");
  } else {
    document.documentElement.classList.remove("theme-dark");
    themeButton.textContent = chrome.i18n.getMessage("theme_toggle_to_dark");
  }
  
  if (typeof drawActiveSet === "function" && activeSet) {
    clearActiveCanvas();
    drawActiveSet(1);
  }
}

function openChromeNativeNewTab() {
  return new Promise((resolve) => {
    if (typeof chrome === "undefined" || !chrome.tabs?.getCurrent || !chrome.tabs?.update) {
      resolve(false);
      return;
    }

    chrome.tabs.getCurrent((tab) => {
      if (chrome.runtime.lastError || !tab?.id) {
        resolve(false);
        return;
      }

      chrome.tabs.update(tab.id, { url: CHROME_NATIVE_NEW_TAB_URL }, () => {
        resolve(!chrome.runtime.lastError);
      });
    });
  });
}

async function switchToChromeNativeNewTab() {
  await setStorageValue(STORAGE_KEY, true);
  const opened = await openChromeNativeNewTab();

  if (!opened) {
    await setStorageValue(STORAGE_KEY, false);
    window.alert(chrome.i18n.getMessage("error_blocked_chrome_newtab"));
    confirmChromeButton.disabled = false;
  }
}

async function redirectIfChromeMode() {
  const usesChromeNewTab = await getStorageValue(STORAGE_KEY);
  if (usesChromeNewTab) {
    return openChromeNativeNewTab();
  }

  return false;
}

function updateClock() {
  clockEl.textContent = new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date());
}

function normalizeUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function renderTopSites(sites) {
  const visibleSites = sites.slice(0, TOP_SITE_LIMIT);
  siteCountEl.textContent = visibleSites.length ? chrome.i18n.getMessage("newtab_site_count_shown", [visibleSites.length.toString()]) : "";
  topSitesEl.replaceChildren();

  if (!visibleSites.length) {
    const empty = document.createElement("p");
    empty.className = "empty-state";
    empty.textContent = chrome.i18n.getMessage("newtab_empty_links");
    topSitesEl.append(empty);
    return;
  }

  for (const site of visibleSites) {
    const tile = document.createElement("a");
    tile.className = "site-tile";
    tile.href = site.url;

    const icon = document.createElement("div");
    icon.className = "site-icon";
    
    const iconImg = document.createElement("img");
    iconImg.src = `chrome-extension://${chrome.runtime.id}/_favicon/?pageUrl=${encodeURIComponent(site.url)}&size=32`;
    iconImg.alt = "";
    icon.append(iconImg);

    const meta = document.createElement("span");
    meta.className = "site-meta";

    const title = document.createElement("span");
    title.className = "site-title";
    title.textContent = site.title || normalizeUrl(site.url);
    title.title = title.textContent;

    meta.append(title);
    tile.append(icon, meta);
    topSitesEl.append(tile);
  }
}

function loadTopSites() {
  if (typeof chrome === "undefined" || !chrome.topSites?.get) {
    renderTopSites([]);
    return;
  }

  chrome.topSites.get((sites) => {
    renderTopSites(Array.isArray(sites) ? sites : []);
  });
}

function searchOrNavigate(value) {
  const query = value.trim();
  if (!query) return;

  chrome.search.query({"text": query});
}

function drawActiveSet(subsampling = 1) {
  if (activeSet) {
    activeSet.draw(activeCanvas, view, subsampling);
  }
}

function updateFractalFormula() {
  const formula = activeSet?.formula || "";
  fractalFormulaEl.textContent = formula;
  fractalFormulaEl.style.display = formula ? "block" : "none";
}

function scheduleDraw() {
  window.clearTimeout(resizeHandle);
  resizeHandle = window.setTimeout(() => drawActiveSet(1), 80);
}

function requestRender() {
  if (renderRequested) return;
  renderRequested = true;
  requestAnimationFrame(() => {
    drawActiveSet(isDragging ? 2 : 1);
    renderRequested = false;
  });
}

searchBox.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    searchOrNavigate(searchBox.value);
  }
});

function handleMouseDown(event) {
  if (event.button !== 0) return; // Only left click starts drag
  const config = ALL_FRACTALS.find(f => f.id === currentSetName);
  if (config?.pan === false || config?.draggable === false) return;
  isDragging = true;
  lastMousePos = { x: event.clientX, y: event.clientY };
  activeCanvas.style.cursor = "grabbing";
}

canvas2d.addEventListener("mousedown", handleMouseDown);
canvasWebgl.addEventListener("mousedown", handleMouseDown);

window.addEventListener("mousemove", (event) => {
  if (!isDragging) return;

  const dx = event.clientX - lastMousePos.x;
  const dy = event.clientY - lastMousePos.y;
  lastMousePos = { x: event.clientX, y: event.clientY };

  const rect = activeCanvas.getBoundingClientRect();
  const aspect = activeCanvas.width / activeCanvas.height;
  
  const config = ALL_FRACTALS.find(f => f.id === currentSetName);
  if (config.invertX) {
    view.centerX += (dx / rect.width) * view.scale * aspect;
  } else {
    view.centerX -= (dx / rect.width) * view.scale * aspect;
  }

  if (config.invertY) {
    view.centerY += (dy / rect.height) * view.scale;
  } else {
    view.centerY -= (dy / rect.height) * view.scale;
  }
  
  requestRender();
});

window.addEventListener("mouseup", () => {
  if (isDragging) {
    isDragging = false;
    const config = ALL_FRACTALS.find(f => f.id === currentSetName);
    const canPan = config?.pan !== false && config?.draggable !== false;
    activeCanvas.style.cursor = canPan ? "grab" : "default";
    drawActiveSet(1);
  }
});

useChromeButton.addEventListener("click", () => {
  if (typeof chromeModeDialog.showModal === "function") {
    chromeModeDialog.showModal();
    return;
  }

  const confirmed = window.confirm(chrome.i18n.getMessage("dialog_switch_copy"));
  if (confirmed) {
    confirmChromeButton.click();
  }
});

themeButton.addEventListener("click", async () => {
  const currentTheme = await getStorageValue(THEME_KEY, DEFAULT_THEME);
  const newTheme = currentTheme === "light" ? "dark" : "light";
  await setStorageValue(THEME_KEY, newTheme);
  applyTheme();
});

confirmChromeButton.addEventListener("click", async () => {
  confirmChromeButton.disabled = true;
  await switchToChromeNativeNewTab();
});

let isReloading = false;
function reloadIfVisible() {
  if (isReloading) return;
  if (!document.hidden) {
    isReloading = true;
    window.location.reload();
  }
}

if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((message) => {
    if (message && (message.action === "reloadNewTab" || message.action === "reloadIfActiveNewTab")) {
      reloadIfVisible();
    }
  });
}

chrome.storage.onChanged.addListener((changes) => {
  if (changes[THEME_KEY]) {
    applyTheme();
  }
  if (changes[CATEGORIES_KEY]) {
    const oldVal = JSON.stringify(changes[CATEGORIES_KEY].oldValue);
    const newVal = JSON.stringify(changes[CATEGORIES_KEY].newValue);
    if (oldVal !== newVal) {
      reloadIfVisible();
    }
    updateAvailableFractals();
  }
});

window.addEventListener("resize", scheduleDraw);

function handleWheel(event) {
  const config = ALL_FRACTALS.find(f => f.id === currentSetName);
  if (config?.zoom === false) return;
  event.preventDefault();
  if (event.deltaY < 0) {
    view.scale *= 0.6;
  } else {
    view.scale *= 1.6;
  }
  drawActiveSet(1);
}

canvas2d.addEventListener("wheel", handleWheel, { passive: false });
canvasWebgl.addEventListener("wheel", handleWheel, { passive: false });

function bindFractalControls() {
  zoomInButton.addEventListener("click", () => {
    view.scale *= 0.6;
    drawActiveSet(1);
  });

  zoomOutButton.addEventListener("click", () => {
    view.scale *= 1.6;
    drawActiveSet(1);
  });

  resetButton.addEventListener("click", () => {
    if (activeSet.reset) {
      activeSet.reset();
    }
    view = { ...activeSet.defaultView };
    drawActiveSet(1);
  });

  nextButton.addEventListener("click", () => {
    if (activeSet.randomize) {
      const newView = activeSet.randomize(activeCanvas);
      if (newView) view = { ...newView };
      
      if (activeSet.currentNameKey) {
        fractalTitleEl.setAttribute("data-i18n", activeSet.currentNameKey);
        localize();
      }

      updateFractalFormula();
      
      drawActiveSet(1);
    }
  });

  switchButton.addEventListener("click", toggleFractal);

  saveImageButton.addEventListener("click", () => {
    const filename = fractalTitleEl.textContent.trim() + ".png";
    const link = document.createElement("a");
    link.download = filename;
    link.href = activeCanvas.toDataURL("image/png");
    link.click();
  });

  viewExplanationButton.addEventListener("click", () => {
    if (activeSet?.explanationUrl) {
      window.location.href = getExplanationTargetUrl(activeSet.explanationUrl);
    }
  });
}

function getExplanationTargetUrl(explanationUrl) {
  if (!explanationUrl) return "";
  let path = explanationUrl;
  if (path.startsWith("http://") || path.startsWith("https://")) {
    try {
      path = new URL(path).pathname;
    } catch {
      return path;
    }
  }
  if (!path.startsWith("/")) {
    path = "/" + path;
  }

  const rawLang = (typeof chrome !== "undefined" && chrome.i18n?.getUILanguage
    ? chrome.i18n.getUILanguage()
    : navigator.language || "en").toLowerCase();

  if (rawLang.startsWith("en")) {
    return "https://hugbear.ai" + path;
  }

  let langPrefix = null;
  if (rawLang.startsWith("zh")) {
    langPrefix = "zh";
  } else if (rawLang.startsWith("pt")) {
    langPrefix = "pt-br";
  } else if (rawLang.startsWith("de")) {
    langPrefix = "de";
  } else if (rawLang.startsWith("es")) {
    langPrefix = "es";
  } else if (rawLang.startsWith("fr")) {
    langPrefix = "fr";
  } else if (rawLang.startsWith("ja")) {
    langPrefix = "ja";
  } else if (rawLang.startsWith("ko")) {
    langPrefix = "ko";
  }

  if (langPrefix) {
    return "https://hugbear.ai/" + langPrefix + path;
  }

  return "https://hugbear.ai" + path;
}

/**
 * Clears the active canvas with the theme-appropriate solid color
 * to prevent afterimages when switching fractals.
 */
function clearActiveCanvas() {
  const isDark = document.documentElement.classList.contains("theme-dark");
  const color = isDark ? "#050607" : "#f8fafc";
  
  // Get desired dimensions
  const rect = activeCanvas.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  const width = Math.floor((rect.width || activeCanvas.clientWidth || 900) * ratio);
  const height = Math.floor((rect.height || activeCanvas.clientHeight || 900) * ratio);

  // Only resize if necessary and dimensions are valid
  if (width > 0 && height > 0) {
    if (activeCanvas.width !== width || activeCanvas.height !== height) {
      activeCanvas.width = width;
      activeCanvas.height = height;
    }
  }

  // Differentiate clearing by canvas type to avoid context locking
  if (activeCanvas === canvasWebgl) {
    // This can be the first WebGL context request for the shared canvas. Context
    // attributes are fixed at creation, so it must preserve its drawing buffer
    // for the Save action's toDataURL() call to capture the rendered frame.
    const contextOptions = { antialias: false, alpha: false, preserveDrawingBuffer: true };
    const gl = activeCanvas.getContext("webgl", contextOptions)
      || activeCanvas.getContext("experimental-webgl", contextOptions);
    if (gl) {
      const r = isDark ? 0.0196 : 0.9725;
      const g = isDark ? 0.0235 : 0.9804;
      const b = isDark ? 0.0275 : 0.9882;
      gl.clearColor(r, g, b, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.viewport(0, 0, activeCanvas.width, activeCanvas.height);
    }
  } else {
    const ctx = activeCanvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, activeCanvas.width, activeCanvas.height);
    }
  }
}

async function loadFractal(setName) {
  if (activeSet && activeSet.cleanup) {
    activeSet.cleanup();
  }

  currentSetName = setName;
  activeSet = MathWonderSets[currentSetName] || MathWonderSets.Clifford;
  view = { ...activeSet.defaultView };

  const config = ALL_FRACTALS.find(f => f.id === currentSetName);
  const renderer = config.renderer || "2d";
  
  // Toggle canvases
  if (renderer === "webgl") {
    activeCanvas = canvasWebgl;
    canvas2d.style.display = "none";
    canvasWebgl.style.display = "block";
  } else {
    activeCanvas = canvas2d;
    canvasWebgl.style.display = "none";
    canvas2d.style.display = "block";
  }

  // Clear background before starting the new draw
  clearActiveCanvas();

  // Update toolbar text and visibility
  fractalEyebrowEl.setAttribute("data-i18n", config.eyebrowKey);
  
  const titleKey = activeSet.currentNameKey || config.titleKey;
  fractalTitleEl.setAttribute("data-i18n", titleKey);
  
  // Update formula
  updateFractalFormula();
  
  resetButton.style.display = "inline-flex";
  const canRandomize = config.hasRandomize !== false;
  nextButton.style.display = canRandomize ? "inline-flex" : "none";

  const canZoom = config.zoom !== false;
  zoomInButton.style.display = canZoom ? "inline-flex" : "none";
  zoomOutButton.style.display = canZoom ? "inline-flex" : "none";

  const canPan = config.pan !== false && config.draggable !== false;
  activeCanvas.style.cursor = canPan ? "grab" : "default";

  viewExplanationButton.style.display = activeSet?.explanationUrl ? "inline-flex" : "none";
  
  localize();
  drawActiveSet(1);
}

let availableFractals = ALL_FRACTALS;
let fractalRandomizer = new TaboowRandomizer(availableFractals.length, 3);

async function updateAvailableFractals() {
  const categories = await getStorageValue(CATEGORIES_KEY, DEFAULT_CATEGORIES);
  let list = [];
  if (categories?.math !== false) {
    list = list.concat(FRACTALS.math);
  }
  if (categories?.physics !== false) {
    list = list.concat(FRACTALS.physics);
  }
  if (list.length === 0) {
    list = ALL_FRACTALS;
  }
  availableFractals = list;
  fractalRandomizer = new TaboowRandomizer(availableFractals.length, 3);
}

async function toggleFractal() {
  const randomIndex = fractalRandomizer.next();
  const newConfig = availableFractals[randomIndex] || ALL_FRACTALS[0];

  loadFractal(newConfig.id);
}

async function init() {
  const redirected = await redirectIfChromeMode();
  if (redirected) return;

  await updateAvailableFractals();

  const randomSetName = availableFractals[fractalRandomizer.next()].id;
  
  loadTopSites();
  updateClock();
  window.setInterval(updateClock, 15 * 1000);
  applyTheme();
  bindFractalControls();

  await loadFractal(randomSetName);
}

init();

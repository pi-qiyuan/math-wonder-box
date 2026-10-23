const STORAGE_KEY = "useChromeNewTab";
const THEME_KEY = "theme";
const DEFAULT_THEME = "light";
const CATEGORIES_KEY = "enabledCategories";
const DEFAULT_CATEGORIES = { math: true, physics: true };

const statusEl = document.getElementById("modeStatus");
const restoreButton = document.getElementById("restoreMathNewTab");
const themeButton = document.getElementById("toggleTheme");
const categoryMathCheckbox = document.getElementById("categoryMath");
const categoryPhysicsCheckbox = document.getElementById("categoryPhysics");

function getStorageValue(key, defaultValue = false) {
  return new Promise((resolve) => {
    chrome.storage.local.get({ [key]: defaultValue }, (items) => resolve(items[key]));
  });
}

function setStorageValue(key, value) {
  return new Promise((resolve) => {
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

  // Update title
  document.title = chrome.i18n.getMessage("extension_name");
}

async function refreshStatus() {
  if (!statusEl) return;
  const usesChromeNewTab = await getStorageValue(STORAGE_KEY);
  statusEl.textContent = usesChromeNewTab
    ? chrome.i18n.getMessage("popup_status_chrome_active")
    : chrome.i18n.getMessage("popup_status_math_active");
}

async function applyTheme() {
  const theme = await getStorageValue(THEME_KEY, DEFAULT_THEME);
  if (theme === "dark") {
    document.documentElement.classList.add("theme-dark");
    if (themeButton) themeButton.textContent = chrome.i18n.getMessage("theme_toggle_to_light");
  } else {
    document.documentElement.classList.remove("theme-dark");
    if (themeButton) themeButton.textContent = chrome.i18n.getMessage("theme_toggle_to_dark");
  }
}

let currentCategories = { math: true, physics: true };

function updateCheckboxDisabledState() {
  if (!categoryMathCheckbox || !categoryPhysicsCheckbox) return;
  const mathChecked = categoryMathCheckbox.checked;
  const physicsChecked = categoryPhysicsCheckbox.checked;

  // Must have at least one selected: disable the checkbox if it is the only one selected
  categoryMathCheckbox.disabled = mathChecked && !physicsChecked;
  categoryPhysicsCheckbox.disabled = physicsChecked && !mathChecked;
}

async function loadCategories() {
  if (!categoryMathCheckbox || !categoryPhysicsCheckbox) return;
  const categories = await getStorageValue(CATEGORIES_KEY, DEFAULT_CATEGORIES);
  currentCategories = {
    math: categories?.math !== false,
    physics: categories?.physics !== false,
  };

  categoryMathCheckbox.checked = currentCategories.math;
  categoryPhysicsCheckbox.checked = currentCategories.physics;

  updateCheckboxDisabledState();
}

function isNewTabTab(tab) {
  if (!tab) return false;
  const newTabUrl = chrome.runtime.getURL("newtab.html");
  const tabUrl = tab.url || tab.pendingUrl || "";
  if (tabUrl.includes("newtab.html")) return true;
  if (tabUrl === "chrome://newtab" || tabUrl === "chrome://newtab/") return true;
  if (tab.title && (tab.title === chrome.i18n.getMessage("extension_name") || tab.title === "Math Wonder Box" || tab.title === "数学盲盒")) {
    return true;
  }
  return false;
}

async function refreshActiveTabIfNewTab() {
  const usesChromeNewTab = await getStorageValue(STORAGE_KEY, false);
  if (usesChromeNewTab) {
    return;
  }

  // 1. Broadcast runtime message to any active/visible newtab page
  if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
    chrome.runtime.sendMessage({ action: "reloadIfActiveNewTab" }, () => {
      if (chrome.runtime.lastError) { /* ignore */ }
    });
  }

  // 2. Query active tab in the browser window (lastFocusedWindow)
  if (typeof chrome !== "undefined" && chrome.tabs?.query) {
    chrome.tabs.query({ active: true, lastFocusedWindow: true }, (tabs) => {
      let targetTab = tabs?.[0];
      if (!targetTab) {
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs2) => {
          if (tabs2?.[0]) executeTabReloadIfNewTab(tabs2[0]);
        });
        return;
      }
      executeTabReloadIfNewTab(targetTab);
    });
  }
}

function executeTabReloadIfNewTab(tab) {
  if (!tab?.id) return;

  // Send message directly to this tab
  chrome.tabs.sendMessage(tab.id, { action: "reloadNewTab" }, () => {
    if (chrome.runtime.lastError) { /* ignore */ }
  });

  // If identified as newtab, reload via chrome.tabs.reload
  if (isNewTabTab(tab) && chrome.tabs?.reload) {
    chrome.tabs.reload(tab.id);
  }
}

async function handleCategoryChange(e) {
  const mathChecked = categoryMathCheckbox.checked;
  const physicsChecked = categoryPhysicsCheckbox.checked;

  // Must select at least one
  if (!mathChecked && !physicsChecked) {
    e.target.checked = true;
    return;
  }

  // Check if categories changed
  const hasChanged = mathChecked !== currentCategories.math || physicsChecked !== currentCategories.physics;
  if (!hasChanged) return;

  currentCategories = {
    math: mathChecked,
    physics: physicsChecked,
  };

  updateCheckboxDisabledState();

  await setStorageValue(CATEGORIES_KEY, currentCategories);

  // If changed and currently in newtab state, refresh newtab
  await refreshActiveTabIfNewTab();
}

if (categoryMathCheckbox) {
  categoryMathCheckbox.addEventListener("change", handleCategoryChange);
}
if (categoryPhysicsCheckbox) {
  categoryPhysicsCheckbox.addEventListener("change", handleCategoryChange);
}

if (restoreButton) {
  restoreButton.addEventListener("click", async () => {
    restoreButton.disabled = true;
    await setStorageValue(STORAGE_KEY, false);
    await chrome.tabs.create({ url: chrome.runtime.getURL("newtab.html") });
    window.close();
  });
}

if (themeButton) {
  themeButton.addEventListener("click", async () => {
    const currentTheme = await getStorageValue(THEME_KEY, DEFAULT_THEME);
    const newTheme = currentTheme === "light" ? "dark" : "light";
    await setStorageValue(THEME_KEY, newTheme);
    applyTheme();
  });
}

chrome.storage.onChanged.addListener((changes) => {
  if (changes[THEME_KEY]) {
    applyTheme();
  }
  if (changes[STORAGE_KEY]) {
    refreshStatus();
  }
  if (changes[CATEGORIES_KEY]) {
    loadCategories();
  }
});

localize();
refreshStatus();
applyTheme();
loadCategories();

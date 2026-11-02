// Applies the user's theme choice ("system" | "light" | "dark") to <html data-theme>.
// Loaded in <head> on every extension page. localStorage gives a synchronous
// first value so pages don't flash the wrong theme; chrome.storage is the
// source of truth and keeps open pages in sync when the setting changes.
(() => {
  'use strict';

  const STORAGE_KEY = 'ui_theme';
  const CACHE_KEY = 'bd_ui_theme';
  const VALID = new Set(['system', 'light', 'dark']);

  function apply(theme) {
    const value = VALID.has(theme) ? theme : 'system';
    if (value === 'system') {
      delete document.documentElement.dataset.theme;
    } else {
      document.documentElement.dataset.theme = value;
    }
    try { localStorage.setItem(CACHE_KEY, value); } catch { /* storage unavailable */ }
  }

  try { apply(localStorage.getItem(CACHE_KEY)); } catch { /* storage unavailable */ }

  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    chrome.storage.local.get(STORAGE_KEY).then(stored => apply(stored[STORAGE_KEY])).catch(() => {});
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[STORAGE_KEY]) apply(changes[STORAGE_KEY].newValue);
    });
  }
})();

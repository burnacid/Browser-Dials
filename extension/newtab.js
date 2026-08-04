'use strict';

// ─── Debug Mode ──────────────────────────────────────────────────────────────
// Enable via console: localStorage.setItem('DEBUG_BROWSER_DIALS', 'true')
// Disable via console: localStorage.removeItem('DEBUG_BROWSER_DIALS')
let DEBUG_MODE = localStorage.getItem('DEBUG_BROWSER_DIALS') === 'true';
window.toggleDebug = (enable = !DEBUG_MODE) => {
  DEBUG_MODE = enable;
  if (enable) {
    localStorage.setItem('DEBUG_BROWSER_DIALS', 'true');
    console.log('%c[Browser Dials] Debug mode enabled', 'color: #0f766e; font-weight: bold');
  } else {
    localStorage.removeItem('DEBUG_BROWSER_DIALS');
    console.log('%c[Browser Dials] Debug mode disabled', 'color: #64748b');
  }
};
window.isDebugMode = () => DEBUG_MODE;

function debug(...args) {
  if (DEBUG_MODE) {
    console.log('%c[Browser Dials]', 'color: #0f766e; font-weight: bold', ...args);
  }
}

// ─── Constants ───────────────────────────────────────────────────────────────
const STORAGE_KEY_STATE       = 'dials_state';      // { profiles: […] }
const STORAGE_KEY_ACTIVE      = 'active_profile_id';
const STORAGE_KEY_OPEN_IN_TAB = 'open_in_new_tab';
const STORAGE_KEY_SYNC_MODE = SyncClient.STORAGE_KEY_SYNC_MODE;
const STORAGE_KEY_SYNC_SERVER_URL = SyncClient.STORAGE_KEY_SYNC_SERVER_URL;
const STORAGE_KEY_SYNC_API_KEY = SyncClient.STORAGE_KEY_SYNC_API_KEY;
const STORAGE_KEY_SYNC_USERNAME = SyncClient.STORAGE_KEY_SYNC_USERNAME;
const STORAGE_KEY_SYNC_TOKEN = SyncClient.STORAGE_KEY_SYNC_TOKEN;
const STORAGE_KEY_SYNC_LAST_PULL_AT = 'sync_last_pull_at';
const STORAGE_KEY_SEARCH_ENABLED = 'search_enabled';
const STORAGE_KEY_SEARCH_ENGINE  = 'search_engine';
const STORAGE_KEY_DIAL_ICON_SIZE = 'dial_icon_size';
const STORAGE_KEY_DIAL_OPACITY   = 'dial_opacity';
const STORAGE_KEY_SPLASH_DATA = 'splash_bg_data';
const STORAGE_KEY_SPLASH_ON   = 'splash_bg_enabled';
const STORAGE_KEY_SPLASH_PUBLIC_ON = 'splash_public_enabled';
const STORAGE_KEY_SPLASH_PROVIDER  = 'splash_public_provider';
const STORAGE_KEY_SPLASH_QUERY     = 'splash_public_query';
const STORAGE_KEY_SPLASH_REFRESH   = 'splash_public_refresh';
const STORAGE_KEY_SPLASH_OPACITY   = 'splash_opacity';
const STORAGE_KEY_SPLASH_OPACITY_UPDATED_AT = 'splash_opacity_updated_at';
const STORAGE_KEY_SPLASH_UNSPLASH_KEY = 'splash_unsplash_access_key';
const STORAGE_KEY_SPLASH_PUBLIC_URL = 'splash_public_cached_url';
const STORAGE_KEY_SPLASH_PUBLIC_LAST_FETCH = 'splash_public_last_fetch';
const SYNC_PULL_INTERVAL_MS = 60 * 60 * 1000;

// Letter-avatar palette (colour per first letter)
const AVATAR_COLOURS = [
  '#ef4444','#f97316','#eab308','#22c55e','#14b8a6',
  '#3b82f6','#8b5cf6','#ec4899','#6366f1','#0ea5e9',
];

// ─── State ────────────────────────────────────────────────────────────────────
let state = { profiles: [] };  // { profiles: [{ id, name, position, dials: [] }] }
let activeProfileId = null;
let openInNewTab = false;
let syncMode = 'local';
let syncServerUrl = '';
let syncApiKey = '';
let syncUsername = '';
let syncToken = '';
let syncLastPullAt = 0;
let searchEnabled = true;
let searchEngine = 'google';
let dialIconSize = 52;
let dialOpacity = 0.9;
let splashData = '';
let splashOn   = false;
let splashPublicOn = false;
let splashProvider = 'picsum';
let splashQuery = '';
let splashRefreshToken = 0;
let splashOpacity = 1;
let splashOpacityUpdatedAt = 0;
let splashUnsplashKey = '';
let splashPublicUrl = '';
let splashPublicLastFetch = 0;
let splashFetchPromise = null;
let draggedDialId = null;
let dragHoverDialId = null;
let dragHoverMode = null;
let dragHoverProfileId = null;
let draggedProfileId = null;
let dragHoverProfileOrderId = null;
let dragHoverProfileOrderMode = null;
let dragDidMove = false;
let profileDragDidMove = false;
let folderDraggedItemId = null;
let folderDragHoverItemId = null;
let folderDragHoverMode = null;
let folderDragDidMove = false;
let toastTimeoutId = null;
const modalFocusState = new Map();
let syncStatusTickId = null;
let syncStatusState = {
  message: '',
  tone: 'muted',
  updatedAt: 0,
};
let topbarSyncInProgress = false;
const renderCache = {
  profileTabsKey: '',
  dialsKey: '',
};

const PROFILE_THEME_MODE_AUTO = 'auto';
const PROFILE_THEME_MODE_LIGHT = 'light';
const PROFILE_THEME_MODE_DARK = 'dark';
const PROFILE_THEME_MODE_CUSTOM = 'custom';
const PROFILE_THEME_MODES = new Set([
  PROFILE_THEME_MODE_AUTO,
  PROFILE_THEME_MODE_LIGHT,
  PROFILE_THEME_MODE_DARK,
  PROFILE_THEME_MODE_CUSTOM,
]);
const PROFILE_THEME_COLOUR_KEYS = ['bg', 'surface', 'surface2', 'border', 'text', 'textMuted', 'accent', 'accentDark'];
const PROFILE_THEME_VAR_MAP = {
  bg: '--bg',
  surface: '--surface',
  surface2: '--surface-2',
  border: '--border',
  text: '--text',
  textMuted: '--text-muted',
  accent: '--accent',
  accentDark: '--accent-dark',
};
const PROFILE_THEME_LIGHT = {
  bg: '#edf4ff',
  surface: '#ffffffc9',
  surface2: '#eef3ff',
  border: '#cdd8f3',
  text: '#111827',
  textMuted: '#64748b',
  accent: '#0ea5a1',
  accentDark: '#0f766e',
};
const PROFILE_THEME_DARK = {
  bg: '#0a1020',
  surface: '#151c31cc',
  surface2: '#1d2740',
  border: '#30415f',
  text: '#f9fafb',
  textMuted: '#9fb0c7',
  accent: '#0ea5a1',
  accentDark: '#0f766e',
};

const SEARCH_ENGINE_META = Object.freeze({
  google: {
    label: 'Google',
    logoUrl: 'https://www.google.com/favicon.ico',
    buildUrl: q => `https://www.google.com/search?q=${q}`,
  },
  bing: {
    label: 'Bing',
    logoUrl: 'https://www.bing.com/favicon.ico',
    buildUrl: q => `https://www.bing.com/search?q=${q}`,
  },
  duckduckgo: {
    label: 'DuckDuckGo',
    logoUrl: 'https://duckduckgo.com/favicon.ico',
    buildUrl: q => `https://duckduckgo.com/?q=${q}`,
  },
  brave: {
    label: 'Brave Search',
    logoUrl: 'https://search.brave.com/favicon.ico',
    buildUrl: q => `https://search.brave.com/search?q=${q}`,
  },
});

const SEARCH_ENGINE_KEYS = Object.freeze(Object.keys(SEARCH_ENGINE_META));

function normalizeGridColumns(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isInteger(n)) return null;
  if (n < 2 || n > 12) return null;
  return n;
}

function normalizeSplashProvider(value) {
  if (value === 'unsplash' || value === 'usplash') return 'unsplash';
  return 'picsum';
}

function normalizeSplashOpacity(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 1;
  if (n < 0) return 0;
  if (n > 1) return 1;
  return Math.round(n * 100) / 100;
}

function normalizeDialIconSize(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 52;
  const clamped = Math.min(96, Math.max(32, n));
  return Math.round(clamped / 2) * 2;
}

function normalizeDialOpacity(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0.9;
  if (n < 0.4) return 0.4;
  if (n > 1) return 1;
  return Math.round(n * 100) / 100;
}

function normalizeProfileProperties(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return { ...value };
}

function getProfileProperties(profile) {
  const props = normalizeProfileProperties(profile?.properties);
  // Backward compatibility with older local state snapshots.
  if (props.grid_columns === undefined) {
    const legacy = normalizeGridColumns(profile?.grid_columns);
    if (legacy !== null) props.grid_columns = legacy;
  }
  return props;
}

function getProfileGridColumns(profile) {
  return normalizeGridColumns(getProfileProperties(profile).grid_columns);
}

function isHexColour(value) {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(value);
}

function normalizeProfileThemeMode(value) {
  if (!value || typeof value !== 'string') return PROFILE_THEME_MODE_AUTO;
  const mode = value.toLowerCase();
  return PROFILE_THEME_MODES.has(mode) ? mode : PROFILE_THEME_MODE_AUTO;
}

function normalizeProfileThemePalette(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const palette = {};
  for (const key of PROFILE_THEME_COLOUR_KEYS) {
    const colour = value[key];
    if (isHexColour(colour)) palette[key] = colour;
  }
  return palette;
}

function getProfileTheme(profile) {
  const props = getProfileProperties(profile);
  return {
    mode: normalizeProfileThemeMode(props.color_scheme_mode),
    custom: normalizeProfileThemePalette(props.color_scheme),
  };
}

function resolveProfileThemePalette(profile) {
  const theme = getProfileTheme(profile);
  if (theme.mode === PROFILE_THEME_MODE_LIGHT) return PROFILE_THEME_LIGHT;
  if (theme.mode === PROFILE_THEME_MODE_DARK) return PROFILE_THEME_DARK;
  if (theme.mode === PROFILE_THEME_MODE_CUSTOM && Object.keys(theme.custom).length > 0) {
    return theme.custom;
  }
  return null;
}

function applyProfileTheme(profile) {
  const palette = resolveProfileThemePalette(profile);
  for (const [key, cssVar] of Object.entries(PROFILE_THEME_VAR_MAP)) {
    if (palette && isHexColour(palette[key])) {
      document.documentElement.style.setProperty(cssVar, palette[key]);
    } else {
      document.documentElement.style.removeProperty(cssVar);
    }
  }
}

function applyDialIconSize() {
  document.documentElement.style.setProperty('--dial-icon-size', `${normalizeDialIconSize(dialIconSize)}px`);
}

function applyDialOpacity() {
  const opacity = normalizeDialOpacity(dialOpacity);
  document.documentElement.style.setProperty('--dial-surface-mix', `${Math.round(opacity * 100)}%`);
}

function buildSyncSettingsPayload() {
  return {
    open_in_new_tab: openInNewTab,
    search: {
      enabled: searchEnabled,
      engine: searchEngine,
    },
    dial_icon_size: normalizeDialIconSize(dialIconSize),
    dial_opacity: normalizeDialOpacity(dialOpacity),
    splash: {
      enabled: splashOn,
      public_enabled: splashPublicOn,
      provider: normalizeSplashProvider(splashProvider),
      query: splashQuery || '',
      opacity: normalizeSplashOpacity(splashOpacity),
      opacity_updated_at: Number(splashOpacityUpdatedAt) || 0,
      unsplash_access_key: splashUnsplashKey || '',
      cached_url: splashPublicUrl || '',
      cached_at: Number(splashPublicLastFetch) || 0,
    },
  };
}

async function applyServerSettings(settingsObj) {
  if (!settingsObj || typeof settingsObj !== 'object' || Array.isArray(settingsObj)) return;
  const splash = (settingsObj.splash && typeof settingsObj.splash === 'object' && !Array.isArray(settingsObj.splash))
    ? settingsObj.splash
    : null;
  const search = (settingsObj.search && typeof settingsObj.search === 'object' && !Array.isArray(settingsObj.search))
    ? settingsObj.search
    : null;

  const patch = {};
  if (typeof settingsObj.open_in_new_tab === 'boolean') {
    patch[STORAGE_KEY_OPEN_IN_TAB] = settingsObj.open_in_new_tab;
  }
  if (search) {
    if (typeof search.enabled === 'boolean') patch[STORAGE_KEY_SEARCH_ENABLED] = search.enabled;
    if (typeof search.engine === 'string' && search.engine) patch[STORAGE_KEY_SEARCH_ENGINE] = search.engine;
  }
  if (settingsObj.dial_icon_size !== undefined) {
    patch[STORAGE_KEY_DIAL_ICON_SIZE] = normalizeDialIconSize(settingsObj.dial_icon_size);
  }
  if (settingsObj.dial_opacity !== undefined) {
    patch[STORAGE_KEY_DIAL_OPACITY] = normalizeDialOpacity(settingsObj.dial_opacity);
  }
  if (splash) {
    if (typeof splash.enabled === 'boolean') patch[STORAGE_KEY_SPLASH_ON] = splash.enabled;
    if (typeof splash.public_enabled === 'boolean') patch[STORAGE_KEY_SPLASH_PUBLIC_ON] = splash.public_enabled;
    if (typeof splash.provider === 'string') patch[STORAGE_KEY_SPLASH_PROVIDER] = normalizeSplashProvider(splash.provider);
    if (typeof splash.query === 'string') patch[STORAGE_KEY_SPLASH_QUERY] = splash.query;
    const incomingOpacity = normalizeSplashOpacity(splash.opacity);
    const incomingOpacityUpdatedAt = Number(splash.opacity_updated_at) || 0;
    const localOpacityUpdatedAt = Number(splashOpacityUpdatedAt) || 0;
    if (splash.opacity !== undefined) {
      if (incomingOpacityUpdatedAt > 0) {
        if (incomingOpacityUpdatedAt >= localOpacityUpdatedAt) {
          patch[STORAGE_KEY_SPLASH_OPACITY] = incomingOpacity;
          patch[STORAGE_KEY_SPLASH_OPACITY_UPDATED_AT] = incomingOpacityUpdatedAt;
        }
      } else if (localOpacityUpdatedAt === 0) {
        // Backward compatibility for old servers that did not send a timestamp.
        patch[STORAGE_KEY_SPLASH_OPACITY] = incomingOpacity;
      }
    }
    if (typeof splash.unsplash_access_key === 'string') patch[STORAGE_KEY_SPLASH_UNSPLASH_KEY] = splash.unsplash_access_key;

    const incomingCachedAt = Number(splash.cached_at);
    const localCachedAt = Number(splashPublicLastFetch) || 0;
    const incomingHasCache = Number.isFinite(incomingCachedAt) && incomingCachedAt > 0 && typeof splash.cached_url === 'string' && !!splash.cached_url;
    const localHasCache = localCachedAt > 0 && typeof splashPublicUrl === 'string' && !!splashPublicUrl;

    // Never let stale/empty server cache wipe a newer local cache.
    if (incomingHasCache && (!localHasCache || incomingCachedAt >= localCachedAt)) {
      patch[STORAGE_KEY_SPLASH_PUBLIC_URL] = splash.cached_url;
      patch[STORAGE_KEY_SPLASH_PUBLIC_LAST_FETCH] = incomingCachedAt;
    }
  }

  if (Object.keys(patch).length > 0) {
    await chrome.storage.local.set(patch);
  }
}

// Modal edit context
let editingDialId       = null;   // null → adding new dial
let pendingIconData      = null;   // data URL for icon selected in the modal
let openFolderId         = null;
let addingToFolderId     = null;   // non-null when modal is adding/editing an item inside a folder
let editingFolderItemId  = null;   // non-null when editing an existing folder item
let profileModalMode     = 'create';
let profileModalTargetId = null;
const FOLDER_MODAL_ANIM_MS = 220;
let folderModalCloseTimeoutId = null;
const PROFILE_SWITCH_ANIM_MS = 220;
let profileSwitchAnimTimeoutId = null;
const DIAL_MODAL_ANIM_MS = 220;
let dialModalCloseTimeoutId = null;
const PROFILE_MODAL_ANIM_MS = 220;
let profileModalCloseTimeoutId = null;
const SETTINGS_DRAWER_ANIM_MS = 240;
let settingsDrawerCloseTimeoutId = null;
const CONFIRM_MODAL_ANIM_MS = 220;
let confirmModalCloseTimeoutId = null;
let confirmModalOnConfirm = null;

function isFolder(dial) {
  return dial?.type === 'folder';
}

// ─── Startup ──────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  const stored = await chromeGet([
    STORAGE_KEY_STATE,
    STORAGE_KEY_ACTIVE,
    STORAGE_KEY_OPEN_IN_TAB,
    STORAGE_KEY_SYNC_MODE,
    STORAGE_KEY_SYNC_SERVER_URL,
    STORAGE_KEY_SYNC_API_KEY,
    STORAGE_KEY_SYNC_USERNAME,
    STORAGE_KEY_SYNC_TOKEN,
    STORAGE_KEY_SYNC_LAST_PULL_AT,
    STORAGE_KEY_SEARCH_ENABLED,
    STORAGE_KEY_SEARCH_ENGINE,
    STORAGE_KEY_DIAL_ICON_SIZE,
    STORAGE_KEY_DIAL_OPACITY,
    STORAGE_KEY_SPLASH_DATA,
    STORAGE_KEY_SPLASH_ON,
    STORAGE_KEY_SPLASH_PUBLIC_ON,
    STORAGE_KEY_SPLASH_PROVIDER,
    STORAGE_KEY_SPLASH_QUERY,
    STORAGE_KEY_SPLASH_REFRESH,
    STORAGE_KEY_SPLASH_OPACITY,
    STORAGE_KEY_SPLASH_OPACITY_UPDATED_AT,
    STORAGE_KEY_SPLASH_UNSPLASH_KEY,
    STORAGE_KEY_SPLASH_PUBLIC_URL,
    STORAGE_KEY_SPLASH_PUBLIC_LAST_FETCH,
  ]);

  state         = stored[STORAGE_KEY_STATE]       || { profiles: [] };
  activeProfileId = stored[STORAGE_KEY_ACTIVE]    || null;
  openInNewTab  = stored[STORAGE_KEY_OPEN_IN_TAB] ?? false;
  syncMode = stored[STORAGE_KEY_SYNC_MODE] || 'local';
  syncServerUrl = stored[STORAGE_KEY_SYNC_SERVER_URL] || '';
  syncApiKey = stored[STORAGE_KEY_SYNC_API_KEY] || '';
  syncUsername = stored[STORAGE_KEY_SYNC_USERNAME] || '';
  syncToken = stored[STORAGE_KEY_SYNC_TOKEN] || '';
  syncLastPullAt = Number(stored[STORAGE_KEY_SYNC_LAST_PULL_AT]) || 0;
  searchEnabled = stored[STORAGE_KEY_SEARCH_ENABLED] ?? true;
  searchEngine  = stored[STORAGE_KEY_SEARCH_ENGINE] || 'google';
  dialIconSize = normalizeDialIconSize(stored[STORAGE_KEY_DIAL_ICON_SIZE] ?? 52);
  dialOpacity = normalizeDialOpacity(stored[STORAGE_KEY_DIAL_OPACITY] ?? 0.9);
  splashData    = stored[STORAGE_KEY_SPLASH_DATA] || '';
  splashOn      = stored[STORAGE_KEY_SPLASH_ON] ?? false;
  splashPublicOn = stored[STORAGE_KEY_SPLASH_PUBLIC_ON] ?? false;
  splashProvider = normalizeSplashProvider(stored[STORAGE_KEY_SPLASH_PROVIDER]);
  splashQuery = stored[STORAGE_KEY_SPLASH_QUERY] || '';
  splashRefreshToken = stored[STORAGE_KEY_SPLASH_REFRESH] || 0;
  splashOpacity = normalizeSplashOpacity(stored[STORAGE_KEY_SPLASH_OPACITY] ?? 1);
  splashOpacityUpdatedAt = Number(stored[STORAGE_KEY_SPLASH_OPACITY_UPDATED_AT]) || 0;
  splashUnsplashKey = stored[STORAGE_KEY_SPLASH_UNSPLASH_KEY] || '';
  splashPublicUrl = stored[STORAGE_KEY_SPLASH_PUBLIC_URL] || '';
  splashPublicLastFetch = Number(stored[STORAGE_KEY_SPLASH_PUBLIC_LAST_FETCH]) || 0;

  const hasSyncCredentials = syncMode === 'server'
    && !!syncServerUrl
    && !!syncApiKey
    && !!syncUsername
    && !!syncToken;
  const isSyncDue = hasSyncCredentials
    && (!syncLastPullAt || (Date.now() - syncLastPullAt) >= SYNC_PULL_INTERVAL_MS);

  renderAll();
  applyDialIconSize();
  applyDialOpacity();
  void applySplashBackground();
  updatePublicSplashRefreshButton();
  applySearchUi();
  if (syncMode === 'server' && isSyncDue) {
    setSyncStatus('Loaded cache, syncing...', false);
    const previousPullAt = syncLastPullAt;
    void loadInitialState()
      .then(() => {
        renderAll();
        void applySplashBackground();
        updatePublicSplashRefreshButton();
        applySearchUi();
        if (syncLastPullAt !== previousPullAt) {
          setSyncStatus('Sync complete', false);
        }
      })
      .catch(err => {
        setSyncStatus(`Sync error: ${err.message}`, true);
      });
  } else {
    setSyncStatus(syncMode === 'server' ? 'Server sync enabled' : 'Local only');
  }

  if (syncStatusTickId) clearInterval(syncStatusTickId);
  syncStatusTickId = setInterval(() => {
    if (syncMode === 'server') {
      renderSyncStatusChip();
    }
  }, 60000);
});

// Listen for local setting/state changes
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes[STORAGE_KEY_ACTIVE]) {
    activeProfileId = changes[STORAGE_KEY_ACTIVE].newValue || null;
    renderAll();
  }
  if (changes[STORAGE_KEY_STATE]) {
    state = changes[STORAGE_KEY_STATE].newValue || { profiles: [] };
    if (!state.profiles.find(p => p.id === activeProfileId)) {
      activeProfileId = state.profiles[0]?.id ?? null;
    }
    renderAll();
  }
  if (changes[STORAGE_KEY_OPEN_IN_TAB]) {
    openInNewTab = changes[STORAGE_KEY_OPEN_IN_TAB].newValue ?? false;
  }
  if (changes[STORAGE_KEY_SYNC_MODE] || changes[STORAGE_KEY_SYNC_SERVER_URL] || changes[STORAGE_KEY_SYNC_API_KEY] || changes[STORAGE_KEY_SYNC_USERNAME] || changes[STORAGE_KEY_SYNC_TOKEN]) {
    syncMode = (changes[STORAGE_KEY_SYNC_MODE]?.newValue) ?? syncMode;
    syncServerUrl = (changes[STORAGE_KEY_SYNC_SERVER_URL]?.newValue) ?? syncServerUrl;
    syncApiKey = (changes[STORAGE_KEY_SYNC_API_KEY]?.newValue) ?? syncApiKey;
    syncUsername = (changes[STORAGE_KEY_SYNC_USERNAME]?.newValue) ?? syncUsername;
    syncToken = (changes[STORAGE_KEY_SYNC_TOKEN]?.newValue) ?? syncToken;
    loadInitialState(true).then(() => {
      renderAll();
      setSyncStatus(syncMode === 'server' ? 'Server sync enabled' : 'Local only');
    }).catch(err => {
      setSyncStatus(`Sync error: ${err.message}`, true);
    });
  }
  if (changes[STORAGE_KEY_SYNC_LAST_PULL_AT]) {
    syncLastPullAt = Number(changes[STORAGE_KEY_SYNC_LAST_PULL_AT].newValue) || 0;
    renderSyncStatusChip();
  }
  if (changes[STORAGE_KEY_SEARCH_ENABLED]) {
    searchEnabled = changes[STORAGE_KEY_SEARCH_ENABLED].newValue ?? true;
    applySearchUi();
  }
  if (changes[STORAGE_KEY_SEARCH_ENGINE]) {
    searchEngine = changes[STORAGE_KEY_SEARCH_ENGINE].newValue || 'google';
    applySearchUi();
  }
  if (changes[STORAGE_KEY_DIAL_ICON_SIZE]) {
    dialIconSize = normalizeDialIconSize(changes[STORAGE_KEY_DIAL_ICON_SIZE].newValue ?? 52);
    applyDialIconSize();
  }
  if (changes[STORAGE_KEY_DIAL_OPACITY]) {
    dialOpacity = normalizeDialOpacity(changes[STORAGE_KEY_DIAL_OPACITY].newValue ?? 0.9);
    applyDialOpacity();
  }
  if (changes[STORAGE_KEY_SPLASH_DATA]) {
    splashData = changes[STORAGE_KEY_SPLASH_DATA].newValue || '';
    void applySplashBackground();
  }
  if (changes[STORAGE_KEY_SPLASH_ON]) {
    splashOn = changes[STORAGE_KEY_SPLASH_ON].newValue ?? false;
    void applySplashBackground();
    updatePublicSplashRefreshButton();
  }
  if (changes[STORAGE_KEY_SPLASH_PUBLIC_ON]) {
    splashPublicOn = changes[STORAGE_KEY_SPLASH_PUBLIC_ON].newValue ?? false;
    void applySplashBackground();
    updatePublicSplashRefreshButton();
  }
  if (changes[STORAGE_KEY_SPLASH_PROVIDER]) {
    splashProvider = normalizeSplashProvider(changes[STORAGE_KEY_SPLASH_PROVIDER].newValue);
    void applySplashBackground();
  }
  if (changes[STORAGE_KEY_SPLASH_QUERY]) {
    splashQuery = changes[STORAGE_KEY_SPLASH_QUERY].newValue || '';
    void applySplashBackground();
  }
  if (changes[STORAGE_KEY_SPLASH_REFRESH]) {
    splashRefreshToken = changes[STORAGE_KEY_SPLASH_REFRESH].newValue || Date.now();
    void applySplashBackground();
  }
  if (changes[STORAGE_KEY_SPLASH_OPACITY]) {
    splashOpacity = normalizeSplashOpacity(changes[STORAGE_KEY_SPLASH_OPACITY].newValue ?? 1);
    void applySplashBackground();
  }
  if (changes[STORAGE_KEY_SPLASH_OPACITY_UPDATED_AT]) {
    splashOpacityUpdatedAt = Number(changes[STORAGE_KEY_SPLASH_OPACITY_UPDATED_AT].newValue) || 0;
  }
  if (changes[STORAGE_KEY_SPLASH_UNSPLASH_KEY]) {
    splashUnsplashKey = changes[STORAGE_KEY_SPLASH_UNSPLASH_KEY].newValue || '';
    void applySplashBackground();
  }
  if (changes[STORAGE_KEY_SPLASH_PUBLIC_URL]) {
    splashPublicUrl = changes[STORAGE_KEY_SPLASH_PUBLIC_URL].newValue || '';
    void applySplashBackground();
  }
  if (changes[STORAGE_KEY_SPLASH_PUBLIC_LAST_FETCH]) {
    splashPublicLastFetch = Number(changes[STORAGE_KEY_SPLASH_PUBLIC_LAST_FETCH].newValue) || 0;
    void applySplashBackground();
  }
});

// ─── Render ───────────────────────────────────────────────────────────────────
function renderAll() {
  applyProfileTheme(getActiveProfile());
  renderProfileTabs();
  updateProfileActionButtons();
  renderDials();
}

function buildProfileTabsKey(sortedProfiles) {
  const parts = sortedProfiles.map(profile => `${profile.id}:${profile.name}:${Number(profile.position) || 0}`);
  return `${activeProfileId || ''}|${parts.join('|')}`;
}

function iconToken(value) {
  return (typeof value === 'string' && value) ? value.length : 0;
}

function buildDialsKey(profile, sortedDials) {
  if (!profile) {
    return `no-profile|active:${activeProfileId || ''}|profiles:${state.profiles.length}|drag:${draggedDialId ? 1 : 0}`;
  }
  const grid = getProfileGridColumns(profile) || 0;
  const dialsPart = sortedDials.map(dial => {
    if (isFolder(dial)) {
      const items = Array.isArray(dial.items) ? dial.items : [];
      const itemsPart = items.map(item => `${item.id}:${item.title || ''}:${item.url || ''}:${iconToken(item.icon_data)}:${item.icon_bg || ''}`).join(',');
      return `f:${dial.id}:${dial.title || ''}:${Number(dial.position) || 0}:${iconToken(dial.icon_data)}:${dial.icon_bg || ''}:[${itemsPart}]`;
    }
    return `d:${dial.id}:${dial.title || ''}:${dial.url || ''}:${Number(dial.position) || 0}:${iconToken(dial.icon_data)}:${dial.icon_bg || ''}`;
  }).join('|');
  return `profile:${profile.id}|grid:${grid}|drag:${draggedDialId ? 1 : 0}|${dialsPart}`;
}

function renderProfileTabs() {
  const nav    = document.getElementById('profile-tabs');
  const sorted = [...state.profiles].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
  const key = buildProfileTabsKey(sorted);
  if (renderCache.profileTabsKey === key) return;
  nav.innerHTML = '';

  for (const profile of sorted) {
    const btn = document.createElement('button');
    btn.className = 'profile-tab' + (profile.id === activeProfileId ? ' active' : '');
    btn.role = 'tab';
    btn.setAttribute('aria-selected', profile.id === activeProfileId);
    btn.dataset.profileId = profile.id;
    btn.draggable = true;

    const nameSpan = document.createElement('span');
    nameSpan.textContent = profile.name;

    btn.appendChild(nameSpan);

    btn.addEventListener('click', () => {
      if (profileDragDidMove) {
        profileDragDidMove = false;
        return;
      }
      switchProfile(profile.id);
    });
    btn.addEventListener('dragstart', e => handleProfileTabDragStart(e, profile.id));
    btn.addEventListener('dragend', handleProfileTabDragEnd);
    btn.addEventListener('dragover', e => handleProfileTabDragOver(e, profile.id));
    btn.addEventListener('dragleave', e => handleProfileTabDragLeave(e, profile.id));
    btn.addEventListener('drop', e => handleProfileTabDrop(e, profile.id));
    nav.appendChild(btn);
  }
  renderCache.profileTabsKey = key;
}

function updateProfileActionButtons() {
  const editBtn = document.getElementById('btn-edit-profile');
  const activeProfile = getActiveProfile();
  const hasActiveProfile = !!activeProfile;

  editBtn.disabled = !hasActiveProfile;
  editBtn.title = hasActiveProfile ? `Rename ${activeProfile.name}` : 'Rename active profile';
  editBtn.setAttribute('aria-label', hasActiveProfile ? `Rename ${activeProfile.name}` : 'Rename active profile');
}

function openSettingsDrawer() {
  const overlay = document.getElementById('settings-drawer-overlay');
  if (settingsDrawerCloseTimeoutId !== null) {
    clearTimeout(settingsDrawerCloseTimeoutId);
    settingsDrawerCloseTimeoutId = null;
  }
  overlay.classList.remove('settings-drawer-overlay--closing');
  overlay.classList.remove('hidden');
  overlay.classList.add('settings-drawer-overlay--opening');
  void overlay.offsetWidth;
  overlay.classList.remove('settings-drawer-overlay--opening');
  activateModalFocusTrap('settings-drawer-overlay', '#btn-settings-close');
}

function closeSettingsDrawer() {
  const overlay = document.getElementById('settings-drawer-overlay');
  if (overlay.classList.contains('hidden') || overlay.classList.contains('settings-drawer-overlay--closing')) return;
  overlay.classList.remove('settings-drawer-overlay--opening');
  overlay.classList.add('settings-drawer-overlay--closing');
  if (settingsDrawerCloseTimeoutId !== null) {
    clearTimeout(settingsDrawerCloseTimeoutId);
  }
  settingsDrawerCloseTimeoutId = setTimeout(() => {
    overlay.classList.add('hidden');
    overlay.classList.remove('settings-drawer-overlay--closing');
    settingsDrawerCloseTimeoutId = null;
  }, SETTINGS_DRAWER_ANIM_MS);
  releaseModalFocusTrap('settings-drawer-overlay', true);
}

function toggleSettingsDrawer() {
  const overlay = document.getElementById('settings-drawer-overlay');
  if (overlay.classList.contains('hidden')) {
    openSettingsDrawer();
    return;
  }
  closeSettingsDrawer();
}

function renderDials() {
  const grid    = document.getElementById('dial-grid');
  const profile = state.profiles.find(p => p.id === activeProfileId);
  const sorted = [...(profile?.dials || [])].sort((a, b) => a.position - b.position);
  const key = buildDialsKey(profile, sorted);
  if (renderCache.dialsKey === key) return;

  grid.innerHTML = '';
  grid.classList.toggle('dial-grid--dragging', !!draggedDialId);

  if (!grid.dataset.dragBound) {
    grid.addEventListener('dragover', handleGridDragOver);
    grid.addEventListener('drop', handleGridDrop);
    grid.addEventListener('dragleave', handleGridDragLeave);
    grid.dataset.dragBound = 'true';
  }

  if (!profile) {
    grid.style.removeProperty('grid-template-columns');
    const msg = document.createElement('div');
    msg.id = 'empty-state';
    msg.innerHTML = '<span class="empty-state__icon" aria-hidden="true">🧭</span><p>No profiles yet</p><small>Use the <strong>＋</strong> button in the top bar to create your first profile.</small>';
    grid.appendChild(msg);
    renderCache.dialsKey = key;
    return;
  }

  const gridColumns = getProfileGridColumns(profile);
  if (gridColumns) {
    grid.style.gridTemplateColumns = `repeat(${gridColumns}, minmax(0, 1fr))`;
  } else {
    grid.style.removeProperty('grid-template-columns');
  }

  if (sorted.length === 0) {
    const msg = document.createElement('div');
    msg.id = 'empty-state';
    msg.innerHTML = '<span class="empty-state__icon" aria-hidden="true">✨</span><p>No dials in this profile</p><small>Use the add card below to drop your first favorite site.</small>';
    grid.appendChild(msg);
  } else {
    for (const dial of sorted) {
      grid.appendChild(buildDialCard(dial, sorted));
    }
  }

  // "Add" card
  const addCard = document.createElement('div');
  addCard.className = 'dial-card dial-card--add';
  addCard.setAttribute('role', 'button');
  addCard.setAttribute('tabindex', '0');
  addCard.innerHTML = '<span class="dial-card__plus">＋</span><span class="dial-card__title">Add dial</span>';
  addCard.addEventListener('click',   () => openAddModal());
  addCard.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') openAddModal(); });
  grid.appendChild(addCard);
  renderCache.dialsKey = key;
}

function buildDialCard(dial, allDials) {
  const card = document.createElement('div');
  card.className = 'dial-card';
  card.dataset.dialId = dial.id;
  card.draggable = true;
  const folder = isFolder(dial);

  applyDragVisualState(card, dial.id);

  // Icon
  const iconEl = buildIcon(dial);
  card.appendChild(iconEl);

  // Title
  const title = document.createElement('span');
  title.className = 'dial-card__title';
  title.textContent = dial.title || (folder ? 'Folder' : hostname(dial.url));
  card.appendChild(title);

  if (folder) {
  }

  // Right-click actions menu
  const actions = document.createElement('div');
  actions.className = 'dial-card__actions';
  actions.addEventListener('click', e => e.stopPropagation());

  const editBtn   = document.createElement('button');
  editBtn.title   = 'Edit';
  SyncClient.setIcon(editBtn, 'edit');
  editBtn.addEventListener('click', e => { e.stopPropagation(); openEditModal(dial); });

  const deleteBtn   = document.createElement('button');
  deleteBtn.className = 'btn-delete';
  deleteBtn.title   = 'Delete';
  SyncClient.setIcon(deleteBtn, 'delete');
  deleteBtn.addEventListener('click', e => { e.stopPropagation(); confirmDeleteDial(dial); });

  actions.appendChild(editBtn);
  actions.appendChild(deleteBtn);
  card.appendChild(actions);

  card.addEventListener('contextmenu', e => {
    e.preventDefault();
    e.stopPropagation();
    const alreadyOpen = card.classList.contains('context-open');
    closeAllCardMenus();
    if (!alreadyOpen) {
      card.classList.add('context-open');
    }
  });

  card.addEventListener('dragstart', e => handleDialDragStart(e, dial.id));
  card.addEventListener('dragend', handleDialDragEnd);
  card.addEventListener('dragover', e => handleDialDragOver(e, dial.id));
  card.addEventListener('drop', e => handleDialDrop(e, dial.id));
  card.addEventListener('dragleave', e => handleDialDragLeave(e, dial.id));

  // Navigate on click
  card.addEventListener('click', () => {
    if (dragDidMove) {
      dragDidMove = false;
      return;
    }
    if (folder) {
      openFolderModal(dial.id);
      return;
    }
    if (openInNewTab) {
      window.open(dial.url, '_blank', 'noopener,noreferrer');
    } else {
      window.location.href = dial.url;
    }
  });

  return card;
}

function buildIcon(dial) {
  if (isFolder(dial)) {
    if (dial.icon_data) {
      return buildImgIcon(dial.icon_data, dial.title || 'Folder', dial.icon_bg);
    }
    return buildFolderIcon(dial);
  }
  if (dial.icon_data) {
    return buildImgIcon(dial.icon_data, dial.title || dial.url, dial.icon_bg);
  }
  return buildAvatar(dial.title || hostname(dial.url));
}

function buildImgIcon(src, alt, bgColor = null) {
  const img       = document.createElement('img');
  img.className   = 'dial-card__icon';
  img.src         = src;
  img.alt         = alt;
  img.crossOrigin = 'anonymous';
  if (bgColor) {
    img.classList.add('dial-card__icon--with-bg');
    img.style.backgroundColor = bgColor;
  }
  return img;
}

function getModalIconBackground() {
  const enabled = document.getElementById('modal-icon-bg-enabled').checked;
  const color = document.getElementById('modal-icon-bg-color').value;
  if (!enabled) return null;
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) return '#ffffff';
  return color;
}

function updateIconBgColorUi() {
  const enabled = document.getElementById('modal-icon-bg-enabled').checked;
  document.getElementById('modal-icon-bg-color').disabled = !enabled;
}

function buildAvatar(label) {
  const el          = document.createElement('div');
  el.className      = 'dial-card__avatar';
  const letter      = (label || '?')[0].toUpperCase();
  el.textContent    = letter;
  const code        = letter.charCodeAt(0);
  el.style.background = AVATAR_COLOURS[code % AVATAR_COLOURS.length];
  return el;
}

function buildFolderIcon(dial) {
  const container = document.createElement('div');
  container.className = 'dial-card__folder-grid';

  const items = Array.isArray(dial?.items) ? dial.items.slice(0, 9) : [];
  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'dial-card__avatar';
    SyncClient.setIcon(empty, 'folder');
    empty.style.background = '#0f766e';
    return empty;
  }

  const useThreeByThree = items.length > 4;
  container.classList.add(useThreeByThree ? 'dial-card__folder-grid--3' : 'dial-card__folder-grid--2');

  items.forEach(item => {
    const cell = document.createElement('div');
    cell.className = 'dial-card__folder-cell';

    if (item.icon_data) {
      const img = document.createElement('img');
      img.className = 'dial-card__folder-cell-img';
      img.src = item.icon_data;
      img.alt = item.title || item.url || 'Folder item';
      if (item.icon_bg) {
        img.classList.add('dial-card__folder-cell-img--with-bg');
        img.style.backgroundColor = item.icon_bg;
      }
      cell.appendChild(img);
    } else {
      const letterEl = document.createElement('div');
      letterEl.className = 'dial-card__folder-cell-letter';
      const letter = ((item.title || hostname(item.url)) || '?')[0].toUpperCase();
      letterEl.textContent = letter;
      if (item.icon_bg) {
        letterEl.style.background = item.icon_bg;
      } else {
        const code = letter.charCodeAt(0);
        letterEl.style.background = AVATAR_COLOURS[code % AVATAR_COLOURS.length];
      }
      cell.appendChild(letterEl);
    }
    container.appendChild(cell);
  });

  return container;
}

function closeAllCardMenus() {
  document.querySelectorAll('.dial-card.context-open').forEach(card => {
    card.classList.remove('context-open');
  });
}

function handleDialDragStart(event, dialId) {
  draggedDialId = dialId;
  dragHoverDialId = null;
  dragHoverMode = null;
  dragDidMove = false;
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', dialId);
  requestAnimationFrame(() => {
    const card = event.currentTarget;
    if (card instanceof HTMLElement) {
      card.classList.add('dial-card--dragging');
    }
    document.getElementById('dial-grid')?.classList.add('dial-grid--dragging');
  });
}

function handleDialDragEnd(event) {
  const card = event.currentTarget;
  if (card instanceof HTMLElement) {
    card.classList.remove('dial-card--dragging');
  }
  clearDialDragState();
}

function handleDialDragOver(event, targetDialId) {
  if (!draggedDialId || draggedDialId === targetDialId) return;
  event.preventDefault();
  event.stopPropagation();
  const mode = getDropMode(event);
  dragHoverDialId = targetDialId;
  dragHoverMode = mode;
  applyDragVisualState(event.currentTarget, targetDialId);
  event.dataTransfer.dropEffect = 'move';
}

function handleDialDrop(event, targetDialId) {
  if (!draggedDialId || draggedDialId === targetDialId) return;
  event.preventDefault();
  event.stopPropagation();
  const mode = getDropMode(event);
  void handleDialDropAction(draggedDialId, targetDialId, mode);
}

function handleDialDragLeave(event, targetDialId) {
  const related = event.relatedTarget;
  if (related instanceof Node && event.currentTarget instanceof Node && event.currentTarget.contains(related)) {
    return;
  }
  if (dragHoverDialId === targetDialId) {
    dragHoverDialId = null;
    dragHoverMode = null;
    applyDragVisualState(event.currentTarget, targetDialId);
  }
}

function handleGridDragOver(event) {
  if (!draggedDialId) return;
  event.preventDefault();
  if (event.target === event.currentTarget) {
    dragHoverDialId = null;
    dragHoverMode = 'append';
    event.currentTarget.classList.add('dial-grid--append');
  }
  event.dataTransfer.dropEffect = 'move';
}

function handleGridDrop(event) {
  if (!draggedDialId) return;
  if (event.target !== event.currentTarget) return;
  event.preventDefault();
  void appendDialToEnd(draggedDialId);
}

function handleGridDragLeave(event) {
  const related = event.relatedTarget;
  if (related instanceof Node && event.currentTarget instanceof Node && event.currentTarget.contains(related)) {
    return;
  }
  if (event.currentTarget instanceof HTMLElement) {
    event.currentTarget.classList.remove('dial-grid--append');
  }
}

function applyDragVisualState(card, dialId) {
  if (!(card instanceof HTMLElement)) return;
  card.classList.remove('dial-card--drop-before', 'dial-card--drop-after', 'dial-card--drop-merge');
  if (dragHoverDialId !== dialId) return;
  if (dragHoverMode === 'before') card.classList.add('dial-card--drop-before');
  if (dragHoverMode === 'after') card.classList.add('dial-card--drop-after');
  if (dragHoverMode === 'merge') card.classList.add('dial-card--drop-merge');
}

function getDropMode(event) {
  const target = event.currentTarget;
  if (!(target instanceof HTMLElement)) return 'after';
  const rect = target.getBoundingClientRect();
  const relativeX = event.clientX - rect.left;
  const ratio = rect.width > 0 ? relativeX / rect.width : 0.5;
  if (ratio < 0.25) return 'before';
  if (ratio > 0.75) return 'after';
  return 'merge';
}

async function handleDialDropAction(sourceDialId, targetDialId, mode) {
  try {
    if (mode === 'before' || mode === 'after') {
      await moveDialToTarget(sourceDialId, targetDialId, mode);
    } else {
      await mergeDialsIntoFolder(sourceDialId, targetDialId);
    }
    dragDidMove = true;
  } finally {
    clearDialDragState();
  }
}

function clearDialDragState() {
  draggedDialId = null;
  dragHoverDialId = null;
  dragHoverMode = null;
  dragHoverProfileId = null;
  const grid = document.getElementById('dial-grid');
  grid?.classList.remove('dial-grid--dragging', 'dial-grid--append');
  document.querySelectorAll('.dial-card--dragging, .dial-card--drop-before, .dial-card--drop-after, .dial-card--drop-merge').forEach(card => {
    card.classList.remove('dial-card--dragging', 'dial-card--drop-before', 'dial-card--drop-after', 'dial-card--drop-merge');
  });
  applyProfileTabDropState();
}

function applyProfileTabDropState() {
  document.querySelectorAll('.profile-tab').forEach(tab => {
    if (!(tab instanceof HTMLElement)) return;
    const profileId = tab.dataset.profileId;
    const isDialTarget = !!dragHoverProfileId && profileId === dragHoverProfileId;
    const isOrderTarget = !!dragHoverProfileOrderId && profileId === dragHoverProfileOrderId;
    tab.classList.toggle('profile-tab--drop-target', isDialTarget);
    tab.classList.toggle('profile-tab--drop-before', isOrderTarget && dragHoverProfileOrderMode === 'before');
    tab.classList.toggle('profile-tab--drop-after', isOrderTarget && dragHoverProfileOrderMode === 'after');
  });
}

function clearProfileDragState() {
  draggedProfileId = null;
  dragHoverProfileOrderId = null;
  dragHoverProfileOrderMode = null;
  document.querySelectorAll('.profile-tab--dragging').forEach(tab => tab.classList.remove('profile-tab--dragging'));
  applyProfileTabDropState();
}

function handleProfileTabDragStart(event, profileId) {
  draggedProfileId = profileId;
  dragHoverProfileOrderId = null;
  dragHoverProfileOrderMode = null;
  profileDragDidMove = false;
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', `profile:${profileId}`);
  requestAnimationFrame(() => {
    const tab = event.currentTarget;
    if (tab instanceof HTMLElement) {
      tab.classList.add('profile-tab--dragging');
    }
  });
}

function handleProfileTabDragEnd() {
  clearProfileDragState();
}

function getProfileTabDropMode(event) {
  const target = event.currentTarget;
  if (!(target instanceof HTMLElement)) return 'after';
  const rect = target.getBoundingClientRect();
  const relativeX = event.clientX - rect.left;
  const ratio = rect.width > 0 ? relativeX / rect.width : 0.5;
  return ratio < 0.5 ? 'before' : 'after';
}

function handleProfileTabDragOver(event, targetProfileId) {
  if (draggedProfileId) {
    event.preventDefault();
    event.stopPropagation();
    if (draggedProfileId === targetProfileId) {
      dragHoverProfileOrderId = null;
      dragHoverProfileOrderMode = null;
    } else {
      dragHoverProfileOrderId = targetProfileId;
      dragHoverProfileOrderMode = getProfileTabDropMode(event);
    }
    applyProfileTabDropState();
    event.dataTransfer.dropEffect = 'move';
    return;
  }

  if (!draggedDialId) return;
  event.preventDefault();
  event.stopPropagation();
  dragHoverProfileId = targetProfileId;
  applyProfileTabDropState();
  event.dataTransfer.dropEffect = 'move';
}

function handleProfileTabDragLeave(event, targetProfileId) {
  const related = event.relatedTarget;
  if (related instanceof Node && event.currentTarget instanceof Node && event.currentTarget.contains(related)) {
    return;
  }
  if (draggedProfileId && dragHoverProfileOrderId === targetProfileId) {
    dragHoverProfileOrderId = null;
    dragHoverProfileOrderMode = null;
    applyProfileTabDropState();
    return;
  }
  if (dragHoverProfileId === targetProfileId) {
    dragHoverProfileId = null;
    applyProfileTabDropState();
  }
}

function handleProfileTabDrop(event, targetProfileId) {
  if (draggedProfileId) {
    event.preventDefault();
    event.stopPropagation();
    const mode = dragHoverProfileOrderMode || getProfileTabDropMode(event);
    void moveProfileToTarget(draggedProfileId, targetProfileId, mode)
      .finally(() => {
        clearProfileDragState();
      });
    return;
  }

  if (!draggedDialId) return;
  event.preventDefault();
  event.stopPropagation();
  void moveDialToProfile(draggedDialId, targetProfileId)
    .finally(() => {
      clearDialDragState();
    });
}

async function moveProfileToTarget(sourceProfileId, targetProfileId, mode) {
  if (sourceProfileId === targetProfileId) return;

  const ordered = [...state.profiles].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
  const sourceIndex = ordered.findIndex(profile => profile.id === sourceProfileId);
  const targetIndex = ordered.findIndex(profile => profile.id === targetProfileId);
  if (sourceIndex < 0 || targetIndex < 0) return;

  const [sourceProfile] = ordered.splice(sourceIndex, 1);
  let insertIndex = ordered.findIndex(profile => profile.id === targetProfileId);
  if (insertIndex < 0) {
    ordered.push(sourceProfile);
  } else {
    if (mode === 'after') insertIndex += 1;
    ordered.splice(insertIndex, 0, sourceProfile);
  }

  ordered.forEach((profile, index) => {
    profile.position = index;
  });
  state.profiles = ordered;
  profileDragDidMove = true;
  await saveLocal();
  renderAll();
  showToast('Profile order updated', 'ok');
}

async function moveDialToProfile(sourceDialId, targetProfileId) {
  const targetProfile = state.profiles.find(p => p.id === targetProfileId);
  const sourceProfile = findProfileByDialId(sourceDialId);
  if (!targetProfile || !sourceProfile) return;

  const dialIndex = sourceProfile.dials.findIndex(d => d.id === sourceDialId);
  if (dialIndex < 0) return;

  if (sourceProfile.id === targetProfile.id) {
    activeProfileId = targetProfile.id;
    await chrome.storage.local.set({ [STORAGE_KEY_ACTIVE]: activeProfileId });
    renderAll();
    return;
  }

  const [dial] = sourceProfile.dials.splice(dialIndex, 1);
  normalizeDialPositions(sourceProfile);

  dial.profile_id = targetProfile.id;
  dial.position = targetProfile.dials.length;
  targetProfile.dials.push(dial);
  normalizeDialPositions(targetProfile);

  activeProfileId = targetProfile.id;
  dragDidMove = true;
  await saveLocal();
  renderAll();
  showToast(`Moved to ${targetProfile.name}`, 'ok');
}

async function appendDialToEnd(dialId) {
  const profile = getActiveProfile();
  if (!profile) return;
  const sorted = [...profile.dials].sort((a, b) => a.position - b.position);
  const sourceIndex = sorted.findIndex(d => d.id === dialId);
  if (sourceIndex < 0 || sourceIndex === sorted.length - 1) {
    clearDialDragState();
    return;
  }
  const [sourceDial] = sorted.splice(sourceIndex, 1);
  sorted.push(sourceDial);
  profile.dials = sorted.map((dial, index) => ({ ...dial, position: index }));
  dragDidMove = true;
  await saveLocal();
  renderAll();
  clearDialDragState();
}

async function moveDialToTarget(sourceDialId, targetDialId, mode) {
  const profile = getActiveProfile();
  if (!profile) return;
  const sorted = [...profile.dials].sort((a, b) => a.position - b.position);
  const sourceIndex = sorted.findIndex(d => d.id === sourceDialId);
  const targetIndex = sorted.findIndex(d => d.id === targetDialId);
  if (sourceIndex < 0 || targetIndex < 0) return;

  const [sourceDial] = sorted.splice(sourceIndex, 1);
  let insertIndex = sorted.findIndex(d => d.id === targetDialId);
  if (insertIndex < 0) {
    sorted.push(sourceDial);
  } else {
    if (mode === 'after') insertIndex += 1;
    sorted.splice(insertIndex, 0, sourceDial);
  }

  profile.dials = sorted.map((dial, index) => ({ ...dial, position: index }));
  await saveLocal();
  renderAll();
}

async function mergeDialsIntoFolder(sourceDialId, targetDialId) {
  const profile = getActiveProfile();
  if (!profile) return;
  const sourceDial = profile.dials.find(d => d.id === sourceDialId);
  const targetDial = profile.dials.find(d => d.id === targetDialId);
  if (!sourceDial || !targetDial) return;

  if (isFolder(sourceDial) && isFolder(targetDial)) {
    return;
  }

  if (isFolder(targetDial)) {
    if (isFolder(sourceDial)) return;
    if (!Array.isArray(targetDial.items)) targetDial.items = [];
    targetDial.items.push(convertDialToFolderItem(sourceDial));
    profile.dials = profile.dials.filter(d => d.id !== sourceDial.id);
  } else if (isFolder(sourceDial)) {
    if (!Array.isArray(sourceDial.items)) sourceDial.items = [];
    sourceDial.items.push(convertDialToFolderItem(targetDial));
    profile.dials = profile.dials.filter(d => d.id !== targetDial.id);
    sourceDial.position = targetDial.position;
  } else {
    const folderDial = {
      id: uuid(),
      profile_id: profile.id,
      type: 'folder',
      title: targetDial.title || sourceDial.title || 'Folder',
      url: '',
      position: Math.min(sourceDial.position, targetDial.position),
      icon_data: null,
      icon_bg: null,
      items: [convertDialToFolderItem(targetDial), convertDialToFolderItem(sourceDial)],
    };
    profile.dials = profile.dials.filter(d => d.id !== sourceDial.id && d.id !== targetDial.id);
    profile.dials.push(folderDial);
  }

  profile.dials = [...profile.dials]
    .sort((a, b) => a.position - b.position)
    .map((dial, index) => ({ ...dial, position: index }));

  if (openFolderId === sourceDialId || openFolderId === targetDialId) {
    openFolderId = null;
  }

  await saveLocal();
  renderAll();
}

function convertDialToFolderItem(dial) {
  return {
    id: dial.id,
    title: dial.title || '',
    url: dial.url,
    icon_data: dial.icon_data || null,
    icon_bg: dial.icon_bg || null,
  };
}

function getActiveProfile() {
  return state.profiles.find(p => p.id === activeProfileId) || null;
}

function openFolderModal(folderId) {
  if (folderModalCloseTimeoutId !== null) {
    clearTimeout(folderModalCloseTimeoutId);
    folderModalCloseTimeoutId = null;
  }
  openFolderId = folderId;
  renderFolderItems();
  const overlay = document.getElementById('folder-modal-overlay');
  overlay.classList.remove('modal-overlay--closing');
  overlay.classList.remove('hidden');
  overlay.classList.add('modal-overlay--opening');
  // Force one layout frame so opening transition starts from the initial state.
  void overlay.offsetWidth;
  overlay.classList.remove('modal-overlay--opening');
  activateModalFocusTrap('folder-modal-overlay', '#folder-add-link');
}

function closeFolderModal() {
  const overlay = document.getElementById('folder-modal-overlay');
  if (overlay.classList.contains('hidden') || overlay.classList.contains('modal-overlay--closing')) return;
  clearFolderDragState();
  const modal = document.querySelector('#folder-modal-overlay .modal--folder');
  modal?.classList.remove('folder-modal--drop-out');
  openFolderId = null;
  overlay.classList.remove('modal-overlay--opening');
  overlay.classList.add('modal-overlay--closing');
  if (folderModalCloseTimeoutId !== null) {
    clearTimeout(folderModalCloseTimeoutId);
  }
  folderModalCloseTimeoutId = setTimeout(() => {
    overlay.classList.add('hidden');
    overlay.classList.remove('modal-overlay--closing');
    folderModalCloseTimeoutId = null;
  }, FOLDER_MODAL_ANIM_MS);
  releaseModalFocusTrap('folder-modal-overlay', true);
}

function clearFolderDragState() {
  folderDraggedItemId = null;
  folderDragHoverItemId = null;
  folderDragHoverMode = null;
  const root = document.getElementById('folder-items');
  root?.querySelectorAll('.folder-tile').forEach(c => {
    c.classList.remove('folder-tile--dragging', 'folder-tile--drop-before', 'folder-tile--drop-after');
  });
  const modal = document.querySelector('#folder-modal-overlay .modal--folder');
  modal?.classList.remove('folder-modal--drop-out');
}

async function moveFolderItemOut(folderId, itemId) {
  const profile = getActiveProfile();
  if (!profile) return;
  const folder = profile.dials.find(d => d.id === folderId && isFolder(d));
  if (!folder || !Array.isArray(folder.items)) return;

  const itemIndex = folder.items.findIndex(i => i.id === itemId);
  if (itemIndex < 0) return;

  const [item] = folder.items.splice(itemIndex, 1);
  const maxPosition = profile.dials.reduce((max, dial) => {
    const pos = Number.isInteger(dial.position) ? dial.position : 0;
    return Math.max(max, pos);
  }, -1);

  profile.dials.push({
    id: String(item.id || uuid()),
    profile_id: profile.id,
    type: 'dial',
    title: String(item.title || ''),
    url: String(item.url || 'https://example.com'),
    position: maxPosition + 1,
    icon_data: item.icon_data || null,
    icon_bg: item.icon_bg || null,
  });

  folderDragDidMove = true;
  await saveLocal();
  renderAll();
  renderFolderItems();
}

function renderFolderItems() {
  const profile = getActiveProfile();
  if (!profile) return;
  const folder = profile.dials.find(d => d.id === openFolderId && isFolder(d));
  if (!folder) return;

  const items = Array.isArray(folder.items) ? folder.items : [];
  document.getElementById('folder-modal-title').textContent = folder.title || 'Folder';

  const root = document.getElementById('folder-items');
  root.innerHTML = '';

  if (!root.dataset.bound) {
    // Close open menus on background click
    root.addEventListener('click', e => {
      if (e.target === root) closeFolderTileMenus();
    });
    root.dataset.bound = 'true';
  }

  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'folder-tile-empty';
    empty.textContent = 'No links yet. Click "Add link".';
    root.appendChild(empty);
    return;
  }

  function applyFolderTileState(card, itemId) {
    card.classList.remove('folder-tile--drop-before', 'folder-tile--drop-after');
    if (folderDragHoverItemId !== itemId) return;
    if (folderDragHoverMode === 'before') card.classList.add('folder-tile--drop-before');
    if (folderDragHoverMode === 'after')  card.classList.add('folder-tile--drop-after');
  }

  items.forEach(item => {
    const card = document.createElement('div');
    card.className = 'folder-tile';
    card.dataset.itemId = item.id;
    card.draggable = true;

    // Icon
    let iconEl;
    if (item.icon_data) {
      iconEl = buildImgIcon(item.icon_data, item.title || item.url, item.icon_bg || null);
      iconEl.className = 'folder-tile__icon' + (item.icon_bg ? ' folder-tile__icon--with-bg' : '');
    } else {
      iconEl = document.createElement('div');
      iconEl.className = 'folder-tile__avatar';
      const letter = ((item.title || hostname(item.url)) || '?')[0].toUpperCase();
      iconEl.textContent = letter;
      if (item.icon_bg) {
        iconEl.style.background = item.icon_bg;
      } else {
        const code = letter.charCodeAt(0);
        iconEl.style.background = AVATAR_COLOURS[code % AVATAR_COLOURS.length];
      }
    }
    card.appendChild(iconEl);

    // Title
    const titleEl = document.createElement('span');
    titleEl.className = 'folder-tile__title';
    titleEl.textContent = item.title || hostname(item.url);
    card.appendChild(titleEl);

    // Right-click delete menu
    // Right-click actions menu (edit + delete)
    const actions = document.createElement('div');
    actions.className = 'folder-tile__actions';
    actions.addEventListener('click', e => e.stopPropagation());

    const editBtn = document.createElement('button');
    editBtn.title = 'Edit';
    SyncClient.setIcon(editBtn, 'edit');
    editBtn.addEventListener('click', e => {
      e.stopPropagation();
      closeFolderTileMenus();
      openEditFolderItemModal(folder, item);
    });

    const delBtn = document.createElement('button');
    delBtn.className = 'btn-delete';
    delBtn.title = 'Delete';
    SyncClient.setIcon(delBtn, 'delete');
    delBtn.addEventListener('click', async e => {
      e.stopPropagation();
      folder.items = folder.items.filter(i => i.id !== item.id);
      await saveLocal();
      renderFolderItems();
      renderAll();
    });

    actions.appendChild(editBtn);
    actions.appendChild(delBtn);
    card.appendChild(actions);

    card.addEventListener('contextmenu', e => {
      e.preventDefault();
      e.stopPropagation();
      const already = card.classList.contains('context-open');
      closeFolderTileMenus();
      if (!already) card.classList.add('context-open');
    });

    // Click to navigate
    card.addEventListener('click', () => {
      if (folderDragDidMove) { folderDragDidMove = false; return; }
      closeFolderTileMenus();
      if (openInNewTab) {
        window.open(item.url, '_blank', 'noopener,noreferrer');
      } else {
        window.location.href = item.url;
      }
    });

    // Drag-and-drop reordering
    card.addEventListener('dragstart', e => {
      folderDraggedItemId = item.id;
      folderDragHoverItemId = null;
      folderDragHoverMode = null;
      folderDragDidMove = false;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', item.id);
      e.dataTransfer.setData('application/x-browser-dials-folder-item', item.id);
      requestAnimationFrame(() => card.classList.add('folder-tile--dragging'));
    });

    card.addEventListener('dragend', () => {
      card.classList.remove('folder-tile--dragging');
      clearFolderDragState();
    });

    card.addEventListener('dragover', e => {
      if (!folderDraggedItemId || folderDraggedItemId === item.id) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = card.getBoundingClientRect();
      const ratio = rect.width > 0 ? (e.clientX - rect.left) / rect.width : 0.5;
      folderDragHoverItemId = item.id;
      folderDragHoverMode = ratio < 0.5 ? 'before' : 'after';
      applyFolderTileState(card, item.id);
      e.dataTransfer.dropEffect = 'move';
    });

    card.addEventListener('dragleave', e => {
      const related = e.relatedTarget;
      if (related instanceof Node && card.contains(related)) return;
      if (folderDragHoverItemId === item.id) {
        folderDragHoverItemId = null;
        folderDragHoverMode = null;
        applyFolderTileState(card, item.id);
      }
    });

    card.addEventListener('drop', async e => {
      if (!folderDraggedItemId || folderDraggedItemId === item.id) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = card.getBoundingClientRect();
      const ratio = rect.width > 0 ? (e.clientX - rect.left) / rect.width : 0.5;
      const mode = ratio < 0.5 ? 'before' : 'after';

      const currentItems = Array.isArray(folder.items) ? [...folder.items] : [];
      const fromIdx = currentItems.findIndex(i => i.id === folderDraggedItemId);
      const toIdx   = currentItems.findIndex(i => i.id === item.id);
      if (fromIdx < 0 || toIdx < 0) { clearFolderDragState(); return; }

      const [moved] = currentItems.splice(fromIdx, 1);
      const insertAt = currentItems.findIndex(i => i.id === item.id);
      currentItems.splice(mode === 'before' ? insertAt : insertAt + 1, 0, moved);
      folder.items = currentItems;
      folderDragDidMove = true;

      await saveLocal();
      renderFolderItems();
      renderAll();
      clearFolderDragState();
    });

    root.appendChild(card);
  });
}

function closeFolderTileMenus() {
  document.querySelectorAll('.folder-tile.context-open').forEach(c => c.classList.remove('context-open'));
}

function openEditFolderItemModal(folder, item) {
  addingToFolderId    = folder.id;
  editingFolderItemId = item.id;
  pendingIconData     = null;

  document.getElementById('modal-title').textContent       = 'Edit Link';
  document.getElementById('modal-save').textContent        = 'Save';
  document.getElementById('modal-title-input').value       = item.title || '';
  document.getElementById('modal-is-folder').checked       = false;
  document.getElementById('modal-url-input').value         = item.url || '';
  document.getElementById('modal-icon-input').value        = '';
  document.getElementById('modal-icon-bg-enabled').checked = !!item.icon_bg;
  document.getElementById('modal-icon-bg-color').value     = item.icon_bg || '#ffffff';
  document.getElementById('modal-folder-row').style.display = 'none';
  document.getElementById('modal-profile-group').style.display = 'none';
  updateIconBgColorUi();
  updateDialModalTypeUi();

  const preview   = document.getElementById('modal-icon-preview');
  const removeBtn = document.getElementById('modal-icon-remove');
  if (item.icon_data) {
    preview.src = item.icon_data;
    preview.classList.remove('hidden');
    removeBtn.classList.remove('hidden');
    removeBtn.dataset.dialId = '';
  } else {
    preview.classList.add('hidden');
    removeBtn.classList.add('hidden');
  }

  closeFolderModal();
  document.getElementById('modal-overlay').classList.remove('hidden');
  activateModalFocusTrap('modal-overlay', '#modal-title-input');
}

function addLinkToOpenFolder() {
  if (!openFolderId) return;
  openAddModal(openFolderId);
}

async function applySplashBackground() {
  const publicUrl = await getPublicSplashUrl();
  const selectedImage = splashPublicOn ? publicUrl : splashData;

  if (splashOn && selectedImage) {
    document.body.classList.add('splash-enabled');
    const safeData = selectedImage.replace(/"/g, '\\"');
    document.documentElement.style.setProperty('--splash-image', `url("${safeData}")`);
    const opacity = String(normalizeSplashOpacity(splashOpacity));
    document.documentElement.style.setProperty('--splash-opacity', opacity);
    document.body.style.setProperty('--splash-opacity', opacity);
  } else {
    document.body.classList.remove('splash-enabled');
    document.documentElement.style.removeProperty('--splash-image');
    document.documentElement.style.removeProperty('--splash-opacity');
    document.body.style.removeProperty('--splash-opacity');
  }
}

function updatePublicSplashRefreshButton() {
  const btn = document.getElementById('btn-splash-refresh-tab');
  if (!btn) return;
  const show = splashOn && splashPublicOn;
  btn.classList.toggle('hidden', !show);
}

async function refreshPublicSplashFromNewTab() {
  const now = Date.now();
  await chrome.storage.local.set({
    [STORAGE_KEY_SPLASH_REFRESH]: now,
    [STORAGE_KEY_SPLASH_PUBLIC_URL]: '',
    [STORAGE_KEY_SPLASH_PUBLIC_LAST_FETCH]: 0,
  });
  setSyncStatus('Refreshing background...', false);
}

async function getPublicSplashUrl() {
  if (!splashPublicOn) return '';

  const refresh = splashRefreshToken || Date.now();
  const cleanQuery = (splashQuery || '').trim().replace(/\s+/g, ',');
  const encodedQuery = encodeURIComponent(cleanQuery);
  const now = Date.now();
  const oneDayMs = 24 * 60 * 60 * 1000;
  const forceRefresh = (splashRefreshToken || 0) > (splashPublicLastFetch || 0);
  const cacheIsFresh = !!splashPublicUrl && (now - splashPublicLastFetch) < oneDayMs;

  if (!forceRefresh && cacheIsFresh) {
    return splashPublicUrl;
  }

  if (splashProvider !== 'unsplash') {
    // Picsum: generate once and cache for a day.
    let url;
    if (encodedQuery) {
      url = `https://picsum.photos/seed/${encodedQuery}-${now}/1920/1080`;
    } else {
      url = `https://picsum.photos/1920/1080?random=${now}`;
    }
    splashPublicUrl = url;
    splashPublicLastFetch = now;
    await chrome.storage.local.set({
      [STORAGE_KEY_SPLASH_PUBLIC_URL]: url,
      [STORAGE_KEY_SPLASH_PUBLIC_LAST_FETCH]: now,
    });
    return url;
  }

  if (!splashUnsplashKey) {
    setSyncStatus('Unsplash access key required', true);
    return splashPublicUrl || '';
  }

  if (!splashFetchPromise) {
    splashFetchPromise = (async () => {
      const viewportWidth = Math.max(window.innerWidth || 0, screen?.width || 0, 1920);
      const viewportHeight = Math.max(window.innerHeight || 0, screen?.height || 0, 1080);
      const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
      const targetWidth = Math.min(4096, Math.round(viewportWidth * dpr));
      const targetHeight = Math.min(4096, Math.round(viewportHeight * dpr));
      const endpoint = `https://api.unsplash.com/photos/random?orientation=landscape&query=${encodedQuery || 'random'}`;
      const resp = await fetch(endpoint, {
        method: 'GET',
        headers: {
          Authorization: `Client-ID ${splashUnsplashKey}`,
          'Accept-Version': 'v1',
        },
      });
      if (!resp.ok) {
        throw new Error(`Unsplash HTTP ${resp.status}`);
      }
      const body = await resp.json();
      const baseImageUrl = body?.urls?.raw || body?.urls?.full || body?.urls?.regular || '';
      const urlObj = baseImageUrl ? new URL(baseImageUrl) : null;
      if (urlObj) {
        urlObj.searchParams.set('w', String(targetWidth));
        urlObj.searchParams.set('h', String(targetHeight));
        urlObj.searchParams.set('fit', 'crop');
        urlObj.searchParams.set('crop', 'entropy');
        urlObj.searchParams.set('auto', 'format');
        urlObj.searchParams.set('q', '85');
      }
      const url = urlObj ? urlObj.toString() : '';
      if (!url) throw new Error('Unsplash response missing image URL');

      splashPublicUrl = url;
      splashPublicLastFetch = now;
      await chrome.storage.local.set({
        [STORAGE_KEY_SPLASH_PUBLIC_URL]: url,
        [STORAGE_KEY_SPLASH_PUBLIC_LAST_FETCH]: now,
      });
      return url;
    })()
      .catch(err => {
        setSyncStatus(`Unsplash failed: ${err.message}`, true);
        return splashPublicUrl || '';
      })
      .finally(() => {
        splashFetchPromise = null;
      });
  }

  return splashFetchPromise;
}

// ─── Profile actions ──────────────────────────────────────────────────────────
function switchProfile(id) {
  if (id === activeProfileId) return;
  activeProfileId = id;
  chrome.storage.local.set({ [STORAGE_KEY_ACTIVE]: id });
  renderAll();
  animateProfileSwitch();
}

function animateProfileSwitch() {
  const grid = document.getElementById('dial-grid');
  if (!(grid instanceof HTMLElement)) return;

  grid.classList.remove('dial-grid--profile-switch-in');
  // Force a reflow so re-adding the class always retriggers the keyframe.
  void grid.offsetWidth;
  grid.classList.add('dial-grid--profile-switch-in');

  if (profileSwitchAnimTimeoutId !== null) {
    clearTimeout(profileSwitchAnimTimeoutId);
  }
  profileSwitchAnimTimeoutId = setTimeout(() => {
    grid.classList.remove('dial-grid--profile-switch-in');
    profileSwitchAnimTimeoutId = null;
  }, PROFILE_SWITCH_ANIM_MS);
}

function openAddProfileModal() {
  if (profileModalCloseTimeoutId !== null) {
    clearTimeout(profileModalCloseTimeoutId);
    profileModalCloseTimeoutId = null;
  }
  profileModalMode = 'create';
  profileModalTargetId = null;
  document.getElementById('profile-modal-title').textContent = 'New Profile';
  document.getElementById('profile-modal-save').textContent = 'Create';
  document.getElementById('profile-name-input').value = '';
  const overlay = document.getElementById('profile-modal-overlay');
  overlay.classList.remove('modal-overlay--closing');
  overlay.classList.remove('hidden');
  overlay.classList.add('modal-overlay--opening');
  void overlay.offsetWidth;
  overlay.classList.remove('modal-overlay--opening');
  activateModalFocusTrap('profile-modal-overlay', '#profile-name-input');
}

function openRenameProfileModal(profile) {
  if (!profile) return;
  if (profileModalCloseTimeoutId !== null) {
    clearTimeout(profileModalCloseTimeoutId);
    profileModalCloseTimeoutId = null;
  }
  profileModalMode = 'rename';
  profileModalTargetId = profile.id;
  document.getElementById('profile-modal-title').textContent = 'Rename Profile';
  document.getElementById('profile-modal-save').textContent = 'Save';
  document.getElementById('profile-name-input').value = profile.name || '';
  const overlay = document.getElementById('profile-modal-overlay');
  overlay.classList.remove('modal-overlay--closing');
  overlay.classList.remove('hidden');
  overlay.classList.add('modal-overlay--opening');
  void overlay.offsetWidth;
  overlay.classList.remove('modal-overlay--opening');
  activateModalFocusTrap('profile-modal-overlay', '#profile-name-input');
}

function closeProfileModal() {
  const overlay = document.getElementById('profile-modal-overlay');
  if (overlay.classList.contains('hidden') || overlay.classList.contains('modal-overlay--closing')) return;
  overlay.classList.remove('modal-overlay--opening');
  overlay.classList.add('modal-overlay--closing');
  if (profileModalCloseTimeoutId !== null) {
    clearTimeout(profileModalCloseTimeoutId);
  }
  profileModalCloseTimeoutId = setTimeout(() => {
    overlay.classList.add('hidden');
    overlay.classList.remove('modal-overlay--closing');
    profileModalCloseTimeoutId = null;
  }, PROFILE_MODAL_ANIM_MS);
  profileModalMode = 'create';
  profileModalTargetId = null;
  releaseModalFocusTrap('profile-modal-overlay', true);
}

async function createProfile(name) {
  const trimmed = name.trim();
  if (!trimmed) return;

  const newProfile = {
    id:       uuid(),
    name:     trimmed,
    position: state.profiles.length,
    properties: {},
    dials:    [],
  };

  state.profiles.push(newProfile);
  activeProfileId = newProfile.id;
  await saveLocal();
  renderAll();
  showToast('Profile created', 'ok');
}

async function renameProfile(profileId, nextName) {
  const profile = state.profiles.find(p => p.id === profileId);
  if (!profile) return;
  const trimmed = nextName.trim();
  if (!trimmed || trimmed === profile.name) return;
  profile.name = trimmed;
  await saveLocal();
  renderAll();
  showToast('Profile renamed', 'ok');
}

async function saveProfileFromModal() {
  const nameInput = document.getElementById('profile-name-input');
  const name = nameInput.value.trim();
  if (!name) {
    nameInput.focus();
    return;
  }

  if (profileModalMode === 'rename' && profileModalTargetId) {
    await renameProfile(profileModalTargetId, name);
    closeProfileModal();
    return;
  }

  await createProfile(name);
  closeProfileModal();
}

async function confirmDeleteProfile(profile) {
  if (!profile) return;
  const profileIndex = state.profiles.findIndex(p => p.id === profile.id);
  if (profileIndex < 0) return;
  const snapshot = structuredClone(profile);
  const previousActiveProfileId = activeProfileId;
  const dialCount = Array.isArray(profile.dials) ? profile.dials.length : 0;
  const message = `Delete profile "${profile.name}" and ${dialCount} dial${dialCount === 1 ? '' : 's'}?`;

  const confirmed = await openConfirmModal({
    title: 'Delete profile',
    message,
    confirmLabel: 'Delete profile',
  });
  if (!confirmed) return;

  state.profiles = state.profiles.filter(p => p.id !== profile.id);
  state.profiles.forEach((item, idx) => {
    item.position = idx;
  });
  if (activeProfileId === profile.id) {
    activeProfileId = state.profiles[0]?.id ?? null;
  }
  await saveLocal();
  renderAll();

  showToast('Profile deleted', 'ok', {
    actionLabel: 'Undo',
    onAction: async () => {
      if (state.profiles.some(p => p.id === snapshot.id)) return;
      const insertAt = Math.max(0, Math.min(profileIndex, state.profiles.length));
      state.profiles.splice(insertAt, 0, snapshot);
      state.profiles.forEach((item, idx) => {
        item.position = idx;
      });
      activeProfileId = previousActiveProfileId === snapshot.id ? snapshot.id : (activeProfileId || snapshot.id);
      await saveLocal();
      renderAll();
      showToast('Profile restored', 'ok');
    },
  });
}

// ─── Dial actions ─────────────────────────────────────────────────────────────
function openAddModal(folderId = null) {
  if (dialModalCloseTimeoutId !== null) {
    clearTimeout(dialModalCloseTimeoutId);
    dialModalCloseTimeoutId = null;
  }
  editingDialId    = null;
  addingToFolderId = folderId || null;
  pendingIconData  = null;
  document.getElementById('modal-title').textContent       = folderId ? 'Add Link' : 'Add Dial';
  document.getElementById('modal-save').textContent        = 'Add';
  document.getElementById('modal-title-input').value       = '';
  document.getElementById('modal-is-folder').checked       = false;
  document.getElementById('modal-url-input').value         = '';
  document.getElementById('modal-icon-input').value        = '';
  document.getElementById('modal-icon-bg-enabled').checked = false;
  document.getElementById('modal-icon-bg-color').value     = '#ffffff';
  document.getElementById('modal-icon-preview').classList.add('hidden');
  document.getElementById('modal-icon-remove').classList.add('hidden');
  // Hide the "Create as folder" row when adding an item inside a folder
  document.getElementById('modal-folder-row').style.display = folderId ? 'none' : '';
  document.getElementById('modal-profile-group').style.display = folderId ? 'none' : '';
  populateModalProfileSelect(activeProfileId);
  updateIconBgColorUi();
  updateDialModalTypeUi();
  if (folderId) closeFolderModal();
  const overlay = document.getElementById('modal-overlay');
  overlay.classList.remove('modal-overlay--closing');
  overlay.classList.remove('hidden');
  overlay.classList.add('modal-overlay--opening');
  void overlay.offsetWidth;
  overlay.classList.remove('modal-overlay--opening');
  activateModalFocusTrap('modal-overlay', '#modal-url-input');
}

function openEditModal(dial) {
  if (dialModalCloseTimeoutId !== null) {
    clearTimeout(dialModalCloseTimeoutId);
    dialModalCloseTimeoutId = null;
  }
  editingDialId   = dial.id;
  pendingIconData = null;
  document.getElementById('modal-title').textContent       = 'Edit Dial';
  document.getElementById('modal-save').textContent        = 'Save';
  document.getElementById('modal-title-input').value       = dial.title || '';
  document.getElementById('modal-is-folder').checked       = isFolder(dial);
  document.getElementById('modal-url-input').value         = dial.url || '';
  document.getElementById('modal-icon-input').value        = '';
  document.getElementById('modal-icon-bg-enabled').checked = !!dial.icon_bg;
  document.getElementById('modal-icon-bg-color').value = dial.icon_bg || '#ffffff';
  document.getElementById('modal-profile-group').style.display = '';
  const sourceProfile = findProfileByDialId(dial.id);
  populateModalProfileSelect(sourceProfile?.id || activeProfileId);
  updateIconBgColorUi();
  updateDialModalTypeUi();

  const preview = document.getElementById('modal-icon-preview');
  const removeBtn = document.getElementById('modal-icon-remove');
  if (dial.icon_data) {
    preview.src = dial.icon_data;
    preview.classList.remove('hidden');
    removeBtn.classList.remove('hidden');
    removeBtn.dataset.dialId = dial.id;
  } else {
    preview.classList.add('hidden');
    removeBtn.classList.add('hidden');
  }

  const overlay = document.getElementById('modal-overlay');
  overlay.classList.remove('modal-overlay--closing');
  overlay.classList.remove('hidden');
  overlay.classList.add('modal-overlay--opening');
  void overlay.offsetWidth;
  overlay.classList.remove('modal-overlay--opening');
  activateModalFocusTrap('modal-overlay', '#modal-title-input');
}

function closeModal() {
  const overlay = document.getElementById('modal-overlay');
  if (overlay.classList.contains('hidden') || overlay.classList.contains('modal-overlay--closing')) return;
  overlay.classList.remove('modal-overlay--opening');
  overlay.classList.add('modal-overlay--closing');
  if (dialModalCloseTimeoutId !== null) {
    clearTimeout(dialModalCloseTimeoutId);
  }
  dialModalCloseTimeoutId = setTimeout(() => {
    overlay.classList.add('hidden');
    overlay.classList.remove('modal-overlay--closing');
    dialModalCloseTimeoutId = null;
  }, DIAL_MODAL_ANIM_MS);
  releaseModalFocusTrap('modal-overlay', true);
  editingDialId   = null;
  pendingIconData = null;
  editingFolderItemId = null;
  document.getElementById('modal-folder-row').style.display = '';
  document.getElementById('modal-profile-group').style.display = '';
  const wasAddingToFolder = addingToFolderId;
  addingToFolderId = null;
  if (wasAddingToFolder) openFolderModal(wasAddingToFolder);
}

function updateDialModalTypeUi() {
  const folderMode = document.getElementById('modal-is-folder').checked;
  document.getElementById('modal-url-group').style.display = folderMode ? 'none' : 'block';
}

function normalizeDialPositions(profile) {
  if (!profile || !Array.isArray(profile.dials)) return;
  profile.dials = profile.dials
    .sort((a, b) => (Number(a.position) || 0) - (Number(b.position) || 0))
    .map((dial, index) => ({ ...dial, position: index }));
}

function findProfileByDialId(dialId) {
  for (const profile of state.profiles) {
    if (profile.dials?.some(dial => dial.id === dialId)) {
      return profile;
    }
  }
  return null;
}

function populateModalProfileSelect(selectedProfileId = activeProfileId) {
  const select = document.getElementById('modal-profile-select');
  if (!(select instanceof HTMLSelectElement)) return;

  const sortedProfiles = [...state.profiles].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
  const fallbackProfileId = sortedProfiles[0]?.id || '';
  const targetProfileId = selectedProfileId || fallbackProfileId;

  select.innerHTML = '';
  for (const profile of sortedProfiles) {
    const option = document.createElement('option');
    option.value = profile.id;
    option.textContent = profile.name || 'Profile';
    select.appendChild(option);
  }

  if (targetProfileId) {
    select.value = targetProfileId;
  }
}

async function saveDial() {
  const wasEditingDial = !!editingDialId;
  // ── Adding a link inside a folder ─────────────────────────────────────────
  if (addingToFolderId) {
    const wasEditingFolderItem = !!editingFolderItemId;
    const urlEl  = document.getElementById('modal-url-input');
    const rawUrl = urlEl.value.trim();
    if (!rawUrl) { urlEl.focus(); return; }
    let cleanUrl;
    try {
      const u = new URL(rawUrl.startsWith('http') ? rawUrl : 'https://' + rawUrl);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('bad protocol');
      cleanUrl = u.href;
    } catch {
      urlEl.setCustomValidity('Enter a valid http/https URL');
      urlEl.reportValidity();
      return;
    }
    urlEl.setCustomValidity('');

    const title        = document.getElementById('modal-title-input').value.trim();
    const iconBgColor  = getModalIconBackground();
    const iconDataForSave = pendingIconData;
    const profile      = getActiveProfile();
    if (!profile) return;
    const folder = profile.dials.find(d => d.id === addingToFolderId && isFolder(d));
    if (!folder) { closeModal(); return; }
    if (!Array.isArray(folder.items)) folder.items = [];

    if (editingFolderItemId) {
      // Edit existing folder item
      const item = folder.items.find(i => i.id === editingFolderItemId);
      if (item) {
        item.title   = title;
        item.url     = cleanUrl;
        item.icon_bg = iconBgColor;
        // null  → no change; ''    → explicitly removed; string → new image
        if (iconDataForSave === '') item.icon_data = null;
        else if (iconDataForSave !== null) item.icon_data = iconDataForSave;
        // Auto-fetch favicon once if still no icon
        if (!item.icon_data) item.icon_data = await fetchFaviconAsDataUrl(cleanUrl);
      }
    } else {
      // Add new folder item — auto-fetch favicon if no icon was provided
      const autoFavicon = iconDataForSave ? null : await fetchFaviconAsDataUrl(cleanUrl);
      folder.items.push({
        id:        uuid(),
        title,
        url:       cleanUrl,
        icon_data: iconDataForSave || autoFavicon,
        icon_bg:   iconBgColor,
      });
    }

    closeModal(); // reopens the folder modal
    await saveLocal();
    renderAll();
    showToast(wasEditingFolderItem ? 'Folder link updated' : 'Link added to folder', 'ok');
    return;
  }

  // ── Normal dial / folder dial ──────────────────────────────────────────────
  const titleEl = document.getElementById('modal-title-input');
  const urlEl   = document.getElementById('modal-url-input');
  const iconBgColor = getModalIconBackground();
  const folderMode = document.getElementById('modal-is-folder').checked;
  const title   = titleEl.value.trim();
  const rawUrl  = urlEl.value.trim();

  let cleanUrl;
  if (!folderMode) {
    if (!rawUrl) { urlEl.focus(); return; }
    try {
      const u = new URL(rawUrl.startsWith('http') ? rawUrl : 'https://' + rawUrl);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('bad protocol');
      cleanUrl = u.href;
    } catch {
      urlEl.setCustomValidity('Enter a valid http/https URL');
      urlEl.reportValidity();
      return;
    }
  }
  urlEl.setCustomValidity('');

  const selectedProfileId = document.getElementById('modal-profile-select').value || activeProfileId;
  const targetProfile = state.profiles.find(p => p.id === selectedProfileId);
  if (!targetProfile) return;

  if (editingDialId) {
    // Edit existing
    const sourceProfile = findProfileByDialId(editingDialId);
    const dial = sourceProfile?.dials?.find(d => d.id === editingDialId);
    if (!sourceProfile || !dial) return;
    dial.type = folderMode ? 'folder' : 'dial';
    dial.title = title;
    dial.icon_bg = iconBgColor;
    if (folderMode) {
      dial.url = '';
      if (!Array.isArray(dial.items)) dial.items = [];
    } else {
      dial.url = cleanUrl;
      delete dial.items;
    }

    if (sourceProfile.id !== targetProfile.id) {
      sourceProfile.dials = sourceProfile.dials.filter(d => d.id !== dial.id);
      normalizeDialPositions(sourceProfile);
      dial.profile_id = targetProfile.id;
      dial.position = targetProfile.dials.length;
      targetProfile.dials.push(dial);
      normalizeDialPositions(targetProfile);
    }
  } else {
    // Add new
    const newDial = {
      id:        uuid(),
      profile_id: targetProfile.id,
      type:      folderMode ? 'folder' : 'dial',
      title,
      url:       folderMode ? '' : cleanUrl,
      position:  targetProfile.dials.length,
      icon_data: null,
      icon_bg: iconBgColor,
    };
    if (folderMode) {
      newDial.items = [];
    }
    targetProfile.dials.push(newDial);
    normalizeDialPositions(targetProfile);
    editingDialId = newDial.id;
  }

  const dialIdForIcon = editingDialId;
  const iconDataForSave = pendingIconData;
  closeModal();

  if (iconDataForSave && dialIdForIcon) {
    for (const profileItem of state.profiles) {
      const dial = profileItem.dials.find(d => d.id === dialIdForIcon);
      if (dial) {
        dial.icon_data = iconDataForSave;
        break;
      }
    }
  } else if (iconDataForSave === null && !folderMode && dialIdForIcon && cleanUrl) {
    // No icon manually set – auto-fetch favicon once on save
    for (const profileItem of state.profiles) {
      const dial = profileItem.dials.find(d => d.id === dialIdForIcon);
      if (dial && !dial.icon_data) {
        dial.icon_data = await fetchFaviconAsDataUrl(cleanUrl);
        break;
      }
    }
  }

  await saveLocal();
  renderAll();
  if (folderMode) {
    showToast(wasEditingDial ? 'Folder updated' : 'Folder created', 'ok');
  } else {
    showToast(wasEditingDial ? 'Dial updated' : 'Dial added', 'ok');
  }
}

async function confirmDeleteDial(dial) {
  if (!dial) return;
  const profile = findProfileByDialId(dial.id);
  if (!profile) return;
  const dialIndex = profile.dials.findIndex(item => item.id === dial.id);
  if (dialIndex < 0) return;
  const snapshot = structuredClone(profile.dials[dialIndex]);

  const confirmed = await openConfirmModal({
    title: 'Delete dial',
    message: `Delete "${dial.title || dial.url}"?`,
    confirmLabel: 'Delete dial',
  });
  if (!confirmed) return;

  profile.dials.splice(dialIndex, 1);
  normalizeDialPositions(profile);
  await saveLocal();
  renderAll();

  showToast('Dial deleted', 'ok', {
    actionLabel: 'Undo',
    onAction: async () => {
      const targetProfile = state.profiles.find(p => p.id === profile.id);
      if (!targetProfile) return;
      if (targetProfile.dials.some(item => item.id === snapshot.id)) return;
      const insertAt = Math.max(0, Math.min(dialIndex, targetProfile.dials.length));
      targetProfile.dials.splice(insertAt, 0, snapshot);
      normalizeDialPositions(targetProfile);
      await saveLocal();
      renderAll();
      showToast('Dial restored', 'ok');
    },
  });
}

async function handleRemoveIcon(dialId) {
  const profile = state.profiles.find(p => p.id === activeProfileId);
  if (!profile) return;
  const dial = profile.dials.find(d => d.id === dialId);
  if (!dial) return;

  dial.icon_data = null;
  await saveLocal();
  closeModal();
  renderAll();
  showToast('Icon removed', 'ok');
}

async function saveLocal() {
  debug('saveLocal called', { syncMode, dials: state.profiles.reduce((sum, p) => sum + p.dials.length, 0) });
  if (syncMode === 'server') {
    try {
      debug('Pushing state to server...');
      await pushStateToServer();
      debug('State pushed to server successfully');
    } catch (err) {
      debug('Server push failed:', err.message);
      setSyncStatus(`Sync failed: ${err.message}`, true);
    }
  }
  try {
    await chrome.storage.local.set({
      [STORAGE_KEY_STATE]:  state,
      [STORAGE_KEY_ACTIVE]: activeProfileId,
    });
    debug('State saved to local storage');
  } catch (err) {
    debug('Local save failed:', err.message);
    setSyncStatus(`Failed to save: ${err.message}`, true);
  }
}

async function loadInitialState(forcePull = false) {
  debug('loadInitialState called', { forcePull, syncMode, syncLastPullAt });
  if (syncMode === 'server') {
    if (!syncServerUrl || !syncApiKey || !syncUsername || !syncToken) {
      debug('Server mode incomplete - missing credentials');
      setSyncStatus('Log in to server sync in Settings.', true);
      return;
    }
    const now = Date.now();
    const shouldPull = forcePull || !syncLastPullAt || (now - syncLastPullAt) >= SYNC_PULL_INTERVAL_MS;
    debug('Server sync check', { forcePull, shouldPull, timeSinceLastPull: now - syncLastPullAt, interval: SYNC_PULL_INTERVAL_MS });
    if (!shouldPull) {
      if (!state.profiles.find(p => p.id === activeProfileId)) {
        activeProfileId = state.profiles[0]?.id ?? null;
      }
      return;
    }
    try {
      debug('Fetching state from server...');
      const syncBundle = await fetchServerState();
      debug('Server state received', { profileCount: syncBundle.profiles?.length, hasSettings: !!syncBundle.settings });
      const serverProfiles = Array.isArray(syncBundle?.profiles) ? syncBundle.profiles : [];
      state = normalizeServerProfiles(serverProfiles);
      await applyServerSettings(syncBundle?.settings);
      syncLastPullAt = now;
      debug('State updated from server', { profiles: state.profiles.length });
      if (!state.profiles.find(p => p.id === activeProfileId)) {
        activeProfileId = state.profiles[0]?.id ?? null;
      }
      await chrome.storage.local.set({
        [STORAGE_KEY_STATE]: state,
        [STORAGE_KEY_ACTIVE]: activeProfileId,
        [STORAGE_KEY_SYNC_LAST_PULL_AT]: syncLastPullAt,
      });
      return;
    } catch (err) {
      debug('Server sync failed, using cache:', err.message);
      if (err.message.includes('401') || err.message.includes('403')) {
        syncToken = '';
        setSyncStatus('Session expired — log in again in Settings.', true);
      } else {
        setSyncStatus(`Sync unavailable, using cache: ${err.message}`, true);
      }
    }
  } else {
    debug('Local mode - skipping server sync');
  }

  if (!state.profiles.find(p => p.id === activeProfileId)) {
    activeProfileId = state.profiles[0]?.id ?? null;
  }
}

function normalizeServerProfiles(rawProfiles) {
  if (!Array.isArray(rawProfiles)) return { profiles: [] };
  return {
    profiles: rawProfiles.map((profile, pIdx) => {
      const profileId = String(profile.id || uuid());
      const dials = Array.isArray(profile.dials) ? profile.dials : [];
      return {
        id: profileId,
        name: String(profile.name || 'Profile'),
        position: Number.isInteger(profile.position) ? profile.position : pIdx,
        properties: (() => {
          const fromServer = normalizeProfileProperties(profile.properties);
          if (typeof profile.properties_json === 'string' && profile.properties_json.trim()) {
            try {
              const parsed = JSON.parse(profile.properties_json);
              if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                Object.assign(fromServer, parsed);
              }
            } catch {
              // Ignore malformed server properties_json.
            }
          }
          const localProfile = state.profiles.find(p => p.id === profileId);
          const localProps = getProfileProperties(localProfile);
          const merged = { ...localProps, ...fromServer };
          const legacyGrid = normalizeGridColumns(profile.grid_columns);
          if (legacyGrid !== null && merged.grid_columns === undefined) {
            merged.grid_columns = legacyGrid;
          }
          return merged;
        })(),
        dials: dials.map((dial, dIdx) => {
          const settings = parseDialSettings(dial.settings_json, dial.settings);
          const iconBg = typeof settings.icon_bg === 'string' ? settings.icon_bg : null;
          const dialId = String(dial.id || uuid());
          // Icons are stored locally only (not synced to server), so preserve
          // any icon_data that was saved in the local state for this dial.
          let localIconData = null;
          for (const localProfile of state.profiles) {
            const localDial = localProfile.dials?.find(d => d.id === dialId);
            if (localDial?.icon_data) {
              localIconData = localDial.icon_data;
              break;
            }
          }

          // Reconstruct folders that were encoded with a sentinel URL on push.
          if (settings._type === 'folder') {
            const rawItems = Array.isArray(settings._items) ? settings._items : [];
            const folderIconData = (typeof settings.icon_data === 'string' && settings.icon_data)
              ? settings.icon_data
              : localIconData;
            const localFolder = (() => {
              for (const lp of state.profiles) {
                const f = lp.dials?.find(d => d.id === dialId && isFolder(d));
                if (f) return f;
              }
              return null;
            })();
            return {
              id: dialId,
              profile_id: profileId,
              type: 'folder',
              title: String(dial.title || ''),
              url: '',
              position: Number.isInteger(dial.position) ? dial.position : dIdx,
              icon_data: folderIconData,
              icon_bg: typeof settings.icon_bg === 'string' ? settings.icon_bg : null,
              items: rawItems.map(item => {
                const itemId = String(item.id || uuid());
                // Preserve locally stored icon_data for folder items
                const localItem = localFolder?.items?.find(i => i.id === itemId);
                const incomingItemIconData = (typeof item.icon_data === 'string' && item.icon_data)
                  ? item.icon_data
                  : null;
                return {
                  id: itemId,
                  title: String(item.title || ''),
                  url: String(item.url || 'https://example.com'),
                  icon_data: incomingItemIconData || localItem?.icon_data || null,
                  icon_bg: item.icon_bg || null,
                };
              }),
            };
          }

          const dialIconData = (typeof settings.icon_data === 'string' && settings.icon_data)
            ? settings.icon_data
            : localIconData;

          return {
            id: dialId,
            profile_id: profileId,
            type: 'dial',
            title: String(dial.title || ''),
            url: String(dial.url || 'https://example.com'),
            position: Number.isInteger(dial.position) ? dial.position : dIdx,
            icon_data: dialIconData,
            icon_bg: iconBg,
            settings,
          };
        }),
      };
    }),
  };
}

function toServerProfiles(localState) {
  const profiles = Array.isArray(localState?.profiles) ? localState.profiles : [];
  return profiles.map(profile => ({
    id: String(profile.id),
    name: String(profile.name || 'Profile'),
    position: Number.isInteger(profile.position) ? profile.position : 0,
    properties: getProfileProperties(profile),
    properties_json: JSON.stringify(getProfileProperties(profile)),
    dials: (Array.isArray(profile.dials) ? profile.dials : [])
      .filter(dial => isFolder(dial) || (typeof dial.url === 'string' && dial.url))
      .map((dial, idx) => {
        if (isFolder(dial)) {
          // Encode folders using a sentinel URL so the server stores them.
          // The full folder data lives in settings_json and is restored on pull.
          const items = Array.isArray(dial.items) ? dial.items : [];
          return {
            id: String(dial.id),
            title: String(dial.title || ''),
            url: 'https://folder.placeholder/',
            position: Number.isInteger(dial.position) ? dial.position : idx,
            settings_json: JSON.stringify({
              ...buildDialSettingsPayload(dial),
              _type: 'folder',
              _items: items.map(item => ({
                id: String(item.id),
                title: String(item.title || ''),
                url: String(item.url || ''),
                icon_data: (typeof item.icon_data === 'string' && item.icon_data) ? item.icon_data : null,
                icon_bg: item.icon_bg || null,
              })),
            }),
          };
        }
        return {
          id: String(dial.id),
          title: String(dial.title || ''),
          url: String(dial.url),
          position: Number.isInteger(dial.position) ? dial.position : idx,
          settings_json: JSON.stringify(buildDialSettingsPayload(dial)),
        };
      }),
  }));
}

function parseDialSettings(settingsJson, settingsObj) {
  const fromObj = (settingsObj && typeof settingsObj === 'object' && !Array.isArray(settingsObj))
    ? { ...settingsObj }
    : {};
  if (typeof settingsJson !== 'string' || !settingsJson.trim()) {
    return fromObj;
  }
  try {
    const parsed = JSON.parse(settingsJson);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { ...fromObj, ...parsed };
    }
  } catch {
    // Ignore malformed settings_json and keep defaults.
  }
  return fromObj;
}

function buildDialSettingsPayload(dial) {
  const payload = (dial.settings && typeof dial.settings === 'object' && !Array.isArray(dial.settings))
    ? { ...dial.settings }
    : {};
  if (typeof dial.icon_data === 'string' && dial.icon_data) {
    payload.icon_data = dial.icon_data;
  }
  if (typeof dial.icon_bg === 'string' && dial.icon_bg) {
    payload.icon_bg = dial.icon_bg;
  }
  return payload;
}

async function fetchServerState() {
  debug('fetchServerState - connecting to', syncServerUrl);
  const resp = await fetch(`${syncServerUrl}/api/sync`, {
    method: 'GET',
    headers: SyncClient.authHeaders({ apiKey: syncApiKey, token: syncToken }),
  });
  if (!resp.ok) {
    debug('Server returned HTTP', resp.status);
    if (resp.status === 401 || resp.status === 403) {
      await SyncClient.clearSession();
    }
    throw new Error(`HTTP ${resp.status}`);
  }
  const body = await resp.json();
  if (Array.isArray(body)) {
    // Backward-compatible shape from older servers
    debug('Server returned legacy array format');
    return { profiles: body, settings: null };
  }
  debug('Server returned new format');
  return {
    profiles: Array.isArray(body?.profiles) ? body.profiles : [],
    settings: (body?.settings && typeof body.settings === 'object' && !Array.isArray(body.settings))
      ? body.settings
      : null,
  };
}

async function pushStateToServer() {
  const payload = {
    profiles: toServerProfiles(state),
    settings: buildSyncSettingsPayload(),
  };
  const resp = await fetch(`${syncServerUrl}/api/sync`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...SyncClient.authHeaders({ apiKey: syncApiKey, token: syncToken }),
    },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) {
    if (resp.status === 401 || resp.status === 403) {
      await SyncClient.clearSession();
    }
    throw new Error(`HTTP ${resp.status}`);
  }
  setSyncStatus('Synced', false);
}

// ─── UI helpers ───────────────────────────────────────────────────────────────
function setSyncStatus(msg, isError = false) {
  syncStatusState = {
    message: msg || '',
    tone: isError ? 'err' : (syncMode === 'server' ? 'ok' : 'muted'),
    updatedAt: Date.now(),
  };
  renderSyncStatusChip();
  if (msg && isError) {
    showToast(msg, 'err');
  }
}

function formatRelativeTime(timestamp) {
  if (!timestamp) return 'never';
  const deltaMs = Math.max(0, Date.now() - Number(timestamp));
  const mins = Math.floor(deltaMs / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function getSyncFreshnessLabel() {
  if (syncMode !== 'server') return 'Local only';
  if (!syncLastPullAt) return 'Never synced';
  return `Last pull ${formatRelativeTime(syncLastPullAt)}`;
}

function renderSyncStatusChip() {
  const el = document.getElementById('sync-status');
  if (!el) return;

  const tone = syncStatusState.tone || 'muted';
  const iconName = tone === 'err' ? 'status-warning' : (syncMode === 'server' ? 'status-success' : 'status-muted');
  const label = syncStatusState.message || (syncMode === 'server' ? 'Server sync enabled' : 'Local only');
  const freshness = getSyncFreshnessLabel();

  el.className = `sync-status sync-status--${tone}`;
  el.innerHTML = `
    <span class="sync-status__icon" aria-hidden="true"><svg class="icon"><use href="icons/ui-sprite.svg#${iconName}"></use></svg></span>
    <span class="sync-status__label">${label}</span>
    <span class="sync-status__meta">${freshness}</span>
  `;
}

function showToast(message, tone = 'ok', options = {}) {
  if (!message) return;
  const host = document.getElementById('toast-host');
  if (!host) return;
  if (toastTimeoutId) {
    clearTimeout(toastTimeoutId);
    toastTimeoutId = null;
  }
  host.innerHTML = '';

  const toast = document.createElement('div');
  toast.className = `toast toast--${tone === 'err' ? 'err' : 'ok'}`;
  const actionLabel = typeof options.actionLabel === 'string' ? options.actionLabel.trim() : '';
  const onAction = typeof options.onAction === 'function' ? options.onAction : null;

  if (actionLabel && onAction) {
    const row = document.createElement('div');
    row.className = 'toast__row';

    const messageSpan = document.createElement('span');
    messageSpan.className = 'toast__message';
    messageSpan.textContent = message;

    const actionBtn = document.createElement('button');
    actionBtn.type = 'button';
    actionBtn.className = 'toast__action';
    actionBtn.textContent = actionLabel;
    actionBtn.addEventListener('click', () => {
      if (toastTimeoutId) {
        clearTimeout(toastTimeoutId);
        toastTimeoutId = null;
      }
      host.innerHTML = '';
      void onAction();
    });

    row.appendChild(messageSpan);
    row.appendChild(actionBtn);
    toast.appendChild(row);
  } else {
    toast.textContent = message;
  }
  host.appendChild(toast);

  toastTimeoutId = setTimeout(() => {
    host.innerHTML = '';
    toastTimeoutId = null;
  }, 2500);
}

function openConfirmModal({ title, message, confirmLabel = 'Delete' }) {
  const overlay = document.getElementById('confirm-modal-overlay');
  const titleEl = document.getElementById('confirm-modal-title');
  const messageEl = document.getElementById('confirm-modal-message');
  const confirmBtn = document.getElementById('confirm-modal-confirm');

  if (!(overlay instanceof HTMLElement) || !(titleEl instanceof HTMLElement) || !(messageEl instanceof HTMLElement) || !(confirmBtn instanceof HTMLButtonElement)) {
    return Promise.resolve(false);
  }

  if (confirmModalCloseTimeoutId !== null) {
    clearTimeout(confirmModalCloseTimeoutId);
    confirmModalCloseTimeoutId = null;
  }

  titleEl.textContent = title || 'Confirm action';
  messageEl.textContent = message || '';
  confirmBtn.textContent = confirmLabel;

  overlay.classList.remove('modal-overlay--closing');
  overlay.classList.remove('hidden');
  overlay.classList.add('modal-overlay--opening');
  void overlay.offsetWidth;
  overlay.classList.remove('modal-overlay--opening');
  activateModalFocusTrap('confirm-modal-overlay', '#confirm-modal-cancel');

  return new Promise(resolve => {
    confirmModalOnConfirm = resolve;
    overlay.dataset.pending = 'true';
  });
}

function closeConfirmModal(result = false) {
  const overlay = document.getElementById('confirm-modal-overlay');
  if (!(overlay instanceof HTMLElement)) return;
  if (overlay.classList.contains('hidden') || overlay.classList.contains('modal-overlay--closing')) return;

  overlay.classList.remove('modal-overlay--opening');
  overlay.classList.add('modal-overlay--closing');
  if (confirmModalCloseTimeoutId !== null) {
    clearTimeout(confirmModalCloseTimeoutId);
  }
  confirmModalCloseTimeoutId = setTimeout(() => {
    overlay.classList.add('hidden');
    overlay.classList.remove('modal-overlay--closing');
    confirmModalCloseTimeoutId = null;
  }, CONFIRM_MODAL_ANIM_MS);
  releaseModalFocusTrap('confirm-modal-overlay', true);

  if (overlay.dataset.pending === 'true') {
    overlay.dataset.pending = '';
    const resolver = confirmModalOnConfirm;
    confirmModalOnConfirm = null;
    if (typeof resolver === 'function') {
      resolver(Boolean(result));
    }
  }
}

function isTypingContext(target) {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function getFocusableElements(root) {
  if (!(root instanceof HTMLElement)) return [];
  const selectors = [
    'button:not([disabled])',
    'a[href]',
    'input:not([disabled])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
  ];
  return Array.from(root.querySelectorAll(selectors.join(','))).filter(el => {
    if (!(el instanceof HTMLElement)) return false;
    return !el.hasAttribute('hidden') && el.offsetParent !== null;
  });
}

function activateModalFocusTrap(overlayId, initialSelector) {
  const overlay = document.getElementById(overlayId);
  if (!(overlay instanceof HTMLElement)) return;

  releaseModalFocusTrap(overlayId, false);

  const returnFocusEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const onKeyDown = e => {
    if (e.key !== 'Tab') return;
    const focusable = getFocusableElements(overlay);
    if (focusable.length === 0) {
      e.preventDefault();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const current = document.activeElement;

    if (e.shiftKey) {
      if (current === first || !overlay.contains(current)) {
        e.preventDefault();
        last.focus();
      }
      return;
    }

    if (current === last || !overlay.contains(current)) {
      e.preventDefault();
      first.focus();
    }
  };

  overlay.addEventListener('keydown', onKeyDown);
  modalFocusState.set(overlayId, {
    returnFocusEl,
    cleanup: () => overlay.removeEventListener('keydown', onKeyDown),
  });

  const initialTarget = (initialSelector && overlay.querySelector(initialSelector)) || getFocusableElements(overlay)[0];
  if (initialTarget instanceof HTMLElement) {
    initialTarget.focus();
  }
}

function releaseModalFocusTrap(overlayId, restoreFocus = true) {
  const state = modalFocusState.get(overlayId);
  if (!state) return;
  state.cleanup();
  modalFocusState.delete(overlayId);
  if (restoreFocus && state.returnFocusEl?.isConnected) {
    state.returnFocusEl.focus();
  }
}

function applySearchUi() {
  const shell = document.getElementById('search-shell');
  if (!shell) return;
  shell.style.display = searchEnabled ? 'block' : 'none';

  const meta = SEARCH_ENGINE_META[searchEngine] || SEARCH_ENGINE_META.google;
  const logoWrap = document.getElementById('search-engine-logo-wrap');
  const logo = document.getElementById('search-engine-logo');
  const fallback = document.getElementById('search-engine-logo-fallback');

  if (!(logoWrap instanceof HTMLElement) || !(logo instanceof HTMLImageElement) || !(fallback instanceof HTMLElement)) {
    return;
  }

  const fallbackText = (meta.label || 'Search').slice(0, 1);
  fallback.textContent = fallbackText;
  logoWrap.classList.remove('has-fallback');
  logo.src = meta.logoUrl;
  logo.title = `${meta.label} logo`;
  logo.onerror = () => {
    logoWrap.classList.add('has-fallback');
  };
  logo.onload = () => {
    logoWrap.classList.remove('has-fallback');
  };

  const pickerButton = document.getElementById('search-engine-button');
  if (pickerButton instanceof HTMLButtonElement) {
    pickerButton.title = `Search engine: ${meta.label}`;
  }

  renderSearchEngineMenu();
}

function renderSearchEngineMenu() {
  const menu = document.getElementById('search-engine-menu');
  if (!(menu instanceof HTMLElement)) return;

  menu.innerHTML = '';
  for (const key of SEARCH_ENGINE_KEYS) {
    const meta = SEARCH_ENGINE_META[key];
    const option = document.createElement('button');
    option.type = 'button';
    option.className = `search-engine-option${searchEngine === key ? ' is-selected' : ''}`;
    option.setAttribute('role', 'option');
    option.setAttribute('aria-selected', searchEngine === key ? 'true' : 'false');

    const logo = document.createElement('img');
    logo.className = 'search-engine-option__logo';
    logo.src = meta.logoUrl;
    logo.alt = '';
    logo.referrerPolicy = 'no-referrer';
    logo.addEventListener('error', () => option.classList.add('has-fallback'));
    logo.addEventListener('load', () => option.classList.remove('has-fallback'));

    const fallback = document.createElement('span');
    fallback.className = 'search-engine-option__fallback';
    fallback.textContent = (meta.label || 'S').slice(0, 1);

    const label = document.createElement('span');
    label.textContent = meta.label;

    option.appendChild(logo);
    option.appendChild(fallback);
    option.appendChild(label);
    option.addEventListener('click', () => {
      void setSearchEngine(key);
    });
    menu.appendChild(option);
  }
}

async function setSearchEngine(engineKey) {
  if (!SEARCH_ENGINE_META[engineKey]) return;
  searchEngine = engineKey;
  await chrome.storage.local.set({ [STORAGE_KEY_SEARCH_ENGINE]: engineKey });
  applySearchUi();
  closeSearchEngineMenu();
}

function openSearchEngineMenu() {
  const menu = document.getElementById('search-engine-menu');
  const button = document.getElementById('search-engine-button');
  if (!(menu instanceof HTMLElement) || !(button instanceof HTMLButtonElement)) return;
  renderSearchEngineMenu();
  menu.classList.remove('hidden');
  button.setAttribute('aria-expanded', 'true');
}

function closeSearchEngineMenu() {
  const menu = document.getElementById('search-engine-menu');
  const button = document.getElementById('search-engine-button');
  if (!(menu instanceof HTMLElement) || !(button instanceof HTMLButtonElement)) return;
  menu.classList.add('hidden');
  button.setAttribute('aria-expanded', 'false');
}

function toggleSearchEngineMenu() {
  const menu = document.getElementById('search-engine-menu');
  if (!(menu instanceof HTMLElement)) return;
  if (menu.classList.contains('hidden')) {
    openSearchEngineMenu();
    return;
  }
  closeSearchEngineMenu();
}

function getSearchTargetUrl(query) {
  const q = encodeURIComponent(query.trim());
  const meta = SEARCH_ENGINE_META[searchEngine] || SEARCH_ENGINE_META.google;
  return meta.buildUrl(q);
}

function hostname(url) {
  try { return new URL(url).hostname; } catch { return url; }
}

function getHtmlAttr(tag, name) {
  const re = new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const m = tag.match(re);
  return m ? (m[1] ?? m[2] ?? m[3] ?? '').trim() : '';
}

function resolveAbsoluteUrl(baseUrl, maybeRelative) {
  try {
    return new URL(maybeRelative, baseUrl).href;
  } catch {
    return '';
  }
}

function extractIconUrlsFromHtml(html, baseUrl) {
  const out = [];
  const linkTagRegex = /<link\b[^>]*>/gi;
  const tags = html.match(linkTagRegex) || [];

  for (const tag of tags) {
    const relRaw = getHtmlAttr(tag, 'rel').toLowerCase();
    if (!relRaw || !relRaw.includes('icon')) continue;
    const hrefRaw = getHtmlAttr(tag, 'href');
    if (!hrefRaw) continue;
    const abs = resolveAbsoluteUrl(baseUrl, hrefRaw);
    if (abs) out.push(abs);
  }

  return out;
}

async function fetchTextWithTimeout(url, timeoutMs = 5000) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      redirect: 'follow',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    });
    if (!response.ok) return null;
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('text/html')) return null;
    return {
      html: await response.text(),
      finalUrl: response.url || url,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

function dedupeUrls(urls) {
  const seen = new Set();
  const out = [];
  for (const u of urls) {
    if (!u || seen.has(u)) continue;
    seen.add(u);
    out.push(u);
  }
  return out;
}

async function discoverFaviconCandidates(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return [];
  }

  const defaults = [
    new URL('/favicon.ico', parsed.origin).href,
    new URL('/favicon.png', parsed.origin).href,
    new URL('/apple-touch-icon.png', parsed.origin).href,
  ];

  const page = await fetchTextWithTimeout(parsed.href, 6000);
  if (!page) return dedupeUrls(defaults);

  const discovered = extractIconUrlsFromHtml(page.html, page.finalUrl);
  return dedupeUrls([...discovered, ...defaults]);
}

function blobToDataUrl(blob) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
}

async function fetchImageAsDataUrl(url, timeoutMs = 5000) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      redirect: 'follow',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    });
    if (!response.ok) return null;
    const blob = await response.blob();
    if (!blob.type.startsWith('image/')) return null;
    return await blobToDataUrl(blob);
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function fetchFaviconAsDataUrl(url) {
  try {
    const candidates = await discoverFaviconCandidates(url);
    for (const candidate of candidates.slice(0, 8)) {
      const iconData = await fetchImageAsDataUrl(candidate, 5000);
      if (iconData) return iconData;
    }
    return null;
  } catch {
    return null;
  }
}

function uuid() {
  // crypto.randomUUID is available in extension pages (MV3)
  return crypto.randomUUID();
}

async function chromeGet(keys) {
  return new Promise(resolve => chrome.storage.local.get(keys, resolve));
}

async function syncNowFromTopbar() {
  if (topbarSyncInProgress) return;
  const btn = document.getElementById('btn-sync-now');
  if (!(btn instanceof HTMLButtonElement)) return;

  topbarSyncInProgress = true;
  btn.disabled = true;
  btn.classList.add('btn-sync-now--busy');

  try {
    if (syncMode !== 'server') {
      setSyncStatus('Local mode active', false);
      showToast('Switch to server mode in Settings to sync', 'ok');
      return;
    }
    if (!syncServerUrl || !syncApiKey || !syncUsername || !syncToken) {
      setSyncStatus('Log in to server sync in Settings', true);
      return;
    }

    setSyncStatus('Syncing now...', false);
    await loadInitialState(true);
    renderAll();
    setSyncStatus('Sync complete', false);
    showToast('Synced from server', 'ok');
  } catch (err) {
    setSyncStatus(`Sync error: ${err.message}`, true);
  } finally {
    topbarSyncInProgress = false;
    btn.disabled = false;
    btn.classList.remove('btn-sync-now--busy');
  }
}

// ─── Event listeners ──────────────────────────────────────────────────────────
document.getElementById('btn-add-profile').addEventListener('click', openAddProfileModal);
document.getElementById('btn-edit-profile').addEventListener('click', () => {
  const activeProfile = getActiveProfile();
  if (!activeProfile) return;
  openRenameProfileModal(activeProfile);
});
document.getElementById('btn-settings').addEventListener('click', toggleSettingsDrawer);
document.getElementById('btn-settings-close').addEventListener('click', closeSettingsDrawer);
document.getElementById('btn-settings-help').addEventListener('click', () => {
  window.open(chrome.runtime.getURL('help.html'), '_blank', 'noopener,noreferrer');
});
document.getElementById('btn-settings-full').addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});
document.getElementById('btn-sync-now').addEventListener('click', () => {
  void syncNowFromTopbar();
});

document.getElementById('btn-splash-refresh-tab').addEventListener('click', () => {
  refreshPublicSplashFromNewTab().catch(err => setSyncStatus(`Background refresh failed: ${err.message}`, true));
});

document.getElementById('search-form').addEventListener('submit', e => {
  e.preventDefault();
  const input = document.getElementById('search-input');
  const query = input.value.trim();
  if (!query) return;
  const url = getSearchTargetUrl(query);
  if (openInNewTab) {
    window.open(url, '_blank', 'noopener,noreferrer');
  } else {
    window.location.href = url;
  }
});

document.getElementById('search-engine-button').addEventListener('click', e => {
  e.stopPropagation();
  toggleSearchEngineMenu();
});

document.addEventListener('click', e => {
  const picker = document.getElementById('search-engine-picker');
  if (!(picker instanceof HTMLElement)) return;
  if (picker.contains(e.target)) return;
  closeSearchEngineMenu();
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    closeSearchEngineMenu();
  }
});

// Dial modal
document.getElementById('modal-cancel').addEventListener('click', closeModal);
document.getElementById('modal-save').addEventListener('click', saveDial);
document.getElementById('modal-overlay').addEventListener('click', e => {
  if (e.target === e.currentTarget) closeModal();
});
document.getElementById('modal-is-folder').addEventListener('change', updateDialModalTypeUi);
document.getElementById('modal-icon-bg-enabled').addEventListener('change', updateIconBgColorUi);

document.getElementById('modal-icon-input').addEventListener('change', e => {
  const file = e.target.files?.[0];
  if (!file) return;
  if (file.size > 1024 * 1024) {
    alert('Icon file is too large. Maximum size is 1 MB.');
    e.target.value = '';
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    pendingIconData = String(reader.result || '');
    const preview = document.getElementById('modal-icon-preview');
    preview.src = pendingIconData;
    preview.classList.remove('hidden');
  };
  reader.readAsDataURL(file);
});

document.getElementById('modal-icon-remove').addEventListener('click', e => {
  const dialId = e.target.dataset.dialId;
  if (dialId) {
    handleRemoveIcon(dialId);
  } else if (editingFolderItemId) {
    // Clear icon for a folder item — mark as explicitly removed
    pendingIconData = '';
    const preview = document.getElementById('modal-icon-preview');
    preview.src = '';
    preview.classList.add('hidden');
    document.getElementById('modal-icon-remove').classList.add('hidden');
  }
});

// Profile modal
document.getElementById('profile-modal-cancel').addEventListener('click', () => {
  closeProfileModal();
});
document.getElementById('profile-modal-save').addEventListener('click', () => {
  void saveProfileFromModal();
});
document.getElementById('profile-modal-overlay').addEventListener('click', e => {
  if (e.target === e.currentTarget) {
    closeProfileModal();
  }
});

document.getElementById('confirm-modal-cancel').addEventListener('click', () => {
  closeConfirmModal(false);
});

document.getElementById('confirm-modal-confirm').addEventListener('click', () => {
  closeConfirmModal(true);
});

document.getElementById('confirm-modal-overlay').addEventListener('click', e => {
  if (e.target === e.currentTarget) {
    closeConfirmModal(false);
  }
});

document.getElementById('settings-drawer-overlay').addEventListener('click', e => {
  if (e.target === e.currentTarget || e.target.classList.contains('settings-drawer-backdrop')) {
    closeSettingsDrawer();
  }
});

// Folder modal
document.getElementById('folder-close').addEventListener('click', closeFolderModal);
document.getElementById('folder-add-link').addEventListener('click', () => {
  addLinkToOpenFolder();
});
const folderModalOverlay = document.getElementById('folder-modal-overlay');
folderModalOverlay.addEventListener('click', e => {
  if (e.target === e.currentTarget) {
    closeFolderModal();
  }
});

const folderModalShell = document.querySelector('#folder-modal-overlay .modal--folder');
folderModalOverlay.addEventListener('dragover', e => {
  if (!folderDraggedItemId || !openFolderId) return;
  const inGrid = e.target instanceof Element && !!e.target.closest('#folder-items');
  if (inGrid) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  folderModalShell?.classList.add('folder-modal--drop-out');
});
folderModalOverlay.addEventListener('dragleave', e => {
  if (!folderDraggedItemId) return;
  const related = e.relatedTarget;
  if (related instanceof Node && folderModalOverlay.contains(related)) return;
  folderModalShell?.classList.remove('folder-modal--drop-out');
});
folderModalOverlay.addEventListener('drop', e => {
  if (!folderDraggedItemId || !openFolderId) return;
  const inGrid = e.target instanceof Element && !!e.target.closest('#folder-items');
  if (inGrid) return;
  e.preventDefault();
  folderModalShell?.classList.remove('folder-modal--drop-out');
  void moveFolderItemOut(openFolderId, folderDraggedItemId).finally(() => {
    clearFolderDragState();
  });
});

folderModalShell?.addEventListener('dragover', e => {
  if (!folderDraggedItemId || !openFolderId) return;
  const inGrid = e.target instanceof Element && !!e.target.closest('#folder-items');
  if (inGrid) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  folderModalShell.classList.add('folder-modal--drop-out');
});
folderModalShell?.addEventListener('dragleave', e => {
  if (!folderDraggedItemId) return;
  const related = e.relatedTarget;
  if (related instanceof Node && folderModalShell.contains(related)) return;
  folderModalShell.classList.remove('folder-modal--drop-out');
});
folderModalShell?.addEventListener('drop', e => {
  if (!folderDraggedItemId || !openFolderId) return;
  const inGrid = e.target instanceof Element && !!e.target.closest('#folder-items');
  if (inGrid) return;
  e.preventDefault();
  folderModalShell.classList.remove('folder-modal--drop-out');
  void moveFolderItemOut(openFolderId, folderDraggedItemId).finally(() => {
    clearFolderDragState();
  });
});

// Keyboard shortcuts
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'k') {
    if (!isTypingContext(e.target)) {
      e.preventDefault();
      const searchInput = document.getElementById('search-input');
      if (searchInput && searchEnabled) {
        searchInput.focus();
        searchInput.select();
      }
    }
    return;
  }

  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'n') {
    if (!isTypingContext(e.target)) {
      const dialModalOpen = !document.getElementById('modal-overlay').classList.contains('hidden');
      const folderModalOpen = !document.getElementById('folder-modal-overlay').classList.contains('hidden');
      const profileModalOpen = !document.getElementById('profile-modal-overlay').classList.contains('hidden');
      if (!dialModalOpen && !folderModalOpen && !profileModalOpen) {
        e.preventDefault();
        openAddModal();
      }
    }
    return;
  }

  if (e.key === 'Escape') {
    closeAllCardMenus();
    closeConfirmModal(false);
    closeModal();
    closeFolderModal();
    closeProfileModal();
    closeSettingsDrawer();
  }
});

document.addEventListener('click', () => {
  closeAllCardMenus();
});

document.addEventListener('contextmenu', e => {
  if (!e.target.closest('.dial-card')) {
    closeAllCardMenus();
  }
});

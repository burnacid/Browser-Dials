'use strict';

if (window.self !== window.top) {
  document.documentElement.classList.add('in-settings-drawer');
}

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

function announceA11y(message) {
  const announcer = document.getElementById('a11y-announcer');
  if (!announcer) return;
  announcer.textContent = '';
  requestAnimationFrame(() => {
    announcer.textContent = message;
  });
}

const STORAGE_KEY_STATE       = 'dials_state';
const STORAGE_KEY_ACTIVE      = 'active_profile_id';
const STORAGE_KEY_OPEN_IN_TAB = 'open_in_new_tab';
const STORAGE_KEY_SYNC_MODE = SyncClient.STORAGE_KEY_SYNC_MODE;
const STORAGE_KEY_SYNC_SERVER_URL = SyncClient.STORAGE_KEY_SYNC_SERVER_URL;
const STORAGE_KEY_SYNC_USERNAME = SyncClient.STORAGE_KEY_SYNC_USERNAME;
const STORAGE_KEY_SYNC_LAST_SUCCESS_AT = 'sync_last_success_at';
const STORAGE_KEY_SYNC_LAST_SNAPSHOT_HASH = 'sync_last_snapshot_hash';
const STORAGE_KEY_SYNC_AUTH_VIEW = 'sync_auth_view';
const STORAGE_KEY_SYNC_LOGGED_IN = 'sync_logged_in';
const STORAGE_KEY_SYNC_LOGGED_USER = 'sync_logged_user';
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
  surface2: '--surface-solid',
  border: '--border',
  text: '--text',
  textMuted: '--text-muted',
  accent: '--accent',
  accentDark: '--accent-dark',
};
const PROFILE_THEME_LIGHT = {
  bg: '#eef2ff',
  surface: '#ffffffcc',
  surface2: '#ffffff',
  border: '#c7d2fe',
  text: '#111827',
  textMuted: '#64748b',
  accent: '#0f766e',
  accentDark: '#115e59',
};
const PROFILE_THEME_DARK = {
  bg: '#0b1020',
  surface: '#151a2fcc',
  surface2: '#151a2f',
  border: '#334155',
  text: '#f9fafb',
  textMuted: '#9ca3af',
  accent: '#0f766e',
  accentDark: '#115e59',
};

let state = { profiles: [] };
let syncLoggedIn = false;
let syncLoggedUser = '';
let activeProfileId = null;
let syncPasswordChangeExpanded = false;
let lastSyncAction = null;
const expandedThemeEditorProfileIds = new Set();
const modalFocusState = new Map();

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
    if (el.hasAttribute('hidden')) return false;
    if (el.closest('.modal--hidden')) return false;
    return true;
  });
}

function activateModalFocusTrap(modalId, initialSelector) {
  const modal = document.getElementById(modalId);
  if (!(modal instanceof HTMLElement)) return;

  releaseModalFocusTrap(modalId, false);

  const returnFocusEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const onKeyDown = e => {
    if (e.key !== 'Tab') return;
    const focusable = getFocusableElements(modal);
    if (focusable.length === 0) {
      e.preventDefault();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const current = document.activeElement;

    if (e.shiftKey) {
      if (current === first || !modal.contains(current)) {
        e.preventDefault();
        last.focus();
      }
      return;
    }

    if (current === last || !modal.contains(current)) {
      e.preventDefault();
      first.focus();
    }
  };

  modal.addEventListener('keydown', onKeyDown);
  modalFocusState.set(modalId, {
    returnFocusEl,
    cleanup: () => modal.removeEventListener('keydown', onKeyDown),
  });

  const initialTarget = (initialSelector && modal.querySelector(initialSelector)) || getFocusableElements(modal)[0];
  if (initialTarget instanceof HTMLElement) {
    initialTarget.focus();
  }
}

function releaseModalFocusTrap(modalId, restoreFocus = true) {
  const focusState = modalFocusState.get(modalId);
  if (!focusState) return;
  focusState.cleanup();
  modalFocusState.delete(modalId);
  if (restoreFocus && focusState.returnFocusEl?.isConnected) {
    focusState.returnFocusEl.focus();
  }
}

function normalizeGridColumns(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isInteger(n)) return null;
  if (n < 2 || n > 12) return null;
  return n;
}

function normalizeProfileProperties(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return { ...value };
}

function getProfileProperties(profile) {
  const props = normalizeProfileProperties(profile?.properties);
  // Backward compatibility with older local state
  if (props.grid_columns === undefined) {
    const legacy = normalizeGridColumns(profile?.grid_columns);
    if (legacy !== null) props.grid_columns = legacy;
  }
  return props;
}

function getProfileGridColumns(profile) {
  return normalizeGridColumns(getProfileProperties(profile).grid_columns);
}

function setProfileGridColumns(profile, value) {
  const props = getProfileProperties(profile);
  const normalized = normalizeGridColumns(value);
  if (normalized === null) {
    delete props.grid_columns;
  } else {
    props.grid_columns = normalized;
  }
  profile.properties = props;
}

function isHexColour(value) {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(value);
}

function normalizeHexColourInput(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  const withHash = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
  if (!/^#[0-9a-fA-F]{6}$/.test(withHash)) return null;
  return withHash.toLowerCase();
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

function setProfileTheme(profile, mode, customPalette) {
  const props = getProfileProperties(profile);
  props.color_scheme_mode = normalizeProfileThemeMode(mode);
  const custom = normalizeProfileThemePalette(customPalette);
  if (Object.keys(custom).length > 0) {
    props.color_scheme = custom;
  } else {
    delete props.color_scheme;
  }
  profile.properties = props;
}

function getResolvedProfileTheme(profile) {
  const theme = getProfileTheme(profile);
  if (theme.mode === PROFILE_THEME_MODE_LIGHT) return PROFILE_THEME_LIGHT;
  if (theme.mode === PROFILE_THEME_MODE_DARK) return PROFILE_THEME_DARK;
  if (theme.mode === PROFILE_THEME_MODE_CUSTOM && Object.keys(theme.custom).length > 0) {
    return theme.custom;
  }
  return null;
}

function getActiveProfile() {
  return state.profiles.find(profile => profile.id === activeProfileId) || null;
}

function applyProfileTheme(profile) {
  const palette = getResolvedProfileTheme(profile);
  for (const [key, cssVar] of Object.entries(PROFILE_THEME_VAR_MAP)) {
    if (palette && isHexColour(palette[key])) {
      document.documentElement.style.setProperty(cssVar, palette[key]);
    } else {
      document.documentElement.style.removeProperty(cssVar);
    }
  }
}

function applyActiveProfileTheme() {
  applyProfileTheme(getActiveProfile());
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

function updateSplashOpacityLabel(value) {
  document.getElementById('splash-opacity-value').textContent = normalizeSplashOpacity(value).toFixed(2);
}

function updateDialIconSizeLabel(value) {
  document.getElementById('pref-dial-icon-size-value').textContent = `${normalizeDialIconSize(value)}px`;
}

function updateDialOpacityLabel(value) {
  document.getElementById('pref-dial-opacity-value').textContent = normalizeDialOpacity(value).toFixed(2);
}

async function buildSyncSettingsPayload() {
  const stored = await chromeGet([
    STORAGE_KEY_OPEN_IN_TAB,
    STORAGE_KEY_SEARCH_ENABLED,
    STORAGE_KEY_SEARCH_ENGINE,
    STORAGE_KEY_DIAL_ICON_SIZE,
    STORAGE_KEY_DIAL_OPACITY,
    STORAGE_KEY_SPLASH_ON,
    STORAGE_KEY_SPLASH_PUBLIC_ON,
    STORAGE_KEY_SPLASH_PROVIDER,
    STORAGE_KEY_SPLASH_QUERY,
    STORAGE_KEY_SPLASH_UNSPLASH_KEY,
    STORAGE_KEY_SPLASH_PUBLIC_URL,
    STORAGE_KEY_SPLASH_PUBLIC_LAST_FETCH,
    STORAGE_KEY_SPLASH_OPACITY,
    STORAGE_KEY_SPLASH_OPACITY_UPDATED_AT,
  ]);

  return {
    open_in_new_tab: stored[STORAGE_KEY_OPEN_IN_TAB] ?? false,
    search: {
      enabled: stored[STORAGE_KEY_SEARCH_ENABLED] ?? true,
      engine: stored[STORAGE_KEY_SEARCH_ENGINE] || 'google',
    },
    dial_icon_size: normalizeDialIconSize(stored[STORAGE_KEY_DIAL_ICON_SIZE] ?? 52),
    dial_opacity: normalizeDialOpacity(stored[STORAGE_KEY_DIAL_OPACITY] ?? 0.9),
    splash: {
      enabled: stored[STORAGE_KEY_SPLASH_ON] ?? false,
      public_enabled: stored[STORAGE_KEY_SPLASH_PUBLIC_ON] ?? false,
      provider: normalizeSplashProvider(stored[STORAGE_KEY_SPLASH_PROVIDER]),
      query: stored[STORAGE_KEY_SPLASH_QUERY] || '',
      opacity: normalizeSplashOpacity(stored[STORAGE_KEY_SPLASH_OPACITY] ?? 1),
      opacity_updated_at: Number(stored[STORAGE_KEY_SPLASH_OPACITY_UPDATED_AT]) || 0,
      unsplash_access_key: stored[STORAGE_KEY_SPLASH_UNSPLASH_KEY] || '',
      cached_url: stored[STORAGE_KEY_SPLASH_PUBLIC_URL] || '',
      cached_at: Number(stored[STORAGE_KEY_SPLASH_PUBLIC_LAST_FETCH]) || 0,
    },
  };
}

async function syncSettingsToServerIfEnabled() {
  const syncConfig = await getSyncConfig();
  if (!SyncClient.hasCredentials(syncConfig)) {
    return;
  }
  const latestState = await getLatestLocalStateForSync();
  const settingsPayload = await buildSyncSettingsPayload();
  const profilesPayload = buildServerProfilesPayload(latestState);
  try {
    const syncedAt = Date.now();
    await pushStateToServer(syncConfig, latestState, settingsPayload);
    await saveLastSyncedSnapshotHash(buildSyncPayloadHash(profilesPayload, settingsPayload));
    await recordLastSyncSuccess(syncedAt);
    setSyncStatus(buildSyncSuccessMessage('Settings synced', syncedAt), 'ok');
  } catch (err) {
    setSyncStatus(`Sync failed: ${err.message}`, 'err');
  }
}

function setLastSyncAction(action) {
  lastSyncAction = action;
}

async function retryLastSyncAction() {
  if (!lastSyncAction) return;
  if (lastSyncAction === 'save') {
    await saveSyncSettings();
    return;
  }
  if (lastSyncAction === 'test') {
    await testSyncConnection();
    return;
  }
  if (lastSyncAction === 'force') {
    await forceSyncNow();
    return;
  }
  if (lastSyncAction === 'register') {
    await registerAccount();
    return;
  }
  if (lastSyncAction === 'change-password') {
    await changeSyncPassword();
  }
}

async function forceSyncNow() {
  setLastSyncAction('force');
  debug('forceSyncNow called');
  const draft = await getSyncConfig();
  if (draft.mode !== 'server') {
    debug('Not in server mode');
    setSyncStatus('Switch mode to "Sync to server" to force sync.', 'err');
    return;
  }
  if (!draft.serverUrl) {
    debug('Missing server URL');
    setSyncStatus('Enter a valid server URL to force sync.', 'err');
    return;
  }
  if (!draft.username || !draft.token) {
    debug('Missing sync credentials');
    setSyncStatus('Log in before force syncing.', 'err');
    return;
  }

  const btn = document.getElementById('btn-sync-force');
  const originalText = btn.textContent;
  btn.disabled = true;
  btn.classList.add('btn-syncing');
  btn.textContent = '⟳ Syncing...';

  debug('Starting force sync', { server: draft.serverUrl });
  setSyncStatus('Force sync in progress...', 'ok');
  try {
    const syncedAt = Date.now();
    let latestState = await getLatestLocalStateForSync();
    const settingsPayload = await buildSyncSettingsPayload();
    const localProfilesPayload = buildServerProfilesPayload(latestState);
    let localHash = buildSyncPayloadHash(localProfilesPayload, settingsPayload);

    const serverBundle = await fetchServerSyncBundle(draft);
    const serverProfilesPayload = buildServerProfilesPayloadFromServerBundle(serverBundle.profiles);
    const serverHash = buildSyncPayloadHash(serverProfilesPayload, serverBundle.settings || {});
    const stored = await chromeGet([STORAGE_KEY_SYNC_LAST_SNAPSHOT_HASH]);
    const lastHash = stored[STORAGE_KEY_SYNC_LAST_SNAPSHOT_HASH] || '';

    const localChangedSinceLast = !!lastHash && localHash !== lastHash;
    const serverChangedSinceLast = !!lastHash && serverHash !== lastHash;
    const divergentNow = localHash !== serverHash;
    const trueConflict = localChangedSinceLast && serverChangedSinceLast && divergentNow;
    const possibleFirstSyncConflict = !lastHash && divergentNow && serverProfilesPayload.length > 0;

    const onlyLocalChanged = localChangedSinceLast && !serverChangedSinceLast && divergentNow;
    const onlyServerChanged = serverChangedSinceLast && !localChangedSinceLast && divergentNow;

    if (trueConflict || possibleFirstSyncConflict) {
      debug('Conflict detected', { trueConflict, possibleFirstSyncConflict });
      const localSummary = summarizeProfilesPayload(localProfilesPayload);
      const serverSummary = summarizeProfilesPayload(serverProfilesPayload);
      const result = await showSyncConflictDialog(trueConflict, {
        localSummary,
        serverSummary,
      });
      
      if (!result) {
        debug('Force sync cancelled by user');
        setSyncStatus('Force sync cancelled due to conflict.', 'err');
        btn.disabled = false;
        btn.classList.remove('btn-syncing');
        btn.textContent = originalText;
        return;
      }

      debug('User selected sync strategy', { strategy: result.strategy, precedence: result.precedence });

      try {
        if (result.strategy === 'push') {
          debug('Pushing to server (overwrite server with local)...');
          await pushStateToServer(draft, latestState, settingsPayload);
          localHash = buildSyncPayloadHash(buildServerProfilesPayload(latestState), settingsPayload);
        } else if (result.strategy === 'pull') {
          debug('Pulling from server (overwrite local with server)...');
          const serverState = await pullStateFromServer(draft);
          await chrome.storage.local.set({ [STORAGE_KEY_STATE]: serverState });
          latestState = serverState;
          localHash = buildSyncPayloadHash(buildServerProfilesPayload(serverState), settingsPayload);
        } else if (result.strategy === 'merge') {
          debug('Merging from server...');
          const mergedState = await mergeStateFromServer(draft, latestState, result.precedence);
          await chrome.storage.local.set({ [STORAGE_KEY_STATE]: mergedState });
          latestState = mergedState;
          // Rebuild payload with merged data
          const mergedProfilesPayload = buildServerProfilesPayload(mergedState);
          await pushStateToServer(draft, mergedState, settingsPayload);
          localHash = buildSyncPayloadHash(mergedProfilesPayload, settingsPayload);
        }
      } catch (err) {
        debug(`Sync ${result.strategy} failed:`, err.message);
        setSyncStatus(`Sync failed: ${err.message}`, 'err');
        btn.disabled = false;
        btn.classList.remove('btn-syncing');
        btn.textContent = originalText;
        return;
      }
    } else if (onlyServerChanged) {
      debug('Only server changed since last sync; pulling latest server state...');
      const serverState = await pullStateFromServer(draft);
      await chrome.storage.local.set({ [STORAGE_KEY_STATE]: serverState });
      latestState = serverState;
      localHash = buildSyncPayloadHash(buildServerProfilesPayload(serverState), settingsPayload);
    } else if (onlyLocalChanged) {
      debug('Only local changed since last sync; pushing local state...');
      await pushStateToServer(draft, latestState, settingsPayload);
      localHash = buildSyncPayloadHash(buildServerProfilesPayload(latestState), settingsPayload);
    } else {
      debug('No divergence relative to baseline; normalizing server with local state.');
      await pushStateToServer(draft, latestState, settingsPayload);
      localHash = buildSyncPayloadHash(buildServerProfilesPayload(latestState), settingsPayload);
    }

    await saveLastSyncedSnapshotHash(localHash);
    await recordLastSyncSuccess(syncedAt);
    debug('Force sync completed successfully');
    setSyncStatus(buildSyncSuccessMessage('Force sync completed', syncedAt), 'ok');
  } catch (err) {
    debug('Force sync error:', err.message);
    setSyncStatus(`Force sync failed: ${err.message}`, 'err');
  } finally {
    btn.disabled = false;
    btn.classList.remove('btn-syncing');
    btn.textContent = originalText;
  }
}

async function pullStateFromServer(syncConfig) {
  debug('Pulling state from server...');
  const serverBundle = await fetchServerSyncBundle(syncConfig);
  const serverProfilesPayload = buildServerProfilesPayloadFromServerBundle(serverBundle.profiles);
  
  // Convert server payload back to local state format
  const newState = {
    profiles: serverProfilesPayload.map(profile => ({
      id: profile.id,
      name: profile.name,
      position: profile.position,
      properties: parsePossiblyJsonObject(profile.properties_json, {}),
      dials: profile.dials.map(dial => {
        const dialSettings = parsePossiblyJsonObject(dial.settings_json, {});
        if (dialSettings._type === 'folder') {
          const rawItems = Array.isArray(dialSettings._items) ? dialSettings._items : [];
          return {
            id: dial.id,
            type: 'folder',
            title: dial.title,
            position: dial.position,
            icon_data: typeof dialSettings.icon_data === 'string' ? dialSettings.icon_data : null,
            icon_bg: typeof dialSettings.icon_bg === 'string' ? dialSettings.icon_bg : null,
            items: rawItems.map(item => ({
              id: String(item.id || ''),
              title: String(item.title || ''),
              url: String(item.url || ''),
              icon_data: typeof item.icon_data === 'string' ? item.icon_data : null,
              icon_bg: typeof item.icon_bg === 'string' ? item.icon_bg : null,
            })),
            settings: Object.fromEntries(Object.entries(dialSettings).filter(([k]) => !k.startsWith('_') && k !== 'icon_data' && k !== 'icon_bg')),
          };
        }
        return {
          id: dial.id,
          title: dial.title,
          url: dial.url,
          position: dial.position,
          icon_data: typeof dialSettings.icon_data === 'string' ? dialSettings.icon_data : null,
          icon_bg: typeof dialSettings.icon_bg === 'string' ? dialSettings.icon_bg : null,
          settings: dialSettings,
        };
      }),
    })),
  };
  
  return newState;
}

async function mergeStateFromServer(syncConfig, localState, precedence = 'local') {
  debug('Merging state from server...', { precedence });
  const serverBundle = await fetchServerSyncBundle(syncConfig);
  const serverProfilesPayload = buildServerProfilesPayloadFromServerBundle(serverBundle.profiles);
  
  // Convert server profiles to local format
  const serverProfiles = serverProfilesPayload.map(profile => ({
    id: profile.id,
    name: profile.name,
    position: profile.position,
    properties: parsePossiblyJsonObject(profile.properties_json, {}),
    dials: profile.dials.map(dial => {
      const dialSettings = parsePossiblyJsonObject(dial.settings_json, {});
      if (dialSettings._type === 'folder') {
        const rawItems = Array.isArray(dialSettings._items) ? dialSettings._items : [];
        return {
          id: dial.id,
          type: 'folder',
          title: dial.title,
          position: dial.position,
          icon_data: typeof dialSettings.icon_data === 'string' ? dialSettings.icon_data : null,
          icon_bg: typeof dialSettings.icon_bg === 'string' ? dialSettings.icon_bg : null,
          items: rawItems.map(item => ({
            id: String(item.id || ''),
            title: String(item.title || ''),
            url: String(item.url || ''),
            icon_data: typeof item.icon_data === 'string' ? item.icon_data : null,
            icon_bg: typeof item.icon_bg === 'string' ? item.icon_bg : null,
          })),
          settings: Object.fromEntries(Object.entries(dialSettings).filter(([k]) => !k.startsWith('_') && k !== 'icon_data' && k !== 'icon_bg')),
        };
      }
      return {
        id: dial.id,
        title: dial.title,
        url: dial.url,
        position: dial.position,
        icon_data: typeof dialSettings.icon_data === 'string' ? dialSettings.icon_data : null,
        icon_bg: typeof dialSettings.icon_bg === 'string' ? dialSettings.icon_bg : null,
        settings: dialSettings,
      };
    }),
  }));

  // Create a map of local profiles by ID for quick lookup
  const localProfilesMap = new Map();
  const localDialsMap = new Map(); // dial.id -> { profile, dial }
  
  (localState.profiles || []).forEach(profile => {
    localProfilesMap.set(profile.id, profile);
    (profile.dials || []).forEach(dial => {
      localDialsMap.set(dial.id, { profile, dial });
    });
  });

  // Start with local profiles
  const mergedProfiles = [];
  const processedProfileIds = new Set();

  // Process all profiles from local state
  (localState.profiles || []).forEach(localProfile => {
    processedProfileIds.add(localProfile.id);
    const serverProfile = serverProfiles.find(p => p.id === localProfile.id);
    
    if (!serverProfile) {
      // Profile only exists locally, keep it
      mergedProfiles.push({ ...localProfile });
    } else {
      // Profile exists on both sides, merge dials
      const mergedDials = [];
      const processedDialIds = new Set();

      // Process all dials from local profile
      (localProfile.dials || []).forEach(localDial => {
        processedDialIds.add(localDial.id);
        const serverDial = serverProfile.dials.find(d => d.id === localDial.id);
        
        if (!serverDial) {
          // Dial only exists locally, keep it
          mergedDials.push({ ...localDial });
        } else {
          // Dial exists on both sides, use precedence to decide
          const dialToUse = precedence === 'server' ? serverDial : localDial;
          mergedDials.push({ ...dialToUse });
        }
      });

      // Add server dials that don't exist locally (never delete)
      (serverProfile.dials || []).forEach(serverDial => {
        if (!processedDialIds.has(serverDial.id)) {
          mergedDials.push({ ...serverDial });
        }
      });

      // Sort by position
      mergedDials.sort((a, b) => {
        const posA = Number.isInteger(a.position) ? a.position : 0;
        const posB = Number.isInteger(b.position) ? b.position : 0;
        return posA - posB;
      });

      mergedProfiles.push({
        ...localProfile,
        name: precedence === 'server' ? serverProfile.name : localProfile.name,
        properties: precedence === 'server'
          ? { ...serverProfile.properties }
          : { ...localProfile.properties },
        dials: mergedDials,
      });
    }
  });

  // Add server profiles that don't exist locally (never delete)
  serverProfiles.forEach(serverProfile => {
    if (!processedProfileIds.has(serverProfile.id)) {
      mergedProfiles.push({ ...serverProfile });
    }
  });

  // Sort by position
  mergedProfiles.sort((a, b) => {
    const posA = Number.isInteger(a.position) ? a.position : 0;
    const posB = Number.isInteger(b.position) ? b.position : 0;
    return posA - posB;
  });

  return { profiles: mergedProfiles };
}

function summarizeProfilesPayload(profilesPayload) {
  const profiles = Array.isArray(profilesPayload) ? profilesPayload : [];
  const dials = profiles.reduce((sum, profile) => sum + (Array.isArray(profile.dials) ? profile.dials.length : 0), 0);
  return {
    profiles: profiles.length,
    dials,
  };
}

async function showSyncConflictDialog(trueConflict, details = null) {
  return new Promise((resolve) => {
    const modal = document.getElementById('sync-conflict-modal');
    const description = document.getElementById('conflict-description');
    const summary = document.getElementById('conflict-summary');
    const cancelBtn = document.getElementById('btn-conflict-cancel');
    const proceedBtn = document.getElementById('btn-conflict-proceed');
    const strategyRadios = Array.from(document.querySelectorAll('input[name="sync-strategy"]'));
    const mergeOptions = document.querySelector('.merge-options');
    const mergeSelect = document.getElementById('merge-precedence');

    // Set description based on conflict type
    description.textContent = trueConflict
      ? 'Both your local dials and the server data have changed since the last sync. Choose how you want to handle this:'
      : 'The server has data that differs from your local dials, but the sync baseline is empty or missing. Choose an action:';

    if (summary) {
      const localProfiles = details?.localSummary?.profiles ?? '-';
      const localDials = details?.localSummary?.dials ?? '-';
      const serverProfiles = details?.serverSummary?.profiles ?? '-';
      const serverDials = details?.serverSummary?.dials ?? '-';
      summary.innerHTML = `
        <li><span>Local snapshot</span><strong>${localProfiles} profiles, ${localDials} dials</strong></li>
        <li><span>Server snapshot</span><strong>${serverProfiles} profiles, ${serverDials} dials</strong></li>
      `;
    }

    const updateMergeOptionsVisibility = () => {
      const selectedStrategy = document.querySelector('input[name="sync-strategy"]:checked')?.value;
      const isMerge = selectedStrategy === 'merge';
      mergeOptions.style.display = isMerge ? 'block' : 'none';
      mergeSelect.disabled = !isMerge;
    };

    strategyRadios.forEach(radio => {
      radio.addEventListener('change', updateMergeOptionsVisibility);
    });
    updateMergeOptionsVisibility();

    const handleClose = (syncStrategy) => {
      modal.classList.add('modal--hidden');
      cancelBtn.removeEventListener('click', handleCancel);
      proceedBtn.removeEventListener('click', handleProceed);
      modal.removeEventListener('click', handleBackdropClick);
      modal.removeEventListener('keydown', handleKeydown);
      strategyRadios.forEach(radio => {
        radio.removeEventListener('change', updateMergeOptionsVisibility);
      });
      releaseModalFocusTrap('sync-conflict-modal', true);
      announceA11y('Sync conflict dialog closed');
      resolve(syncStrategy);
    };

    const handleCancel = () => handleClose(null);
    const handleProceed = () => {
      const selectedStrategy = document.querySelector('input[name="sync-strategy"]:checked')?.value;
      const precedence = document.getElementById('merge-precedence')?.value || 'local';
      handleClose({ strategy: selectedStrategy, precedence });
    };
    const handleBackdropClick = event => {
      if (event.target === modal || event.target.classList?.contains('modal-overlay')) {
        handleCancel();
      }
    };
    const handleKeydown = event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        handleCancel();
      }
    };

    cancelBtn.addEventListener('click', handleCancel);
    proceedBtn.addEventListener('click', handleProceed);
    modal.addEventListener('click', handleBackdropClick);
    modal.addEventListener('keydown', handleKeydown);

    // Show modal
    modal.classList.remove('modal--hidden');
    activateModalFocusTrap('sync-conflict-modal', '#btn-conflict-cancel');
    announceA11y('Sync conflict dialog opened');
  });
}

// ─── Init ─────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  const stored = await chromeGet([
    STORAGE_KEY_STATE,
    STORAGE_KEY_ACTIVE,
    STORAGE_KEY_OPEN_IN_TAB,
    STORAGE_KEY_SYNC_MODE,
    STORAGE_KEY_SYNC_SERVER_URL,
    STORAGE_KEY_SYNC_USERNAME,
    STORAGE_KEY_SYNC_LAST_SUCCESS_AT,
    STORAGE_KEY_SYNC_AUTH_VIEW,
    STORAGE_KEY_SYNC_LOGGED_IN,
    STORAGE_KEY_SYNC_LOGGED_USER,
    STORAGE_KEY_SEARCH_ENABLED,
    STORAGE_KEY_SEARCH_ENGINE,
    STORAGE_KEY_DIAL_ICON_SIZE,
    STORAGE_KEY_DIAL_OPACITY,
    STORAGE_KEY_SPLASH_DATA,
    STORAGE_KEY_SPLASH_ON,
    STORAGE_KEY_SPLASH_PUBLIC_ON,
    STORAGE_KEY_SPLASH_PROVIDER,
    STORAGE_KEY_SPLASH_QUERY,
    STORAGE_KEY_SPLASH_OPACITY,
    STORAGE_KEY_SPLASH_UNSPLASH_KEY,
  ]);

  state = stored[STORAGE_KEY_STATE] || { profiles: [] };
  activeProfileId = stored[STORAGE_KEY_ACTIVE] || null;
  document.getElementById('pref-new-tab').checked = stored[STORAGE_KEY_OPEN_IN_TAB] ?? false;
  document.getElementById('sync-mode').value = stored[STORAGE_KEY_SYNC_MODE] || 'local';
  document.getElementById('sync-server-url').value = stored[STORAGE_KEY_SYNC_SERVER_URL] || '';
  document.getElementById('sync-username').value = stored[STORAGE_KEY_SYNC_USERNAME] || '';
  document.getElementById('sync-password').value = '';
  updateLastSyncLabel(Number(stored[STORAGE_KEY_SYNC_LAST_SUCCESS_AT]) || 0);
  document.getElementById('sync-auth-view').value = stored[STORAGE_KEY_SYNC_AUTH_VIEW] || 'login';
  syncLoggedIn = stored[STORAGE_KEY_SYNC_LOGGED_IN] ?? false;
  syncLoggedUser = stored[STORAGE_KEY_SYNC_LOGGED_USER] || '';
  document.getElementById('pref-search-enabled').checked = stored[STORAGE_KEY_SEARCH_ENABLED] ?? true;
  document.getElementById('pref-search-engine').value = stored[STORAGE_KEY_SEARCH_ENGINE] || 'google';
  const dialIconSize = normalizeDialIconSize(stored[STORAGE_KEY_DIAL_ICON_SIZE] ?? 52);
  document.getElementById('pref-dial-icon-size').value = String(dialIconSize);
  updateDialIconSizeLabel(dialIconSize);
  const dialOpacity = normalizeDialOpacity(stored[STORAGE_KEY_DIAL_OPACITY] ?? 0.9);
  document.getElementById('pref-dial-opacity').value = String(dialOpacity);
  updateDialOpacityLabel(dialOpacity);
  document.getElementById('pref-splash-enabled').checked = stored[STORAGE_KEY_SPLASH_ON] ?? false;
  document.getElementById('pref-splash-public').checked = stored[STORAGE_KEY_SPLASH_PUBLIC_ON] ?? false;
  document.getElementById('splash-provider').value = normalizeSplashProvider(stored[STORAGE_KEY_SPLASH_PROVIDER]);
  document.getElementById('splash-query').value = stored[STORAGE_KEY_SPLASH_QUERY] || '';
  const splashOpacity = normalizeSplashOpacity(stored[STORAGE_KEY_SPLASH_OPACITY] ?? 1);
  document.getElementById('splash-opacity').value = String(splashOpacity);
  updateSplashOpacityLabel(splashOpacity);
  document.getElementById('splash-unsplash-key').value = stored[STORAGE_KEY_SPLASH_UNSPLASH_KEY] || '';

  const splashPreview = document.getElementById('splash-preview');
  const splashData = stored[STORAGE_KEY_SPLASH_DATA] || '';
  if (splashData) {
    splashPreview.src = splashData;
    splashPreview.classList.remove('hidden');
  }

  updateSearchControlState();
  updateSplashControlState();
  updateSyncControlState();
  updateSubtitle();
  updateBackButtonVisibility();
  updateLoginStateUi();
  updateSyncHealthPanel();

  applyActiveProfileTheme();
  renderProfiles();
  initSettingsTabs();
});

// ─── Settings tabs ────────────────────────────────────────────────────────────
function initSettingsTabs() {
  const tabs = Array.from(document.querySelectorAll('.settings-tab'));
  if (tabs.length === 0) return;

  function activate(tabName) {
    for (const tab of tabs) {
      const isActive = tab.dataset.settingsTab === tabName;
      tab.setAttribute('aria-selected', String(isActive));
      tab.classList.toggle('settings-tab--active', isActive);
      const group = document.getElementById(`settings-group-${tab.dataset.settingsTab}`);
      if (group) group.hidden = !isActive;
    }
  }

  const names = tabs.map(tab => tab.dataset.settingsTab);
  const TAB_STORAGE_KEY = 'settings_last_tab';

  function select(tabName, focus = false) {
    activate(tabName);
    try { sessionStorage.setItem(TAB_STORAGE_KEY, tabName); } catch { /* ignore */ }
    if (focus) tabs[names.indexOf(tabName)].focus();
  }

  tabs.forEach((tab, index) => {
    tab.tabIndex = 0;
    tab.addEventListener('click', () => select(tab.dataset.settingsTab));
    tab.addEventListener('keydown', (event) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (!step) return;
      event.preventDefault();
      select(names[(index + step + names.length) % names.length], true);
    });
  });

  const fromHash = window.location.hash.slice(1);
  let remembered = '';
  try { remembered = sessionStorage.getItem(TAB_STORAGE_KEY) || ''; } catch { /* ignore */ }
  activate(names.includes(fromHash) ? fromHash : (names.includes(remembered) ? remembered : names[0]));
}

// ─── Segmented controls ───────────────────────────────────────────────────────
// A <select data-segmented> is shown as a row of buttons. The select stays in
// the DOM (visually hidden) as the source of truth, so existing code that reads
// or sets .value and listens for 'change' keeps working unchanged.
function initSegmentedControls() {
  const valueDescriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');

  for (const select of document.querySelectorAll('select[data-segmented]')) {
    const group = document.createElement('div');
    group.className = 'segmented';
    if (select.hasAttribute('data-segmented-wide')) group.classList.add('segmented--wide');
    group.setAttribute('role', 'radiogroup');
    const labelledBy = select.id && document.querySelector(`label[for="${select.id}"]`);
    if (labelledBy) {
      if (!labelledBy.id) labelledBy.id = `${select.id}-label`;
      group.setAttribute('aria-labelledby', labelledBy.id);
    } else if (select.getAttribute('aria-label')) {
      group.setAttribute('aria-label', select.getAttribute('aria-label'));
    }

    const buttons = Array.from(select.options).map(option => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'segmented__option';
      button.setAttribute('role', 'radio');
      button.dataset.value = option.value;
      button.textContent = option.textContent;
      button.addEventListener('click', () => {
        if (select.disabled || select.value === option.value) return;
        select.value = option.value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });
      group.appendChild(button);
      return button;
    });

    const render = () => {
      const current = valueDescriptor.get.call(select);
      for (const button of buttons) {
        const checked = button.dataset.value === current;
        button.setAttribute('aria-checked', String(checked));
        button.tabIndex = checked ? 0 : -1;
        button.disabled = select.disabled;
      }
    };

    group.addEventListener('keydown', (event) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
      if (!step) return;
      event.preventDefault();
      const index = buttons.findIndex(b => b.dataset.value === select.value);
      const next = buttons[(index + step + buttons.length) % buttons.length];
      next.click();
      next.focus();
    });

    // Re-render whenever code sets the value or disabled state directly.
    Object.defineProperty(select, 'value', {
      configurable: true,
      get() { return valueDescriptor.get.call(this); },
      set(v) { valueDescriptor.set.call(this, v); render(); },
    });
    new MutationObserver(render).observe(select, { attributes: true, attributeFilter: ['disabled'] });
    select.addEventListener('change', render);

    select.classList.add('segmented-source');
    select.insertAdjacentElement('afterend', group);
    render();
  }
}
initSegmentedControls();

// ─── Profiles list ────────────────────────────────────────────────────────────
function renderProfiles() {
  const list   = document.getElementById('profile-list');
  const sorted = [...state.profiles].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
  list.innerHTML = '';

  if (sorted.length === 0) {
    const li = document.createElement('li');
    li.textContent = 'No profiles yet.';
    li.style.color = 'var(--text-muted)';
    li.style.fontSize = '13px';
    list.appendChild(li);
    return;
  }

  for (const profile of sorted) {
    const li = document.createElement('li');
    const name = document.createElement('div');
    name.className = 'item-name';

    const namePrimary = document.createElement('span');
    namePrimary.className = 'item-name-primary';
    namePrimary.textContent = profile.name;

    const nameSecondary = document.createElement('span');
    nameSecondary.className = 'item-name-secondary';
    const dialCount = (profile.dials || []).length;
    nameSecondary.textContent = `${dialCount} dial${dialCount === 1 ? '' : 's'}`;

    name.appendChild(namePrimary);
    name.appendChild(nameSecondary);

    const gridWrap = document.createElement('label');
    gridWrap.className = 'item-grid-setting';
    gridWrap.textContent = 'Grid';
    const gridSelect = document.createElement('select');
    gridSelect.className = 'item-grid-select';
    const autoOpt = document.createElement('option');
    autoOpt.value = '';
    autoOpt.textContent = 'Auto';
    gridSelect.appendChild(autoOpt);
    for (let n = 3; n <= 10; n += 1) {
      const opt = document.createElement('option');
      opt.value = String(n);
      opt.textContent = String(n);
      gridSelect.appendChild(opt);
    }
    const profileGrid = getProfileGridColumns(profile);
    gridSelect.value = profileGrid !== null ? String(profileGrid) : '';
    gridSelect.addEventListener('change', async () => {
      setProfileGridColumns(profile, gridSelect.value);
      await saveState();
      renderProfiles();
      applyActiveProfileTheme();
    });
    gridWrap.appendChild(gridSelect);

    const theme = getProfileTheme(profile);

    const themeWrap = document.createElement('label');
    themeWrap.className = 'item-theme-setting';
    themeWrap.textContent = 'Theme';
    const themeSelect = document.createElement('select');
    themeSelect.className = 'item-theme-select';
    const themeOptions = [
      { value: PROFILE_THEME_MODE_AUTO, label: 'Auto' },
      { value: PROFILE_THEME_MODE_LIGHT, label: 'Light' },
      { value: PROFILE_THEME_MODE_DARK, label: 'Dark' },
      { value: PROFILE_THEME_MODE_CUSTOM, label: 'Custom' },
    ];
    for (const item of themeOptions) {
      const opt = document.createElement('option');
      opt.value = item.value;
      opt.textContent = item.label;
      themeSelect.appendChild(opt);
    }
    themeSelect.value = theme.mode;
    themeSelect.addEventListener('change', async () => {
      const current = getProfileTheme(profile);
      setProfileTheme(profile, themeSelect.value, current.custom);
      await saveState();
      renderProfiles();
      applyActiveProfileTheme();
    });
    themeWrap.appendChild(themeSelect);

    const settings = document.createElement('div');
    settings.className = 'item-settings';
    settings.appendChild(gridWrap);
    settings.appendChild(themeWrap);

    if (theme.mode === PROFILE_THEME_MODE_CUSTOM) {
      const palette = { ...PROFILE_THEME_LIGHT, ...theme.custom };
      const isExpanded = expandedThemeEditorProfileIds.has(profile.id);

      const paletteToggle = document.createElement('button');
      paletteToggle.type = 'button';
      paletteToggle.className = 'btn-secondary btn-sm item-theme-palette-toggle';
      paletteToggle.textContent = isExpanded ? 'Hide custom colors' : 'Edit custom colors';
      paletteToggle.addEventListener('click', () => {
        if (expandedThemeEditorProfileIds.has(profile.id)) {
          expandedThemeEditorProfileIds.delete(profile.id);
        } else {
          expandedThemeEditorProfileIds.add(profile.id);
        }
        renderProfiles();
      });
      settings.appendChild(paletteToggle);

      const paletteWrap = document.createElement('div');
      paletteWrap.className = 'item-theme-palette';
      if (!isExpanded) {
        paletteWrap.classList.add('hidden');
      }

      const labelMap = {
        bg: 'BG',
        surface: 'Card',
        surface2: 'Surface',
        border: 'Border',
        text: 'Text',
        textMuted: 'Muted',
        accent: 'Accent',
        accentDark: 'Accent 2',
      };

      for (const key of PROFILE_THEME_COLOUR_KEYS) {
        const swatchLabel = document.createElement('label');
        swatchLabel.className = 'theme-colour';
        swatchLabel.title = labelMap[key] || key;

        const swatchText = document.createElement('span');
        swatchText.textContent = labelMap[key] || key;

        const swatchPicker = document.createElement('input');
        swatchPicker.type = 'color';
        swatchPicker.className = 'theme-colour__picker';
        swatchPicker.value = normalizeHexColourInput(String(palette[key] || '')) || '#000000';

        const swatchInput = document.createElement('input');
        swatchInput.type = 'text';
        swatchInput.className = 'theme-colour__input';
        swatchInput.autocomplete = 'off';
        swatchInput.spellcheck = false;
        swatchInput.placeholder = '#RRGGBB';
        swatchInput.maxLength = 7;
        swatchInput.value = normalizeHexColourInput(String(palette[key] || '')) || '#000000';

        const saveThemeColour = async rawValue => {
          const normalized = normalizeHexColourInput(rawValue);
          if (!normalized) {
            swatchInput.classList.add('theme-colour__input--invalid');
            return;
          }
          swatchInput.classList.remove('theme-colour__input--invalid');
          swatchInput.value = normalized;
          swatchPicker.value = normalized;
          const current = getProfileTheme(profile);
          const nextCustom = { ...current.custom, [key]: normalized };
          setProfileTheme(profile, PROFILE_THEME_MODE_CUSTOM, nextCustom);
          await saveState();
          applyActiveProfileTheme();
        };

        swatchInput.addEventListener('input', () => {
          const normalized = normalizeHexColourInput(swatchInput.value);
          if (normalized) {
            swatchInput.classList.remove('theme-colour__input--invalid');
            swatchPicker.value = normalized;
          }
        });
        swatchInput.addEventListener('change', () => {
          void saveThemeColour(swatchInput.value);
        });
        swatchInput.addEventListener('blur', () => {
          void saveThemeColour(swatchInput.value);
        });

        swatchPicker.addEventListener('input', () => {
          swatchInput.classList.remove('theme-colour__input--invalid');
          swatchInput.value = swatchPicker.value;
        });
        swatchPicker.addEventListener('change', () => {
          void saveThemeColour(swatchPicker.value);
        });

        swatchLabel.appendChild(swatchText);
        swatchLabel.appendChild(swatchPicker);
        swatchLabel.appendChild(swatchInput);
        paletteWrap.appendChild(swatchLabel);
      }
      settings.appendChild(paletteWrap);
    } else {
      expandedThemeEditorProfileIds.delete(profile.id);
    }

    const actions = document.createElement('div');
    actions.className = 'item-actions';

    const renameBtn = document.createElement('button');
    renameBtn.className = 'btn-secondary btn-sm btn-icon-compact';
    SyncClient.setIcon(renameBtn, 'edit');
    renameBtn.title = `Rename ${profile.name}`;
    renameBtn.setAttribute('aria-label', `Rename ${profile.name}`);
    renameBtn.addEventListener('click', () => renameProfile(profile));

    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'btn-danger btn-sm btn-icon-compact';
    SyncClient.setIcon(deleteBtn, 'delete');
    deleteBtn.title = `Delete ${profile.name}`;
    deleteBtn.setAttribute('aria-label', `Delete ${profile.name}`);
    deleteBtn.addEventListener('click', () => deleteProfile(profile));

    actions.appendChild(renameBtn);
    actions.appendChild(deleteBtn);
    li.appendChild(name);
    li.appendChild(settings);
    li.appendChild(actions);
    list.appendChild(li);
  }
}

async function renameProfile(profile) {
  const name = await showProfileEditDialog(profile);
  if (!name) return;
  if (name === profile.name) return;
  profile.name = name;
  await saveState();
  renderProfiles();
  applyActiveProfileTheme();
}

async function showProfileEditDialog(profile) {
  return new Promise(resolve => {
    const modal = document.getElementById('profile-edit-modal');
    const nameInput = document.getElementById('profile-edit-name');
    const statusEl = document.getElementById('profile-edit-status');
    const cancelBtn = document.getElementById('btn-profile-edit-cancel');
    const saveBtn = document.getElementById('btn-profile-edit-save');

    if (!modal || !nameInput || !statusEl || !cancelBtn || !saveBtn) {
      resolve(null);
      return;
    }

    const validate = () => {
      const value = nameInput.value.trim();
      if (!value) {
        statusEl.textContent = 'Profile name is required.';
        statusEl.className = 'field-hint err';
        return false;
      }
      statusEl.textContent = '';
      statusEl.className = 'field-hint';
      return true;
    };

    const handleClose = result => {
      modal.classList.add('modal--hidden');
      cancelBtn.removeEventListener('click', handleCancel);
      saveBtn.removeEventListener('click', handleSave);
      nameInput.removeEventListener('input', handleInput);
      nameInput.removeEventListener('keydown', handleKeydown);
      modal.removeEventListener('click', handleBackdropClick);
      releaseModalFocusTrap('profile-edit-modal', true);
      announceA11y('Edit profile dialog closed');
      resolve(result);
    };

    const handleCancel = () => handleClose(null);
    const handleSave = () => {
      if (!validate()) return;
      handleClose(nameInput.value.trim());
    };
    const handleInput = () => {
      validate();
    };
    const handleKeydown = event => {
      if (event.key === 'Enter') {
        event.preventDefault();
        handleSave();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        handleCancel();
      }
    };
    const handleBackdropClick = event => {
      if (event.target === modal || event.target.classList?.contains('modal-overlay')) {
        handleCancel();
      }
    };

    nameInput.value = profile?.name || '';
    statusEl.textContent = '';
    statusEl.className = 'field-hint';

    cancelBtn.addEventListener('click', handleCancel);
    saveBtn.addEventListener('click', handleSave);
    nameInput.addEventListener('input', handleInput);
    nameInput.addEventListener('keydown', handleKeydown);
    modal.addEventListener('click', handleBackdropClick);

    modal.classList.remove('modal--hidden');
    activateModalFocusTrap('profile-edit-modal', '#profile-edit-name');
    nameInput.select();
    announceA11y('Edit profile dialog opened');
  });
}

async function showProfileDeleteDialog(profile) {
  const dialCount = (profile?.dials || []).length;
  return showConfirmDialog({
    title: 'Delete Profile',
    message: `Delete profile "${profile.name}" and ${dialCount} dial${dialCount === 1 ? '' : 's'}? This cannot be undone from Settings.`,
    confirmLabel: 'Delete profile',
  });
}

/** Styled replacement for window.confirm(), built on the delete-profile modal. */
async function showConfirmDialog({ title, message, confirmLabel = 'Confirm' }) {
  return new Promise(resolve => {
    const modal = document.getElementById('profile-delete-modal');
    const titleEl = document.getElementById('profile-delete-title');
    const description = document.getElementById('profile-delete-description');
    const cancelBtn = document.getElementById('btn-profile-delete-cancel');
    const confirmBtn = document.getElementById('btn-profile-delete-confirm');

    if (!modal || !titleEl || !description || !cancelBtn || !confirmBtn) {
      resolve(false);
      return;
    }

    titleEl.textContent = title;
    description.textContent = message;
    confirmBtn.textContent = confirmLabel;

    const handleClose = shouldDelete => {
      modal.classList.add('modal--hidden');
      cancelBtn.removeEventListener('click', handleCancel);
      confirmBtn.removeEventListener('click', handleConfirm);
      modal.removeEventListener('keydown', handleKeydown);
      modal.removeEventListener('click', handleBackdropClick);
      releaseModalFocusTrap('profile-delete-modal', true);
      announceA11y(`${title} dialog closed`);
      resolve(shouldDelete);
    };

    const handleCancel = () => handleClose(false);
    const handleConfirm = () => handleClose(true);
    const handleBackdropClick = event => {
      if (event.target === modal || event.target.classList?.contains('modal-overlay')) {
        handleClose(false);
      }
    };
    const handleKeydown = event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        handleCancel();
        return;
      }
      if (event.key === 'Enter') {
        const target = event.target;
        const tag = target instanceof HTMLElement ? target.tagName : '';
        // Focused buttons handle Enter themselves; otherwise Enter on the
        // (default-focused) Cancel button would confirm the delete.
        if (tag !== 'TEXTAREA' && tag !== 'BUTTON') {
          event.preventDefault();
          handleConfirm();
        }
      }
    };

    cancelBtn.addEventListener('click', handleCancel);
    confirmBtn.addEventListener('click', handleConfirm);
    modal.addEventListener('keydown', handleKeydown);
    modal.addEventListener('click', handleBackdropClick);
    modal.classList.remove('modal--hidden');
    activateModalFocusTrap('profile-delete-modal', '#btn-profile-delete-cancel');
    announceA11y(`${title} dialog opened`);
  });
}

async function deleteProfile(profile) {
  const shouldDelete = await showProfileDeleteDialog(profile);
  if (!shouldDelete) return;
  const activeId = (await chromeGet([STORAGE_KEY_ACTIVE]))[STORAGE_KEY_ACTIVE];
  state.profiles = state.profiles.filter(p => p.id !== profile.id);
  if (activeId === profile.id) {
    activeProfileId = state.profiles[0]?.id ?? null;
    await chrome.storage.local.set({ [STORAGE_KEY_ACTIVE]: activeProfileId });
  }
  await saveState();
  renderProfiles();
  applyActiveProfileTheme();
}

async function addProfile() {
  const input = document.getElementById('new-profile-name');
  const name = input.value.trim();
  if (!name) {
    input.focus();
    return;
  }

  state.profiles.push({
    id: uuid(),
    name,
    position: state.profiles.length,
    properties: {},
    dials: [],
  });
  input.value = '';
  await saveState();
  renderProfiles();
  applyActiveProfileTheme();
}

async function clearLocal() {
  const confirmed = await showConfirmDialog({
    title: 'Clear local data',
    message: 'Clear all locally cached dial data from this browser? Export a backup first if you might need it.',
    confirmLabel: 'Clear data',
  });
  if (!confirmed) return;
  await chrome.storage.local.remove([STORAGE_KEY_STATE, STORAGE_KEY_ACTIVE]);
  state = { profiles: [] };
  activeProfileId = null;
  renderProfiles();
  applyActiveProfileTheme();
  setBackupStatus('Local data cleared.', 'ok');
}

// ─── Sync settings ────────────────────────────────────────────────────────────
async function saveSyncSettings() {
  setLastSyncAction('save');
  debug('saveSyncSettings called');
  const mode = document.getElementById('sync-mode').value;
  const rawUrl = document.getElementById('sync-server-url').value.trim();
  const username = document.getElementById('sync-username').value.trim();
  const password = document.getElementById('sync-password').value;

  let normalizedUrl = '';
  if (mode === 'server') {
    debug('Server mode - validating settings');
    if (!rawUrl || !username || !password) {
      debug('Missing required credentials');
      setSyncStatus('Server URL, username, and password are required for server mode.', 'err');
      return;
    }
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('bad protocol');
      }
      normalizedUrl = parsed.origin;
      debug('Server URL validated:', normalizedUrl);
    } catch {
      debug('Invalid server URL');
      setSyncStatus('Enter a valid server URL.', 'err');
      return;
    }
  } else {
    debug('Switching to local mode');
  }

  debug('Saving sync settings to storage');
  await chrome.storage.local.set({
    [STORAGE_KEY_SYNC_MODE]: mode,
    [STORAGE_KEY_SYNC_SERVER_URL]: normalizedUrl,
    [STORAGE_KEY_SYNC_USERNAME]: username,
    [STORAGE_KEY_SYNC_AUTH_VIEW]: document.getElementById('sync-auth-view').value,
  });

  updateSubtitle();

  if (mode === 'server') {
    debug('Logging in...');
    setSyncStatus('Sync settings saved. Logging in...', 'ok');
    await loginToServer(normalizedUrl, username, password);
    return;
  }

  syncLoggedIn = false;
  syncLoggedUser = '';
  debug('Cleared sync login state');
  await SyncClient.clearSession();
  updateLoginStateUi();
  updateSyncControlState();
  debug('Sync settings saved in local mode');
  setSyncStatus('Sync settings saved (local mode).', 'ok');
}

async function loginToServer(baseUrl, username, password) {
  debug('Logging in to', baseUrl);
  setSyncStatus('Logging in...', 'ok');
  setSyncMfaPending(null);
  try {
    await SyncClient.login(baseUrl, username, password);
    onSyncLoginSucceeded(username);
  } catch (err) {
    await onSyncLoginFailed();
    if (err.code === 'MFA_REQUIRED' && err.mfa) {
      document.getElementById('sync-password').value = '';
      setSyncMfaPending({ baseUrl, username, ...err.mfa });
      return;
    }
    setSyncStatus(`Login failed: ${err.message}`, 'err');
  }
}

function onSyncLoginSucceeded(username) {
  syncLoggedIn = true;
  syncLoggedUser = username;
  setSyncMfaPending(null);
  document.getElementById('sync-password').value = '';
  updateLoginStateUi();
  updateSyncControlState();
  setSyncStatus('Login successful.', 'ok');
}

async function onSyncLoginFailed() {
  syncLoggedIn = false;
  syncLoggedUser = '';
  await SyncClient.clearSession();
  updateLoginStateUi();
  updateSyncControlState();
}

// ─── Two-factor login ─────────────────────────────────────────────────────────
// { baseUrl, username, ticket, methods } between the password and code steps.
let syncPendingMfa = null;

function setSyncMfaPending(pending) {
  syncPendingMfa = pending;
  const section = document.getElementById('sync-mfa-section');
  section.hidden = !pending;
  if (!pending) return;

  const methods = pending.methods || [];
  const intro = document.getElementById('sync-mfa-intro');
  if (methods.includes('totp')) {
    intro.textContent = 'This account uses two-factor authentication. Enter the 6-digit code from your authenticator app, or a recovery code.';
  } else {
    // Passkeys can't be used from an extension page — only on the server's own site.
    intro.textContent = 'This account signs in with a passkey. Use "Sign in via browser", or enter a recovery code.';
  }
  const codeInput = document.getElementById('sync-mfa-code');
  codeInput.value = '';
  codeInput.focus();
  setSyncStatus('Two-factor authentication required.', 'ok');
}

async function verifySyncMfaCode() {
  if (!syncPendingMfa) return;
  const code = document.getElementById('sync-mfa-code').value.trim();
  if (!code) {
    setSyncStatus('Enter your two-factor code.', 'err');
    return;
  }
  const { baseUrl, username, ticket } = syncPendingMfa;
  setSyncStatus('Verifying...', 'ok');
  try {
    const body = await SyncClient.completeMfaLogin(baseUrl, ticket, code, username);
    onSyncLoginSucceeded(body.username || username);
    if (typeof body.recovery_codes_remaining === 'number') {
      setSyncStatus(`Logged in with a recovery code — ${body.recovery_codes_remaining} left. Manage them in the account portal.`, 'ok');
    }
  } catch (err) {
    if (err.code === 'MFA_TICKET_INVALID') {
      setSyncMfaPending(null);
      setSyncStatus(`${err.message}`, 'err');
      return;
    }
    setSyncStatus(`Verification failed: ${err.message}`, 'err');
  }
}

// ─── Sign in via browser (passkeys) ───────────────────────────────────────────
// Passkeys belong to the server's domain, so this page can't use them directly.
// Instead the portal signs the user in and hands back a one-time code bound to
// a PKCE challenge only this page can answer; we read it from the tab we opened.
function randomBase64url(byteLength) {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  return bytesToBase64url(bytes);
}

function bytesToBase64url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function pkceChallengeFor(verifier) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return bytesToBase64url(new Uint8Array(digest));
}

let browserLoginCleanup = null;

async function loginViaBrowser() {
  const rawUrl = document.getElementById('sync-server-url').value.trim();
  let baseUrl = '';
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('bad protocol');
    baseUrl = parsed.origin;
  } catch {
    setSyncStatus('Enter a valid server URL first.', 'err');
    return;
  }

  if (browserLoginCleanup) browserLoginCleanup();
  setSyncMfaPending(null);

  const verifier = randomBase64url(32);
  const state = randomBase64url(16);
  const challenge = await pkceChallengeFor(verifier);
  const completePrefix = `${baseUrl}/portal/extension-complete.html#`;
  const portalUrl = `${baseUrl}/portal/?${new URLSearchParams({ ext_challenge: challenge, ext_state: state })}`;

  const tab = await chrome.tabs.create({ url: portalUrl });
  setSyncStatus('Finish signing in in the new tab, then approve the extension sign-in.', 'ok');

  let finished = false;
  const onUpdated = (tabId, changeInfo, updatedTab) => {
    if (tabId !== tab.id || finished) return;
    const url = changeInfo.url || updatedTab.url || '';
    if (!url.startsWith(completePrefix)) return;
    finished = true;
    cleanup();
    chrome.tabs.remove(tabId).catch(() => {});
    void completeBrowserLogin(baseUrl, url, state, verifier);
  };
  const onRemoved = (tabId) => {
    if (tabId !== tab.id || finished) return;
    finished = true;
    cleanup();
    setSyncStatus('Browser sign-in was cancelled.', 'err');
  };
  function cleanup() {
    chrome.tabs.onUpdated.removeListener(onUpdated);
    chrome.tabs.onRemoved.removeListener(onRemoved);
    browserLoginCleanup = null;
  }
  browserLoginCleanup = cleanup;
  chrome.tabs.onUpdated.addListener(onUpdated);
  chrome.tabs.onRemoved.addListener(onRemoved);
}

async function completeBrowserLogin(baseUrl, completeUrl, expectedState, verifier) {
  const params = new URLSearchParams(new URL(completeUrl).hash.slice(1));
  if (params.get('state') !== expectedState || !params.get('code')) {
    setSyncStatus('Browser sign-in failed: the response did not match this request. Try again.', 'err');
    return;
  }

  setSyncStatus('Completing sign-in...', 'ok');
  try {
    const body = await SyncClient.exchangeHandoffCode(baseUrl, params.get('code'), verifier);
    document.getElementById('sync-mode').value = 'server';
    document.getElementById('sync-server-url').value = baseUrl;
    document.getElementById('sync-username').value = body.username || '';
    await chrome.storage.local.set({
      [STORAGE_KEY_SYNC_MODE]: 'server',
      [STORAGE_KEY_SYNC_SERVER_URL]: baseUrl,
      [STORAGE_KEY_SYNC_USERNAME]: body.username || '',
      [STORAGE_KEY_SYNC_AUTH_VIEW]: 'login',
    });
    updateSubtitle();
    onSyncLoginSucceeded(body.username || '');
  } catch (err) {
    await onSyncLoginFailed();
    setSyncStatus(`Browser sign-in failed: ${err.message}`, 'err');
  }
}

async function testSyncConnection() {
  setLastSyncAction('test');
  debug('testSyncConnection called');
  const mode = document.getElementById('sync-mode').value;
  const rawUrl = document.getElementById('sync-server-url').value.trim();
  const username = document.getElementById('sync-username').value.trim();
  const password = document.getElementById('sync-password').value;

  if (mode !== 'server') {
    debug('Not in server mode');
    setSyncStatus('Connection test is only available in server mode.', 'err');
    return;
  }
  if (!rawUrl || !username || !password) {
    debug('Missing connection test credentials');
    setSyncStatus('Enter server URL, username, and password first.', 'err');
    return;
  }

  let baseUrl = '';
  try {
    const parsed = new URL(rawUrl);
    baseUrl = parsed.origin;
    debug('Testing connection to:', baseUrl);
  } catch {
    debug('Invalid URL format');
    setSyncStatus('Enter a valid server URL.', 'err');
    return;
  }

  await loginToServer(baseUrl, username, password);
}

async function registerAccount() {
  setLastSyncAction('register');
  const rawUrl = document.getElementById('sync-server-url').value.trim();
  const username = document.getElementById('register-username').value.trim();
  const email = document.getElementById('register-email').value.trim();
  const password = document.getElementById('register-password').value;

  if (!rawUrl) {
    setSyncStatus('Enter a server URL before registering.', 'err');
    return;
  }
  if (!username || !email || !password) {
    setSyncStatus('Enter username, email, and password to register.', 'err');
    return;
  }

  let baseUrl = '';
  try {
    const parsed = new URL(rawUrl);
    baseUrl = parsed.origin;
  } catch {
    setSyncStatus('Enter a valid server URL.', 'err');
    return;
  }

  setSyncStatus('Registering account...', 'ok');
  try {
    const resp = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, email, password }),
    });

    if (resp.status === 201) {
      document.getElementById('sync-username').value = username;
      document.getElementById('register-password').value = '';
      document.getElementById('sync-auth-view').value = 'login';
      await chrome.storage.local.set({ [STORAGE_KEY_SYNC_AUTH_VIEW]: 'login' });
      updateSyncControlState();
      setSyncStatus('Account registered. Logging in...', 'ok');
      await loginToServer(baseUrl, username, password);
      return;
    }

    if (resp.status === 409) {
      const body = await resp.json().catch(() => ({}));
      setSyncStatus(body.code === 'EMAIL_EXISTS' ? 'Email already registered.' : 'Username already exists.', 'err');
      return;
    }

    if (resp.status === 403) {
      const body = await resp.json().catch(() => ({}));
      if (body.code === 'REGISTRATION_DISABLED') {
        setSyncStatus('Registration is currently disabled on this server. Ask the admin to enable it.', 'err');
        return;
      }
    }

    const body = await resp.json().catch(() => ({}));
    setSyncStatus(body.error ? `Register failed: ${body.error}` : `Register failed: HTTP ${resp.status}`, 'err');
  } catch (err) {
    setSyncStatus(`Register failed: ${err.message}`, 'err');
  }
}

async function changeSyncPassword() {
  setLastSyncAction('change-password');
  const changeBtn = document.getElementById('btn-sync-change-password');
  const cancelBtn = document.getElementById('btn-sync-password-cancel');

  const syncConfig = await getSyncConfig();

  if (syncConfig.mode !== 'server' || !syncConfig.serverUrl || !syncConfig.username || !syncConfig.token) {
    setSyncStatus('Log in before changing your password.', 'err');
    return;
  }

  const currentPassword = document.getElementById('sync-current-password').value;
  const newPassword = document.getElementById('sync-new-password').value;
  const confirmPassword = document.getElementById('sync-confirm-password').value;

  if (!currentPassword || !newPassword || !confirmPassword) {
    setSyncStatus('Fill in current, new, and confirm password.', 'err');
    return;
  }
  if (newPassword.length < 8 || newPassword.length > 200) {
    setSyncStatus('New password must be 8-200 characters.', 'err');
    return;
  }
  if (newPassword !== confirmPassword) {
    setSyncStatus('New password and confirmation do not match.', 'err');
    return;
  }

  setSyncStatus('Changing password...', 'ok');
  const originalChangeText = changeBtn.textContent;
  changeBtn.textContent = 'Changing...';
  changeBtn.classList.add('btn-syncing');
  changeBtn.disabled = true;
  cancelBtn.disabled = true;

  try {
    const resp = await fetch(`${syncConfig.serverUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...SyncClient.authHeaders(syncConfig),
      },
      body: JSON.stringify({
        username: syncConfig.username,
        current_password: currentPassword,
        new_password: newPassword,
      }),
    });

    if (!resp.ok) {
      const body = await resp.json().catch(() => ({}));
      if (resp.status === 403 && body.error === 'current password is incorrect') {
        setSyncStatus('Current password is incorrect.', 'err');
        return;
      }
      setSyncStatus(body.error || `Password change failed (HTTP ${resp.status}).`, 'err');
      return;
    }

    const body = await resp.json().catch(() => ({}));
    if (body.token) {
      await SyncClient.storeToken(body.token, body.expires_at);
    }

    document.getElementById('sync-current-password').value = '';
    document.getElementById('sync-new-password').value = '';
    document.getElementById('sync-confirm-password').value = '';

    setSyncStatus('Password changed successfully.', 'ok');
    setSyncPasswordChangeExpanded(false, true);
  } catch (err) {
    setSyncStatus(`Password change failed: ${err.message}`, 'err');
  } finally {
    changeBtn.classList.remove('btn-syncing');
    changeBtn.textContent = originalChangeText;
    updateSyncControlState();
  }
}

function setSyncPasswordChangeExpanded(expanded, clearFields = false) {
  syncPasswordChangeExpanded = !!expanded;
  const section = document.getElementById('sync-password-change-section');
  const toggleBtn = document.getElementById('btn-sync-password-toggle');

  section.style.display = syncPasswordChangeExpanded ? '' : 'none';
  toggleBtn.textContent = syncPasswordChangeExpanded ? 'Cancel' : 'Change password';

  if (clearFields) {
    document.getElementById('sync-current-password').value = '';
    document.getElementById('sync-new-password').value = '';
    document.getElementById('sync-confirm-password').value = '';
  }
}

// ─── Backup / restore ─────────────────────────────────────────────────────────
function exportJson() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `browser-dials-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  setBackupStatus('Backup exported.', 'ok');
}

async function importJson(file) {
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    if (!parsed || !Array.isArray(parsed.profiles)) {
      throw new Error('Invalid backup format');
    }
    state = normalizeState(parsed);
    await saveState();
    if (!(await chromeGet([STORAGE_KEY_ACTIVE]))[STORAGE_KEY_ACTIVE] && state.profiles[0]) {
      activeProfileId = state.profiles[0].id;
      await chrome.storage.local.set({ [STORAGE_KEY_ACTIVE]: activeProfileId });
    }
    renderProfiles();
    applyActiveProfileTheme();
    setBackupStatus('Backup imported.', 'ok');
  } catch (err) {
    setBackupStatus(`Import failed: ${err.message}`, 'err');
  }
}

function normalizeState(raw) {
  const profiles = raw.profiles.map((profile, pIdx) => {
    const profileId = String(profile.id || crypto.randomUUID());
    const dials = Array.isArray(profile.dials) ? profile.dials : [];
    return {
      id: profileId,
      name: String(profile.name || 'Profile'),
      position: Number.isInteger(profile.position) ? profile.position : pIdx,
      properties: (() => {
        const props = normalizeProfileProperties(profile.properties);
        const legacyGrid = normalizeGridColumns(profile.grid_columns);
        if (legacyGrid !== null && props.grid_columns === undefined) {
          props.grid_columns = legacyGrid;
        }
        return props;
      })(),
      dials: dials.map((dial, dIdx) => ({
        id: String(dial.id || crypto.randomUUID()),
        profile_id: profileId,
        type: dial.type === 'folder' ? 'folder' : 'dial',
        title: String(dial.title || ''),
        url: dial.type === 'folder' ? '' : String(dial.url || 'https://example.com'),
        position: Number.isInteger(dial.position) ? dial.position : dIdx,
        icon_data: typeof dial.icon_data === 'string' ? dial.icon_data : null,
        icon_bg: typeof dial.icon_bg === 'string' ? dial.icon_bg : null,
        items: dial.type === 'folder'
          ? (Array.isArray(dial.items) ? dial.items : []).map(item => ({
              id: String(item.id || crypto.randomUUID()),
              title: String(item.title || ''),
              url: String(item.url || 'https://example.com'),
              icon_data: typeof item.icon_data === 'string' ? item.icon_data : null,
              icon_bg: typeof item.icon_bg === 'string' ? item.icon_bg : null,
            }))
          : undefined,
      })),
    };
  });
  return { profiles };
}

// ─── Preferences ─────────────────────────────────────────────────────────────
const STORAGE_KEY_UI_THEME = 'ui_theme'; // read by theme.js on every page

(async () => {
  const select = document.getElementById('pref-theme');
  const stored = await chrome.storage.local.get(STORAGE_KEY_UI_THEME);
  select.value = ['light', 'dark'].includes(stored[STORAGE_KEY_UI_THEME]) ? stored[STORAGE_KEY_UI_THEME] : 'system';
  select.addEventListener('change', async e => {
    await chrome.storage.local.set({ [STORAGE_KEY_UI_THEME]: e.target.value });
  });
})();

document.getElementById('pref-new-tab').addEventListener('change', async e => {
  await chrome.storage.local.set({ [STORAGE_KEY_OPEN_IN_TAB]: e.target.checked });
});

document.getElementById('pref-search-enabled').addEventListener('change', async e => {
  await chrome.storage.local.set({ [STORAGE_KEY_SEARCH_ENABLED]: e.target.checked });
  updateSearchControlState();
});

document.getElementById('pref-search-engine').addEventListener('change', async e => {
  await chrome.storage.local.set({ [STORAGE_KEY_SEARCH_ENGINE]: e.target.value });
});

document.getElementById('pref-dial-icon-size').addEventListener('input', e => {
  updateDialIconSizeLabel(e.target.value);
});

document.getElementById('pref-dial-icon-size').addEventListener('change', async e => {
  const value = normalizeDialIconSize(e.target.value);
  document.getElementById('pref-dial-icon-size').value = String(value);
  updateDialIconSizeLabel(value);
  await chrome.storage.local.set({ [STORAGE_KEY_DIAL_ICON_SIZE]: value });
  await syncSettingsToServerIfEnabled();
});

document.getElementById('pref-dial-opacity').addEventListener('input', e => {
  updateDialOpacityLabel(e.target.value);
});

document.getElementById('pref-dial-opacity').addEventListener('change', async e => {
  const value = normalizeDialOpacity(e.target.value);
  document.getElementById('pref-dial-opacity').value = String(value);
  updateDialOpacityLabel(value);
  await chrome.storage.local.set({ [STORAGE_KEY_DIAL_OPACITY]: value });
  await syncSettingsToServerIfEnabled();
});

document.getElementById('pref-splash-enabled').addEventListener('change', async e => {
  await chrome.storage.local.set({ [STORAGE_KEY_SPLASH_ON]: e.target.checked });
  updateSplashControlState();
  await syncSettingsToServerIfEnabled();
});

document.getElementById('pref-splash-public').addEventListener('change', async e => {
  await chrome.storage.local.set({ [STORAGE_KEY_SPLASH_PUBLIC_ON]: e.target.checked });
  updateSplashControlState();
  await syncSettingsToServerIfEnabled();
});

document.getElementById('splash-provider').addEventListener('change', async e => {
  await chrome.storage.local.set({
    [STORAGE_KEY_SPLASH_PROVIDER]: normalizeSplashProvider(e.target.value),
    [STORAGE_KEY_SPLASH_PUBLIC_URL]: '',
    [STORAGE_KEY_SPLASH_PUBLIC_LAST_FETCH]: 0,
    [STORAGE_KEY_SPLASH_REFRESH]: Date.now(),
  });
  updateSplashControlState();
  await syncSettingsToServerIfEnabled();
});

document.getElementById('splash-query').addEventListener('change', async e => {
  await chrome.storage.local.set({
    [STORAGE_KEY_SPLASH_QUERY]: e.target.value.trim(),
    [STORAGE_KEY_SPLASH_PUBLIC_URL]: '',
    [STORAGE_KEY_SPLASH_PUBLIC_LAST_FETCH]: 0,
    [STORAGE_KEY_SPLASH_REFRESH]: Date.now(),
  });
  await syncSettingsToServerIfEnabled();
});

document.getElementById('splash-unsplash-key').addEventListener('change', async e => {
  await chrome.storage.local.set({
    [STORAGE_KEY_SPLASH_UNSPLASH_KEY]: e.target.value.trim(),
    [STORAGE_KEY_SPLASH_PUBLIC_URL]: '',
    [STORAGE_KEY_SPLASH_PUBLIC_LAST_FETCH]: 0,
    [STORAGE_KEY_SPLASH_REFRESH]: Date.now(),
  });
  await syncSettingsToServerIfEnabled();
});

document.getElementById('splash-opacity').addEventListener('input', e => {
  updateSplashOpacityLabel(e.target.value);
});

document.getElementById('splash-opacity').addEventListener('change', async e => {
  const value = normalizeSplashOpacity(e.target.value);
  document.getElementById('splash-opacity').value = String(value);
  updateSplashOpacityLabel(value);
  await chrome.storage.local.set({
    [STORAGE_KEY_SPLASH_OPACITY]: value,
    [STORAGE_KEY_SPLASH_OPACITY_UPDATED_AT]: Date.now(),
  });
  await syncSettingsToServerIfEnabled();
});

document.getElementById('sync-mode').addEventListener('change', (e) => {
  updateSyncControlState();
  updateSubtitle();
  setSyncStatus('', 'ok');
  // "This browser only" has no other controls (the server card is hidden), so
  // save it right away. Switching to server mode is saved when signing in.
  if (e.target.value === 'local') {
    saveSyncSettings().catch(err => setSyncStatus(err.message, 'err'));
  }
});

document.getElementById('sync-auth-view').addEventListener('change', async e => {
  await chrome.storage.local.set({ [STORAGE_KEY_SYNC_AUTH_VIEW]: e.target.value });
  updateSyncControlState();
});

document.getElementById('btn-sync-logout').addEventListener('click', async () => {
  syncLoggedIn = false;
  syncLoggedUser = '';
  setSyncPasswordChangeExpanded(false, true);
  await SyncClient.logout();
  updateLoginStateUi();
  updateSyncControlState();
  setSyncStatus('Logged out. You can log on with another account.', 'ok');
});

['sync-server-url', 'sync-username', 'sync-password'].forEach(id => {
  document.getElementById(id).addEventListener('input', async () => {
    if (!syncLoggedIn) {
      updateSyncHealthPanel();
      return;
    }
    syncLoggedIn = false;
    syncLoggedUser = '';
    await SyncClient.clearSession();
    updateLoginStateUi();
    updateSyncControlState();
  });
});

async function uploadSplashImage(file) {
  if (!file) return;
  if (file.size > 2 * 1024 * 1024) {
    setSplashStatus('Image too large (max 2 MB).', 'err');
    return;
  }

  const data = await readFileAsDataUrl(file);
  await chrome.storage.local.set({
    [STORAGE_KEY_SPLASH_DATA]: data,
    [STORAGE_KEY_SPLASH_ON]: true,
  });

  const preview = document.getElementById('splash-preview');
  preview.src = data;
  preview.classList.remove('hidden');
  document.getElementById('pref-splash-enabled').checked = true;
  setSplashStatus('Splash image saved.', 'ok');
  await syncSettingsToServerIfEnabled();
}

async function clearSplashImage() {
  await chrome.storage.local.remove([STORAGE_KEY_SPLASH_DATA]);
  const preview = document.getElementById('splash-preview');
  preview.src = '';
  preview.classList.add('hidden');
  setSplashStatus('Splash image cleared.', 'ok');
  await syncSettingsToServerIfEnabled();
}

async function refreshPublicSplash() {
  await chrome.storage.local.set({
    [STORAGE_KEY_SPLASH_REFRESH]: Date.now(),
    [STORAGE_KEY_SPLASH_PUBLIC_URL]: '',
    [STORAGE_KEY_SPLASH_PUBLIC_LAST_FETCH]: 0,
  });
  setSplashStatus('Requested a fresh public background.', 'ok');
  await syncSettingsToServerIfEnabled();
}

async function saveSplashSettings() {
  const splashEnabled = document.getElementById('pref-splash-enabled').checked;
  const publicEnabled = document.getElementById('pref-splash-public').checked;
  const provider = normalizeSplashProvider(document.getElementById('splash-provider').value);
  const query = document.getElementById('splash-query').value.trim();
  const unsplashKey = document.getElementById('splash-unsplash-key').value.trim();
  const opacity = normalizeSplashOpacity(document.getElementById('splash-opacity').value);

  if (publicEnabled && provider === 'unsplash' && !unsplashKey) {
    setSplashStatus('Unsplash requires an access key.', 'err');
    document.getElementById('splash-unsplash-key').focus();
    return;
  }

  await chrome.storage.local.set({
    [STORAGE_KEY_SPLASH_ON]: splashEnabled,
    [STORAGE_KEY_SPLASH_PUBLIC_ON]: publicEnabled,
    [STORAGE_KEY_SPLASH_PROVIDER]: provider,
    [STORAGE_KEY_SPLASH_QUERY]: query,
    [STORAGE_KEY_SPLASH_UNSPLASH_KEY]: unsplashKey,
    [STORAGE_KEY_SPLASH_OPACITY]: opacity,
    [STORAGE_KEY_SPLASH_OPACITY_UPDATED_AT]: Date.now(),
    [STORAGE_KEY_SPLASH_PUBLIC_URL]: '',
    [STORAGE_KEY_SPLASH_PUBLIC_LAST_FETCH]: 0,
    [STORAGE_KEY_SPLASH_REFRESH]: Date.now(),
  });

  updateSplashOpacityLabel(opacity);
  updateSplashControlState();
  setSplashStatus('Splash settings saved and applied.', 'ok');
  await syncSettingsToServerIfEnabled();
}

function updateSearchControlState() {
  const enabled = document.getElementById('pref-search-enabled').checked;
  document.getElementById('pref-search-engine').disabled = !enabled;
}

function updateSplashControlState() {
  const usingPublic = document.getElementById('pref-splash-public').checked;
  const splashEnabled = document.getElementById('pref-splash-enabled').checked;
  const provider = normalizeSplashProvider(document.getElementById('splash-provider').value);
  const needsUnsplashKey = usingPublic && provider === 'unsplash';
  document.getElementById('splash-provider').disabled = !usingPublic;
  document.getElementById('splash-query').disabled = !usingPublic;
  document.getElementById('splash-opacity').disabled = !splashEnabled;
  document.getElementById('splash-unsplash-key').disabled = !needsUnsplashKey;
  document.getElementById('splash-unsplash-key-field').style.display = needsUnsplashKey ? 'flex' : 'none';
  document.getElementById('btn-splash-refresh').disabled = !usingPublic;
  document.getElementById('btn-splash-upload').disabled = usingPublic;
  document.getElementById('btn-splash-clear').disabled = usingPublic;
  document.getElementById('splash-public-options').hidden = !usingPublic;
  document.getElementById('btn-splash-refresh').hidden = !usingPublic;
  document.getElementById('btn-splash-upload').hidden = usingPublic;
  document.getElementById('btn-splash-clear').hidden = usingPublic;
}

function updatePortalLink() {
  const mode = document.getElementById('sync-mode').value;
  const rawUrl = document.getElementById('sync-server-url').value.trim();
  const row = document.getElementById('sync-portal-row');
  const link = document.getElementById('link-open-portal');
  const forgotLink = document.getElementById('link-forgot-password');

  let portalUrl = '';
  if (mode === 'server' && rawUrl) {
    try {
      portalUrl = `${new URL(rawUrl).origin}/portal/`;
    } catch {
      portalUrl = '';
    }
  }

  if (forgotLink) {
    if (portalUrl) {
      forgotLink.href = portalUrl;
      forgotLink.closest('.section-hint').hidden = false;
    } else if (forgotLink.closest('.section-hint')) {
      forgotLink.closest('.section-hint').hidden = true;
    }
  }

  if (!portalUrl || !syncLoggedIn) {
    row.hidden = true;
    return;
  }
  link.href = portalUrl;
  row.hidden = false;
}

function updateSyncControlState() {
  updatePortalLink();
  const mode = document.getElementById('sync-mode').value;
  const disabled = mode !== 'server';
  const serverFields = document.getElementById('sync-server-fields');
  const authView = document.getElementById('sync-auth-view').value;
  const loginSection = document.getElementById('sync-login-section');
  const registerSection = document.getElementById('sync-register-section');
  const serverUrlRow = document.getElementById('sync-server-url-row');
  const authViewRow = document.getElementById('sync-auth-view-row');
  const loginStateRow = document.getElementById('sync-login-state-row');
  const loginActionsRow = document.getElementById('sync-login-actions-row');
  const changePasswordSection = document.getElementById('sync-password-change-section');
  const forceRow = document.getElementById('sync-force-row');
  serverFields.style.display = disabled ? 'none' : '';
  document.getElementById('sync-server-url').disabled = disabled;
  document.getElementById('sync-username').disabled = disabled;
  document.getElementById('sync-password').disabled = disabled;
  document.getElementById('btn-sync-test').disabled = disabled;
  document.getElementById('btn-sync-save').disabled = disabled;
  document.getElementById('btn-sync-browser-login').disabled = disabled;
  document.getElementById('btn-sync-force').disabled = false;
  document.getElementById('btn-sync-password-toggle').disabled = disabled || !syncLoggedIn;
  document.getElementById('btn-sync-change-password').disabled = disabled || !syncLoggedIn;
  document.getElementById('btn-sync-password-cancel').disabled = disabled || !syncLoggedIn;
  document.getElementById('sync-auth-view').disabled = disabled;
  document.getElementById('btn-sync-logout').disabled = disabled || !syncLoggedIn;

  if (disabled) {
    serverUrlRow.style.display = 'none';
    authViewRow.style.display = 'none';
    loginStateRow.style.display = 'none';
    loginActionsRow.style.display = 'none';
    setSyncPasswordChangeExpanded(false, true);
    forceRow.style.display = 'flex';
    loginSection.style.display = 'none';
    registerSection.style.display = 'none';
    updateSyncHealthPanel();
    updateSyncGuidance();
    return;
  }

  forceRow.style.display = 'flex';

  if (syncLoggedIn) {
    serverUrlRow.style.display = 'none';
    authViewRow.style.display = 'none';
    loginStateRow.style.display = 'flex';
    loginSection.style.display = 'none';
    loginActionsRow.style.display = 'none';
    setSyncPasswordChangeExpanded(syncPasswordChangeExpanded);
    registerSection.style.display = 'none';
    updateSyncHealthPanel();
    updateSyncGuidance();
    return;
  }

  serverUrlRow.style.display = 'flex';
  authViewRow.style.display = 'flex';
  loginStateRow.style.display = 'none';
  loginActionsRow.style.display = 'flex';
  setSyncPasswordChangeExpanded(false, true);

  loginSection.style.display = authView === 'login' ? '' : 'none';
  registerSection.style.display = (!syncLoggedIn && authView === 'register') ? '' : 'none';
  updateSyncHealthPanel();
  updateSyncGuidance();
}

function updateLoginStateUi() {
  const el = document.getElementById('sync-login-state');
  el.textContent = syncLoggedIn
    ? `Logged in as ${syncLoggedUser}`
    : 'Not logged in';
  updateSyncHealthPanel();
}

function updateSyncHealthPanel() {
  const modeEl = document.getElementById('sync-health-mode');
  const connectionEl = document.getElementById('sync-health-connection');
  const configEl = document.getElementById('sync-health-config');
  const lastSyncEl = document.getElementById('sync-health-last-sync');
  if (!modeEl || !connectionEl || !configEl || !lastSyncEl) return;

  const draft = getDraftSyncConfigFromInputs();
  const mode = draft.mode || 'local';
  const configReady = !!(draft.serverUrl && draft.username) && syncLoggedIn;

  modeEl.textContent = mode === 'server' ? 'Server sync' : 'Local only';
  connectionEl.textContent = mode === 'server'
    ? (syncLoggedIn ? `Connected (${syncLoggedUser})` : 'Not connected')
    : 'N/A';
  configEl.textContent = mode === 'server'
    ? (configReady ? 'Ready' : 'Missing required fields')
    : 'Not required';

  const lastSyncText = document.getElementById('sync-last-success')?.textContent || 'Last sync: Never';
  lastSyncEl.textContent = lastSyncText.replace(/^Last sync:\s*/i, '') || 'Never';

  modeEl.className = 'sync-health__value';
  connectionEl.className = `sync-health__value ${syncLoggedIn ? 'sync-health__value--ok' : 'sync-health__value--err'}`;
  configEl.className = `sync-health__value ${configReady || mode !== 'server' ? 'sync-health__value--ok' : 'sync-health__value--err'}`;
  lastSyncEl.className = 'sync-health__value';
}

function updateSubtitle() {
  const mode = document.getElementById('sync-mode').value;
  const subtitle = document.getElementById('settings-subtitle');
  subtitle.textContent = mode === 'server' ? 'Settings · Syncing with your server' : 'Settings · Stored in this browser';
}

function isEmbeddedOptionsPage() {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function updateBackButtonVisibility() {
  const backButton = document.getElementById('btn-back-newtab');
  if (!backButton) return;
  backButton.hidden = isEmbeddedOptionsPage();
}

// ─── Helpers ─────────────────────────────────────────────────────────────────
async function saveState() {
  const stateSnapshot = cloneStateForSync(state);
  await chrome.storage.local.set({ [STORAGE_KEY_STATE]: stateSnapshot });

  const syncConfig = await getSyncConfig();
  if (SyncClient.hasCredentials(syncConfig)) {
    try {
      const syncedAt = Date.now();
      const settingsPayload = await buildSyncSettingsPayload();
      const profilesPayload = buildServerProfilesPayload(stateSnapshot);
      await pushStateToServer(syncConfig, stateSnapshot, settingsPayload);
      await saveLastSyncedSnapshotHash(buildSyncPayloadHash(profilesPayload, settingsPayload));
      await recordLastSyncSuccess(syncedAt);
      setSyncStatus(buildSyncSuccessMessage('Sync completed', syncedAt), 'ok');
    } catch (err) {
      setSyncStatus(`Sync failed: ${err.message}`, 'err');
    }
  }
}

function cloneStateForSync(value) {
  if (typeof structuredClone === 'function') {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value));
}

async function getSyncConfig() {
  return SyncClient.getSyncConfig();
}

async function getLatestLocalStateForSync() {
  const stored = await chromeGet([STORAGE_KEY_STATE]);
  const latest = stored[STORAGE_KEY_STATE];
  if (latest && typeof latest === 'object' && Array.isArray(latest.profiles)) {
    return latest;
  }
  return state;
}

function getDraftSyncConfigFromInputs() {
  const mode = document.getElementById('sync-mode').value || 'local';
  const rawUrl = document.getElementById('sync-server-url').value.trim();
  let serverUrl = '';
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        serverUrl = parsed.origin;
      }
    } catch {
      serverUrl = '';
    }
  }
  return {
    mode,
    serverUrl,
    username: document.getElementById('sync-username').value.trim(),
    password: document.getElementById('sync-password').value,
  };
}

async function pushStateToServer(syncConfig, localState, settingsPayload = {}) {
  const serverProfiles = buildServerProfilesPayload(localState);

  const resp = await fetch(`${syncConfig.serverUrl}/api/sync`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...SyncClient.authHeaders(syncConfig),
    },
    body: JSON.stringify({
      profiles: serverProfiles,
      settings: settingsPayload,
    }),
  });

  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
}

function buildServerProfilesPayload(localState) {
  return (Array.isArray(localState?.profiles) ? localState.profiles : []).map(profile => ({
    id: String(profile.id),
    name: String(profile.name || 'Profile'),
    position: Number.isInteger(profile.position) ? profile.position : 0,
    properties: getProfileProperties(profile),
    properties_json: JSON.stringify(getProfileProperties(profile)),
    dials: (Array.isArray(profile.dials) ? profile.dials : [])
      .filter(dial => dial?.type === 'folder' || (typeof dial?.url === 'string' && dial.url))
      .map((dial, idx) => {
        if (dial?.type === 'folder') {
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

async function fetchServerSyncBundle(syncConfig) {
  const resp = await fetch(`${syncConfig.serverUrl}/api/sync`, {
    method: 'GET',
    headers: SyncClient.authHeaders(syncConfig),
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  const body = await resp.json();
  if (Array.isArray(body)) {
    return { profiles: body, settings: {} };
  }
  return {
    profiles: Array.isArray(body?.profiles) ? body.profiles : [],
    settings: (body?.settings && typeof body.settings === 'object' && !Array.isArray(body.settings)) ? body.settings : {},
  };
}

function buildServerProfilesPayloadFromServerBundle(serverProfiles) {
  return (Array.isArray(serverProfiles) ? serverProfiles : []).map(profile => {
    const properties = parsePossiblyJsonObject(profile.properties_json, profile.properties);
    const dials = (Array.isArray(profile.dials) ? profile.dials : []).map((dial, idx) => {
      const dialSettings = parsePossiblyJsonObject(dial.settings_json, dial.settings);
      if (typeof dial.icon_bg === 'string' && dial.icon_bg) {
        dialSettings.icon_bg = dial.icon_bg;
      }
      return {
        id: String(dial.id),
        title: String(dial.title || ''),
        url: String(dial.url || ''),
        position: Number.isInteger(dial.position) ? dial.position : idx,
        settings_json: JSON.stringify(dialSettings),
      };
    });
    return {
      id: String(profile.id),
      name: String(profile.name || 'Profile'),
      position: Number.isInteger(profile.position) ? profile.position : 0,
      properties_json: JSON.stringify(properties),
      dials,
    };
  });
}

function parsePossiblyJsonObject(jsonText, rawObj) {
  let merged = (rawObj && typeof rawObj === 'object' && !Array.isArray(rawObj)) ? { ...rawObj } : {};
  if (typeof jsonText === 'string' && jsonText.trim()) {
    try {
      const parsed = JSON.parse(jsonText);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        merged = { ...merged, ...parsed };
      }
    } catch {
      // Ignore malformed JSON and keep other values.
    }
  }
  return merged;
}

function buildSyncPayloadHash(profilesPayload, settingsPayload) {
  const canonical = {
    profiles: (Array.isArray(profilesPayload) ? profilesPayload : [])
      .map(profile => ({
        id: String(profile.id || ''),
        name: String(profile.name || ''),
        position: Number.isInteger(profile.position) ? profile.position : 0,
        properties: parsePossiblyJsonObject(profile.properties_json, profile.properties),
        dials: (Array.isArray(profile.dials) ? profile.dials : [])
          .map((dial, idx) => ({
            id: String(dial.id || ''),
            title: String(dial.title || ''),
            url: String(dial.url || ''),
            position: Number.isInteger(dial.position) ? dial.position : idx,
            settings: parsePossiblyJsonObject(dial.settings_json, dial.settings),
          }))
          .sort((a, b) => a.id.localeCompare(b.id) || a.position - b.position),
      }))
      .sort((a, b) => a.id.localeCompare(b.id) || a.position - b.position),
    settings: parsePossiblyJsonObject('', settingsPayload),
  };
  return stableStringify(canonical);
}

function stableStringify(value) {
  if (value === null || value === undefined) return 'null';
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }
  if (typeof value === 'object') {
    const keys = Object.keys(value).sort();
    return `{${keys.map(key => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

async function saveLastSyncedSnapshotHash(hash) {
  await chrome.storage.local.set({ [STORAGE_KEY_SYNC_LAST_SNAPSHOT_HASH]: hash });
}

function buildDialSettingsPayload(dial) {
  const payload = (dial?.settings && typeof dial.settings === 'object' && !Array.isArray(dial.settings))
    ? { ...dial.settings }
    : {};
  if (typeof dial?.icon_data === 'string' && dial.icon_data) {
    payload.icon_data = dial.icon_data;
  }
  if (typeof dial?.icon_bg === 'string' && dial.icon_bg) {
    payload.icon_bg = dial.icon_bg;
  }
  return payload;
}

function setBackupStatus(msg, type) {
  const el = document.getElementById('backup-status');
  el.textContent = msg;
  el.className = type;
}

function setSplashStatus(msg, type) {
  const el = document.getElementById('splash-status');
  el.textContent = msg;
  el.className = type;
}

function setSyncStatus(msg, type) {
  const el = document.getElementById('sync-status');
  el.textContent = msg;
  el.className = type;
  updateSyncHealthPanel();
  updateSyncGuidance();
}

function updateSyncGuidance() {
  const wrap = document.getElementById('sync-guidance');
  const textEl = document.getElementById('sync-guidance-text');
  const retryBtn = document.getElementById('btn-sync-retry-last');
  if (!wrap || !textEl || !retryBtn) return;

  const mode = document.getElementById('sync-mode')?.value || 'local';
  const statusEl = document.getElementById('sync-status');
  const hasSyncError = statusEl?.classList?.contains('err');

  if (mode !== 'server' || !hasSyncError || !lastSyncAction) {
    wrap.hidden = true;
    return;
  }

  const statusMsg = (statusEl?.textContent || '').trim();
  textEl.textContent = buildSyncGuidanceText(statusMsg, lastSyncAction);
  retryBtn.disabled = false;
  wrap.hidden = false;
}

function buildSyncGuidanceText(statusMsg, action) {
  const msg = String(statusMsg || '').toLowerCase();
  const actionLabel = {
    save: 'saving sync settings',
    test: 'testing connection',
    force: 'force sync',
    register: 'registering account',
    'change-password': 'changing password',
  }[action] || 'sync action';

  if (/invalid credentials|incorrect password|http 401/.test(msg)) {
    return 'Credentials were rejected. Re-enter username/password, then retry.';
  }
  if (/invalid api key|http 403/.test(msg)) {
    return 'API key was rejected. Check the key in server settings, then retry.';
  }
  if (/enter a valid server url|invalid url|http 404|failed to fetch|network|cors/.test(msg)) {
    return 'Server URL/network looks wrong. Verify URL and server reachability, then retry.';
  }
  if (/http 5\d\d|unavailable|timeout/.test(msg)) {
    return 'Server appears unavailable right now. Wait a moment, then retry.';
  }
  if (/required|missing|fill in|must be/.test(msg)) {
    return 'Some required sync fields are missing or invalid. Fix inputs, then retry.';
  }

  return `Issue while ${actionLabel}. Retry or check help.`;
}

function buildSyncSuccessMessage(prefix, syncedAt = Date.now()) {
  const nowLabel = new Date(syncedAt).toLocaleTimeString();
  return `${prefix} at ${nowLabel}`;
}

function updateLastSyncLabel(timestamp) {
  const el = document.getElementById('sync-last-success');
  if (!el) return;
  if (!timestamp) {
    el.textContent = 'Last sync: Never';
    updateSyncHealthPanel();
    return;
  }
  const dt = new Date(timestamp);
  el.textContent = `Last sync: ${dt.toLocaleDateString()} ${dt.toLocaleTimeString()}`;
  updateSyncHealthPanel();
}

async function recordLastSyncSuccess(timestamp) {
  await chrome.storage.local.set({ [STORAGE_KEY_SYNC_LAST_SUCCESS_AT]: timestamp });
  updateLastSyncLabel(timestamp);
}

function uuid() {
  return crypto.randomUUID();
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.readAsDataURL(file);
  });
}

async function chromeGet(keys) {
  return new Promise(resolve => chrome.storage.local.get(keys, resolve));
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes[STORAGE_KEY_STATE]) {
    state = changes[STORAGE_KEY_STATE].newValue || { profiles: [] };
    renderProfiles();
    applyActiveProfileTheme();
  }
  if (changes[STORAGE_KEY_ACTIVE]) {
    activeProfileId = changes[STORAGE_KEY_ACTIVE].newValue || null;
    applyActiveProfileTheme();
  }
  if (changes[STORAGE_KEY_DIAL_ICON_SIZE]) {
    const value = normalizeDialIconSize(changes[STORAGE_KEY_DIAL_ICON_SIZE].newValue ?? 52);
    const slider = document.getElementById('pref-dial-icon-size');
    if (slider && document.activeElement !== slider) {
      slider.value = String(value);
      updateDialIconSizeLabel(value);
    }
  }
  if (changes[STORAGE_KEY_DIAL_OPACITY]) {
    const value = normalizeDialOpacity(changes[STORAGE_KEY_DIAL_OPACITY].newValue ?? 0.9);
    const slider = document.getElementById('pref-dial-opacity');
    if (slider && document.activeElement !== slider) {
      slider.value = String(value);
      updateDialOpacityLabel(value);
    }
  }
});

// ─── Event wiring ─────────────────────────────────────────────────────────────
document.getElementById('btn-add-profile').addEventListener('click', addProfile);
document.getElementById('btn-open-help').addEventListener('click', () => {
  window.open(chrome.runtime.getURL('help.html'), '_blank', 'noopener,noreferrer');
});
document.getElementById('btn-back-newtab').addEventListener('click', () => {
  window.location.href = chrome.runtime.getURL('newtab.html');
});
document.getElementById('btn-clear-local').addEventListener('click', clearLocal);
document.getElementById('btn-export').addEventListener('click', exportJson);
document.getElementById('btn-import').addEventListener('click', () => {
  document.getElementById('import-file').click();
});
document.getElementById('import-file').addEventListener('change', e => {
  const file = e.target.files?.[0];
  if (file) importJson(file);
  e.target.value = '';
});

document.getElementById('btn-splash-upload').addEventListener('click', () => {
  document.getElementById('splash-file').click();
});

document.getElementById('splash-file').addEventListener('change', e => {
  const file = e.target.files?.[0];
  if (file) uploadSplashImage(file).catch(err => setSplashStatus(err.message, 'err'));
  e.target.value = '';
});

document.getElementById('btn-splash-clear').addEventListener('click', () => {
  clearSplashImage().catch(err => setSplashStatus(err.message, 'err'));
});

document.getElementById('btn-splash-refresh').addEventListener('click', () => {
  refreshPublicSplash().catch(err => setSplashStatus(err.message, 'err'));
});

document.getElementById('btn-splash-save').addEventListener('click', () => {
  saveSplashSettings().catch(err => setSplashStatus(err.message, 'err'));
});

document.getElementById('btn-sync-save').addEventListener('click', () => {
  saveSyncSettings().catch(err => setSyncStatus(err.message, 'err'));
});

document.getElementById('btn-sync-test').addEventListener('click', () => {
  testSyncConnection().catch(err => setSyncStatus(err.message, 'err'));
});

document.getElementById('btn-sync-browser-login').addEventListener('click', () => {
  loginViaBrowser().catch(err => setSyncStatus(err.message, 'err'));
});

document.getElementById('btn-sync-mfa-verify').addEventListener('click', () => {
  verifySyncMfaCode().catch(err => setSyncStatus(err.message, 'err'));
});

document.getElementById('sync-mfa-code').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') verifySyncMfaCode().catch(err => setSyncStatus(err.message, 'err'));
});

document.getElementById('btn-sync-mfa-cancel').addEventListener('click', () => {
  setSyncMfaPending(null);
  setSyncStatus('', 'ok');
});

document.getElementById('btn-sync-force').addEventListener('click', () => {
  forceSyncNow().catch(err => setSyncStatus(err.message, 'err'));
});

document.getElementById('btn-register-account').addEventListener('click', () => {
  registerAccount().catch(err => setSyncStatus(err.message, 'err'));
});

document.getElementById('btn-sync-change-password').addEventListener('click', () => {
  changeSyncPassword().catch(err => setSyncStatus(err.message, 'err'));
});

document.getElementById('btn-sync-password-toggle').addEventListener('click', () => {
  setSyncPasswordChangeExpanded(!syncPasswordChangeExpanded);
});

document.getElementById('btn-sync-password-cancel').addEventListener('click', () => {
  setSyncPasswordChangeExpanded(false, true);
});

document.getElementById('btn-sync-retry-last').addEventListener('click', () => {
  retryLastSyncAction().catch(err => setSyncStatus(err.message, 'err'));
});

document.getElementById('btn-sync-open-help').addEventListener('click', () => {
  window.open(chrome.runtime.getURL('help.html'), '_blank', 'noopener,noreferrer');
});

document.getElementById('new-profile-name').addEventListener('keydown', e => {
  if (e.key === 'Enter') addProfile();
});

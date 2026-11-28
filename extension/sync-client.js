'use strict';

/**
 * Shared sync/auth client used by both newtab.js and options.js.
 * Owns the token-based session storage keys and the authenticated fetch
 * helpers, so the two pages stop duplicating (and drifting on) this logic.
 */
(function (global) {
  const STORAGE_KEY_SYNC_MODE = 'sync_mode';
  const STORAGE_KEY_SYNC_SERVER_URL = 'sync_server_url';
  const STORAGE_KEY_SYNC_USERNAME = 'sync_username';
  const STORAGE_KEY_SYNC_TOKEN = 'sync_token';
  const STORAGE_KEY_SYNC_TOKEN_EXPIRES_AT = 'sync_token_expires_at';
  const STORAGE_KEY_SYNC_LOGGED_IN = 'sync_logged_in';
  const STORAGE_KEY_SYNC_LOGGED_USER = 'sync_logged_user';

  function chromeGet(keys) {
    return new Promise((resolve) => chrome.storage.local.get(keys, resolve));
  }

  function chromeSet(items) {
    return new Promise((resolve) => chrome.storage.local.set(items, resolve));
  }

  function normalizeServerUrl(rawUrl) {
    return String(rawUrl || '').trim().replace(/\/+$/, '');
  }

  async function getSyncConfig() {
    const stored = await chromeGet([
      STORAGE_KEY_SYNC_MODE,
      STORAGE_KEY_SYNC_SERVER_URL,
      STORAGE_KEY_SYNC_USERNAME,
      STORAGE_KEY_SYNC_TOKEN,
    ]);
    return {
      mode: stored[STORAGE_KEY_SYNC_MODE] || 'local',
      serverUrl: normalizeServerUrl(stored[STORAGE_KEY_SYNC_SERVER_URL]),
      username: stored[STORAGE_KEY_SYNC_USERNAME] || '',
      token: stored[STORAGE_KEY_SYNC_TOKEN] || '',
    };
  }

  function authHeaders(config) {
    return { 'X-Sync-Token': config.token };
  }

  function hasCredentials(config) {
    return config.mode === 'server' && !!config.serverUrl && !!config.token;
  }

  async function clearSession() {
    await chromeSet({
      [STORAGE_KEY_SYNC_TOKEN]: '',
      [STORAGE_KEY_SYNC_TOKEN_EXPIRES_AT]: 0,
      [STORAGE_KEY_SYNC_LOGGED_IN]: false,
      [STORAGE_KEY_SYNC_LOGGED_USER]: '',
    });
  }

  /**
   * Logs in against the server and stores the returned session token.
   * Never persists the password anywhere.
   */
  async function postAuthJson(baseUrl, path, payload) {
    const resp = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    let body = {};
    try {
      body = await resp.json();
    } catch {
      // Ignore non-JSON bodies.
    }
    return { resp, body: body || {} };
  }

  function authError(resp, body) {
    const err = new Error((body && body.error) || `HTTP ${resp.status}`);
    err.code = body && body.code;
    return err;
  }

  async function storeSession(body, fallbackUsername) {
    await chromeSet({
      [STORAGE_KEY_SYNC_TOKEN]: body.token,
      [STORAGE_KEY_SYNC_TOKEN_EXPIRES_AT]: body.expires_at ? Date.parse(body.expires_at) : 0,
      [STORAGE_KEY_SYNC_LOGGED_IN]: true,
      [STORAGE_KEY_SYNC_LOGGED_USER]: body.username || fallbackUsername || '',
    });
    return body;
  }

  /**
   * Logs in against the server and stores the returned session token.
   * Never persists the password anywhere. When the account has two-factor
   * auth, throws an error with code 'MFA_REQUIRED' and `mfa: { ticket, methods }`;
   * finish with completeMfaLogin().
   */
  async function login(serverUrl, username, password) {
    const baseUrl = normalizeServerUrl(serverUrl);
    const { resp, body } = await postAuthJson(baseUrl, '/api/auth/login', { username, password });

    if (resp.status === 401 && body.code === 'MFA_REQUIRED') {
      const err = authError(resp, body);
      err.mfa = { ticket: body.mfa_ticket, methods: Array.isArray(body.methods) ? body.methods : [] };
      throw err;
    }
    if (!resp.ok) throw authError(resp, body);

    return storeSession(body, username);
  }

  /** Second login step: a TOTP code or a recovery code for the ticket from login(). */
  async function completeMfaLogin(serverUrl, ticket, code, username) {
    const baseUrl = normalizeServerUrl(serverUrl);
    const { resp, body } = await postAuthJson(baseUrl, '/api/auth/mfa/verify', { mfa_ticket: ticket, code });
    if (!resp.ok) throw authError(resp, body);
    return storeSession(body, username);
  }

  /** Swaps the one-time code from the portal hand-off (plus our PKCE verifier) for a session. */
  async function exchangeHandoffCode(serverUrl, code, codeVerifier) {
    const baseUrl = normalizeServerUrl(serverUrl);
    const { resp, body } = await postAuthJson(baseUrl, '/api/auth/extension-handoff/exchange', {
      code,
      code_verifier: codeVerifier,
    });
    if (!resp.ok) throw authError(resp, body);
    return storeSession(body);
  }

  /**
   * Stores a freshly-issued token without re-authenticating (used after
   * change-password, which rotates and returns a new token).
   */
  async function storeToken(token, expiresAt, username) {
    await chromeSet({
      [STORAGE_KEY_SYNC_TOKEN]: token,
      [STORAGE_KEY_SYNC_TOKEN_EXPIRES_AT]: expiresAt ? Date.parse(expiresAt) : 0,
      ...(username ? { [STORAGE_KEY_SYNC_LOGGED_USER]: username } : {}),
    });
  }

  /** Best-effort server-side revoke, then always clears local session state. */
  async function logout() {
    try {
      const config = await getSyncConfig();
      if (config.serverUrl && config.token) {
        await fetch(`${config.serverUrl}/api/auth/logout`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Sync-Token': config.token,
          },
          body: JSON.stringify({ token: config.token }),
        });
      }
    } catch {
      // Network failure shouldn't block a local logout.
    } finally {
      await clearSession();
    }
  }

  /**
   * Authenticated fetch against the sync server. On 401/403 it clears the
   * stored session so both pages can react to an expired/revoked token.
   */
  async function syncFetch(path, options = {}) {
    const config = await getSyncConfig();
    const resp = await fetch(`${config.serverUrl}${path}`, {
      ...options,
      headers: {
        ...(options.headers || {}),
        ...authHeaders(config),
      },
    });

    if (resp.status === 401 || resp.status === 403) {
      await clearSession();
    }

    return resp;
  }

  /** Sets an element's content to a reference into the shared UI icon sprite. */
  function setIcon(el, name) {
    if (!el) return;
    el.innerHTML = `<svg class="icon"><use href="icons/ui-sprite.svg#${name}"></use></svg>`;
  }

  global.SyncClient = {
    setIcon,
    STORAGE_KEY_SYNC_MODE,
    STORAGE_KEY_SYNC_SERVER_URL,
    STORAGE_KEY_SYNC_USERNAME,
    STORAGE_KEY_SYNC_TOKEN,
    STORAGE_KEY_SYNC_TOKEN_EXPIRES_AT,
    STORAGE_KEY_SYNC_LOGGED_IN,
    STORAGE_KEY_SYNC_LOGGED_USER,
    normalizeServerUrl,
    getSyncConfig,
    authHeaders,
    hasCredentials,
    login,
    completeMfaLogin,
    exchangeHandoffCode,
    storeToken,
    logout,
    clearSession,
    syncFetch,
  };
})(window);

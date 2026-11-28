'use strict';

// ─── Storage keys (localStorage — this page is served same-origin by the ────
//    server itself, so plain fetch + localStorage works, no chrome.storage) */
const STORAGE_KEY_TOKEN = 'portal_token';
const STORAGE_KEY_USERNAME = 'portal_username';

function getStoredAuth() {
  return {
    token: localStorage.getItem(STORAGE_KEY_TOKEN) || '',
    username: localStorage.getItem(STORAGE_KEY_USERNAME) || '',
  };
}

function storeAuth({ token, username }) {
  if (token !== undefined) localStorage.setItem(STORAGE_KEY_TOKEN, token);
  if (username !== undefined) localStorage.setItem(STORAGE_KEY_USERNAME, username);
}

function clearAuth() {
  localStorage.removeItem(STORAGE_KEY_TOKEN);
  localStorage.removeItem(STORAGE_KEY_USERNAME);
}

/** Portal never asks for the deployment API key — only the session token. */
function authHeaders() {
  return { 'X-Sync-Token': getStoredAuth().token };
}

/** Authenticated fetch against this same-origin server. Clears the session on 401/403. */
async function portalFetch(path, options = {}) {
  const resp = await fetch(path, {
    ...options,
    headers: {
      ...(options.headers || {}),
      ...authHeaders(),
    },
  });
  if (resp.status === 401 || resp.status === 403) {
    const body = await resp.clone().json().catch(() => ({}));
    if (body.code === 'SESSION_EXPIRED' || body.code === 'MISSING_SESSION_TOKEN') {
      clearAuth();
      currentUser = null;
      showAuthView('Session expired — log in again.');
    }
  }
  return resp;
}

async function parseJsonSafely(resp) {
  try {
    return await resp.json();
  } catch {
    return {};
  }
}

// ─── View / nav management ────────────────────────────────────────────────────
const VIEWS = ['dashboard', 'account', 'security', 'data', 'admin'];
let currentUser = null; // { username, isAdmin }

// Full-page cards shown without the nav (logged out, or confirming something).
const STANDALONE_VIEWS = ['auth', 'forgot', 'mfa', 'handoff'];

/** Shows one standalone card and hides the nav and every other view. */
function showStandaloneView(name) {
  document.getElementById('main-nav').hidden = true;
  for (const view of [...STANDALONE_VIEWS, ...VIEWS]) {
    document.getElementById(`view-${view}`).hidden = view !== name;
  }
}

function showAuthView(message) {
  showStandaloneView('auth');
  pendingMfa = null;
  setAuthMode('login');
  refreshRegistrationHint();
  if (message) setAuthStatus(message, 'err');
}

function showForgotView() {
  showStandaloneView('forgot');
  document.getElementById('forgot-status').textContent = '';
}

function showAppView(tabName) {
  for (const view of STANDALONE_VIEWS) {
    document.getElementById(`view-${view}`).hidden = true;
  }
  document.getElementById('main-nav').hidden = false;
  document.getElementById('nav-tab-admin').hidden = !currentUser?.isAdmin;
  const username = currentUser?.username || '';
  document.getElementById('nav-username').textContent = username;
  document.getElementById('nav-user-initial').textContent = username.slice(0, 1).toUpperCase();

  const tabs = Array.from(document.querySelectorAll('.nav-tab[data-nav-tab]'));
  for (const tab of tabs) {
    const isActive = tab.dataset.navTab === tabName;
    tab.classList.toggle('nav-tab--active', isActive);
    if (isActive) tab.setAttribute('aria-current', 'page'); else tab.removeAttribute('aria-current');
  }
  for (const name of VIEWS) {
    document.getElementById(`view-${name}`).hidden = name !== tabName;
  }

  if (tabName === 'dashboard') loadDashboard();
  if (tabName === 'account') loadAccount();
  if (tabName === 'security') loadSecurity();
  if (tabName === 'data') loadData();
  if (tabName === 'admin' && currentUser?.isAdmin) loadAdmin();
}

function initNav() {
  document.querySelectorAll('.nav-tab[data-nav-tab]').forEach(tab => {
    tab.addEventListener('click', () => showAppView(tab.dataset.navTab));
  });
  document.getElementById('btn-logout').addEventListener('click', doLogout);
}

// ─── Auth ──────────────────────────────────────────────────────────────────────
function setAuthStatus(message, tone) {
  const el = document.getElementById('auth-status');
  el.textContent = message;
  el.className = tone === 'err' ? 'status--err' : 'status--ok';
}

let registrationOpen = false;
let authMode = 'login'; // 'login' | 'register'

async function tryResumeSession() {
  const { token } = getStoredAuth();
  if (!token) {
    showAuthView();
    return;
  }
  const resp = await portalFetch('/api/auth/me');
  if (!resp.ok) {
    showAuthView();
    return;
  }
  currentUser = await resp.json();
  routeAfterLogin();
}

/** After any successful sign-in: load the user, then continue to the right screen. */
async function finishLogin(session) {
  storeAuth({ token: session.token, username: session.username });
  pendingMfa = null;
  document.getElementById('auth-password').value = '';
  const resp = await portalFetch('/api/auth/me');
  currentUser = await resp.json();
  routeAfterLogin();
}

function routeAfterLogin() {
  if (getPendingHandoff()) {
    showHandoffView();
    return;
  }
  // After a recovery-code login, land on the 2FA settings to fix things up.
  showAppView(mfaNotice ? 'security' : 'dashboard');
}

async function refreshRegistrationHint() {
  try {
    const resp = await fetch('/api/auth/registration-status');
    const body = await parseJsonSafely(resp);
    registrationOpen = !!body.enabled;
  } catch {
    registrationOpen = false;
  }
  document.getElementById('auth-register-hint').hidden = !registrationOpen || authMode !== 'login';
}

function setAuthMode(mode) {
  authMode = mode;
  const submitBtn = document.getElementById('btn-auth-submit');
  document.getElementById('auth-heading').textContent = mode === 'register' ? 'Create account' : 'Log in';
  submitBtn.textContent = mode === 'register' ? 'Create account' : 'Log in';
  document.getElementById('auth-email-field').hidden = mode !== 'register';
  document.getElementById('auth-register-hint').hidden = !registrationOpen || mode !== 'login';
  document.getElementById('auth-back-to-login-hint').hidden = mode !== 'register';
  document.getElementById('auth-forgot-hint').hidden = mode !== 'login';
  document.getElementById('auth-password-hint').hidden = mode !== 'register';
  // Lets password managers offer to generate/save a new password on sign-up.
  document.getElementById('auth-password').autocomplete = mode === 'register' ? 'new-password' : 'current-password';
  document.getElementById('auth-passkey-row').hidden = mode !== 'login' || !PortalWebAuthn.isSupported();
  setAuthStatus('', 'ok');
}

async function postJson(path, payload) {
  const resp = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return { resp, body: await parseJsonSafely(resp) };
}

/**
 * Password step. Resolves with the session, or with `{ mfa }` when the account
 * needs a second factor before a session is issued.
 */
async function doLogin(username, password) {
  const { resp, body } = await postJson('/api/auth/login', { username, password });
  if (resp.status === 401 && body.code === 'MFA_REQUIRED') {
    return { mfa: { ticket: body.mfa_ticket, methods: body.methods || [] } };
  }
  if (!resp.ok) {
    throw new Error(body.error || `HTTP ${resp.status}`);
  }
  return body;
}

/** Runs a passkey sign-in: as the second factor when `ticket` is given, otherwise passwordless. */
async function doPasskeyLogin(ticket) {
  const start = await postJson('/api/auth/webauthn/authenticate/options', ticket ? { mfa_ticket: ticket } : {});
  if (!start.resp.ok) throw new Error(start.body.error || `HTTP ${start.resp.status}`);

  let assertion;
  try {
    assertion = await PortalWebAuthn.authenticate(start.body.options);
  } catch (err) {
    throw new Error(PortalWebAuthn.describeError(err));
  }

  const { resp, body } = await postJson('/api/auth/webauthn/authenticate/verify', {
    ...(ticket ? { mfa_ticket: ticket } : { challenge_id: start.body.challenge_id }),
    response: assertion,
  });
  if (!resp.ok) throw new Error(body.error || `HTTP ${resp.status}`);
  return body;
}

async function doRegister(username, email, password) {
  const resp = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, email, password }),
  });
  const body = await parseJsonSafely(resp);
  if (!resp.ok) {
    throw new Error(body.error || `HTTP ${resp.status}`);
  }
  return doLogin(username, password);
}

async function doForgotPassword(email) {
  const resp = await fetch('/api/auth/forgot-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  await parseJsonSafely(resp);
  // Always succeeds from the caller's perspective — the endpoint never
  // reveals whether the email matched an account.
}

async function doLogout() {
  await portalFetch('/api/auth/logout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: getStoredAuth().token }),
  }).catch(() => {});
  clearAuth();
  currentUser = null;
  showAuthView();
}

function initAuthForm() {
  const submitBtn = document.getElementById('btn-auth-submit');

  document.getElementById('link-toggle-register').addEventListener('click', (e) => {
    e.preventDefault();
    setAuthMode('register');
  });
  document.getElementById('link-back-to-login').addEventListener('click', (e) => {
    e.preventDefault();
    setAuthMode('login');
  });
  document.getElementById('link-forgot-password').addEventListener('click', (e) => {
    e.preventDefault();
    showForgotView();
  });

  submitBtn.addEventListener('click', async () => {
    const username = document.getElementById('auth-username').value.trim();
    const email = document.getElementById('auth-email').value.trim();
    const password = document.getElementById('auth-password').value;

    if (!username || !password || (authMode === 'register' && !email)) {
      setAuthStatus(authMode === 'register'
        ? 'Username, email, and password are all required.'
        : 'Username and password are both required.', 'err');
      return;
    }
    if (authMode === 'register' && password.length < 8) {
      setAuthStatus('Password must be at least 8 characters.', 'err');
      return;
    }

    submitBtn.disabled = true;
    setAuthStatus(authMode === 'register' ? 'Creating account...' : 'Logging in...', 'ok');
    try {
      const result = authMode === 'register'
        ? await doRegister(username, email, password)
        : await doLogin(username, password);
      document.getElementById('auth-password').value = '';
      if (result.mfa) {
        showMfaView(result.mfa);
        return;
      }
      await finishLogin(result);
    } catch (err) {
      setAuthStatus(err.message, 'err');
    } finally {
      submitBtn.disabled = false;
    }
  });

  document.getElementById('btn-auth-passkey').addEventListener('click', async () => {
    const btn = document.getElementById('btn-auth-passkey');
    btn.disabled = true;
    setAuthStatus('Waiting for your passkey...', 'ok');
    try {
      await finishLogin(await doPasskeyLogin(null));
    } catch (err) {
      setAuthStatus(err.message, 'err');
    } finally {
      btn.disabled = false;
    }
  });
}

// ─── Second factor ─────────────────────────────────────────────────────────────
let pendingMfa = null; // { ticket, methods } between the password and second-factor steps
let mfaNotice = '';    // shown once on the Account page after signing in

function setMfaStatus(message, tone) {
  const el = document.getElementById('mfa-status');
  el.textContent = message;
  el.className = tone === 'err' ? 'status--err' : 'status--ok';
}

function showMfaView(mfa) {
  pendingMfa = mfa;
  showStandaloneView('mfa');
  const hasTotp = mfa.methods.includes('totp');
  const hasPasskey = mfa.methods.includes('webauthn') && PortalWebAuthn.isSupported();
  document.getElementById('mfa-intro').textContent = hasTotp
    ? 'Enter the 6-digit code from your authenticator app.'
    : 'Confirm it\'s you with your passkey, or enter a recovery code.';
  document.getElementById('mfa-code').placeholder = hasTotp ? '123456' : 'xxxxx-xxxxx';
  document.getElementById('btn-mfa-passkey').hidden = !hasPasskey;
  document.getElementById('mfa-code').value = '';
  setMfaStatus('', 'ok');
  if (hasTotp || !hasPasskey) {
    document.getElementById('mfa-code').focus();
  } else {
    document.getElementById('btn-mfa-passkey').focus();
  }
}

function initMfaForm() {
  document.getElementById('link-mfa-back-to-login').addEventListener('click', (e) => {
    e.preventDefault();
    showAuthView();
  });

  document.getElementById('btn-mfa-submit').addEventListener('click', async () => {
    const btn = document.getElementById('btn-mfa-submit');
    const code = document.getElementById('mfa-code').value.trim();
    if (!code) {
      setMfaStatus('Enter a code.', 'err');
      return;
    }
    btn.disabled = true;
    setMfaStatus('Verifying...', 'ok');
    try {
      const { resp, body } = await postJson('/api/auth/mfa/verify', { mfa_ticket: pendingMfa?.ticket, code });
      if (!resp.ok) {
        if (body.code === 'MFA_TICKET_INVALID') {
          showAuthView(body.error);
          return;
        }
        throw new Error(body.error || `HTTP ${resp.status}`);
      }
      if (typeof body.recovery_codes_remaining === 'number') {
        mfaNotice = `You signed in with a recovery code — ${body.recovery_codes_remaining} left. `
          + 'If you lost your authenticator, set it up again and generate new codes.';
      }
      await finishLogin(body);
    } catch (err) {
      setMfaStatus(err.message, 'err');
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById('btn-mfa-passkey').addEventListener('click', async () => {
    const btn = document.getElementById('btn-mfa-passkey');
    btn.disabled = true;
    setMfaStatus('Waiting for your passkey...', 'ok');
    try {
      await finishLogin(await doPasskeyLogin(pendingMfa?.ticket));
    } catch (err) {
      setMfaStatus(err.message, 'err');
    } finally {
      btn.disabled = false;
    }
  });
}

// ─── Extension hand-off ────────────────────────────────────────────────────────
// The extension opens /portal/?ext_challenge=…&ext_state=… because passkeys
// can't be used from an extension page. After the user approves, the portal
// gets a one-time code bound to the extension's PKCE challenge and navigates
// to extension-complete.html#code=…; the extension reads it from that tab.
const STORAGE_KEY_HANDOFF = 'portal_extension_handoff';

function captureHandoffRequest() {
  const params = new URLSearchParams(window.location.search);
  if (!params.has('ext_challenge') && !params.has('ext_state')) return;
  const challenge = params.get('ext_challenge') || '';
  const state = params.get('ext_state') || '';
  if (/^[A-Za-z0-9_-]{43}$/.test(challenge) && /^[A-Za-z0-9_-]{16,128}$/.test(state)) {
    sessionStorage.setItem(STORAGE_KEY_HANDOFF, JSON.stringify({ challenge, state }));
  }
  // Keep the request out of the address bar and history.
  window.history.replaceState(null, '', window.location.pathname);
}

function getPendingHandoff() {
  try {
    return JSON.parse(sessionStorage.getItem(STORAGE_KEY_HANDOFF) || 'null');
  } catch {
    return null;
  }
}

function showHandoffView() {
  showStandaloneView('handoff');
  document.getElementById('handoff-username').textContent = currentUser?.username || '';
  document.getElementById('handoff-status').textContent = '';
}

function initHandoff() {
  document.getElementById('btn-handoff-cancel').addEventListener('click', () => {
    sessionStorage.removeItem(STORAGE_KEY_HANDOFF);
    showAppView('dashboard');
  });

  document.getElementById('btn-handoff-approve').addEventListener('click', async () => {
    const btn = document.getElementById('btn-handoff-approve');
    const statusEl = document.getElementById('handoff-status');
    const handoff = getPendingHandoff();
    if (!handoff) {
      showAppView('dashboard');
      return;
    }
    btn.disabled = true;
    statusEl.textContent = 'Approving...';
    statusEl.className = '';
    const resp = await portalFetch('/api/auth/extension-handoff/code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code_challenge: handoff.challenge }),
    });
    const body = await parseJsonSafely(resp);
    btn.disabled = false;
    if (!resp.ok) {
      statusEl.textContent = body.error || `Failed (HTTP ${resp.status}).`;
      statusEl.className = 'status--err';
      return;
    }
    sessionStorage.removeItem(STORAGE_KEY_HANDOFF);
    const fragment = new URLSearchParams({ code: body.code, state: handoff.state });
    window.location.replace(`/portal/extension-complete.html#${fragment.toString()}`);
  });
}

function initForgotForm() {
  document.getElementById('link-forgot-back-to-login').addEventListener('click', (e) => {
    e.preventDefault();
    showAuthView();
  });

  document.getElementById('btn-forgot-submit').addEventListener('click', async () => {
    const statusEl = document.getElementById('forgot-status');
    const submitBtn = document.getElementById('btn-forgot-submit');
    const email = document.getElementById('forgot-email').value.trim();

    if (!email) {
      statusEl.textContent = 'Enter your account email.';
      statusEl.className = 'status--err';
      return;
    }

    submitBtn.disabled = true;
    statusEl.textContent = 'Sending...';
    statusEl.className = '';
    try {
      await doForgotPassword(email);
      statusEl.textContent = 'If that email is registered, a reset link was sent.';
      statusEl.className = 'status--ok';
    } catch (err) {
      statusEl.textContent = err.message;
      statusEl.className = 'status--err';
    } finally {
      submitBtn.disabled = false;
    }
  });
}

// ─── Dashboard ─────────────────────────────────────────────────────────────────
function statTile(label, value) {
  const div = document.createElement('div');
  div.className = 'stat-tile';
  div.innerHTML = `<div class="stat-tile__label"></div><div class="stat-tile__value"></div>`;
  div.querySelector('.stat-tile__label').textContent = label;
  div.querySelector('.stat-tile__value').textContent = value;
  return div;
}

async function loadDashboard() {
  const grid = document.getElementById('dashboard-health');
  grid.innerHTML = '';

  try {
    const healthResp = await fetch('/health');
    const health = await parseJsonSafely(healthResp);
    grid.appendChild(statTile('Server', health.ok ? 'Online' : 'Unreachable'));
  } catch {
    grid.appendChild(statTile('Server', 'Unreachable'));
  }

  grid.appendChild(statTile('Logged in as', currentUser?.username || '—'));
  grid.appendChild(statTile('Role', currentUser?.isAdmin ? 'Admin' : 'User'));

  const infoResp = await portalFetch('/api/auth/server-info');
  if (infoResp.ok) {
    const info = await infoResp.json();
    grid.appendChild(statTile('My profiles', info.profileCount));
    grid.appendChild(statTile('My dials', info.dialCount));
  }
}

// ─── Account ───────────────────────────────────────────────────────────────────
async function loadAccount() {
  const summary = document.getElementById('account-summary');
  summary.innerHTML = '';
  const resp = await portalFetch('/api/auth/me');
  if (resp.ok) {
    const me = await resp.json();
    summary.appendChild(statTile('Username', me.username));
    summary.appendChild(statTile('Role', me.isAdmin ? 'Admin' : 'User'));
    summary.appendChild(statTile('Account created', new Date(me.createdAt).toLocaleDateString()));
    document.getElementById('account-email').value = me.email || '';
  }

}

async function loadSecurity() {
  await loadMfaSettings();
  await loadSessions();
}

// ─── Account: two-factor settings ──────────────────────────────────────────────
function setMfaSettingsStatus(message, tone) {
  const el = document.getElementById('mfa-settings-status');
  el.textContent = message;
  el.className = tone === 'err' ? 'status--err' : (tone === 'ok' ? 'status--ok' : '');
}

function getMfaPassword() {
  const password = document.getElementById('mfa-current-password').value;
  if (!password) {
    setMfaSettingsStatus('Enter your current password above first.', 'err');
    document.getElementById('mfa-current-password').focus();
    return null;
  }
  return password;
}

/** POSTs (or other method) JSON with the session, returning { resp, body }. */
async function portalJson(path, method, payload) {
  const resp = await portalFetch(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload || {}),
  });
  return { resp, body: await parseJsonSafely(resp) };
}

function showRecoveryCodes(codes) {
  const list = document.getElementById('recovery-codes-list');
  list.innerHTML = '';
  for (const code of codes) {
    const li = document.createElement('li');
    li.textContent = code;
    list.appendChild(li);
  }
  document.getElementById('recovery-codes').hidden = false;
}

async function loadMfaSettings() {
  const resp = await portalFetch('/api/auth/mfa');
  if (!resp.ok) return;
  const state = await resp.json();

  const totpState = document.getElementById('totp-state');
  totpState.textContent = state.totpEnabled ? 'On' : 'Off';
  totpState.className = state.totpEnabled ? 'badge badge--ok' : 'badge';
  document.getElementById('btn-totp-setup').hidden = state.totpEnabled;
  document.getElementById('btn-totp-disable').hidden = !state.totpEnabled;
  if (state.totpEnabled) document.getElementById('totp-setup').hidden = true;

  const supported = PortalWebAuthn.isSupported();
  document.getElementById('passkey-unsupported').hidden = supported;
  document.getElementById('passkey-add-row').hidden = !supported;

  const list = document.getElementById('passkey-list');
  list.innerHTML = '';
  if (state.passkeys.length === 0) {
    const li = document.createElement('li');
    li.textContent = 'No passkeys yet.';
    list.appendChild(li);
  }
  for (const passkey of state.passkeys) {
    const li = document.createElement('li');
    const info = document.createElement('span');
    const lastUsed = passkey.lastUsedAt ? `last used ${new Date(passkey.lastUsedAt).toLocaleString()}` : 'never used';
    info.textContent = `${passkey.name} — added ${new Date(passkey.createdAt).toLocaleDateString()}, ${lastUsed}`;
    const removeBtn = document.createElement('button');
    removeBtn.className = 'btn-secondary btn-sm';
    removeBtn.type = 'button';
    removeBtn.textContent = 'Remove';
    removeBtn.addEventListener('click', async () => {
      const password = getMfaPassword();
      if (!password) return;
      const confirmed = await PortalUI.confirmDialog({
        title: `Remove passkey "${passkey.name}"?`,
        message: 'You will no longer be able to sign in with it.',
        confirmLabel: 'Remove passkey',
      });
      if (!confirmed) return;
      removeBtn.disabled = true;
      const { resp: delResp, body } = await portalJson(`/api/auth/webauthn/credentials/${passkey.id}`, 'DELETE', { current_password: password });
      if (!delResp.ok) {
        removeBtn.disabled = false;
        setMfaSettingsStatus(body.error || `Failed (HTTP ${delResp.status}).`, 'err');
        return;
      }
      setMfaSettingsStatus('Passkey removed.', 'ok');
      await loadMfaSettings();
    });
    li.appendChild(info);
    li.appendChild(removeBtn);
    list.appendChild(li);
  }

  document.getElementById('recovery-state').textContent = state.enabled
    ? `${state.recoveryCodesRemaining} unused code${state.recoveryCodesRemaining === 1 ? '' : 's'} left`
    : 'Created automatically when you turn on an authenticator app or add a passkey.';
  document.getElementById('btn-recovery-regenerate').hidden = !state.enabled;

  if (mfaNotice) {
    setMfaSettingsStatus(mfaNotice, 'err');
    mfaNotice = '';
  }
}

function initMfaSettings() {
  document.getElementById('btn-totp-setup').addEventListener('click', async () => {
    const password = getMfaPassword();
    if (!password) return;
    setMfaSettingsStatus('Starting setup...');
    const { resp, body } = await portalJson('/api/auth/mfa/totp/setup', 'POST', { current_password: password });
    if (!resp.ok) {
      setMfaSettingsStatus(body.error || `Failed (HTTP ${resp.status}).`, 'err');
      return;
    }
    document.getElementById('totp-qr').src = body.qr_data_url;
    document.getElementById('totp-secret').textContent = body.secret.replace(/(.{4})/g, '$1 ').trim();
    document.getElementById('totp-confirm-code').value = '';
    document.getElementById('totp-setup').hidden = false;
    document.getElementById('totp-confirm-code').focus();
    setMfaSettingsStatus('');
  });

  document.getElementById('btn-totp-cancel').addEventListener('click', () => {
    document.getElementById('totp-setup').hidden = true;
    setMfaSettingsStatus('');
  });

  document.getElementById('btn-totp-enable').addEventListener('click', async () => {
    const code = document.getElementById('totp-confirm-code').value.trim();
    if (!/^\d{6}$/.test(code)) {
      setMfaSettingsStatus('Enter the 6-digit code shown in your app.', 'err');
      return;
    }
    const { resp, body } = await portalJson('/api/auth/mfa/totp/enable', 'POST', { code });
    if (!resp.ok) {
      setMfaSettingsStatus(body.error || `Failed (HTTP ${resp.status}).`, 'err');
      return;
    }
    document.getElementById('totp-setup').hidden = true;
    setMfaSettingsStatus('Authenticator app turned on.', 'ok');
    if (body.recovery_codes) showRecoveryCodes(body.recovery_codes);
    await loadMfaSettings();
  });

  document.getElementById('btn-totp-disable').addEventListener('click', async () => {
    const password = getMfaPassword();
    if (!password) return;
    const confirmed = await PortalUI.confirmDialog({
      title: 'Turn off the authenticator app?',
      message: 'Sign-in will no longer ask for a code from your app.',
      confirmLabel: 'Turn off',
    });
    if (!confirmed) return;
    const { resp, body } = await portalJson('/api/auth/mfa/totp/disable', 'POST', { current_password: password });
    if (!resp.ok) {
      setMfaSettingsStatus(body.error || `Failed (HTTP ${resp.status}).`, 'err');
      return;
    }
    setMfaSettingsStatus('Authenticator app turned off.', 'ok');
    await loadMfaSettings();
  });

  document.getElementById('btn-passkey-add').addEventListener('click', async () => {
    const btn = document.getElementById('btn-passkey-add');
    const password = getMfaPassword();
    if (!password) return;
    btn.disabled = true;
    setMfaSettingsStatus('Follow your browser\'s prompt to create a passkey...');
    try {
      const start = await portalJson('/api/auth/webauthn/register/options', 'POST', { current_password: password });
      if (!start.resp.ok) throw new Error(start.body.error || `HTTP ${start.resp.status}`);

      let credential;
      try {
        credential = await PortalWebAuthn.register(start.body.options);
      } catch (err) {
        throw new Error(PortalWebAuthn.describeError(err));
      }

      const name = document.getElementById('passkey-name').value.trim();
      const { resp, body } = await portalJson('/api/auth/webauthn/register/verify', 'POST', {
        challenge_id: start.body.challenge_id,
        response: credential,
        name,
      });
      if (!resp.ok) throw new Error(body.error || `HTTP ${resp.status}`);

      document.getElementById('passkey-name').value = '';
      setMfaSettingsStatus('Passkey added.', 'ok');
      if (body.recovery_codes) showRecoveryCodes(body.recovery_codes);
      await loadMfaSettings();
    } catch (err) {
      setMfaSettingsStatus(err.message, 'err');
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById('btn-recovery-regenerate').addEventListener('click', async () => {
    const password = getMfaPassword();
    if (!password) return;
    const confirmed = await PortalUI.confirmDialog({
      title: 'Generate new recovery codes?',
      message: 'Your current recovery codes will stop working.',
      confirmLabel: 'Generate new codes',
      danger: false,
    });
    if (!confirmed) return;
    const { resp, body } = await portalJson('/api/auth/mfa/recovery-codes', 'POST', { current_password: password });
    if (!resp.ok) {
      setMfaSettingsStatus(body.error || `Failed (HTTP ${resp.status}).`, 'err');
      return;
    }
    showRecoveryCodes(body.recovery_codes);
    setMfaSettingsStatus('New recovery codes created.', 'ok');
    await loadMfaSettings();
  });

  document.getElementById('btn-recovery-copy').addEventListener('click', async () => {
    const codes = Array.from(document.querySelectorAll('#recovery-codes-list li')).map(li => li.textContent);
    try {
      await navigator.clipboard.writeText(codes.join('\n'));
      setMfaSettingsStatus('Recovery codes copied.', 'ok');
    } catch {
      setMfaSettingsStatus('Could not copy — select the codes and copy them manually.', 'err');
    }
  });

  document.getElementById('btn-recovery-done').addEventListener('click', () => {
    document.getElementById('recovery-codes-list').innerHTML = '';
    document.getElementById('recovery-codes').hidden = true;
    setMfaSettingsStatus('');
  });
}

async function loadSessions() {
  const list = document.getElementById('session-list');
  list.innerHTML = '';
  const resp = await portalFetch('/api/auth/sessions');
  if (!resp.ok) return;
  const sessions = await resp.json();

  if (sessions.length === 0) {
    const li = document.createElement('li');
    li.textContent = 'No active sessions.';
    list.appendChild(li);
    return;
  }

  for (const session of sessions) {
    const li = document.createElement('li');
    const info = document.createElement('span');
    info.textContent = `Last used ${new Date(session.last_used_at).toLocaleString()}`;
    const revokeBtn = document.createElement('button');
    revokeBtn.className = 'btn-secondary btn-sm';
    revokeBtn.type = 'button';
    revokeBtn.textContent = 'Log out';
    revokeBtn.addEventListener('click', async () => {
      revokeBtn.disabled = true;
      await portalFetch(`/api/auth/sessions/${session.id}`, { method: 'DELETE' });
      await loadSessions();
    });
    li.appendChild(info);
    li.appendChild(revokeBtn);
    list.appendChild(li);
  }
}

function initAccountActions() {
  document.getElementById('btn-update-email').addEventListener('click', async () => {
    const statusEl = document.getElementById('account-email-status');
    const email = document.getElementById('account-email').value.trim();

    if (!email) {
      statusEl.textContent = 'Enter an email address.';
      statusEl.className = 'status--err';
      return;
    }

    statusEl.textContent = 'Saving...';
    statusEl.className = '';
    const resp = await portalFetch('/api/auth/me', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    const body = await parseJsonSafely(resp);
    if (!resp.ok) {
      statusEl.textContent = body.error || `Failed (HTTP ${resp.status}).`;
      statusEl.className = 'status--err';
      return;
    }
    statusEl.textContent = 'Email updated.';
    statusEl.className = 'status--ok';
  });

  document.getElementById('btn-change-password').addEventListener('click', async () => {
    const statusEl = document.getElementById('account-password-status');
    const current = document.getElementById('account-current-password').value;
    const next = document.getElementById('account-new-password').value;
    const confirm = document.getElementById('account-confirm-password').value;

    if (!current || !next || !confirm) {
      statusEl.textContent = 'Fill in all password fields.';
      statusEl.className = 'status--err';
      return;
    }
    if (next !== confirm) {
      statusEl.textContent = 'New password and confirmation do not match.';
      statusEl.className = 'status--err';
      return;
    }

    statusEl.textContent = 'Changing password...';
    statusEl.className = '';
    const resp = await portalFetch('/api/auth/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: currentUser?.username,
        current_password: current,
        new_password: next,
      }),
    });
    const body = await parseJsonSafely(resp);
    if (!resp.ok) {
      statusEl.textContent = body.error || `Failed (HTTP ${resp.status}).`;
      statusEl.className = 'status--err';
      return;
    }
    if (body.token) storeAuth({ token: body.token });
    document.getElementById('account-current-password').value = '';
    document.getElementById('account-new-password').value = '';
    document.getElementById('account-confirm-password').value = '';
    statusEl.textContent = 'Password changed successfully.';
    statusEl.className = 'status--ok';
  });

  document.getElementById('btn-logout-all').addEventListener('click', async () => {
    await portalFetch('/api/auth/logout-all', { method: 'POST' });
    clearAuth();
    currentUser = null;
    showAuthView('Logged out everywhere. Log in again.');
  });

  document.getElementById('btn-delete-account').addEventListener('click', async () => {
    const statusEl = document.getElementById('account-delete-status');
    const password = document.getElementById('account-delete-password').value;
    if (!password) {
      statusEl.textContent = 'Enter your current password to confirm.';
      statusEl.className = 'status--err';
      return;
    }
    const confirmed = await PortalUI.confirmDialog({
      title: 'Delete your account?',
      message: 'This permanently removes your account and all your profiles and dials. It cannot be undone.',
      confirmLabel: 'Delete my account',
    });
    if (!confirmed) return;
    const resp = await portalFetch('/api/auth/me', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ current_password: password }),
    });
    const body = await parseJsonSafely(resp);
    if (!resp.ok) {
      statusEl.textContent = body.error || `Failed (HTTP ${resp.status}).`;
      statusEl.className = 'status--err';
      return;
    }
    clearAuth();
    currentUser = null;
    showAuthView('Account deleted.');
  });
}

// ─── My Data (read-only) ───────────────────────────────────────────────────────
// Rendered like the New Tab page: one card per profile with a grid of dial
// tiles (the dial's own icon when synced, otherwise a coloured letter).
// Folders open a small dialog with their links. Everything goes through
// textContent / validated attributes — dial data is user-supplied.
const FOLDER_PLACEHOLDER_URL = 'https://folder.placeholder/';
const SAFE_ICON_PATTERN = /^data:image\/(png|jpe?g|gif|webp|svg\+xml|x-icon|vnd\.microsoft\.icon);base64,[A-Za-z0-9+/=]+$/;
const HEX_COLOUR_PATTERN = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

function parseJsonObject(text) {
  if (!text) return {};
  if (typeof text === 'object') return text;
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

function safeHttpUrl(raw) {
  try {
    const url = new URL(String(raw || ''));
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

function displayDomain(url) {
  return url ? url.hostname.replace(/^www\./, '') : '';
}

/** Stable pleasant hue per site so letter tiles don't all look the same. */
function hueFor(text) {
  let hash = 0;
  for (const char of String(text)) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash % 360;
}

function buildDialIcon({ iconData, iconBg, label }) {
  const icon = document.createElement('span');
  icon.className = 'dial-tile__icon';
  if (typeof iconBg === 'string' && HEX_COLOUR_PATTERN.test(iconBg)) {
    icon.style.background = iconBg;
  }
  if (typeof iconData === 'string' && SAFE_ICON_PATTERN.test(iconData)) {
    const img = document.createElement('img');
    img.src = iconData;
    img.alt = '';
    icon.appendChild(img);
  } else {
    icon.classList.add('dial-tile__icon--letter');
    if (!icon.style.background) icon.style.setProperty('--tile-hue', String(hueFor(label)));
    icon.textContent = (label.trim()[0] || '?').toUpperCase();
  }
  return icon;
}

function buildLinkTile({ title, url, iconData, iconBg }) {
  const parsed = safeHttpUrl(url);
  const label = title || displayDomain(parsed) || 'Untitled';
  const tile = document.createElement(parsed ? 'a' : 'div');
  tile.className = 'dial-tile';
  if (parsed) {
    tile.href = parsed.href;
    tile.target = '_blank';
    tile.rel = 'noopener noreferrer';
    tile.title = parsed.href;
  }
  tile.appendChild(buildDialIcon({ iconData, iconBg, label }));
  const name = document.createElement('span');
  name.className = 'dial-tile__title';
  name.textContent = label;
  tile.appendChild(name);
  const domain = document.createElement('span');
  domain.className = 'dial-tile__domain';
  domain.textContent = title ? displayDomain(parsed) : '';
  tile.appendChild(domain);
  return tile;
}

function buildFolderTile(title, items, iconData, iconBg) {
  const tile = document.createElement('button');
  tile.type = 'button';
  tile.className = 'dial-tile dial-tile--folder';
  let icon;
  if (items.length > 0) {
    // A 2×2 preview of the first icons inside, like a phone home-screen folder.
    icon = document.createElement('span');
    icon.className = 'dial-tile__icon dial-tile__icon--folder';
    for (const item of items.slice(0, 4)) {
      const mini = buildDialIcon({ iconData: item.icon_data, iconBg: item.icon_bg, label: item.title || item.url || '?' });
      mini.classList.add('dial-tile__mini');
      icon.appendChild(mini);
    }
  } else {
    icon = buildDialIcon({ iconData, iconBg, label: title || 'Folder' });
  }
  tile.appendChild(icon);
  const name = document.createElement('span');
  name.className = 'dial-tile__title';
  name.textContent = title || 'Folder';
  tile.appendChild(name);
  const count = document.createElement('span');
  count.className = 'dial-tile__domain';
  count.textContent = `${items.length} link${items.length === 1 ? '' : 's'}`;
  tile.appendChild(count);
  tile.addEventListener('click', () => openFolderDialog(title || 'Folder', items));
  return tile;
}

function openFolderDialog(title, items) {
  let dialog = document.getElementById('folder-dialog');
  if (!dialog) {
    dialog = document.createElement('dialog');
    dialog.id = 'folder-dialog';
    dialog.className = 'dialog dialog--wide';
    dialog.setAttribute('aria-labelledby', 'folder-dialog-title');
    dialog.innerHTML = `
      <div class="dialog__header">
        <h2 id="folder-dialog-title"></h2>
        <button type="button" class="btn-ghost btn-sm" data-action="close">Close</button>
      </div>
      <div class="dial-grid dial-grid--dialog"></div>`;
    dialog.querySelector('[data-action="close"]').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
    document.body.appendChild(dialog);
  }
  dialog.querySelector('#folder-dialog-title').textContent = title;
  const grid = dialog.querySelector('.dial-grid');
  grid.innerHTML = '';
  if (items.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'section-hint';
    empty.textContent = 'This folder is empty.';
    grid.appendChild(empty);
  }
  for (const item of items) {
    grid.appendChild(buildLinkTile({ title: item.title, url: item.url, iconData: item.icon_data, iconBg: item.icon_bg }));
  }
  dialog.showModal();
}

async function loadData() {
  const tree = document.getElementById('data-tree');
  tree.replaceChildren();
  const loading = document.createElement('p');
  loading.className = 'section-hint';
  loading.textContent = 'Loading…';
  tree.appendChild(loading);

  const profilesResp = await portalFetch('/api/profiles');
  if (!profilesResp.ok) {
    loading.textContent = 'Could not load profiles.';
    return;
  }
  const profiles = await profilesResp.json();
  const dialLists = await Promise.all(profiles.map(async (profile) => {
    const resp = await portalFetch(`/api/profiles/${encodeURIComponent(profile.id)}/dials`);
    return resp.ok ? resp.json() : [];
  }));
  tree.replaceChildren();

  if (profiles.length === 0) {
    const empty = document.createElement('section');
    empty.className = 'card';
    empty.innerHTML = '<p class="section-hint">No profiles yet. Turn on sync in the extension to see your dials here.</p>';
    tree.appendChild(empty);
    return;
  }

  profiles.forEach((profile, index) => {
    const dials = dialLists[index];
    const properties = parseJsonObject(profile.properties_json);
    const accent = properties.color_scheme?.accent;

    const section = document.createElement('details');
    section.className = 'card data-profile';
    section.open = true;
    if (typeof accent === 'string' && HEX_COLOUR_PATTERN.test(accent)) {
      section.style.setProperty('--profile-accent', accent);
    }

    const summary = document.createElement('summary');
    summary.className = 'data-profile__summary';
    const dot = document.createElement('span');
    dot.className = 'data-profile__dot';
    const name = document.createElement('span');
    name.className = 'data-profile__name';
    name.textContent = profile.name;
    const count = document.createElement('span');
    count.className = 'badge';
    count.textContent = String(dials.length);
    const chevron = document.createElement('span');
    chevron.className = 'data-profile__chevron';
    chevron.setAttribute('aria-hidden', 'true');
    summary.append(dot, name, count, chevron);
    section.appendChild(summary);

    const grid = document.createElement('div');
    grid.className = 'dial-grid';
    if (dials.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'section-hint';
      empty.textContent = 'No dials in this profile.';
      grid.appendChild(empty);
    }
    for (const dial of dials) {
      const settings = parseJsonObject(dial.settings_json);
      const isFolder = settings._type === 'folder' || dial.url === FOLDER_PLACEHOLDER_URL;
      if (isFolder) {
        const items = Array.isArray(settings._items) ? settings._items : [];
        grid.appendChild(buildFolderTile(dial.title, items, settings.icon_data, settings.icon_bg));
      } else {
        grid.appendChild(buildLinkTile({
          title: dial.title,
          url: dial.url,
          iconData: settings.icon_data,
          iconBg: settings.icon_bg,
        }));
      }
    }
    section.appendChild(grid);
    tree.appendChild(section);
  });
}

// ─── Admin ─────────────────────────────────────────────────────────────────────
async function loadAdmin() {
  const statsGrid = document.getElementById('admin-stats');
  statsGrid.innerHTML = '';
  const statsResp = await portalFetch('/api/admin/stats');
  if (statsResp.ok) {
    const stats = await statsResp.json();
    statsGrid.appendChild(statTile('Users', stats.userCount));
    statsGrid.appendChild(statTile('Profiles', stats.profileCount));
    statsGrid.appendChild(statTile('Dials', stats.dialCount));
  }

  await loadAdminRegistrationToggle();
  await loadAdminUsers();
}

async function loadAdminRegistrationToggle() {
  const checkbox = document.getElementById('admin-toggle-registration');
  const statusEl = document.getElementById('admin-registration-status');

  const resp = await fetch('/api/auth/registration-status');
  const body = await parseJsonSafely(resp);
  checkbox.checked = !!body.enabled;
  const describe = () => (checkbox.checked
    ? 'Open — anyone who can reach this server can create an account.'
    : 'Closed — only admins can add accounts.');
  statusEl.textContent = describe();

  checkbox.onchange = async () => {
    checkbox.disabled = true;
    statusEl.textContent = 'Saving...';
    const patchResp = await portalFetch('/api/admin/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ registration_enabled: checkbox.checked }),
    });
    const patchBody = await parseJsonSafely(patchResp);
    if (!patchResp.ok) {
      statusEl.textContent = patchBody.error || 'Failed to update.';
      checkbox.checked = !checkbox.checked;
    } else {
      statusEl.textContent = describe();
    }
    checkbox.disabled = false;
  };
}

async function loadAdminUsers() {
  const tbody = document.getElementById('admin-users-body');
  tbody.innerHTML = '';
  const resp = await portalFetch('/api/admin/users');
  if (!resp.ok) return;
  const users = await resp.json();

  for (const user of users) {
    const tr = document.createElement('tr');

    const statusBadge = `<span class="badge ${user.isActive ? 'badge--ok' : 'badge--err'}">${user.isActive ? 'Active' : 'Disabled'}</span>`;
    const roleBadge = user.isAdmin ? '<span class="badge badge--accent">Admin</span>' : 'User';

    tr.innerHTML = `
      <td>${escapeHtml(user.username)}</td>
      <td>${escapeHtml(user.email || '—')}</td>
      <td>${statusBadge}</td>
      <td>${roleBadge}</td>
      <td>${user.mfaEnabled ? '<span class="badge badge--ok">On</span>' : 'Off'}</td>
      <td>${user.profileCount}</td>
      <td>${user.dialCount}</td>
      <td>${new Date(user.createdAt).toLocaleDateString()}</td>
    `;

    const actionsTd = document.createElement('td');
    const isSelf = user.username === currentUser?.username;

    if (!isSelf) {
      const toggleActiveBtn = document.createElement('button');
      toggleActiveBtn.className = 'btn-secondary btn-sm';
      toggleActiveBtn.type = 'button';
      toggleActiveBtn.textContent = user.isActive ? 'Disable' : 'Enable';
      toggleActiveBtn.addEventListener('click', async () => {
        await portalFetch(`/api/admin/users/${user.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ is_active: !user.isActive }),
        });
        await loadAdminUsers();
      });

      const toggleAdminBtn = document.createElement('button');
      toggleAdminBtn.className = 'btn-secondary btn-sm';
      toggleAdminBtn.type = 'button';
      toggleAdminBtn.textContent = user.isAdmin ? 'Demote' : 'Promote';
      toggleAdminBtn.addEventListener('click', async () => {
        await portalFetch(`/api/admin/users/${user.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ is_admin: !user.isAdmin }),
        });
        await loadAdminUsers();
      });

      const deleteBtn = document.createElement('button');
      deleteBtn.className = 'btn-danger btn-sm';
      deleteBtn.type = 'button';
      deleteBtn.textContent = 'Delete';
      deleteBtn.addEventListener('click', async () => {
        const confirmed = await PortalUI.confirmDialog({
          title: `Delete user "${user.username}"?`,
          message: 'This permanently removes the account and all of its profiles and dials.',
          confirmLabel: 'Delete user',
        });
        if (!confirmed) return;
        await portalFetch(`/api/admin/users/${user.id}`, { method: 'DELETE' });
        await loadAdminUsers();
      });

      actionsTd.appendChild(toggleActiveBtn);
      actionsTd.appendChild(toggleAdminBtn);
      if (user.mfaEnabled) {
        const resetMfaBtn = document.createElement('button');
        resetMfaBtn.className = 'btn-secondary btn-sm';
        resetMfaBtn.type = 'button';
        resetMfaBtn.textContent = 'Reset 2FA';
        resetMfaBtn.addEventListener('click', async () => {
          const confirmed = await PortalUI.confirmDialog({
            title: `Reset two-factor auth for "${user.username}"?`,
            message: 'Removes their authenticator app, passkeys and recovery codes, and logs them out everywhere. '
              + 'Only do this after confirming who is asking — they can then sign in with just their password.',
            confirmLabel: 'Reset 2FA',
          });
          if (!confirmed) return;
          await portalFetch(`/api/admin/users/${user.id}/reset-mfa`, { method: 'POST' });
          await loadAdminUsers();
        });
        actionsTd.appendChild(resetMfaBtn);
      }
      actionsTd.appendChild(deleteBtn);
    } else {
      actionsTd.textContent = '—';
    }

    tr.appendChild(actionsTd);
    tbody.appendChild(tr);
  }
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// ─── Init ────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  initNav();
  initAuthForm();
  initForgotForm();
  initMfaForm();
  initHandoff();
  initAccountActions();
  initMfaSettings();
  captureHandoffRequest();
  tryResumeSession();
});

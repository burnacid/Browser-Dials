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
const VIEWS = ['dashboard', 'account', 'data', 'admin'];
let currentUser = null; // { username, isAdmin }

function showAuthView(message) {
  document.getElementById('main-nav').hidden = true;
  document.getElementById('view-auth').hidden = false;
  document.getElementById('view-forgot').hidden = true;
  for (const name of VIEWS) {
    document.getElementById(`view-${name}`).hidden = true;
  }
  setAuthMode('login');
  refreshRegistrationHint();
  if (message) setAuthStatus(message, 'err');
}

function showForgotView() {
  document.getElementById('main-nav').hidden = true;
  document.getElementById('view-auth').hidden = true;
  document.getElementById('view-forgot').hidden = false;
  for (const name of VIEWS) {
    document.getElementById(`view-${name}`).hidden = true;
  }
  document.getElementById('forgot-status').textContent = '';
}

function showAppView(tabName) {
  document.getElementById('view-auth').hidden = true;
  document.getElementById('view-forgot').hidden = true;
  document.getElementById('main-nav').hidden = false;
  document.getElementById('nav-tab-admin').hidden = !currentUser?.isAdmin;

  const tabs = Array.from(document.querySelectorAll('.nav-tab[data-nav-tab]'));
  for (const tab of tabs) {
    const isActive = tab.dataset.navTab === tabName;
    tab.classList.toggle('nav-tab--active', isActive);
  }
  for (const name of VIEWS) {
    document.getElementById(`view-${name}`).hidden = name !== tabName;
  }

  if (tabName === 'dashboard') loadDashboard();
  if (tabName === 'account') loadAccount();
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
  showAppView('dashboard');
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
  setAuthStatus('', 'ok');
}

async function doLogin(username, password) {
  const resp = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const body = await parseJsonSafely(resp);
  if (!resp.ok) {
    throw new Error(body.error || `HTTP ${resp.status}`);
  }
  storeAuth({ token: body.token, username: body.username });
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
  await doLogin(username, password);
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
      if (authMode === 'register') {
        await doRegister(username, email, password);
      } else {
        await doLogin(username, password);
      }
      document.getElementById('auth-password').value = '';
      const resp = await portalFetch('/api/auth/me');
      currentUser = await resp.json();
      showAppView('dashboard');
    } catch (err) {
      setAuthStatus(err.message, 'err');
    } finally {
      submitBtn.disabled = false;
    }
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

  await loadSessions();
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
async function loadData() {
  const tree = document.getElementById('data-tree');
  tree.innerHTML = 'Loading…';

  const profilesResp = await portalFetch('/api/profiles');
  if (!profilesResp.ok) {
    tree.textContent = 'Could not load profiles.';
    return;
  }
  const profiles = await profilesResp.json();
  tree.innerHTML = '';

  if (profiles.length === 0) {
    tree.textContent = 'No profiles yet.';
    return;
  }

  for (const profile of profiles) {
    const wrap = document.createElement('div');
    wrap.className = 'data-tree__profile';
    const name = document.createElement('div');
    name.className = 'data-tree__profile-name';
    name.textContent = profile.name;
    wrap.appendChild(name);

    const dialsResp = await portalFetch(`/api/profiles/${profile.id}/dials`);
    const dials = dialsResp.ok ? await dialsResp.json() : [];
    if (dials.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'data-tree__dial';
      empty.textContent = 'No dials.';
      wrap.appendChild(empty);
    }
    for (const dial of dials) {
      const row = document.createElement('div');
      row.className = 'data-tree__dial';
      if (dial.url && dial.url !== 'https://folder.placeholder/') {
        const a = document.createElement('a');
        a.href = dial.url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = dial.title || dial.url;
        row.appendChild(a);
      } else {
        row.textContent = `📁 ${dial.title || 'Folder'}`;
      }
      wrap.appendChild(row);
    }
    tree.appendChild(wrap);
  }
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
  statusEl.textContent = '';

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
      statusEl.textContent = checkbox.checked ? 'Registrations open.' : 'Registrations closed.';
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
  initAccountActions();
  tryResumeSession();
});

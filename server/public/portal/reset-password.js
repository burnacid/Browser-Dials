'use strict';

function getTokenFromQuery() {
  return new URLSearchParams(window.location.search).get('token') || '';
}

async function parseJsonSafely(resp) {
  try {
    return await resp.json();
  } catch {
    return {};
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const token = getTokenFromQuery();
  const statusEl = document.getElementById('reset-status');
  const submitBtn = document.getElementById('btn-reset-submit');

  if (!token) {
    statusEl.textContent = 'Missing or invalid reset link.';
    statusEl.className = 'status--err';
    submitBtn.disabled = true;
    return;
  }

  submitBtn.addEventListener('click', async () => {
    const newPassword = document.getElementById('reset-new-password').value;
    const confirmPassword = document.getElementById('reset-confirm-password').value;

    if (!newPassword || !confirmPassword) {
      statusEl.textContent = 'Fill in both password fields.';
      statusEl.className = 'status--err';
      return;
    }
    if (newPassword.length < 8) {
      statusEl.textContent = 'Password must be at least 8 characters.';
      statusEl.className = 'status--err';
      return;
    }
    if (newPassword !== confirmPassword) {
      statusEl.textContent = 'Passwords do not match.';
      statusEl.className = 'status--err';
      return;
    }

    submitBtn.disabled = true;
    statusEl.textContent = 'Resetting...';
    statusEl.className = '';
    try {
      const resp = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, new_password: newPassword }),
      });
      const body = await parseJsonSafely(resp);
      if (!resp.ok) {
        statusEl.textContent = body.error || `Failed (HTTP ${resp.status}).`;
        statusEl.className = 'status--err';
        submitBtn.disabled = false;
        return;
      }
      statusEl.innerHTML = 'Password reset. <a href="index.html">Log in</a>.';
      statusEl.className = 'status--ok';
    } catch (err) {
      statusEl.textContent = err.message;
      statusEl.className = 'status--err';
      submitBtn.disabled = false;
    }
  });
});

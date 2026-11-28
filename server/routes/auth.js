'use strict';

const express = require('express');
const { randomUUID: uuidv4 } = require('crypto');
const db = require('../db');
const { hashPassword, verifyPassword, needsRehash, getDummyHash } = require('../security');
const {
  createSessionToken,
  revokeSessionToken,
  revokeAllSessionsForUser,
  listSessionsForUser,
  revokeSessionById,
} = require('../lib/session');
const { ensureJsonObjectBody, validateWith } = require('../middleware/validate');
const { sendError } = require('../lib/http');
const requireAuth = require('../middleware/auth');
const { getRegistrationEnabled } = require('../lib/settings');
const { createResetToken, verifyAndConsumeResetToken } = require('../lib/passwordReset');
const { sendPasswordResetEmail, isConfigured: isMailConfigured } = require('../lib/mailer');
const { getMfaState, loginMethods, createChallenge } = require('../lib/mfa');
const {
  loginLimiter,
  registerLimiter,
  forgotPasswordLimiter,
  resetPasswordLimiter,
  passwordCheckLimiter,
} = require('../lib/rateLimit');

const router = express.Router();

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Base URL for password-reset links. When emails are really sent it must come
 * from PUBLIC_URL: the request's Host header is attacker-controlled and would
 * let someone mail a victim a reset link pointing at their own site. Without
 * SMTP the link is only written to the server log, so the request host is fine.
 */
function getResetBaseUrl(req) {
  const configured = (process.env.PUBLIC_URL || '').trim();
  if (configured) return configured.replace(/\/+$/, '');
  if (isMailConfigured()) {
    console.error('PUBLIC_URL is not set — refusing to email a password-reset link. Set PUBLIC_URL to your server\'s public address.');
    return null;
  }
  return `${req.protocol}://${req.get('host')}`;
}

function validateDeleteAccountPayload(req) {
  const currentPassword = String(req.body?.current_password || '');
  if (!currentPassword) {
    return 'current_password is required';
  }
  return null;
}

function validateUpdateEmailPayload(req) {
  const email = String(req.body?.email || '').trim();
  if (!email) {
    return 'email is required';
  }
  if (email.length > 255 || !EMAIL_PATTERN.test(email)) {
    return 'email must be a valid email address';
  }
  return null;
}

function validateForgotPasswordPayload(req) {
  const email = String(req.body?.email || '').trim();
  if (!email || !EMAIL_PATTERN.test(email)) {
    return 'a valid email is required';
  }
  return null;
}

function validateResetPasswordPayload(req) {
  const token = String(req.body?.token || '').trim();
  const newPassword = String(req.body?.new_password || '');
  if (!token) {
    return 'token is required';
  }
  if (newPassword.length < 8 || newPassword.length > 200) {
    return 'new_password must be 8-200 characters';
  }
  return null;
}

function validateLoginPayload(req) {
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');
  if (!username || !password) {
    return 'username and password are required';
  }
  return null;
}

function validateRegisterPayload(req) {
  const username = String(req.body?.username || '').trim();
  const email = String(req.body?.email || '').trim();
  const password = String(req.body?.password || '');

  if (!username || !email || !password) {
    return 'username, email, and password are required';
  }
  if (username.length < 3 || username.length > 100) {
    return 'username must be 3-100 characters';
  }
  if (!/^[a-zA-Z0-9._-]+$/.test(username)) {
    return 'username contains invalid characters';
  }
  if (email.length > 255 || !EMAIL_PATTERN.test(email)) {
    return 'email must be a valid email address';
  }
  if (password.length < 8 || password.length > 200) {
    return 'password must be 8-200 characters';
  }

  return null;
}

function validateChangePasswordPayload(req) {
  const currentPassword = String(req.body?.current_password || '');
  const nextPassword = String(req.body?.new_password || '');

  if (!currentPassword || !nextPassword) {
    return 'current_password and new_password are required';
  }
  if (nextPassword.length < 8 || nextPassword.length > 200) {
    return 'new_password must be 8-200 characters';
  }

  return null;
}

router.post('/login', loginLimiter, ensureJsonObjectBody, validateWith(validateLoginPayload), async (req, res) => {
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');

  try {
    const [rows] = await db.execute(
      'SELECT id, username, password_hash, is_active FROM users WHERE username = ? LIMIT 1',
      [username]
    );
    if (rows.length === 0) {
      // Same work as a real check, so response time doesn't reveal unknown usernames.
      await verifyPassword(password, await getDummyHash());
      return sendError(res, 403, 'INVALID_USER_CREDENTIALS', 'Invalid user credentials');
    }

    const user = rows[0];
    // Check the password first so "disabled" is only revealed to the real owner.
    if (!(await verifyPassword(password, user.password_hash))) {
      return sendError(res, 403, 'INVALID_USER_CREDENTIALS', 'Invalid user credentials');
    }
    if (!user.is_active) {
      return sendError(res, 403, 'USER_DISABLED', 'User is disabled');
    }
    if (needsRehash(user.password_hash)) {
      await db.execute('UPDATE users SET password_hash = ? WHERE id = ?', [await hashPassword(password), user.id]);
    }

    // With a second factor set up, the password only earns a short-lived ticket
    // to finish signing in via /mfa/verify or /webauthn/authenticate/*.
    const mfaState = await getMfaState(user.id);
    if (mfaState.enabled) {
      const { handle } = await createChallenge('mfa_login', { userId: user.id });
      res.locals.passwordAccepted = true;
      return res.status(401).json({
        error: 'Two-factor authentication required',
        code: 'MFA_REQUIRED',
        mfa_ticket: handle,
        methods: loginMethods(mfaState),
      });
    }

    const { token, expiresAt } = await createSessionToken(user.id);
    return res.json({ ok: true, token, expires_at: expiresAt.toISOString(), username: user.username });
  } catch (err) {
    console.error('Login error:', err.message);
    return sendError(res, 500, 'LOGIN_FAILED', 'could not log in');
  }
});

// No body required: the token may come from the header alone (Express 5 leaves
// req.body undefined for an empty request).
router.post('/logout', async (req, res) => {
  const token = String(req.headers['x-sync-token'] || req.body?.token || '').trim();
  if (token) {
    await revokeSessionToken(token);
  }
  return res.json({ ok: true });
});

router.get('/registration-status', async (req, res) => {
  try {
    const enabled = await getRegistrationEnabled();
    return res.json({ enabled });
  } catch (err) {
    console.error('Registration status error:', err.message);
    return sendError(res, 500, 'REGISTRATION_STATUS_FAILED', 'could not load registration status');
  }
});

router.post('/forgot-password', forgotPasswordLimiter, ensureJsonObjectBody, validateWith(validateForgotPasswordPayload), async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();

  try {
    const [rows] = await db.execute(
      'SELECT id, is_active FROM users WHERE email = ? LIMIT 1',
      [email]
    );
    const baseUrl = getResetBaseUrl(req);
    if (rows.length > 0 && rows[0].is_active && baseUrl) {
      const { token } = await createResetToken(rows[0].id);
      const resetUrl = `${baseUrl}/portal/reset-password.html?token=${token}`;
      sendPasswordResetEmail(email, resetUrl).catch(err => {
        console.error('Failed to send password reset email:', err.message);
      });
    }
    // Always respond ok — never reveal whether the email matched an account.
    return res.json({ ok: true });
  } catch (err) {
    console.error('Forgot password error:', err.message);
    return sendError(res, 500, 'FORGOT_PASSWORD_FAILED', 'could not process request');
  }
});

router.post('/reset-password', resetPasswordLimiter, ensureJsonObjectBody, validateWith(validateResetPasswordPayload), async (req, res) => {
  const token = String(req.body?.token || '').trim();
  const newPassword = String(req.body?.new_password || '');

  try {
    const userId = await verifyAndConsumeResetToken(token);
    if (!userId) {
      return sendError(res, 400, 'INVALID_RESET_TOKEN', 'Reset link is invalid or expired');
    }

    await db.execute('UPDATE users SET password_hash = ? WHERE id = ?', [await hashPassword(newPassword), userId]);
    await revokeAllSessionsForUser(userId);
    return res.json({ ok: true });
  } catch (err) {
    console.error('Reset password error:', err.message);
    return sendError(res, 500, 'RESET_PASSWORD_FAILED', 'could not reset password');
  }
});

router.post('/register', registerLimiter, ensureJsonObjectBody, validateWith(validateRegisterPayload), async (req, res) => {
  const username = String(req.body?.username || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  try {
    if (!(await getRegistrationEnabled())) {
      return sendError(res, 403, 'REGISTRATION_DISABLED', 'Registration is currently disabled');
    }

    const [existingUsername] = await db.execute('SELECT id FROM users WHERE username = ? LIMIT 1', [username]);
    if (existingUsername.length > 0) {
      return sendError(res, 409, 'USERNAME_EXISTS', 'username already exists');
    }

    const [existingEmail] = await db.execute('SELECT id FROM users WHERE email = ? LIMIT 1', [email]);
    if (existingEmail.length > 0) {
      return sendError(res, 409, 'EMAIL_EXISTS', 'email already registered');
    }

    await db.execute(
      'INSERT INTO users (id, username, email, password_hash, is_active) VALUES (?, ?, ?, ?, 1)',
      [uuidv4(), username, email, await hashPassword(password)]
    );

    return res.status(201).json({ ok: true, username });
  } catch (err) {
    console.error('Register error:', err.message);
    return sendError(res, 500, 'REGISTER_FAILED', 'could not create user');
  }
});

router.post('/change-password', requireAuth, passwordCheckLimiter, ensureJsonObjectBody, validateWith(validateChangePasswordPayload), async (req, res) => {
  const currentPassword = String(req.body?.current_password || '');
  const nextPassword = String(req.body?.new_password || '');

  try {
    const [rows] = await db.execute(
      'SELECT id, password_hash, is_active FROM users WHERE id = ? LIMIT 1',
      [req.auth.userId]
    );
    if (rows.length === 0) {
      return sendError(res, 404, 'USER_NOT_FOUND', 'user not found');
    }

    const user = rows[0];
    if (!user.is_active) {
      return sendError(res, 403, 'USER_DISABLED', 'user is disabled');
    }
    if (!(await verifyPassword(currentPassword, user.password_hash))) {
      return sendError(res, 403, 'INVALID_CURRENT_PASSWORD', 'current password is incorrect');
    }
    if (await verifyPassword(nextPassword, user.password_hash)) {
      return sendError(res, 400, 'PASSWORD_UNCHANGED', 'new password must differ from current password');
    }

    await db.execute('UPDATE users SET password_hash = ? WHERE id = ?', [await hashPassword(nextPassword), user.id]);
    await revokeAllSessionsForUser(user.id);
    const { token, expiresAt } = await createSessionToken(user.id);
    return res.json({ ok: true, token, expires_at: expiresAt.toISOString() });
  } catch (err) {
    console.error('Change password error:', err.message);
    return sendError(res, 500, 'CHANGE_PASSWORD_FAILED', 'could not change password');
  }
});

router.get('/me', requireAuth, async (req, res) => {
  try {
    const [rows] = await db.execute(
      'SELECT username, email, is_admin, created_at FROM users WHERE id = ? LIMIT 1',
      [req.auth.userId]
    );
    if (rows.length === 0) {
      return sendError(res, 404, 'USER_NOT_FOUND', 'user not found');
    }
    const user = rows[0];
    return res.json({
      username: user.username,
      email: user.email || '',
      isAdmin: !!user.is_admin,
      createdAt: user.created_at,
    });
  } catch (err) {
    console.error('Get me error:', err.message);
    return sendError(res, 500, 'GET_ME_FAILED', 'could not load account');
  }
});

router.patch('/me', requireAuth, ensureJsonObjectBody, validateWith(validateUpdateEmailPayload), async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();

  try {
    const [existingEmail] = await db.execute(
      'SELECT id FROM users WHERE email = ? AND id != ? LIMIT 1',
      [email, req.auth.userId]
    );
    if (existingEmail.length > 0) {
      return sendError(res, 409, 'EMAIL_EXISTS', 'email already registered');
    }

    await db.execute('UPDATE users SET email = ? WHERE id = ?', [email, req.auth.userId]);
    return res.json({ ok: true, email });
  } catch (err) {
    console.error('Update email error:', err.message);
    return sendError(res, 500, 'UPDATE_EMAIL_FAILED', 'could not update email');
  }
});

router.delete('/me', requireAuth, passwordCheckLimiter, ensureJsonObjectBody, validateWith(validateDeleteAccountPayload), async (req, res) => {
  const currentPassword = String(req.body?.current_password || '');

  try {
    const [rows] = await db.execute(
      'SELECT password_hash FROM users WHERE id = ? LIMIT 1',
      [req.auth.userId]
    );
    if (rows.length === 0) {
      return sendError(res, 404, 'USER_NOT_FOUND', 'user not found');
    }
    if (!(await verifyPassword(currentPassword, rows[0].password_hash))) {
      return sendError(res, 403, 'INVALID_CURRENT_PASSWORD', 'current password is incorrect');
    }

    await db.execute('DELETE FROM users WHERE id = ?', [req.auth.userId]);
    return res.json({ ok: true });
  } catch (err) {
    console.error('Delete account error:', err.message);
    return sendError(res, 500, 'DELETE_ACCOUNT_FAILED', 'could not delete account');
  }
});

router.get('/sessions', requireAuth, async (req, res) => {
  try {
    const sessions = await listSessionsForUser(req.auth.userId);
    return res.json(sessions);
  } catch (err) {
    console.error('List sessions error:', err.message);
    return sendError(res, 500, 'LIST_SESSIONS_FAILED', 'could not list sessions');
  }
});

router.delete('/sessions/:id', requireAuth, async (req, res) => {
  try {
    const revoked = await revokeSessionById(req.auth.userId, req.params.id);
    if (!revoked) {
      return sendError(res, 404, 'SESSION_NOT_FOUND', 'session not found');
    }
    return res.json({ ok: true });
  } catch (err) {
    console.error('Revoke session error:', err.message);
    return sendError(res, 500, 'REVOKE_SESSION_FAILED', 'could not revoke session');
  }
});

router.post('/logout-all', requireAuth, async (req, res) => {
  try {
    await revokeAllSessionsForUser(req.auth.userId);
    return res.json({ ok: true });
  } catch (err) {
    console.error('Logout-all error:', err.message);
    return sendError(res, 500, 'LOGOUT_ALL_FAILED', 'could not log out all sessions');
  }
});

router.get('/server-info', requireAuth, async (req, res) => {
  try {
    const [[profileCountRow]] = await db.execute(
      'SELECT COUNT(*) AS count FROM profiles WHERE user_id = ?',
      [req.auth.userId]
    );
    const [[dialCountRow]] = await db.execute(
      `SELECT COUNT(*) AS count FROM dials d
       INNER JOIN profiles p ON p.id = d.profile_id
       WHERE p.user_id = ?`,
      [req.auth.userId]
    );

    return res.json({
      profileCount: profileCountRow.count,
      dialCount: dialCountRow.count,
    });
  } catch (err) {
    console.error('Server info error:', err.message);
    return sendError(res, 500, 'SERVER_INFO_FAILED', 'could not load server info');
  }
});

module.exports = router;

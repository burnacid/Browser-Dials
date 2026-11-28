'use strict';

const express = require('express');
const db = require('../db');
const { ensureJsonObjectBody, validateWith } = require('../middleware/validate');
const { sendError } = require('../lib/http');
const { getRegistrationEnabled, setRegistrationEnabled } = require('../lib/settings');
const { resetAllMfa } = require('../lib/mfa');
const { revokeAllSessionsForUser } = require('../lib/session');

const router = express.Router();

function validatePatchSettingsPayload(req) {
  const { registration_enabled } = req.body ?? {};
  if (registration_enabled === undefined) {
    return 'Nothing to update';
  }
  if (typeof registration_enabled !== 'boolean') {
    return 'registration_enabled must be a boolean';
  }
  return null;
}

function validatePatchUserPayload(req) {
  const { is_active, is_admin } = req.body ?? {};
  if (is_active === undefined && is_admin === undefined) {
    return 'Nothing to update';
  }
  if (is_active !== undefined && typeof is_active !== 'boolean') {
    return 'is_active must be a boolean';
  }
  if (is_admin !== undefined && typeof is_admin !== 'boolean') {
    return 'is_admin must be a boolean';
  }
  return null;
}

async function countRemainingAdmins(excludingUserId) {
  const [[row]] = await db.execute(
    'SELECT COUNT(*) AS count FROM users WHERE is_admin = 1 AND id != ?',
    [excludingUserId]
  );
  return row.count;
}

// ─── List users ─────────────────────────────────────────────────────────────
router.get('/users', async (req, res) => {
  try {
    const [rows] = await db.execute(
      `SELECT u.id, u.username, u.email, u.is_active, u.is_admin, u.created_at,
              (u.totp_enabled = 1 OR EXISTS (
                 SELECT 1 FROM webauthn_credentials w WHERE w.user_id = u.id)) AS mfa_enabled,
              (SELECT COUNT(*) FROM profiles p WHERE p.user_id = u.id) AS profile_count,
              (SELECT COUNT(*) FROM dials d
                 INNER JOIN profiles p ON p.id = d.profile_id
                 WHERE p.user_id = u.id) AS dial_count
       FROM users u
       ORDER BY u.created_at ASC`
    );
    return res.json(rows.map(row => ({
      id: row.id,
      username: row.username,
      email: row.email || '',
      isActive: !!row.is_active,
      isAdmin: !!row.is_admin,
      mfaEnabled: !!row.mfa_enabled,
      createdAt: row.created_at,
      profileCount: row.profile_count,
      dialCount: row.dial_count,
    })));
  } catch (err) {
    console.error('List users error:', err.message);
    return sendError(res, 500, 'LIST_USERS_FAILED', 'could not list users');
  }
});

// ─── Update a user's flags ────────────────────────────────────────────────────
router.patch('/users/:id', ensureJsonObjectBody, validateWith(validatePatchUserPayload), async (req, res) => {
  const { id } = req.params;
  const { is_active, is_admin } = req.body ?? {};

  if (id === req.auth.userId) {
    return sendError(res, 400, 'CANNOT_MODIFY_SELF', 'Use /api/auth/me to manage your own account');
  }

  try {
    const [rows] = await db.execute('SELECT is_admin FROM users WHERE id = ? LIMIT 1', [id]);
    if (rows.length === 0) {
      return sendError(res, 404, 'USER_NOT_FOUND', 'user not found');
    }

    const demotingOrDisablingAdmin = rows[0].is_admin
      && ((is_admin === false) || (is_active === false));
    if (demotingOrDisablingAdmin && (await countRemainingAdmins(id)) === 0) {
      return sendError(res, 400, 'LAST_ADMIN', 'Cannot demote or disable the last remaining admin');
    }

    const fields = [];
    const values = [];
    if (is_active !== undefined) {
      fields.push('is_active = ?');
      values.push(is_active ? 1 : 0);
    }
    if (is_admin !== undefined) {
      fields.push('is_admin = ?');
      values.push(is_admin ? 1 : 0);
    }
    values.push(id);

    await db.execute(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`, values);
    const [updated] = await db.execute(
      'SELECT id, username, is_active, is_admin, created_at FROM users WHERE id = ?',
      [id]
    );
    const user = updated[0];
    return res.json({
      id: user.id,
      username: user.username,
      isActive: !!user.is_active,
      isAdmin: !!user.is_admin,
      createdAt: user.created_at,
    });
  } catch (err) {
    console.error('Patch user error:', err.message);
    return sendError(res, 500, 'PATCH_USER_FAILED', 'could not update user');
  }
});

// ─── Reset a user's two-factor auth (they lost their device + recovery codes) ─
router.post('/users/:id/reset-mfa', async (req, res) => {
  const { id } = req.params;

  if (id === req.auth.userId) {
    return sendError(res, 400, 'CANNOT_MODIFY_SELF', 'Manage your own two-factor settings from your account');
  }

  try {
    const [rows] = await db.execute('SELECT id FROM users WHERE id = ? LIMIT 1', [id]);
    if (rows.length === 0) {
      return sendError(res, 404, 'USER_NOT_FOUND', 'user not found');
    }
    await resetAllMfa(id);
    // Whoever holds the account's sessions now must sign in again with the password.
    await revokeAllSessionsForUser(id);
    return res.json({ ok: true });
  } catch (err) {
    console.error('Reset MFA error:', err.message);
    return sendError(res, 500, 'RESET_MFA_FAILED', 'could not reset two-factor auth');
  }
});

// ─── Delete a user ────────────────────────────────────────────────────────────
router.delete('/users/:id', async (req, res) => {
  const { id } = req.params;

  if (id === req.auth.userId) {
    return sendError(res, 400, 'CANNOT_MODIFY_SELF', 'Use /api/auth/me to delete your own account');
  }

  try {
    const [rows] = await db.execute('SELECT is_admin FROM users WHERE id = ? LIMIT 1', [id]);
    if (rows.length === 0) {
      return sendError(res, 404, 'USER_NOT_FOUND', 'user not found');
    }
    if (rows[0].is_admin && (await countRemainingAdmins(id)) === 0) {
      return sendError(res, 400, 'LAST_ADMIN', 'Cannot delete the last remaining admin');
    }

    await db.execute('DELETE FROM users WHERE id = ?', [id]);
    return res.json({ ok: true });
  } catch (err) {
    console.error('Delete user error:', err.message);
    return sendError(res, 500, 'DELETE_USER_FAILED', 'could not delete user');
  }
});

// ─── Server-wide stats ────────────────────────────────────────────────────────
router.get('/stats', async (req, res) => {
  try {
    const [[userCountRow]] = await db.execute('SELECT COUNT(*) AS count FROM users');
    const [[profileCountRow]] = await db.execute('SELECT COUNT(*) AS count FROM profiles');
    const [[dialCountRow]] = await db.execute('SELECT COUNT(*) AS count FROM dials');
    return res.json({
      userCount: userCountRow.count,
      profileCount: profileCountRow.count,
      dialCount: dialCountRow.count,
    });
  } catch (err) {
    console.error('Admin stats error:', err.message);
    return sendError(res, 500, 'ADMIN_STATS_FAILED', 'could not load stats');
  }
});

// ─── Server settings ──────────────────────────────────────────────────────────
router.patch('/settings', ensureJsonObjectBody, validateWith(validatePatchSettingsPayload), async (req, res) => {
  try {
    await setRegistrationEnabled(req.body.registration_enabled);
    const enabled = await getRegistrationEnabled();
    return res.json({ registrationEnabled: enabled });
  } catch (err) {
    console.error('Patch settings error:', err.message);
    return sendError(res, 500, 'PATCH_SETTINGS_FAILED', 'could not update settings');
  }
});

module.exports = router;

'use strict';

const crypto = require('crypto');
const { randomUUID: uuidv4 } = require('crypto');
const db = require('../db');

const RESET_TTL_MS = 60 * 60 * 1000; // 1 hour, single-use

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

async function createResetToken(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + RESET_TTL_MS);

  await db.execute(
    'INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)',
    [uuidv4(), userId, hashToken(token), expiresAt]
  );

  return { token, expiresAt };
}

/** Verifies a reset token and marks it used in one step — single-use. */
async function verifyAndConsumeResetToken(token) {
  if (!token) return null;

  const tokenHash = hashToken(token);
  const [rows] = await db.execute(
    `SELECT id, user_id
     FROM password_reset_tokens
     WHERE token_hash = ? AND used_at IS NULL AND expires_at > NOW()
     LIMIT 1`,
    [tokenHash]
  );

  if (rows.length === 0) return null;

  const row = rows[0];
  const [result] = await db.execute(
    'UPDATE password_reset_tokens SET used_at = NOW() WHERE id = ? AND used_at IS NULL',
    [row.id]
  );
  if (result.affectedRows === 0) return null; // race: already consumed

  return row.user_id;
}

module.exports = {
  createResetToken,
  verifyAndConsumeResetToken,
};

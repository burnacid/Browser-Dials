'use strict';

const crypto = require('crypto');
const { randomUUID: uuidv4 } = require('crypto');
const db = require('../db');

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days, sliding window

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

async function createSessionToken(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await db.execute(
    'INSERT INTO sessions (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)',
    [uuidv4(), userId, hashToken(token), expiresAt]
  );

  return { token, expiresAt };
}

async function verifySessionToken(token) {
  if (!token) return null;

  const tokenHash = hashToken(token);
  const [rows] = await db.execute(
    `SELECT s.id AS session_id, u.id AS user_id, u.username, u.is_active, u.is_admin
     FROM sessions s
     INNER JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > NOW()
     LIMIT 1`,
    [tokenHash]
  );

  if (rows.length === 0) return null;

  const row = rows[0];
  if (!row.is_active) return null;

  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.execute(
    'UPDATE sessions SET expires_at = ?, last_used_at = NOW() WHERE id = ?',
    [expiresAt, row.session_id]
  );

  return { userId: row.user_id, username: row.username, isAdmin: !!row.is_admin };
}

async function revokeSessionToken(token) {
  if (!token) return;
  await db.execute(
    'UPDATE sessions SET revoked_at = NOW() WHERE token_hash = ? AND revoked_at IS NULL',
    [hashToken(token)]
  );
}

async function revokeAllSessionsForUser(userId) {
  await db.execute(
    'UPDATE sessions SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL',
    [userId]
  );
}

async function listSessionsForUser(userId) {
  const [rows] = await db.execute(
    `SELECT id, created_at, last_used_at, expires_at
     FROM sessions
     WHERE user_id = ? AND revoked_at IS NULL AND expires_at > NOW()
     ORDER BY last_used_at DESC`,
    [userId]
  );
  return rows;
}

async function revokeSessionById(userId, sessionId) {
  const [result] = await db.execute(
    'UPDATE sessions SET revoked_at = NOW() WHERE id = ? AND user_id = ? AND revoked_at IS NULL',
    [sessionId, userId]
  );
  return result.affectedRows > 0;
}

module.exports = {
  createSessionToken,
  verifySessionToken,
  revokeSessionToken,
  revokeAllSessionsForUser,
  listSessionsForUser,
  revokeSessionById,
};

'use strict';

/**
 * Storage for multi-factor auth: TOTP secrets, one-time recovery codes,
 * passkey (WebAuthn) credentials and the short-lived challenges that tie the
 * steps of a login or enrollment together.
 */

const crypto = require('crypto');
const { randomUUID: uuidv4 } = require('crypto');
const db = require('../db');
const totp = require('./totp');

const RECOVERY_CODE_COUNT = 10;
const RECOVERY_CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'; // no 0/o/1/l/i
const MAX_CHALLENGE_ATTEMPTS = 5;

const CHALLENGE_TTL_MS = {
  mfa_login: 5 * 60 * 1000,          // password accepted, second factor pending
  webauthn_register: 5 * 60 * 1000,  // passkey enrollment in progress
  webauthn_login: 5 * 60 * 1000,     // passwordless passkey sign-in in progress
  extension_handoff: 2 * 60 * 1000,  // one-time code the extension swaps for a session
};

function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

// ─── Challenges / tickets ─────────────────────────────────────────────────────

/**
 * Creates a single-use, expiring record and returns the random handle the
 * client must present to continue. Only the handle's hash is stored.
 */
async function createChallenge(kind, { userId = null, challenge = null, data = null } = {}) {
  const ttl = CHALLENGE_TTL_MS[kind];
  if (!ttl) throw new Error(`unknown challenge kind: ${kind}`);

  // Opportunistic cleanup so the table can't grow without bound.
  await db.execute('DELETE FROM auth_challenges WHERE expires_at < NOW() - INTERVAL 1 DAY');

  const handle = crypto.randomBytes(32).toString('base64url');
  const id = uuidv4();
  await db.execute(
    `INSERT INTO auth_challenges (id, kind, user_id, token_hash, challenge, data, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id, kind, userId, sha256Hex(handle), challenge, data, new Date(Date.now() + ttl)]
  );
  return { id, handle };
}

/** The live (unused, unexpired, not locked-out) challenge for a handle, or null. */
async function findChallenge(kind, handle) {
  if (!handle || typeof handle !== 'string') return null;
  const [rows] = await db.execute(
    `SELECT id, user_id, challenge, data, attempts
     FROM auth_challenges
     WHERE token_hash = ? AND kind = ? AND used_at IS NULL AND expires_at > NOW()
     LIMIT 1`,
    [sha256Hex(handle), kind]
  );
  if (rows.length === 0) return null;
  if (rows[0].attempts >= MAX_CHALLENGE_ATTEMPTS) return null;
  return rows[0];
}

async function setChallengeValue(id, challenge) {
  await db.execute('UPDATE auth_challenges SET challenge = ? WHERE id = ?', [challenge, id]);
}

async function recordFailedAttempt(id) {
  await db.execute('UPDATE auth_challenges SET attempts = attempts + 1 WHERE id = ?', [id]);
}

/** Marks a challenge used. False if something else consumed it first. */
async function consumeChallenge(id) {
  const [result] = await db.execute(
    'UPDATE auth_challenges SET used_at = NOW() WHERE id = ? AND used_at IS NULL',
    [id]
  );
  return result.affectedRows > 0;
}

// ─── Overall state ────────────────────────────────────────────────────────────

async function getMfaState(userId) {
  const [[user]] = await db.execute(
    'SELECT totp_enabled FROM users WHERE id = ? LIMIT 1',
    [userId]
  );
  const [[passkeyRow]] = await db.execute(
    'SELECT COUNT(*) AS count FROM webauthn_credentials WHERE user_id = ?',
    [userId]
  );
  const [[recoveryRow]] = await db.execute(
    'SELECT COUNT(*) AS count FROM mfa_recovery_codes WHERE user_id = ? AND used_at IS NULL',
    [userId]
  );
  const totpEnabled = !!user?.totp_enabled;
  const passkeyCount = Number(passkeyRow.count) || 0;
  return {
    totpEnabled,
    passkeyCount,
    recoveryCodesRemaining: Number(recoveryRow.count) || 0,
    enabled: totpEnabled || passkeyCount > 0,
  };
}

/** Which second factors a login for this state may use. */
function loginMethods(state) {
  const methods = [];
  if (state.totpEnabled) methods.push('totp');
  if (state.passkeyCount > 0) methods.push('webauthn');
  if (state.recoveryCodesRemaining > 0) methods.push('recovery');
  return methods;
}

// ─── Recovery codes ───────────────────────────────────────────────────────────

function normalizeRecoveryCode(code) {
  return String(code || '').toLowerCase().replace(/[\s-]/g, '');
}

function generateRecoveryCode() {
  let raw = '';
  for (let i = 0; i < 10; i += 1) {
    raw += RECOVERY_CODE_ALPHABET[crypto.randomInt(RECOVERY_CODE_ALPHABET.length)];
  }
  return `${raw.slice(0, 5)}-${raw.slice(5)}`;
}

/** Replaces all of a user's recovery codes and returns the new plaintext codes (shown once). */
async function replaceRecoveryCodes(userId) {
  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, generateRecoveryCode);
  await db.execute('DELETE FROM mfa_recovery_codes WHERE user_id = ?', [userId]);
  for (const code of codes) {
    await db.execute(
      'INSERT INTO mfa_recovery_codes (id, user_id, code_hash) VALUES (?, ?, ?)',
      [uuidv4(), userId, sha256Hex(normalizeRecoveryCode(code))]
    );
  }
  return codes;
}

/** Issues recovery codes when the user's first factor is added; null when they already have some. */
async function ensureRecoveryCodes(userId) {
  const [[row]] = await db.execute(
    'SELECT COUNT(*) AS count FROM mfa_recovery_codes WHERE user_id = ? AND used_at IS NULL',
    [userId]
  );
  if (Number(row.count) > 0) return null;
  return replaceRecoveryCodes(userId);
}

async function consumeRecoveryCode(userId, code) {
  const normalized = normalizeRecoveryCode(code);
  if (!/^[a-z0-9]{10}$/.test(normalized)) return false;
  const [result] = await db.execute(
    'UPDATE mfa_recovery_codes SET used_at = NOW() WHERE user_id = ? AND code_hash = ? AND used_at IS NULL',
    [userId, sha256Hex(normalized)]
  );
  return result.affectedRows > 0;
}

// ─── TOTP ─────────────────────────────────────────────────────────────────────

/** Stores a fresh, not-yet-enabled secret for the user to scan. */
async function startTotpSetup(userId) {
  const secret = totp.generateSecret();
  await db.execute(
    'UPDATE users SET totp_secret = ?, totp_enabled = 0, totp_last_step = NULL WHERE id = ? AND totp_enabled = 0',
    [secret, userId]
  );
  return secret;
}

/**
 * Checks a TOTP code for the user and burns its time step so the same code
 * can't be replayed. `requireEnabled` is false only while confirming setup.
 */
async function verifyTotpForUser(userId, code, { requireEnabled = true } = {}) {
  const [[user]] = await db.execute(
    'SELECT totp_secret, totp_enabled FROM users WHERE id = ? LIMIT 1',
    [userId]
  );
  if (!user || !user.totp_secret) return false;
  if (requireEnabled && !user.totp_enabled) return false;

  const step = totp.verifyCode(user.totp_secret, code);
  if (step === null) return false;

  const [result] = await db.execute(
    'UPDATE users SET totp_last_step = ? WHERE id = ? AND (totp_last_step IS NULL OR totp_last_step < ?)',
    [step, userId, step]
  );
  return result.affectedRows > 0;
}

async function enableTotp(userId) {
  await db.execute('UPDATE users SET totp_enabled = 1 WHERE id = ? AND totp_secret IS NOT NULL', [userId]);
}

async function disableTotp(userId) {
  await db.execute(
    'UPDATE users SET totp_secret = NULL, totp_enabled = 0, totp_last_step = NULL WHERE id = ?',
    [userId]
  );
  await dropRecoveryCodesIfNoFactors(userId);
}

// ─── Passkeys ─────────────────────────────────────────────────────────────────

function rowToCredential(row) {
  let transports;
  try {
    transports = row.transports ? JSON.parse(row.transports) : undefined;
  } catch {
    transports = undefined;
  }
  return {
    rowId: row.id,
    userId: row.user_id,
    id: row.credential_id,
    publicKey: new Uint8Array(Buffer.from(row.public_key, 'base64url')),
    counter: Number(row.counter) || 0,
    transports,
  };
}

async function listPasskeys(userId) {
  const [rows] = await db.execute(
    `SELECT id, name, created_at, last_used_at
     FROM webauthn_credentials WHERE user_id = ? ORDER BY created_at ASC`,
    [userId]
  );
  return rows.map(row => ({
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
  }));
}

async function getCredentialsForUser(userId) {
  const [rows] = await db.execute(
    'SELECT id, user_id, credential_id, public_key, counter, transports FROM webauthn_credentials WHERE user_id = ?',
    [userId]
  );
  return rows.map(rowToCredential);
}

async function findCredentialById(credentialId) {
  if (!credentialId || typeof credentialId !== 'string') return null;
  const [rows] = await db.execute(
    `SELECT id, user_id, credential_id, public_key, counter, transports
     FROM webauthn_credentials WHERE credential_id = ? LIMIT 1`,
    [credentialId]
  );
  return rows.length ? rowToCredential(rows[0]) : null;
}

async function addPasskey(userId, { credential, name }) {
  const id = uuidv4();
  await db.execute(
    `INSERT INTO webauthn_credentials (id, user_id, credential_id, public_key, counter, transports, name)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      userId,
      credential.id,
      Buffer.from(credential.publicKey).toString('base64url'),
      credential.counter || 0,
      credential.transports ? JSON.stringify(credential.transports) : null,
      name,
    ]
  );
  return id;
}

async function markPasskeyUsed(rowId, newCounter) {
  await db.execute(
    'UPDATE webauthn_credentials SET counter = ?, last_used_at = NOW() WHERE id = ?',
    [newCounter, rowId]
  );
}

async function removePasskey(userId, rowId) {
  const [result] = await db.execute(
    'DELETE FROM webauthn_credentials WHERE id = ? AND user_id = ?',
    [rowId, userId]
  );
  if (result.affectedRows > 0) await dropRecoveryCodesIfNoFactors(userId);
  return result.affectedRows > 0;
}

// ─── Reset ────────────────────────────────────────────────────────────────────

async function dropRecoveryCodesIfNoFactors(userId) {
  const state = await getMfaState(userId);
  if (!state.enabled) {
    await db.execute('DELETE FROM mfa_recovery_codes WHERE user_id = ?', [userId]);
  }
}

/** Removes every factor (admin recovery for a locked-out user). */
async function resetAllMfa(userId) {
  await db.execute(
    'UPDATE users SET totp_secret = NULL, totp_enabled = 0, totp_last_step = NULL WHERE id = ?',
    [userId]
  );
  await db.execute('DELETE FROM webauthn_credentials WHERE user_id = ?', [userId]);
  await db.execute('DELETE FROM mfa_recovery_codes WHERE user_id = ?', [userId]);
}

module.exports = {
  MAX_CHALLENGE_ATTEMPTS,
  sha256Hex,
  createChallenge,
  findChallenge,
  setChallengeValue,
  recordFailedAttempt,
  consumeChallenge,
  getMfaState,
  loginMethods,
  normalizeRecoveryCode,
  generateRecoveryCode,
  replaceRecoveryCodes,
  ensureRecoveryCodes,
  consumeRecoveryCode,
  startTotpSetup,
  verifyTotpForUser,
  enableTotp,
  disableTotp,
  listPasskeys,
  getCredentialsForUser,
  findCredentialById,
  addPasskey,
  markPasskeyUsed,
  removePasskey,
  resetAllMfa,
};

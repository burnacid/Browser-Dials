'use strict';

/**
 * Multi-factor auth routes, mounted under /api/auth next to the login routes.
 *
 * Login with a second factor:
 *   POST /login                          → 401 MFA_REQUIRED { mfa_ticket, methods }
 *   POST /mfa/verify                     { mfa_ticket, code }          (TOTP or recovery code)
 *   POST /webauthn/authenticate/options  { mfa_ticket }                (passkey as 2nd factor)
 *   POST /webauthn/authenticate/verify   { mfa_ticket, response }
 *
 * Passwordless passkey sign-in (portal only):
 *   POST /webauthn/authenticate/options  {}                            → { options, challenge_id }
 *   POST /webauthn/authenticate/verify   { challenge_id, response }
 *
 * Extension hand-off (extension can't use passkeys for the server's domain):
 *   POST /extension-handoff/code         { code_challenge }            (portal, logged in)
 *   POST /extension-handoff/exchange     { code, code_verifier }       (extension) → session
 *
 * Enrollment (logged in): GET /mfa, /mfa/totp/*, /mfa/recovery-codes, /webauthn/register/*,
 * DELETE /webauthn/credentials/:id
 */

const crypto = require('crypto');
const express = require('express');
const QRCode = require('qrcode');
const db = require('../db');
const { verifyPassword } = require('../security');
const { createSessionToken } = require('../lib/session');
const { ensureJsonObjectBody, validateWith } = require('../middleware/validate');
const { sendError } = require('../lib/http');
const requireAuth = require('../middleware/auth');
const mfa = require('../lib/mfa');
const totp = require('../lib/totp');
const webauthn = require('../lib/webauthn');
const { mfaVerifyLimiter, mfaFlowLimiter, passwordCheckLimiter } = require('../lib/rateLimit');

const router = express.Router();

const PKCE_CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const PASSKEY_NAME_MAX = 100;

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function issueSession(res, userId, extra = {}) {
  const [rows] = await db.execute('SELECT username, is_active FROM users WHERE id = ? LIMIT 1', [userId]);
  if (rows.length === 0) {
    return sendError(res, 403, 'INVALID_USER_CREDENTIALS', 'Invalid user credentials');
  }
  if (!rows[0].is_active) {
    return sendError(res, 403, 'USER_DISABLED', 'User is disabled');
  }
  const { token, expiresAt } = await createSessionToken(userId);
  return res.json({
    ok: true,
    token,
    expires_at: expiresAt.toISOString(),
    username: rows[0].username,
    ...extra,
  });
}

async function passwordMatches(userId, password) {
  const [rows] = await db.execute('SELECT password_hash FROM users WHERE id = ? LIMIT 1', [userId]);
  if (rows.length === 0) return false;
  return verifyPassword(String(password || ''), rows[0].password_hash);
}

/** Middleware: re-confirm the account password before changing security settings. */
async function requireCurrentPassword(req, res, next) {
  try {
    if (!(await passwordMatches(req.auth.userId, req.body?.current_password))) {
      return sendError(res, 403, 'INVALID_CURRENT_PASSWORD', 'current password is incorrect');
    }
    return next();
  } catch (err) {
    console.error('Password confirm error:', err.message);
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error');
  }
}

function sendTicketExpired(res) {
  return sendError(res, 401, 'MFA_TICKET_INVALID', 'Sign-in expired or too many attempts — log in again');
}

function isWebAuthnResponse(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
    && typeof value.id === 'string' && value.id.length > 0 && value.id.length <= 1024
    && !!value.response && typeof value.response === 'object';
}

function pkceChallengeFor(verifier) {
  return crypto.createHash('sha256').update(String(verifier)).digest('base64url');
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

// ─── Validators ───────────────────────────────────────────────────────────────

function validateMfaVerifyPayload(req) {
  if (!String(req.body?.mfa_ticket || '').trim()) return 'mfa_ticket is required';
  const code = String(req.body?.code || '').trim();
  if (!code || code.length > 32) return 'code is required';
  return null;
}

function validateCurrentPasswordPayload(req) {
  if (!String(req.body?.current_password || '')) return 'current_password is required';
  return null;
}

function validateTotpEnablePayload(req) {
  if (!/^\d{6}$/.test(String(req.body?.code || '').replace(/\s/g, ''))) {
    return 'code must be the 6-digit code from your authenticator app';
  }
  return null;
}

function validateAuthenticateVerifyPayload(req) {
  if (!isWebAuthnResponse(req.body?.response)) return 'response must be a WebAuthn credential';
  if (!req.body?.mfa_ticket && !req.body?.challenge_id) return 'mfa_ticket or challenge_id is required';
  return null;
}

function validateRegisterVerifyPayload(req) {
  if (!String(req.body?.challenge_id || '')) return 'challenge_id is required';
  if (!isWebAuthnResponse(req.body?.response)) return 'response must be a WebAuthn credential';
  if (req.body?.name !== undefined && typeof req.body.name !== 'string') return 'name must be a string';
  return null;
}

function validateHandoffCodePayload(req) {
  if (!PKCE_CHALLENGE_PATTERN.test(String(req.body?.code_challenge || ''))) {
    return 'code_challenge must be a base64url SHA-256 hash';
  }
  return null;
}

function validateHandoffExchangePayload(req) {
  if (!String(req.body?.code || '')) return 'code is required';
  const verifier = String(req.body?.code_verifier || '');
  if (verifier.length < 43 || verifier.length > 128) return 'code_verifier must be 43-128 characters';
  return null;
}

// ─── Second factor at login ───────────────────────────────────────────────────

router.post('/mfa/verify', mfaVerifyLimiter, ensureJsonObjectBody, validateWith(validateMfaVerifyPayload), async (req, res) => {
  try {
    const ticket = await mfa.findChallenge('mfa_login', String(req.body.mfa_ticket));
    if (!ticket) return sendTicketExpired(res);

    const code = String(req.body.code).trim();
    const looksLikeTotp = /^\d{6}$/.test(code.replace(/\s/g, ''));
    const accepted = looksLikeTotp
      ? await mfa.verifyTotpForUser(ticket.user_id, code)
      : await mfa.consumeRecoveryCode(ticket.user_id, code);

    if (!accepted) {
      await mfa.recordFailedAttempt(ticket.id);
      return sendError(res, 403, 'INVALID_MFA_CODE', looksLikeTotp
        ? 'That code is incorrect or has already been used'
        : 'That recovery code is incorrect or has already been used');
    }
    if (!(await mfa.consumeChallenge(ticket.id))) return sendTicketExpired(res);

    const extra = {};
    if (!looksLikeTotp) {
      extra.recovery_codes_remaining = (await mfa.getMfaState(ticket.user_id)).recoveryCodesRemaining;
    }
    return issueSession(res, ticket.user_id, extra);
  } catch (err) {
    console.error('MFA verify error:', err.message);
    return sendError(res, 500, 'MFA_VERIFY_FAILED', 'could not verify code');
  }
});

router.post('/webauthn/authenticate/options', mfaFlowLimiter, ensureJsonObjectBody, async (req, res) => {
  try {
    const ticketHandle = req.body?.mfa_ticket;
    if (ticketHandle) {
      const ticket = await mfa.findChallenge('mfa_login', String(ticketHandle));
      if (!ticket) return sendTicketExpired(res);
      const credentials = await mfa.getCredentialsForUser(ticket.user_id);
      if (credentials.length === 0) {
        return sendError(res, 400, 'NO_PASSKEYS', 'This account has no passkeys');
      }
      const options = await webauthn.buildAuthenticationOptions(req, { credentials });
      await mfa.setChallengeValue(ticket.id, options.challenge);
      return res.json({ options });
    }

    // Passwordless: the browser offers whichever passkeys it holds for this site,
    // and the passkey must verify the user (PIN/biometric) since it's the only factor.
    const options = await webauthn.buildAuthenticationOptions(req, { userVerification: 'required' });
    const { handle } = await mfa.createChallenge('webauthn_login', { challenge: options.challenge });
    return res.json({ options, challenge_id: handle });
  } catch (err) {
    console.error('Passkey options error:', err.message);
    return sendError(res, 500, 'PASSKEY_OPTIONS_FAILED', 'could not start passkey sign-in');
  }
});

router.post('/webauthn/authenticate/verify', mfaVerifyLimiter, ensureJsonObjectBody, validateWith(validateAuthenticateVerifyPayload), async (req, res) => {
  const { response } = req.body;
  const isSecondFactor = !!req.body.mfa_ticket;

  try {
    const row = isSecondFactor
      ? await mfa.findChallenge('mfa_login', String(req.body.mfa_ticket))
      : await mfa.findChallenge('webauthn_login', String(req.body.challenge_id));
    if (!row || !row.challenge) return sendTicketExpired(res);

    const credential = await mfa.findCredentialById(response.id);
    const handleUserId = webauthn.handleToUserId(response.response.userHandle);
    const belongsToExpectedUser = credential
      && (isSecondFactor ? credential.userId === row.user_id : true)
      && (!handleUserId || handleUserId === credential.userId);

    let verification = null;
    if (belongsToExpectedUser) {
      try {
        verification = await webauthn.verifyAuthentication(req, {
          response,
          expectedChallenge: row.challenge,
          credential,
          requireUserVerification: !isSecondFactor,
        });
      } catch (err) {
        verification = null;
        console.warn('Passkey assertion rejected:', err.message);
      }
    }

    if (!verification || !verification.verified) {
      await mfa.recordFailedAttempt(row.id);
      return sendError(res, 403, 'PASSKEY_REJECTED', 'That passkey could not be verified');
    }
    if (!(await mfa.consumeChallenge(row.id))) return sendTicketExpired(res);

    await mfa.markPasskeyUsed(credential.rowId, verification.authenticationInfo.newCounter);
    return issueSession(res, credential.userId);
  } catch (err) {
    console.error('Passkey verify error:', err.message);
    return sendError(res, 500, 'PASSKEY_VERIFY_FAILED', 'could not verify passkey');
  }
});

// ─── Extension hand-off ───────────────────────────────────────────────────────

router.post('/extension-handoff/code', requireAuth, ensureJsonObjectBody, validateWith(validateHandoffCodePayload), async (req, res) => {
  try {
    const { handle } = await mfa.createChallenge('extension_handoff', {
      userId: req.auth.userId,
      data: String(req.body.code_challenge),
    });
    return res.json({ code: handle });
  } catch (err) {
    console.error('Handoff code error:', err.message);
    return sendError(res, 500, 'HANDOFF_FAILED', 'could not create sign-in code');
  }
});

router.post('/extension-handoff/exchange', mfaFlowLimiter, ensureJsonObjectBody, validateWith(validateHandoffExchangePayload), async (req, res) => {
  try {
    const row = await mfa.findChallenge('extension_handoff', String(req.body.code));
    if (!row) {
      return sendError(res, 400, 'INVALID_HANDOFF_CODE', 'Sign-in code is invalid or expired');
    }
    if (!safeEqual(pkceChallengeFor(req.body.code_verifier), row.data)) {
      await mfa.recordFailedAttempt(row.id);
      return sendError(res, 400, 'INVALID_HANDOFF_CODE', 'Sign-in code is invalid or expired');
    }
    if (!(await mfa.consumeChallenge(row.id))) {
      return sendError(res, 400, 'INVALID_HANDOFF_CODE', 'Sign-in code is invalid or expired');
    }
    return issueSession(res, row.user_id);
  } catch (err) {
    console.error('Handoff exchange error:', err.message);
    return sendError(res, 500, 'HANDOFF_FAILED', 'could not complete sign-in');
  }
});

// ─── Enrollment & management (logged in) ──────────────────────────────────────

router.get('/mfa', requireAuth, async (req, res) => {
  try {
    const state = await mfa.getMfaState(req.auth.userId);
    const passkeys = await mfa.listPasskeys(req.auth.userId);
    return res.json({
      enabled: state.enabled,
      totpEnabled: state.totpEnabled,
      recoveryCodesRemaining: state.recoveryCodesRemaining,
      passkeys,
    });
  } catch (err) {
    console.error('MFA status error:', err.message);
    return sendError(res, 500, 'MFA_STATUS_FAILED', 'could not load two-factor settings');
  }
});

router.post('/mfa/totp/setup', requireAuth, passwordCheckLimiter, ensureJsonObjectBody, validateWith(validateCurrentPasswordPayload), requireCurrentPassword, async (req, res) => {
  try {
    const state = await mfa.getMfaState(req.auth.userId);
    if (state.totpEnabled) {
      return sendError(res, 409, 'TOTP_ALREADY_ENABLED', 'Authenticator app is already set up');
    }
    const secret = await mfa.startTotpSetup(req.auth.userId);
    const otpauthUrl = totp.buildOtpauthUri({
      secret,
      accountName: req.auth.username,
      issuer: webauthn.getRelyingParty(req).rpName,
    });
    const qrDataUrl = await QRCode.toDataURL(otpauthUrl, { margin: 1, width: 220 });
    return res.json({ secret, otpauth_url: otpauthUrl, qr_data_url: qrDataUrl });
  } catch (err) {
    console.error('TOTP setup error:', err.message);
    return sendError(res, 500, 'TOTP_SETUP_FAILED', 'could not start authenticator setup');
  }
});

router.post('/mfa/totp/enable', requireAuth, mfaVerifyLimiter, ensureJsonObjectBody, validateWith(validateTotpEnablePayload), async (req, res) => {
  try {
    const state = await mfa.getMfaState(req.auth.userId);
    if (state.totpEnabled) {
      return sendError(res, 409, 'TOTP_ALREADY_ENABLED', 'Authenticator app is already set up');
    }
    if (!(await mfa.verifyTotpForUser(req.auth.userId, req.body.code, { requireEnabled: false }))) {
      return sendError(res, 403, 'INVALID_MFA_CODE', 'That code is incorrect — check the time on your device and try again');
    }
    await mfa.enableTotp(req.auth.userId);
    const recoveryCodes = await mfa.ensureRecoveryCodes(req.auth.userId);
    return res.json({ ok: true, ...(recoveryCodes ? { recovery_codes: recoveryCodes } : {}) });
  } catch (err) {
    console.error('TOTP enable error:', err.message);
    return sendError(res, 500, 'TOTP_ENABLE_FAILED', 'could not enable authenticator');
  }
});

router.post('/mfa/totp/disable', requireAuth, passwordCheckLimiter, ensureJsonObjectBody, validateWith(validateCurrentPasswordPayload), requireCurrentPassword, async (req, res) => {
  try {
    await mfa.disableTotp(req.auth.userId);
    return res.json({ ok: true });
  } catch (err) {
    console.error('TOTP disable error:', err.message);
    return sendError(res, 500, 'TOTP_DISABLE_FAILED', 'could not disable authenticator');
  }
});

router.post('/mfa/recovery-codes', requireAuth, passwordCheckLimiter, ensureJsonObjectBody, validateWith(validateCurrentPasswordPayload), requireCurrentPassword, async (req, res) => {
  try {
    const state = await mfa.getMfaState(req.auth.userId);
    if (!state.enabled) {
      return sendError(res, 400, 'MFA_NOT_ENABLED', 'Set up an authenticator app or passkey first');
    }
    const recoveryCodes = await mfa.replaceRecoveryCodes(req.auth.userId);
    return res.json({ ok: true, recovery_codes: recoveryCodes });
  } catch (err) {
    console.error('Recovery codes error:', err.message);
    return sendError(res, 500, 'RECOVERY_CODES_FAILED', 'could not create recovery codes');
  }
});

router.post('/webauthn/register/options', requireAuth, passwordCheckLimiter, ensureJsonObjectBody, validateWith(validateCurrentPasswordPayload), requireCurrentPassword, async (req, res) => {
  try {
    const existingCredentials = await mfa.getCredentialsForUser(req.auth.userId);
    const options = await webauthn.buildRegistrationOptions(req, {
      userId: req.auth.userId,
      username: req.auth.username,
      existingCredentials,
    });
    const { handle } = await mfa.createChallenge('webauthn_register', {
      userId: req.auth.userId,
      challenge: options.challenge,
    });
    return res.json({ options, challenge_id: handle });
  } catch (err) {
    console.error('Passkey register options error:', err.message);
    return sendError(res, 500, 'PASSKEY_REGISTER_FAILED', 'could not start passkey setup');
  }
});

router.post('/webauthn/register/verify', requireAuth, mfaFlowLimiter, ensureJsonObjectBody, validateWith(validateRegisterVerifyPayload), async (req, res) => {
  try {
    const row = await mfa.findChallenge('webauthn_register', String(req.body.challenge_id));
    if (!row || row.user_id !== req.auth.userId) {
      return sendError(res, 400, 'PASSKEY_SETUP_EXPIRED', 'Passkey setup expired — try again');
    }

    let verification = null;
    try {
      verification = await webauthn.verifyRegistration(req, {
        response: req.body.response,
        expectedChallenge: row.challenge,
      });
    } catch (err) {
      console.warn('Passkey registration rejected:', err.message);
    }
    if (!verification || !verification.verified) {
      await mfa.recordFailedAttempt(row.id);
      return sendError(res, 400, 'PASSKEY_REJECTED', 'That passkey could not be verified');
    }
    if (!(await mfa.consumeChallenge(row.id))) {
      return sendError(res, 400, 'PASSKEY_SETUP_EXPIRED', 'Passkey setup expired — try again');
    }

    const { credential } = verification.registrationInfo;
    if (await mfa.findCredentialById(credential.id)) {
      return sendError(res, 409, 'PASSKEY_EXISTS', 'That passkey is already registered');
    }

    const name = String(req.body.name || '').trim().slice(0, PASSKEY_NAME_MAX) || 'Passkey';
    const id = await mfa.addPasskey(req.auth.userId, { credential, name });
    const recoveryCodes = await mfa.ensureRecoveryCodes(req.auth.userId);
    return res.json({
      ok: true,
      passkey: { id, name },
      ...(recoveryCodes ? { recovery_codes: recoveryCodes } : {}),
    });
  } catch (err) {
    console.error('Passkey register verify error:', err.message);
    return sendError(res, 500, 'PASSKEY_REGISTER_FAILED', 'could not save passkey');
  }
});

router.delete('/webauthn/credentials/:id', requireAuth, passwordCheckLimiter, ensureJsonObjectBody, validateWith(validateCurrentPasswordPayload), requireCurrentPassword, async (req, res) => {
  try {
    const removed = await mfa.removePasskey(req.auth.userId, req.params.id);
    if (!removed) return sendError(res, 404, 'PASSKEY_NOT_FOUND', 'passkey not found');
    return res.json({ ok: true });
  } catch (err) {
    console.error('Passkey delete error:', err.message);
    return sendError(res, 500, 'PASSKEY_DELETE_FAILED', 'could not remove passkey');
  }
});

module.exports = router;
module.exports.pkceChallengeFor = pkceChallengeFor;

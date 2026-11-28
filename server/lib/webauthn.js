'use strict';

/**
 * Passkey (WebAuthn) ceremonies. Passkeys are bound to a domain (the "RP ID"),
 * so they only work on the portal served by this server — the extension signs
 * in with a passkey via the portal hand-off flow instead.
 */

const {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} = require('@simplewebauthn/server');

/**
 * The relying party for this server. PUBLIC_URL pins it (recommended in
 * production); otherwise it follows the address the portal was opened at.
 * A forged Host header can't be abused here: the browser signs the origin
 * it really saw, and a passkey only answers for the domain it was made on.
 */
function getRelyingParty(req) {
  const configured = (process.env.PUBLIC_URL || '').trim();
  const origin = configured
    ? new URL(configured).origin
    : `${req.protocol}://${req.get('host')}`;
  const rpID = (process.env.WEBAUTHN_RP_ID || '').trim() || new URL(origin).hostname;
  const rpName = (process.env.WEBAUTHN_RP_NAME || '').trim() || 'Browser Dials';
  return { origin, rpID, rpName };
}

function userIdToHandle(userId) {
  return new Uint8Array(Buffer.from(String(userId), 'utf8'));
}

function handleToUserId(userHandle) {
  if (!userHandle || typeof userHandle !== 'string') return null;
  try {
    return Buffer.from(userHandle, 'base64url').toString('utf8');
  } catch {
    return null;
  }
}

async function buildRegistrationOptions(req, { userId, username, existingCredentials }) {
  const rp = getRelyingParty(req);
  return generateRegistrationOptions({
    rpName: rp.rpName,
    rpID: rp.rpID,
    userID: userIdToHandle(userId),
    userName: username,
    userDisplayName: username,
    attestationType: 'none',
    excludeCredentials: existingCredentials.map(c => ({ id: c.id, transports: c.transports })),
    authenticatorSelection: {
      // Discoverable credentials allow username-less "Sign in with a passkey".
      residentKey: 'preferred',
      userVerification: 'preferred',
    },
  });
}

async function verifyRegistration(req, { response, expectedChallenge }) {
  const rp = getRelyingParty(req);
  return verifyRegistrationResponse({
    response,
    expectedChallenge,
    expectedOrigin: rp.origin,
    expectedRPID: rp.rpID,
    requireUserVerification: false,
  });
}

async function buildAuthenticationOptions(req, { credentials = [], userVerification = 'preferred' } = {}) {
  const rp = getRelyingParty(req);
  return generateAuthenticationOptions({
    rpID: rp.rpID,
    allowCredentials: credentials.map(c => ({ id: c.id, transports: c.transports })),
    userVerification,
  });
}

async function verifyAuthentication(req, { response, expectedChallenge, credential, requireUserVerification }) {
  const rp = getRelyingParty(req);
  return verifyAuthenticationResponse({
    response,
    expectedChallenge,
    expectedOrigin: rp.origin,
    expectedRPID: rp.rpID,
    credential: {
      id: credential.id,
      publicKey: credential.publicKey,
      counter: credential.counter,
      transports: credential.transports,
    },
    requireUserVerification,
  });
}

module.exports = {
  getRelyingParty,
  userIdToHandle,
  handleToUserId,
  buildRegistrationOptions,
  verifyRegistration,
  buildAuthenticationOptions,
  verifyAuthentication,
};

'use strict';

/**
 * RFC 6238 time-based one-time passwords (the 6-digit codes from Google
 * Authenticator, 1Password, Aegis, …). HMAC-SHA1, 30-second steps, 6 digits —
 * the defaults every authenticator app supports.
 */

const crypto = require('crypto');

const STEP_SECONDS = 30;
const DIGITS = 6;
// Accept the previous and next step too, to tolerate clock drift.
const DRIFT_STEPS = 1;
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(buffer) {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32Decode(text) {
  const clean = String(text || '').toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const char of clean) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index === -1) throw new Error('invalid base32 character');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** A new random 160-bit secret, base32-encoded (what authenticator apps expect). */
function generateSecret() {
  return base32Encode(crypto.randomBytes(20));
}

function currentStep(nowMs = Date.now()) {
  return Math.floor(nowMs / 1000 / STEP_SECONDS);
}

function generateCode(secret, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = crypto.createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary = hmac.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % (10 ** DIGITS)).padStart(DIGITS, '0');
}

/**
 * Checks a code against the secret. Returns the matching time step (so the
 * caller can refuse to accept the same code twice), or null when it doesn't match.
 */
function verifyCode(secret, code, nowMs = Date.now()) {
  const normalized = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(normalized)) return null;

  const now = currentStep(nowMs);
  for (let delta = -DRIFT_STEPS; delta <= DRIFT_STEPS; delta += 1) {
    const step = now + delta;
    const expected = Buffer.from(generateCode(secret, step));
    if (crypto.timingSafeEqual(expected, Buffer.from(normalized))) {
      return step;
    }
  }
  return null;
}

/** otpauth:// URI that authenticator apps read from a QR code. */
function buildOtpauthUri({ secret, accountName, issuer }) {
  const label = encodeURIComponent(`${issuer}:${accountName}`);
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: String(DIGITS),
    period: String(STEP_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

module.exports = {
  base32Encode,
  base32Decode,
  generateSecret,
  generateCode,
  verifyCode,
  currentStep,
  buildOtpauthUri,
};

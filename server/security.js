'use strict';

const crypto = require('crypto');
const { promisify } = require('util');

const pbkdf2 = promisify(crypto.pbkdf2);

// OWASP 2023+ recommendation for PBKDF2-HMAC-SHA256.
const PBKDF2_ITERATIONS = 600000;
const KEY_LEN = 32;
const DIGEST = 'sha256';
const MAX_ITERATIONS = 10000000;

function parseHash(encoded) {
  if (typeof encoded !== 'string') return null;
  const parts = encoded.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return null;

  const iterations = parseInt(parts[1], 10);
  const salt = Buffer.from(parts[2], 'hex');
  const expected = Buffer.from(parts[3], 'hex');
  if (!iterations || iterations > MAX_ITERATIONS || !salt.length || !expected.length) return null;
  return { iterations, salt, expected };
}

async function hashPassword(plain) {
  const salt = crypto.randomBytes(16);
  const derived = await pbkdf2(String(plain), salt, PBKDF2_ITERATIONS, KEY_LEN, DIGEST);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${salt.toString('hex')}$${derived.toString('hex')}`;
}

async function verifyPassword(plain, encoded) {
  const parsed = parseHash(encoded);
  if (!parsed) return false;

  const actual = await pbkdf2(String(plain), parsed.salt, parsed.iterations, parsed.expected.length, DIGEST);
  if (actual.length !== parsed.expected.length) return false;
  return crypto.timingSafeEqual(actual, parsed.expected);
}

/** True when a stored hash uses weaker settings than today's and should be re-hashed. */
function needsRehash(encoded) {
  const parsed = parseHash(encoded);
  return !parsed || parsed.iterations < PBKDF2_ITERATIONS;
}

// A real hash to verify against when the username doesn't exist, so a failed
// login takes the same time either way and doesn't reveal which usernames exist.
let dummyHashPromise = null;
function getDummyHash() {
  if (!dummyHashPromise) dummyHashPromise = hashPassword(crypto.randomBytes(16).toString('hex'));
  return dummyHashPromise;
}

module.exports = {
  hashPassword,
  verifyPassword,
  needsRehash,
  getDummyHash,
};

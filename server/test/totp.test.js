'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const totp = require('../lib/totp');

// RFC 6238 appendix B, SHA-1 secret "12345678901234567890" (last 6 of the 8 digits).
const RFC_SECRET = totp.base32Encode(Buffer.from('12345678901234567890', 'ascii'));

test('base32 round-trips and matches the RFC secret encoding', () => {
  assert.equal(RFC_SECRET, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.equal(totp.base32Decode(RFC_SECRET).toString('ascii'), '12345678901234567890');
  assert.equal(totp.base32Decode('gezd gnbv-gy3t qojq gezd gnbv gy3t qojq').toString('ascii'), '12345678901234567890');
});

test('generateCode matches RFC 6238 test vectors', () => {
  const vectors = [
    [59, '287082'],
    [1111111109, '081804'],
    [1111111111, '050471'],
    [1234567890, '005924'],
    [2000000000, '279037'],
  ];
  for (const [seconds, expected] of vectors) {
    assert.equal(totp.generateCode(RFC_SECRET, totp.currentStep(seconds * 1000)), expected, `t=${seconds}`);
  }
});

test('verifyCode accepts the current and adjacent steps only', () => {
  const now = 1234567890 * 1000;
  const step = totp.currentStep(now);
  assert.equal(totp.verifyCode(RFC_SECRET, totp.generateCode(RFC_SECRET, step), now), step);
  assert.equal(totp.verifyCode(RFC_SECRET, totp.generateCode(RFC_SECRET, step - 1), now), step - 1);
  assert.equal(totp.verifyCode(RFC_SECRET, totp.generateCode(RFC_SECRET, step + 1), now), step + 1);
  assert.equal(totp.verifyCode(RFC_SECRET, totp.generateCode(RFC_SECRET, step + 3), now), null);
});

test('verifyCode rejects malformed input', () => {
  assert.equal(totp.verifyCode(RFC_SECRET, ''), null);
  assert.equal(totp.verifyCode(RFC_SECRET, '12345'), null);
  assert.equal(totp.verifyCode(RFC_SECRET, 'abcdef'), null);
  assert.equal(totp.verifyCode(RFC_SECRET, '1234567'), null);
});

test('generateSecret returns 160 random bits in base32', () => {
  const secret = totp.generateSecret();
  assert.match(secret, /^[A-Z2-7]{32}$/);
  assert.equal(totp.base32Decode(secret).length, 20);
  assert.notEqual(secret, totp.generateSecret());
});

test('buildOtpauthUri encodes issuer and account', () => {
  const uri = totp.buildOtpauthUri({ secret: 'ABC', accountName: 'alice', issuer: 'Browser Dials' });
  assert.ok(uri.startsWith('otpauth://totp/Browser%20Dials%3Aalice?'));
  const params = new URL(uri).searchParams;
  assert.equal(params.get('secret'), 'ABC');
  assert.equal(params.get('issuer'), 'Browser Dials');
});

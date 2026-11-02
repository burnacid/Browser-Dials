'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const { hashPassword, verifyPassword, needsRehash } = require('../security');

test('hashPassword creates a PBKDF2 formatted hash', async () => {
  const hash = await hashPassword('correct horse battery staple');
  assert.match(hash, /^pbkdf2\$600000\$[a-f0-9]+\$[a-f0-9]+$/);
});

test('verifyPassword returns true for matching password', async () => {
  const plain = 'super-secret-password';
  const hash = await hashPassword(plain);

  assert.equal(await verifyPassword(plain, hash), true);
});

test('verifyPassword returns false for wrong password', async () => {
  const hash = await hashPassword('right-password');

  assert.equal(await verifyPassword('wrong-password', hash), false);
});

test('verifyPassword returns false for malformed hash input', async () => {
  assert.equal(await verifyPassword('password', ''), false);
  assert.equal(await verifyPassword('password', 'not-a-hash'), false);
  assert.equal(await verifyPassword('password', 'pbkdf2$abc$bad$hash'), false);
});

test('verifyPassword still accepts legacy 120k-iteration hashes', async () => {
  const salt = crypto.randomBytes(16);
  const derived = crypto.pbkdf2Sync('legacy-password', salt, 120000, 32, 'sha256');
  const legacy = `pbkdf2$120000$${salt.toString('hex')}$${derived.toString('hex')}`;

  assert.equal(await verifyPassword('legacy-password', legacy), true);
  assert.equal(needsRehash(legacy), true);
});

test('needsRehash is false for current hashes', async () => {
  assert.equal(needsRehash(await hashPassword('fresh-password')), false);
});

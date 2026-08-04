'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../db');
const { createResetToken, verifyAndConsumeResetToken } = require('../lib/passwordReset');

test('createResetToken inserts a row and returns a token + expiry', async () => {
  const originalExecute = db.execute;
  let insertedParams = null;
  db.execute = async (sql, params) => {
    insertedParams = params;
    return [{}];
  };

  try {
    const { token, expiresAt } = await createResetToken('user-1');
    assert.equal(typeof token, 'string');
    assert.equal(token.length, 64); // 32 random bytes, hex-encoded
    assert.ok(expiresAt instanceof Date);
    assert.equal(insertedParams[1], 'user-1');
  } finally {
    db.execute = originalExecute;
  }
});

test('verifyAndConsumeResetToken returns null for an empty token', async () => {
  const result = await verifyAndConsumeResetToken('');
  assert.equal(result, null);
});

test('verifyAndConsumeResetToken returns null when no matching token exists', async () => {
  const originalExecute = db.execute;
  db.execute = async () => [[]];

  try {
    const result = await verifyAndConsumeResetToken('nonexistent-token');
    assert.equal(result, null);
  } finally {
    db.execute = originalExecute;
  }
});

test('verifyAndConsumeResetToken marks the token used and returns the user id', async () => {
  const originalExecute = db.execute;
  let callCount = 0;
  let updateParams = null;
  db.execute = async (sql, params) => {
    callCount += 1;
    if (callCount === 1) {
      return [[{ id: 'reset-1', user_id: 'user-1' }]];
    }
    updateParams = params;
    return [{ affectedRows: 1 }];
  };

  try {
    const userId = await verifyAndConsumeResetToken('good-token');
    assert.equal(userId, 'user-1');
    assert.deepEqual(updateParams, ['reset-1']);
  } finally {
    db.execute = originalExecute;
  }
});

test('verifyAndConsumeResetToken returns null on a race where the token was already consumed', async () => {
  const originalExecute = db.execute;
  let callCount = 0;
  db.execute = async () => {
    callCount += 1;
    if (callCount === 1) {
      return [[{ id: 'reset-1', user_id: 'user-1' }]];
    }
    return [{ affectedRows: 0 }];
  };

  try {
    const userId = await verifyAndConsumeResetToken('already-used-token');
    assert.equal(userId, null);
  } finally {
    db.execute = originalExecute;
  }
});

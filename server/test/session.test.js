'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../db');
const {
  createSessionToken,
  verifySessionToken,
  revokeSessionToken,
  revokeAllSessionsForUser,
  listSessionsForUser,
  revokeSessionById,
} = require('../lib/session');

test('createSessionToken inserts a session row and returns a token + expiry', async () => {
  const originalExecute = db.execute;
  let insertedParams = null;
  db.execute = async (sql, params) => {
    insertedParams = params;
    return [{}];
  };

  try {
    const { token, expiresAt } = await createSessionToken('user-1');
    assert.equal(typeof token, 'string');
    assert.equal(token.length, 64); // 32 random bytes, hex-encoded
    assert.ok(expiresAt instanceof Date);
    assert.equal(insertedParams[1], 'user-1');
  } finally {
    db.execute = originalExecute;
  }
});

test('verifySessionToken returns null when no matching session exists', async () => {
  const originalExecute = db.execute;
  db.execute = async () => [[]];

  try {
    const result = await verifySessionToken('nonexistent-token');
    assert.equal(result, null);
  } finally {
    db.execute = originalExecute;
  }
});

test('verifySessionToken returns null for an inactive user', async () => {
  const originalExecute = db.execute;
  db.execute = async () => [[{
    session_id: 'session-1',
    user_id: 'user-1',
    username: 'alice',
    is_active: 0,
  }]];

  try {
    const result = await verifySessionToken('some-token');
    assert.equal(result, null);
  } finally {
    db.execute = originalExecute;
  }
});

test('verifySessionToken returns the user and refreshes expiry on success', async () => {
  const originalExecute = db.execute;
  let callCount = 0;
  let updateParams = null;
  db.execute = async (sql, params) => {
    callCount += 1;
    if (callCount === 1) {
      return [[{
        session_id: 'session-1',
        user_id: 'user-1',
        username: 'alice',
        is_active: 1,
        is_admin: 0,
      }]];
    }
    updateParams = params;
    return [{}];
  };

  try {
    const result = await verifySessionToken('good-token');
    assert.deepEqual(result, { userId: 'user-1', username: 'alice', isAdmin: false });
    assert.equal(updateParams[1], 'session-1');
  } finally {
    db.execute = originalExecute;
  }
});

test('verifySessionToken returns null for an empty token', async () => {
  const result = await verifySessionToken('');
  assert.equal(result, null);
});

test('revokeSessionToken marks the matching session as revoked', async () => {
  const originalExecute = db.execute;
  let sql = null;
  db.execute = async (query) => {
    sql = query;
    return [{}];
  };

  try {
    await revokeSessionToken('some-token');
    assert.match(sql, /UPDATE sessions SET revoked_at = NOW\(\)/);
  } finally {
    db.execute = originalExecute;
  }
});

test('revokeAllSessionsForUser revokes every session for that user', async () => {
  const originalExecute = db.execute;
  let params = null;
  db.execute = async (query, queryParams) => {
    params = queryParams;
    return [{}];
  };

  try {
    await revokeAllSessionsForUser('user-1');
    assert.deepEqual(params, ['user-1']);
  } finally {
    db.execute = originalExecute;
  }
});

test('listSessionsForUser returns rows scoped to the user', async () => {
  const originalExecute = db.execute;
  let params = null;
  const fakeRows = [{ id: 'session-1', created_at: new Date(), last_used_at: new Date(), expires_at: new Date() }];
  db.execute = async (query, queryParams) => {
    params = queryParams;
    return [fakeRows];
  };

  try {
    const result = await listSessionsForUser('user-1');
    assert.deepEqual(result, fakeRows);
    assert.deepEqual(params, ['user-1']);
  } finally {
    db.execute = originalExecute;
  }
});

test('revokeSessionById returns true when a session was revoked', async () => {
  const originalExecute = db.execute;
  let params = null;
  db.execute = async (query, queryParams) => {
    params = queryParams;
    return [{ affectedRows: 1 }];
  };

  try {
    const result = await revokeSessionById('user-1', 'session-1');
    assert.equal(result, true);
    assert.deepEqual(params, ['session-1', 'user-1']);
  } finally {
    db.execute = originalExecute;
  }
});

test('revokeSessionById returns false when nothing matched', async () => {
  const originalExecute = db.execute;
  db.execute = async () => [{ affectedRows: 0 }];

  try {
    const result = await revokeSessionById('user-1', 'nonexistent-session');
    assert.equal(result, false);
  } finally {
    db.execute = originalExecute;
  }
});

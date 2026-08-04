'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../db');
const requireAuth = require('../middleware/auth');

function createResRecorder() {
  return {
    statusCode: null,
    payload: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.payload = payload;
      return this;
    },
  };
}

test('requireAuth rejects when session token is missing', async () => {
  const req = { headers: {} };
  const res = createResRecorder();
  let nextCalled = false;

  await requireAuth(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.payload, { error: 'Missing session token', code: 'MISSING_SESSION_TOKEN' });
});

test('requireAuth rejects an invalid or expired session token', async () => {
  const originalExecute = db.execute;
  db.execute = async () => [[]];

  try {
    const req = { headers: { 'x-sync-token': 'bad-session-token' } };
    const res = createResRecorder();
    let nextCalled = false;

    await requireAuth(req, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 403);
    assert.deepEqual(res.payload, { error: 'Session is invalid or expired', code: 'SESSION_EXPIRED' });
  } finally {
    db.execute = originalExecute;
  }
});

test('requireAuth rejects sessions belonging to disabled users', async () => {
  const originalExecute = db.execute;
  db.execute = async () => [[{
    session_id: 'session-1',
    user_id: 'user-1',
    username: 'alice',
    is_active: 0,
    is_admin: 0,
  }]];

  try {
    const req = { headers: { 'x-sync-token': 'good-session-token' } };
    const res = createResRecorder();
    let nextCalled = false;

    await requireAuth(req, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 403);
    assert.deepEqual(res.payload, { error: 'Session is invalid or expired', code: 'SESSION_EXPIRED' });
  } finally {
    db.execute = originalExecute;
  }
});

test('requireAuth accepts a valid session token and sets req.auth', async () => {
  const originalExecute = db.execute;
  let callCount = 0;
  db.execute = async () => {
    callCount += 1;
    if (callCount === 1) {
      return [[{
        session_id: 'session-1',
        user_id: 'user-1',
        username: 'alice',
        is_active: 1,
        is_admin: true,
      }]];
    }
    // sliding-expiry UPDATE after a successful lookup
    return [[]];
  };

  try {
    const req = { headers: { 'x-sync-token': 'good-session-token' } };
    const res = createResRecorder();
    let nextCalled = false;

    await requireAuth(req, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, true);
    assert.deepEqual(req.auth, {
      userId: 'user-1',
      username: 'alice',
      isAdmin: true,
    });
    assert.equal(res.statusCode, null);
  } finally {
    db.execute = originalExecute;
  }
});

test('requireAdmin rejects non-admin users', () => {
  const req = { auth: { userId: 'user-1', isAdmin: false } };
  const res = createResRecorder();
  let nextCalled = false;

  requireAuth.requireAdmin(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
  assert.deepEqual(res.payload, { error: 'Admin privileges required', code: 'ADMIN_REQUIRED' });
});

test('requireAdmin allows admin users through', () => {
  const req = { auth: { userId: 'user-1', isAdmin: true } };
  const res = createResRecorder();
  let nextCalled = false;

  requireAuth.requireAdmin(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
  assert.equal(res.statusCode, null);
});

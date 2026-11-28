'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const express = require('express');

const db = require('../db');
const authRouter = require('../routes/auth');
const mfaRouter = require('../routes/mfa');
const { hashPassword } = require('../security');
const totp = require('../lib/totp');
const mfa = require('../lib/mfa');

// ─── Minimal in-memory stand-in for the SQL the MFA flows run ─────────────────
function createFakeDb() {
  const state = {
    users: [],
    challenges: [],
    recovery: [],
    credentials: [],
    sessions: [],
  };
  const now = () => new Date();
  const findUser = id => state.users.find(u => u.id === id);

  const handlers = [
    [/^SELECT id, username, password_hash, is_active FROM users WHERE username = \?/, ([username]) =>
      [state.users.filter(u => u.username === username)]],
    [/^SELECT totp_enabled FROM users WHERE id = \?/, ([id]) => [state.users.filter(u => u.id === id)]],
    [/^SELECT totp_secret, totp_enabled FROM users WHERE id = \?/, ([id]) => [state.users.filter(u => u.id === id)]],
    [/^SELECT username, is_active FROM users WHERE id = \?/, ([id]) => [state.users.filter(u => u.id === id)]],
    [/^SELECT COUNT\(\*\) AS count FROM webauthn_credentials WHERE user_id = \?/, ([id]) =>
      [[{ count: state.credentials.filter(c => c.user_id === id).length }]]],
    [/^SELECT COUNT\(\*\) AS count FROM mfa_recovery_codes WHERE user_id = \? AND used_at IS NULL/, ([id]) =>
      [[{ count: state.recovery.filter(r => r.user_id === id && !r.used_at).length }]]],
    [/^UPDATE users SET totp_last_step = \? WHERE id = \? AND/, ([step, id]) => {
      const user = findUser(id);
      if (user && (user.totp_last_step === null || user.totp_last_step < step)) {
        user.totp_last_step = step;
        return [{ affectedRows: 1 }];
      }
      return [{ affectedRows: 0 }];
    }],
    [/^UPDATE mfa_recovery_codes SET used_at = NOW\(\) WHERE user_id = \? AND code_hash = \? AND used_at IS NULL/, ([id, hash]) => {
      const row = state.recovery.find(r => r.user_id === id && r.code_hash === hash && !r.used_at);
      if (!row) return [{ affectedRows: 0 }];
      row.used_at = now();
      return [{ affectedRows: 1 }];
    }],
    [/^DELETE FROM auth_challenges WHERE expires_at/, () => [{ affectedRows: 0 }]],
    [/^INSERT INTO auth_challenges/, ([id, kind, userId, tokenHash, challenge, data, expiresAt]) => {
      state.challenges.push({
        id, kind, user_id: userId, token_hash: tokenHash, challenge, data, expires_at: expiresAt, attempts: 0, used_at: null,
      });
      return [{ affectedRows: 1 }];
    }],
    [/^SELECT id, user_id, challenge, data, attempts\s+FROM auth_challenges/, ([tokenHash, kind]) =>
      [state.challenges.filter(c => c.token_hash === tokenHash && c.kind === kind && !c.used_at && c.expires_at > now())]],
    [/^UPDATE auth_challenges SET challenge = \? WHERE id = \?/, ([challenge, id]) => {
      state.challenges.find(c => c.id === id).challenge = challenge;
      return [{ affectedRows: 1 }];
    }],
    [/^UPDATE auth_challenges SET attempts = attempts \+ 1 WHERE id = \?/, ([id]) => {
      state.challenges.find(c => c.id === id).attempts += 1;
      return [{ affectedRows: 1 }];
    }],
    [/^UPDATE auth_challenges SET used_at = NOW\(\) WHERE id = \? AND used_at IS NULL/, ([id]) => {
      const row = state.challenges.find(c => c.id === id && !c.used_at);
      if (!row) return [{ affectedRows: 0 }];
      row.used_at = now();
      return [{ affectedRows: 1 }];
    }],
    [/^SELECT id, user_id, credential_id, public_key, counter, transports\s+FROM webauthn_credentials WHERE credential_id = \?/, ([credId]) =>
      [state.credentials.filter(c => c.credential_id === credId)]],
    [/^SELECT id, user_id, credential_id, public_key, counter, transports FROM webauthn_credentials WHERE user_id = \?/, ([id]) =>
      [state.credentials.filter(c => c.user_id === id)]],
    [/^INSERT INTO sessions/, ([id, userId, tokenHash]) => {
      state.sessions.push({ id, user_id: userId, token_hash: tokenHash });
      return [{ affectedRows: 1 }];
    }],
  ];

  async function execute(sql, params = []) {
    const text = sql.replace(/\s+/g, ' ').trim();
    for (const [pattern, handler] of handlers) {
      if (pattern.test(text) || pattern.test(sql.trim())) return handler(params);
    }
    throw new Error(`fake db: unhandled SQL: ${text}`);
  }

  return { state, execute };
}

let passwordHash = null;
async function getPasswordHash() {
  if (!passwordHash) passwordHash = await hashPassword('correct horse');
  return passwordHash;
}

async function setup({ totpSecret = null, recoveryCodes = [], passkeys = 0 } = {}) {
  const fake = createFakeDb();
  fake.state.users.push({
    id: 'user-1',
    username: 'alice',
    password_hash: await getPasswordHash(),
    is_active: 1,
    totp_secret: totpSecret,
    totp_enabled: totpSecret ? 1 : 0,
    totp_last_step: null,
  });
  for (const code of recoveryCodes) {
    fake.state.recovery.push({ user_id: 'user-1', code_hash: mfa.sha256Hex(mfa.normalizeRecoveryCode(code)), used_at: null });
  }
  for (let i = 0; i < passkeys; i += 1) {
    fake.state.credentials.push({
      id: `pk-${i}`, user_id: 'user-1', credential_id: `cred-${i}`, public_key: 'AAAA', counter: 0, transports: null,
    });
  }
  return fake;
}

// Rate limiters are shared module state, so each test gets its own client IP.
let clientIpCounter = 0;

async function withApp(fake, fn) {
  const originalExecute = db.execute;
  db.execute = fake.execute;
  clientIpCounter += 1;
  const clientIp = `10.0.0.${clientIpCounter}`;
  const app = express();
  app.set('trust proxy', 'loopback');
  app.use(express.json());
  app.use('/api/auth', authRouter);
  app.use('/api/auth', mfaRouter);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const post = async (path, body) => {
    const resp = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': clientIp },
      body: JSON.stringify(body),
    });
    return { status: resp.status, body: await resp.json() };
  };
  try {
    await fn(post);
  } finally {
    db.execute = originalExecute;
    await new Promise(resolve => server.close(resolve));
  }
}

const SECRET = totp.generateSecret();

test('login without MFA issues a session directly', async () => {
  const fake = await setup();
  await withApp(fake, async (post) => {
    const res = await post('/api/auth/login', { username: 'alice', password: 'correct horse' });
    assert.equal(res.status, 200);
    assert.equal(typeof res.body.token, 'string');
    assert.equal(fake.state.sessions.length, 1);
  });
});

test('login with TOTP enabled returns MFA_REQUIRED and no session', async () => {
  const fake = await setup({ totpSecret: SECRET, recoveryCodes: ['abcde-fghjk'] });
  await withApp(fake, async (post) => {
    const res = await post('/api/auth/login', { username: 'alice', password: 'correct horse' });
    assert.equal(res.status, 401);
    assert.equal(res.body.code, 'MFA_REQUIRED');
    assert.equal(typeof res.body.mfa_ticket, 'string');
    assert.deepEqual(res.body.methods, ['totp', 'recovery']);
    assert.equal(res.body.token, undefined);
    assert.equal(fake.state.sessions.length, 0);
  });
});

test('wrong password never reveals that MFA is enabled', async () => {
  const fake = await setup({ totpSecret: SECRET });
  await withApp(fake, async (post) => {
    const res = await post('/api/auth/login', { username: 'alice', password: 'wrong' });
    assert.equal(res.status, 403);
    assert.equal(res.body.code, 'INVALID_USER_CREDENTIALS');
    assert.equal(res.body.mfa_ticket, undefined);
  });
});

test('a valid TOTP code completes login once; the ticket and code cannot be reused', async () => {
  const fake = await setup({ totpSecret: SECRET });
  await withApp(fake, async (post) => {
    const login = await post('/api/auth/login', { username: 'alice', password: 'correct horse' });
    const code = totp.generateCode(SECRET, totp.currentStep());

    const ok = await post('/api/auth/mfa/verify', { mfa_ticket: login.body.mfa_ticket, code });
    assert.equal(ok.status, 200);
    assert.equal(typeof ok.body.token, 'string');
    assert.equal(ok.body.username, 'alice');

    const replayTicket = await post('/api/auth/mfa/verify', { mfa_ticket: login.body.mfa_ticket, code });
    assert.equal(replayTicket.status, 401);
    assert.equal(replayTicket.body.code, 'MFA_TICKET_INVALID');

    // Same code on a fresh ticket is refused too (its time step was burned).
    const login2 = await post('/api/auth/login', { username: 'alice', password: 'correct horse' });
    const replayCode = await post('/api/auth/mfa/verify', { mfa_ticket: login2.body.mfa_ticket, code });
    assert.equal(replayCode.status, 403);
    assert.equal(replayCode.body.code, 'INVALID_MFA_CODE');
  });
});

test('a ticket locks after too many wrong codes', async () => {
  const fake = await setup({ totpSecret: SECRET });
  await withApp(fake, async (post) => {
    const login = await post('/api/auth/login', { username: 'alice', password: 'correct horse' });
    for (let i = 0; i < mfa.MAX_CHALLENGE_ATTEMPTS; i += 1) {
      const res = await post('/api/auth/mfa/verify', { mfa_ticket: login.body.mfa_ticket, code: '000000' });
      assert.equal(res.status, 403);
    }
    const good = totp.generateCode(SECRET, totp.currentStep());
    const locked = await post('/api/auth/mfa/verify', { mfa_ticket: login.body.mfa_ticket, code: good });
    assert.equal(locked.status, 401);
    assert.equal(locked.body.code, 'MFA_TICKET_INVALID');
  });
});

test('a recovery code works once and reports how many are left', async () => {
  const fake = await setup({ totpSecret: SECRET, recoveryCodes: ['abcde-fghjk', 'mnpqr-stuvw'] });
  await withApp(fake, async (post) => {
    const login = await post('/api/auth/login', { username: 'alice', password: 'correct horse' });
    const ok = await post('/api/auth/mfa/verify', { mfa_ticket: login.body.mfa_ticket, code: 'ABCDE FGHJK' });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.recovery_codes_remaining, 1);

    const login2 = await post('/api/auth/login', { username: 'alice', password: 'correct horse' });
    const reused = await post('/api/auth/mfa/verify', { mfa_ticket: login2.body.mfa_ticket, code: 'abcde-fghjk' });
    assert.equal(reused.status, 403);
  });
});

test('passkey-only accounts are asked for a second factor too', async () => {
  const fake = await setup({ passkeys: 1, recoveryCodes: ['abcde-fghjk'] });
  await withApp(fake, async (post) => {
    const res = await post('/api/auth/login', { username: 'alice', password: 'correct horse' });
    assert.equal(res.status, 401);
    assert.deepEqual(res.body.methods, ['webauthn', 'recovery']);

    const options = await post('/api/auth/webauthn/authenticate/options', { mfa_ticket: res.body.mfa_ticket });
    assert.equal(options.status, 200);
    assert.equal(options.body.options.allowCredentials.length, 1);
    assert.equal(options.body.options.allowCredentials[0].id, 'cred-0');
  });
});

test('passkey assertion for another user\'s credential is rejected', async () => {
  const fake = await setup({ passkeys: 1 });
  fake.state.credentials.push({
    id: 'pk-other', user_id: 'user-2', credential_id: 'cred-other', public_key: 'AAAA', counter: 0, transports: null,
  });
  await withApp(fake, async (post) => {
    const login = await post('/api/auth/login', { username: 'alice', password: 'correct horse' });
    await post('/api/auth/webauthn/authenticate/options', { mfa_ticket: login.body.mfa_ticket });
    const res = await post('/api/auth/webauthn/authenticate/verify', {
      mfa_ticket: login.body.mfa_ticket,
      response: { id: 'cred-other', rawId: 'cred-other', type: 'public-key', response: {} },
    });
    assert.equal(res.status, 403);
    assert.equal(res.body.code, 'PASSKEY_REJECTED');
    assert.equal(fake.state.sessions.length, 0);
  });
});

test('extension hand-off code only works with the matching PKCE verifier, once', async () => {
  const fake = await setup();
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const originalExecute = db.execute;
  db.execute = fake.execute;
  let code;
  try {
    ({ handle: code } = await mfa.createChallenge('extension_handoff', { userId: 'user-1', data: challenge }));
  } finally {
    db.execute = originalExecute;
  }

  await withApp(fake, async (post) => {
    const wrong = await post('/api/auth/extension-handoff/exchange', {
      code,
      code_verifier: crypto.randomBytes(32).toString('base64url'),
    });
    assert.equal(wrong.status, 400);
    assert.equal(wrong.body.code, 'INVALID_HANDOFF_CODE');

    const ok = await post('/api/auth/extension-handoff/exchange', { code, code_verifier: verifier });
    assert.equal(ok.status, 200);
    assert.equal(typeof ok.body.token, 'string');

    const again = await post('/api/auth/extension-handoff/exchange', { code, code_verifier: verifier });
    assert.equal(again.status, 400);
  });
});

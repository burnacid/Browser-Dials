'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const db = require('../db');
const authRouter = require('../routes/auth');

async function withServer(fn) {
  const app = express();
  app.use(express.json());
  app.use('/auth', authRouter);
  const server = await new Promise((resolve, reject) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
    s.on('error', reject);
  });
  try {
    await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function withEnv(vars, fn) {
  const saved = {};
  for (const key of Object.keys(vars)) {
    saved[key] = process.env[key];
    if (vars[key] === undefined) delete process.env[key];
    else process.env[key] = vars[key];
  }
  return Promise.resolve(fn()).finally(() => {
    for (const key of Object.keys(saved)) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });
}

function mockUserLookup() {
  const original = db.execute;
  const queries = [];
  db.execute = async (sql, params) => {
    queries.push({ sql, params });
    if (sql.includes('FROM users WHERE email')) return [[{ id: 'user-1', is_active: 1 }]];
    return [{ affectedRows: 1 }];
  };
  return { queries, restore: () => { db.execute = original; } };
}

function forgot(baseUrl, host) {
  return fetch(`${baseUrl}/auth/forgot-password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-host': host, host },
    body: JSON.stringify({ email: 'victim@example.com' }),
  });
}

test('forgot-password does not email a link when SMTP is on but PUBLIC_URL is unset', async () => {
  const mock = mockUserLookup();
  const originalError = console.error;
  console.error = () => {};
  try {
    await withEnv({ SMTP_HOST: 'smtp.invalid', SMTP_FROM: 'noreply@example.com', PUBLIC_URL: undefined }, async () => {
      await withServer(async (baseUrl) => {
        const res = await forgot(baseUrl, 'evil.example');
        assert.equal(res.status, 200);
      });
    });
    assert.ok(!mock.queries.some(q => q.sql.includes('password_reset_tokens')), 'no reset token should be created');
  } finally {
    console.error = originalError;
    mock.restore();
  }
});

test('forgot-password builds the link from PUBLIC_URL, not the Host header', async () => {
  const mock = mockUserLookup();
  const originalWarn = console.warn;
  const warnings = [];
  console.warn = (msg) => warnings.push(String(msg));
  try {
    await withEnv({ SMTP_HOST: undefined, SMTP_FROM: undefined, PUBLIC_URL: 'https://dials.example.com/' }, async () => {
      await withServer(async (baseUrl) => {
        const res = await forgot(baseUrl, 'evil.example');
        assert.equal(res.status, 200);
      });
    });
    const logged = warnings.find(w => w.includes('reset-password.html'));
    assert.ok(logged, 'reset URL should be logged when SMTP is off');
    assert.ok(logged.includes('https://dials.example.com/portal/reset-password.html?token='));
    assert.ok(!logged.includes('evil.example'));
  } finally {
    console.warn = originalWarn;
    mock.restore();
  }
});

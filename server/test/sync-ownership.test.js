'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../db');
const app = require('../index');

async function withServer(fn) {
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

// Session lookups go through db.execute; the sync transaction goes through a
// pooled connection. Both are faked so no MySQL is needed.
function mockDb({ foreignProfileIds = [], foreignDialIds = [] }) {
  const original = { execute: db.execute, getConnection: db.getConnection };
  const queries = [];

  db.execute = async (sql) => {
    if (sql.includes('FROM sessions')) {
      return [[{ session_id: 's1', user_id: 'attacker', username: 'mallory', is_active: 1, is_admin: 0 }]];
    }
    return [{ affectedRows: 1 }];
  };

  db.getConnection = async () => ({
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
    execute: async (sql, params) => {
      queries.push({ sql, params });
      if (sql.includes('SELECT id FROM profiles')) {
        return [foreignProfileIds.map(id => ({ id }))];
      }
      if (sql.includes('SELECT d.id FROM dials')) {
        return [foreignDialIds.map(id => ({ id }))];
      }
      if (sql.trim().startsWith('SELECT')) return [[]];
      return [{ affectedRows: 1 }];
    },
  });

  return {
    queries,
    restore() {
      db.execute = original.execute;
      db.getConnection = original.getConnection;
    },
  };
}

function postSync(baseUrl, body) {
  return fetch(`${baseUrl}/api/sync`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-sync-token': 'valid-token' },
    body: JSON.stringify(body),
  });
}

test('sync skips profiles that belong to another user', async () => {
  const mock = mockDb({ foreignProfileIds: ['victim-profile'] });
  try {
    await withServer(async (baseUrl) => {
      const res = await postSync(baseUrl, {
        profiles: [
          { id: 'victim-profile', name: 'Stolen', dials: [{ id: 'd1', url: 'https://example.com' }] },
          { id: 'own-profile', name: 'Mine', dials: [] },
        ],
      });
      assert.equal(res.status, 204);
    });

    const profileUpserts = mock.queries.filter(q => q.sql.includes('INSERT INTO profiles'));
    assert.deepEqual(profileUpserts.map(q => q.params[0]), ['own-profile']);
    assert.ok(profileUpserts.every(q => !/user_id\s*=\s*VALUES/.test(q.sql)), 'update must not change ownership');

    const dialUpserts = mock.queries.filter(q => q.sql.includes('INSERT INTO dials'));
    assert.equal(dialUpserts.length, 0, 'dials under a foreign profile must not be written');

    // The foreign profile must not be in the keep-list either, so nothing of the
    // victim's is touched, while the caller's own profile is kept.
    const profileDelete = mock.queries.find(q => q.sql.includes('DELETE FROM profiles'));
    assert.deepEqual(profileDelete.params, ['attacker', 'own-profile']);
  } finally {
    mock.restore();
  }
});

test('sync skips dials that belong to another user and ignores client icon_path', async () => {
  const mock = mockDb({ foreignDialIds: ['victim-dial'] });
  try {
    await withServer(async (baseUrl) => {
      const res = await postSync(baseUrl, {
        profiles: [{
          id: 'own-profile',
          name: 'Mine',
          dials: [
            { id: 'victim-dial', url: 'https://example.com' },
            { id: 'own-dial', url: 'https://example.org', icon_path: '../victim-icon.png' },
          ],
        }],
      });
      assert.equal(res.status, 204);
    });

    const dialUpserts = mock.queries.filter(q => q.sql.includes('INSERT INTO dials'));
    assert.deepEqual(dialUpserts.map(q => q.params[0]), ['own-dial']);
    assert.ok(dialUpserts.every(q => !q.sql.includes('icon_path')), 'sync must not write icon_path');
    assert.ok(dialUpserts.every(q => !q.params.includes('../victim-icon.png')));
  } finally {
    mock.restore();
  }
});

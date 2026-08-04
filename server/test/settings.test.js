'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../db');
const { getRegistrationEnabled, setRegistrationEnabled } = require('../lib/settings');

test('getRegistrationEnabled returns true when the row says enabled', async () => {
  const originalExecute = db.execute;
  db.execute = async () => [[{ registration_enabled: 1 }]];

  try {
    const result = await getRegistrationEnabled();
    assert.equal(result, true);
  } finally {
    db.execute = originalExecute;
  }
});

test('getRegistrationEnabled returns false when the row says disabled', async () => {
  const originalExecute = db.execute;
  db.execute = async () => [[{ registration_enabled: 0 }]];

  try {
    const result = await getRegistrationEnabled();
    assert.equal(result, false);
  } finally {
    db.execute = originalExecute;
  }
});

test('getRegistrationEnabled defaults to true when no row exists', async () => {
  const originalExecute = db.execute;
  db.execute = async () => [[]];

  try {
    const result = await getRegistrationEnabled();
    assert.equal(result, true);
  } finally {
    db.execute = originalExecute;
  }
});

test('setRegistrationEnabled writes a 1/0 flag to the single settings row', async () => {
  const originalExecute = db.execute;
  let params = null;
  db.execute = async (sql, queryParams) => {
    params = queryParams;
    return [{}];
  };

  try {
    await setRegistrationEnabled(true);
    assert.deepEqual(params, [1]);

    await setRegistrationEnabled(false);
    assert.deepEqual(params, [0]);
  } finally {
    db.execute = originalExecute;
  }
});

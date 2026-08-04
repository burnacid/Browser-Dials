'use strict';

const db = require('../db');

async function getRegistrationEnabled() {
  const [[row]] = await db.execute('SELECT registration_enabled FROM server_settings WHERE id = 1');
  return row ? !!row.registration_enabled : true;
}

async function setRegistrationEnabled(enabled) {
  await db.execute('UPDATE server_settings SET registration_enabled = ? WHERE id = 1', [enabled ? 1 : 0]);
}

module.exports = {
  getRegistrationEnabled,
  setRegistrationEnabled,
};

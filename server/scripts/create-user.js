'use strict';

require('dotenv').config({ path: require('path').join(__dirname, '..', '.env'), quiet: true });

const { randomUUID: uuidv4 } = require('crypto');
const db = require('../db');
const { hashPassword } = require('../security');

async function run() {
  const args = process.argv.slice(2).filter(arg => arg !== '--admin');
  const isAdmin = process.argv.includes('--admin');
  const username = (args[0] || '').trim();
  const password = args[1] || '';

  if (!username || !password) {
    console.error('Usage: node scripts/create-user.js <username> <password> [--admin]');
    process.exit(1);
  }

  try {
    const [existing] = await db.execute('SELECT id FROM users WHERE username = ? LIMIT 1', [username]);
    if (existing.length > 0) {
      console.error(`User already exists: ${username}`);
      process.exit(1);
    }

    await db.execute(
      'INSERT INTO users (id, username, password_hash, is_active, is_admin) VALUES (?, ?, ?, 1, ?)',
      [uuidv4(), username, await hashPassword(password), isAdmin ? 1 : 0]
    );
    console.log(`Created user${isAdmin ? ' (admin)' : ''}: ${username}`);
    process.exit(0);
  } catch (err) {
    console.error('Failed to create user:', err.message);
    process.exit(1);
  }
}

run();

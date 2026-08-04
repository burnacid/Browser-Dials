'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const nodemailer = require('nodemailer');
const { isConfigured, sendPasswordResetEmail } = require('../lib/mailer');

function withEnv(overrides, fn) {
  const original = {};
  for (const key of Object.keys(overrides)) {
    original[key] = process.env[key];
    if (overrides[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = overrides[key];
    }
  }
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      for (const key of Object.keys(overrides)) {
        if (original[key] === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = original[key];
        }
      }
    });
}

test('isConfigured is false when SMTP_HOST/SMTP_FROM are unset', async () => {
  await withEnv({ SMTP_HOST: undefined, SMTP_FROM: undefined }, () => {
    assert.equal(isConfigured(), false);
  });
});

test('isConfigured is true when both SMTP_HOST and SMTP_FROM are set', async () => {
  await withEnv({ SMTP_HOST: 'smtp.example.com', SMTP_FROM: 'noreply@example.com' }, () => {
    assert.equal(isConfigured(), true);
  });
});

test('sendPasswordResetEmail no-ops without throwing when SMTP is unconfigured', async () => {
  await withEnv({ SMTP_HOST: undefined, SMTP_FROM: undefined }, async () => {
    await assert.doesNotReject(() => sendPasswordResetEmail('user@example.com', 'https://example.com/reset?token=abc'));
  });
});

test('sendPasswordResetEmail calls nodemailer.sendMail when SMTP is configured', async () => {
  const originalCreateTransport = nodemailer.createTransport;
  let sentMail = null;
  nodemailer.createTransport = () => ({
    sendMail: async (mail) => {
      sentMail = mail;
      return { messageId: 'test' };
    },
  });

  try {
    await withEnv({ SMTP_HOST: 'smtp.example.com', SMTP_FROM: 'noreply@example.com' }, async () => {
      await sendPasswordResetEmail('user@example.com', 'https://example.com/reset?token=abc');
    });
    assert.ok(sentMail);
    assert.equal(sentMail.to, 'user@example.com');
    assert.match(sentMail.html, /https:\/\/example\.com\/reset\?token=abc/);
  } finally {
    nodemailer.createTransport = originalCreateTransport;
  }
});

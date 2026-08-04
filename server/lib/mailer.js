'use strict';

const nodemailer = require('nodemailer');

function isConfigured() {
  return !!(process.env.SMTP_HOST && process.env.SMTP_FROM);
}

function getTransport() {
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT || '587', 10),
    secure: process.env.SMTP_SECURE === 'true',
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || '' }
      : undefined,
  });
}

/**
 * Sends a password-reset email. If SMTP isn't configured, logs the reset URL
 * instead of throwing — so local/dev setups without mail still work.
 */
async function sendPasswordResetEmail(toEmail, resetUrl) {
  if (!isConfigured()) {
    console.warn(`SMTP not configured — password reset URL for ${toEmail}: ${resetUrl}`);
    return;
  }

  const transport = getTransport();
  await transport.sendMail({
    from: process.env.SMTP_FROM,
    to: toEmail,
    subject: 'Reset your Browser Dials password',
    text: `Someone requested a password reset for your Browser Dials account.\n\n`
      + `Reset your password: ${resetUrl}\n\n`
      + `This link expires in 1 hour. If you didn't request this, you can ignore this email.`,
    html: `<p>Someone requested a password reset for your Browser Dials account.</p>`
      + `<p><a href="${resetUrl}">Reset your password</a></p>`
      + `<p>This link expires in 1 hour. If you didn't request this, you can ignore this email.</p>`,
  });
}

module.exports = {
  isConfigured,
  sendPasswordResetEmail,
};

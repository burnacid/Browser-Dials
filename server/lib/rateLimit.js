'use strict';

const { rateLimit } = require('express-rate-limit');
const { sendError } = require('./http');

const FIFTEEN_MINUTES = 15 * 60 * 1000;
const ONE_HOUR = 60 * 60 * 1000;

function limiter({ windowMs, limit, skipSuccessfulRequests = false, requestWasSuccessful }) {
  return rateLimit({
    windowMs,
    limit,
    skipSuccessfulRequests,
    ...(requestWasSuccessful ? { requestWasSuccessful } : {}),
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res) => sendError(
      res,
      429,
      'TOO_MANY_REQUESTS',
      'Too many attempts. Please wait a few minutes and try again.'
    ),
  });
}

// Failed logins only count against the limit, so normal use is never blocked.
// A correct password that still needs a second factor answers 401 MFA_REQUIRED;
// that's not a failed guess, so it doesn't count either.
const loginLimiter = limiter({
  windowMs: FIFTEEN_MINUTES,
  limit: 10,
  skipSuccessfulRequests: true,
  requestWasSuccessful: (req, res) => res.statusCode < 400 || res.locals.passwordAccepted === true,
});
const registerLimiter = limiter({ windowMs: ONE_HOUR, limit: 5 });
const forgotPasswordLimiter = limiter({ windowMs: FIFTEEN_MINUTES, limit: 5 });
const resetPasswordLimiter = limiter({ windowMs: FIFTEEN_MINUTES, limit: 10 });
// Endpoints that check the current password (change password, delete account).
const passwordCheckLimiter = limiter({ windowMs: FIFTEEN_MINUTES, limit: 10, skipSuccessfulRequests: true });

// Second-factor checks (TOTP / recovery code / passkey). Each login ticket also
// locks after a few wrong codes, so this mainly stops ticket farming.
const mfaVerifyLimiter = limiter({ windowMs: FIFTEEN_MINUTES, limit: 10, skipSuccessfulRequests: true });
// Starting passkey ceremonies and swapping extension hand-off codes.
const mfaFlowLimiter = limiter({ windowMs: FIFTEEN_MINUTES, limit: 30 });

module.exports = {
  mfaVerifyLimiter,
  mfaFlowLimiter,
  loginLimiter,
  registerLimiter,
  forgotPasswordLimiter,
  resetPasswordLimiter,
  passwordCheckLimiter,
};

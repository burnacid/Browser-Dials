'use strict';

const { rateLimit } = require('express-rate-limit');
const { sendError } = require('./http');

const FIFTEEN_MINUTES = 15 * 60 * 1000;
const ONE_HOUR = 60 * 60 * 1000;

function limiter({ windowMs, limit, skipSuccessfulRequests = false }) {
  return rateLimit({
    windowMs,
    limit,
    skipSuccessfulRequests,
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
const loginLimiter = limiter({ windowMs: FIFTEEN_MINUTES, limit: 10, skipSuccessfulRequests: true });
const registerLimiter = limiter({ windowMs: ONE_HOUR, limit: 5 });
const forgotPasswordLimiter = limiter({ windowMs: FIFTEEN_MINUTES, limit: 5 });
const resetPasswordLimiter = limiter({ windowMs: FIFTEEN_MINUTES, limit: 10 });
// Endpoints that check the current password (change password, delete account).
const passwordCheckLimiter = limiter({ windowMs: FIFTEEN_MINUTES, limit: 10, skipSuccessfulRequests: true });

module.exports = {
  loginLimiter,
  registerLimiter,
  forgotPasswordLimiter,
  resetPasswordLimiter,
  passwordCheckLimiter,
};

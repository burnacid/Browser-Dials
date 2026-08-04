/**
 * Auth middleware — validates a per-user session token.
 * Required header:
 * - X-Sync-Token: <session token issued by POST /api/auth/login>
 */

'use strict';

const { verifySessionToken } = require('../lib/session');
const { sendError } = require('../lib/http');

async function requireAuth(req, res, next) {
  const sessionToken = String(req.headers['x-sync-token'] ?? '').trim();

  if (!sessionToken) {
    return sendError(res, 401, 'MISSING_SESSION_TOKEN', 'Missing session token');
  }

  try {
    const session = await verifySessionToken(sessionToken);
    if (!session) {
      return sendError(res, 403, 'SESSION_EXPIRED', 'Session is invalid or expired');
    }

    req.auth = {
      userId: session.userId,
      username: session.username,
      isAdmin: session.isAdmin,
    };
    next();
  } catch (err) {
    console.error('Auth DB error:', err.message);
    return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error');
  }
}

function requireAdmin(req, res, next) {
  if (!req.auth || !req.auth.isAdmin) {
    return sendError(res, 403, 'ADMIN_REQUIRED', 'Admin privileges required');
  }
  next();
}

module.exports = requireAuth;
module.exports.requireAdmin = requireAdmin;

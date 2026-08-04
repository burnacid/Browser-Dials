/**
 * Auth middleware — validates a per-user session token, plus an optional
 * Bearer API key.
 * Required header:
 * - X-Sync-Token: <session token issued by POST /api/auth/login>
 * Optional header (validated if present, e.g. sent by the extension; the
 * portal doesn't send one at all):
 * - Authorization: Bearer <api_key>
 */

'use strict';

const db = require('../db');
const { verifySessionToken } = require('../lib/session');
const { sendError } = require('../lib/http');

async function requireAuth(req, res, next) {
  const header = req.headers['authorization'] ?? '';
  const sessionToken = String(req.headers['x-sync-token'] ?? '').trim();

  if (!sessionToken) {
    return sendError(res, 401, 'MISSING_SESSION_TOKEN', 'Missing session token');
  }

  try {
    let apiKeyId = null;
    if (header) {
      if (!header.startsWith('Bearer ')) {
        return sendError(res, 401, 'MALFORMED_AUTH_HEADER', 'Malformed authorization header');
      }
      const token = header.slice(7).trim();
      if (!token) {
        return sendError(res, 401, 'EMPTY_AUTH_TOKEN', 'Empty token');
      }
      const [keyRows] = await db.execute(
        'SELECT id FROM api_keys WHERE key_value = ? LIMIT 1',
        [token]
      );
      if (keyRows.length === 0) {
        return sendError(res, 403, 'INVALID_API_KEY', 'Invalid API key');
      }
      apiKeyId = keyRows[0].id;
    }

    const session = await verifySessionToken(sessionToken);
    if (!session) {
      return sendError(res, 403, 'SESSION_EXPIRED', 'Session is invalid or expired');
    }

    req.auth = {
      apiKeyId,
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

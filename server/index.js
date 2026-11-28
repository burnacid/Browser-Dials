'use strict';

require('dotenv').config({ quiet: true });

const express    = require('express');
const cors       = require('cors');
const path       = require('path');
const { randomUUID: uuidv4 } = require('crypto');
const db         = require('./db');
const { hashPassword } = require('./security');
const requireAuth = require('./middleware/auth');
const { requireAdmin } = requireAuth;
const authRouter = require('./routes/auth');
const mfaRouter = require('./routes/mfa');
const profilesRouter = require('./routes/profiles');
const dialsRouter    = require('./routes/dials');
const adminRouter    = require('./routes/admin');
const { maskSecret } = require('./lib/http');
const { UPLOADS_DIR, safeDeleteUpload, setUploadHeaders } = require('./lib/uploads');
const helmet     = require('helmet');

const app  = express();
const PORT = parseInt(process.env.PORT || '3737', 10);

// Trust one reverse-proxy hop (nginx etc.) so req.protocol/req.get('host')
// reflect X-Forwarded-Proto/X-Forwarded-Host instead of the plain-HTTP
// connection between the proxy and this process — needed for the CORS
// same-origin check below to recognize the portal's real https:// origin.
// Also decides which client IP rate limits apply to. If the server is exposed
// directly (no proxy), set TRUST_PROXY=false so clients can't fake their IP.
app.set('trust proxy', parseTrustProxy(process.env.TRUST_PROXY));

function parseTrustProxy(value) {
  const text = String(value ?? '').trim();
  if (!text) return 1;
  if (text === 'true') return true;
  if (text === 'false') return false;
  if (/^\d+$/.test(text)) return parseInt(text, 10);
  return text; // e.g. "loopback" or a subnet list
}

function sanitizeBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return body;
  const clone = { ...body };
  const sensitiveKeys = [
    'password', 'current_password', 'new_password', 'confirm_password', 'token',
    'code', 'code_verifier', 'mfa_ticket', 'challenge_id',
  ];
  for (const key of sensitiveKeys) {
    if (key in clone) {
      clone[key] = maskSecret(clone[key]);
    }
  }
  return clone;
}

const LOG_BODIES = process.env.DEBUG_HTTP === '1' || process.env.DEBUG_HTTP === 'true';

function logHttp(event, payload) {
  const timestamp = new Date().toISOString();
  console.log(`${timestamp} [HTTP] ${event} ${JSON.stringify(payload)}`);
}

// ─── CORS ─────────────────────────────────────────────────────────────────────
// Allow requests from Chrome/Brave extension pages and localhost dev tools.
const allowedOrigins = /^https?:\/\/localhost(:\d+)?$|^https?:\/\/127\.0\.0\.1(:\d+)?$/;
// Optional: pin which extension IDs may call the API (comma-separated). When
// unset, any chrome-extension:// origin is allowed (needed for unpacked installs).
const allowedExtensionIds = (process.env.ALLOWED_EXTENSION_IDS || '')
  .split(',')
  .map(id => id.trim())
  .filter(Boolean);

function isAllowedExtensionOrigin(origin) {
  const match = /^chrome-extension:\/\/([a-p]{32})$/.exec(origin);
  if (!match) return false;
  return allowedExtensionIds.length === 0 || allowedExtensionIds.includes(match[1]);
}
// Extra origins an operator can allow via env (comma-separated), e.g. a
// separate frontend domain that isn't the server's own origin.
const extraAllowedOrigins = (process.env.EXTRA_ALLOWED_ORIGINS || '')
  .split(',')
  .map(o => o.trim())
  .filter(Boolean);

app.use((req, res, next) => {
  // The account portal is served by this same process, so its own fetch()
  // calls back to /api/* are same-origin — always allow that regardless of
  // what host/IP/domain the server happens to be reachable at, instead of
  // only recognizing localhost/127.0.0.1.
  const selfOrigin = `${req.protocol}://${req.get('host')}`;

  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (e.g. curl, Postman) in development.
      if (!origin
        || allowedOrigins.test(origin)
        || isAllowedExtensionOrigin(origin)
        || origin === selfOrigin
        || extraAllowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error('CORS: origin not allowed'));
      }
    },
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-Sync-Token'],
  })(req, res, next);
});

// ─── Body parsing ─────────────────────────────────────────────────────────────
app.use(express.json({ limit: '15mb' }));

// ─── Request logging ──────────────────────────────────────────────────────────
app.use((req, res, next) => {
  const startedAt = Date.now();
  const maskedSyncToken = req.headers['x-sync-token']
    ? maskSecret(req.headers['x-sync-token'])
    : '';

  // Bodies can be large and contain every synced URL, so only log them on request.
  logHttp('incoming', {
    method: req.method,
    path: req.originalUrl,
    syncToken: maskedSyncToken,
    ...(LOG_BODIES ? { body: sanitizeBody(req.body) } : {}),
  });

  res.on('finish', () => {
    logHttp('completed', {
      method: req.method,
      path: req.originalUrl,
      status: res.statusCode,
      durationMs: Date.now() - startedAt,
    });
  });

  next();
});

// ─── Static uploads ───────────────────────────────────────────────────────────
// Served with a locked-down CSP + nosniff so a stored file can never run as a
// page on this origin (the portal keeps its session token here).
app.use('/uploads', express.static(UPLOADS_DIR, {
  dotfiles: 'deny',
  setHeaders: setUploadHeaders,
}));

// ─── Account/admin portal ──────────────────────────────────────────────────────
app.use('/portal', helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
      upgradeInsecureRequests: null,
    },
  },
  // HSTS belongs on the TLS-terminating proxy; don't force it on plain-HTTP LAN setups.
  strictTransportSecurity: false,
  referrerPolicy: { policy: 'no-referrer' },
}));
app.use('/portal', express.static(path.join(__dirname, 'public', 'portal')));
app.get('/', (req, res) => res.redirect('/portal/'));

// ─── Login / register — public; individual routes gate themselves as needed ──
app.use('/api/auth', authRouter);
app.use('/api/auth', mfaRouter);

// ─── Auth on all /api routes ──────────────────────────────────────────────────
app.use('/api', requireAuth);

// ─── Profile & dial CRUD ──────────────────────────────────────────────────────
app.use('/api/profiles', profilesRouter);
app.use('/api/profiles/:profileId/dials', dialsRouter);
// Also allow flat dial routes (update / delete / icon — no profileId needed)
app.use('/api/dials', dialsRouter);

// ─── Admin (requires an admin session on top of the standard /api auth) ──────
app.use('/api/admin', requireAdmin, adminRouter);

// ─── Full-state sync — GET ────────────────────────────────────────────────────
app.get('/api/sync', async (req, res) => {
  try {
    const userId = req.auth.userId;
    const [userRows] = await db.execute(
      'SELECT settings_json FROM users WHERE id = ? LIMIT 1',
      [userId]
    );
    let userSettings = {};
    if (userRows.length > 0 && typeof userRows[0].settings_json === 'string' && userRows[0].settings_json.trim()) {
      try {
        const parsed = JSON.parse(userRows[0].settings_json);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          userSettings = parsed;
        }
      } catch {
        // Ignore malformed JSON and keep defaults.
      }
    }

    const [profiles] = await db.execute(
      'SELECT id, user_id, name, position, properties_json, created_at FROM profiles WHERE user_id = ? ORDER BY position ASC, created_at ASC',
      [userId]
    );
    const [dials] = await db.execute(
      `SELECT d.*
       FROM dials d
       INNER JOIN profiles p ON p.id = d.profile_id
       WHERE p.user_id = ?
       ORDER BY d.position ASC, d.created_at ASC`,
      [userId]
    );

    // Nest dials inside their profile
    const dialsByProfile = {};
    for (const dial of dials) {
      if (!dialsByProfile[dial.profile_id]) dialsByProfile[dial.profile_id] = [];
      dialsByProfile[dial.profile_id].push(dial);
    }

    const result = profiles.map(p => ({
      ...p,
      dials: dialsByProfile[p.id] ?? [],
    }));

    res.json({
      profiles: result,
      settings: userSettings,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch sync state' });
  }
});

/**
 * Returns the profile/dial IDs in a sync payload that already exist but belong
 * to a different user. Those must never be upserted by this user.
 */
async function findForeignIds(conn, userId, profilesPayload) {
  const profileIds = [];
  const dialIds = [];
  for (const profile of profilesPayload) {
    if (profile && typeof profile.id === 'string') profileIds.push(profile.id);
    const dials = Array.isArray(profile?.dials) ? profile.dials : [];
    for (const dial of dials) {
      if (dial && typeof dial.id === 'string') dialIds.push(dial.id);
    }
  }

  const foreignProfileIds = new Set();
  const foreignDialIds = new Set();

  if (profileIds.length > 0) {
    const [rows] = await conn.execute(
      `SELECT id FROM profiles
       WHERE id IN (${profileIds.map(() => '?').join(',')}) AND (user_id IS NULL OR user_id <> ?)`,
      [...profileIds, userId]
    );
    for (const row of rows) foreignProfileIds.add(row.id);
  }

  if (dialIds.length > 0) {
    const [rows] = await conn.execute(
      `SELECT d.id FROM dials d
       INNER JOIN profiles p ON p.id = d.profile_id
       WHERE d.id IN (${dialIds.map(() => '?').join(',')}) AND (p.user_id IS NULL OR p.user_id <> ?)`,
      [...dialIds, userId]
    );
    for (const row of rows) foreignDialIds.add(row.id);
  }

  return { foreignProfileIds, foreignDialIds };
}

// ─── Full-state sync — POST (full replace from extension) ────────────────────
/**
 * Body: Array of profiles, each with an optional `dials` array.
 * [
 *   {
 *     "id": "uuid",
 *     "name": "Work",
 *     "position": 0,
 *     "dials": [
 *       { "id": "uuid", "title": "GitHub", "url": "https://github.com", "position": 0, "icon_path": null }
 *     ]
 *   }
 * ]
 *
 * Strategy: upsert profiles + dials, then delete rows whose IDs were not included.
 * Server-stored icon files for deleted dials are cleaned up.
 */
app.post('/api/sync', async (req, res) => {
  const payload = req.body;
  const userId = req.auth.userId;
  let profilesPayload = [];
  let incomingSettings = null;

  if (Array.isArray(payload)) {
    // Backward-compatible shape from older clients
    profilesPayload = payload;
  } else if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
    if (!Array.isArray(payload.profiles)) {
      return res.status(400).json({ error: 'Body.profiles must be an array' });
    }
    profilesPayload = payload.profiles;
    if (payload.settings !== undefined) {
      if (!payload.settings || typeof payload.settings !== 'object' || Array.isArray(payload.settings)) {
        return res.status(400).json({ error: 'Body.settings must be an object' });
      }
      incomingSettings = payload.settings;
    }
    if (payload.settings_json !== undefined) {
      if (typeof payload.settings_json !== 'string') {
        return res.status(400).json({ error: 'Body.settings_json must be a JSON string' });
      }
      try {
        const parsed = JSON.parse(payload.settings_json);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return res.status(400).json({ error: 'Body.settings_json must encode an object' });
        }
        incomingSettings = { ...(incomingSettings || {}), ...parsed };
      } catch {
        return res.status(400).json({ error: 'Body.settings_json is invalid JSON' });
      }
    }
  } else {
    return res.status(400).json({ error: 'Body must be an array or object with profiles[]' });
  }

  const orphanIconPaths = [];
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    // IDs come from the client, so any that already belong to another user
    // must be skipped — otherwise an upsert would move that user's rows here.
    const { foreignProfileIds, foreignDialIds } = await findForeignIds(conn, userId, profilesPayload);

    const incomingProfileIds = [];
    const incomingDialIds    = [];

    for (const profile of profilesPayload) {
      if (!profile.id || typeof profile.id !== 'string') continue;
      if (!profile.name || typeof profile.name !== 'string') continue;
      if (foreignProfileIds.has(profile.id)) continue;

      incomingProfileIds.push(profile.id);

      let profileProperties = {};
      if (profile.properties && typeof profile.properties === 'object' && !Array.isArray(profile.properties)) {
        profileProperties = { ...profile.properties };
      }
      if (typeof profile.properties_json === 'string' && profile.properties_json.trim()) {
        try {
          const parsed = JSON.parse(profile.properties_json);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            profileProperties = { ...profileProperties, ...parsed };
          }
        } catch {
          // Ignore malformed JSON and keep parsed object from properties.
        }
      }
      const profilePropertiesJson = JSON.stringify(profileProperties);

      // Upsert profile (an update never changes who owns it)
      await conn.execute(
        `INSERT INTO profiles (id, user_id, name, position, properties_json)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           name = VALUES(name),
           position = VALUES(position),
           properties_json = VALUES(properties_json)`,
        [profile.id, userId, profile.name.trim().slice(0, 100), Number(profile.position) || 0, profilePropertiesJson]
      );

      const dials = Array.isArray(profile.dials) ? profile.dials : [];
      for (const dial of dials) {
        if (!dial.id || typeof dial.id !== 'string') continue;
        if (!dial.url || typeof dial.url !== 'string') continue;
        if (foreignDialIds.has(dial.id)) continue;

        // Basic URL validation
        let cleanUrl;
        try {
          const u = new URL(dial.url);
          if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
          cleanUrl = u.href;
        } catch {
          continue;
        }

        incomingDialIds.push(dial.id);

        let settingsObj = {};
        if (dial.settings && typeof dial.settings === 'object' && !Array.isArray(dial.settings)) {
          settingsObj = { ...dial.settings };
        }
        if (typeof dial.settings_json === 'string' && dial.settings_json.trim()) {
          try {
            const parsed = JSON.parse(dial.settings_json);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              settingsObj = { ...settingsObj, ...parsed };
            }
          } catch {
            // Ignore invalid JSON from client and keep other settings.
          }
        }
        if (typeof dial.icon_bg === 'string' && dial.icon_bg) {
          settingsObj.icon_bg = dial.icon_bg;
        }
        const settingsJson = JSON.stringify(settingsObj);

        // icon_path is only ever set by the icon upload route, never by sync:
        // a client-chosen path could point at (and later delete) another user's file.
        await conn.execute(
          `INSERT INTO dials (id, profile_id, title, url, position, settings_json)
           VALUES (?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             profile_id = VALUES(profile_id),
             title      = VALUES(title),
             url        = VALUES(url),
             position   = VALUES(position),
             settings_json = VALUES(settings_json)`,
          [
            dial.id,
            profile.id,
            (dial.title ?? '').toString().trim().slice(0, 200),
            cleanUrl,
            Number(dial.position) || 0,
            settingsJson,
          ]
        );
      }
    }

    // Delete this user's dials not in the incoming payload (icon files go after commit)
    const keepDialsClause = incomingDialIds.length > 0
      ? ` AND d.id NOT IN (${incomingDialIds.map(() => '?').join(',')})`
      : '';
    const [orphanDials] = await conn.execute(
      `SELECT d.id, d.icon_path
       FROM dials d
       INNER JOIN profiles p ON p.id = d.profile_id
       WHERE p.user_id = ?${keepDialsClause}`,
      [userId, ...incomingDialIds]
    );
    await conn.execute(
      `DELETE d
       FROM dials d
       INNER JOIN profiles p ON p.id = d.profile_id
       WHERE p.user_id = ?${keepDialsClause}`,
      [userId, ...incomingDialIds]
    );
    orphanIconPaths.push(...orphanDials.map(d => d.icon_path).filter(Boolean));

    // Delete profiles not in the incoming payload
    if (incomingProfileIds.length > 0) {
      const placeholders = incomingProfileIds.map(() => '?').join(',');
      await conn.execute(
        `DELETE FROM profiles WHERE user_id = ? AND id NOT IN (${placeholders})`,
        [userId, ...incomingProfileIds]
      );
    } else {
      await conn.execute('DELETE FROM profiles WHERE user_id = ?', [userId]);
    }

    if (incomingSettings && typeof incomingSettings === 'object' && !Array.isArray(incomingSettings)) {
      await conn.execute(
        'UPDATE users SET settings_json = ? WHERE id = ?',
        [JSON.stringify(incomingSettings), userId]
      );
    }

    await conn.commit();
    for (const iconPath of orphanIconPaths) safeDeleteUpload(iconPath);
    res.status(204).end();
  } catch (err) {
    await conn.rollback();
    console.error(err);
    res.status(500).json({ error: 'Sync failed' });
  } finally {
    conn.release();
  }
});

// ─── Health check ─────────────────────────────────────────────────────────────
app.get('/health', (req, res) => res.json({ ok: true }));

// ─── Global error handler ─────────────────────────────────────────────────────
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err.message);
  res.status(500).json({ error: 'Internal server error' });
});

// ─── Startup ──────────────────────────────────────────────────────────────────
async function ensureSchema() {
  await db.execute(
    `CREATE TABLE IF NOT EXISTS users (
      id VARCHAR(36) NOT NULL,
      username VARCHAR(100) NOT NULL,
      email VARCHAR(255) NULL,
      password_hash VARCHAR(255) NOT NULL,
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      is_admin TINYINT(1) NOT NULL DEFAULT 0,
      settings_json LONGTEXT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uq_users_username (username),
      UNIQUE KEY uq_users_email (email)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );

  await db.execute(
    `CREATE TABLE IF NOT EXISTS profiles (
      id VARCHAR(36) NOT NULL,
      user_id VARCHAR(36) NULL,
      name VARCHAR(100) NOT NULL,
      position INT NOT NULL DEFAULT 0,
      properties_json LONGTEXT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );

  await db.execute(
    `CREATE TABLE IF NOT EXISTS server_settings (
      id TINYINT(1) NOT NULL DEFAULT 1,
      registration_enabled TINYINT(1) NOT NULL DEFAULT 1,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );
  await db.execute('INSERT IGNORE INTO server_settings (id, registration_enabled) VALUES (1, 1)');

  await db.execute(
    `CREATE TABLE IF NOT EXISTS sessions (
      id VARCHAR(36) NOT NULL,
      user_id VARCHAR(36) NOT NULL,
      token_hash CHAR(64) NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      expires_at DATETIME NOT NULL,
      last_used_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      revoked_at DATETIME NULL,
      PRIMARY KEY (id),
      UNIQUE KEY uq_sessions_token_hash (token_hash),
      KEY idx_sessions_user_id (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );

  const [sessionsFkRows] = await db.execute(
    `SELECT CONSTRAINT_NAME
     FROM INFORMATION_SCHEMA.REFERENTIAL_CONSTRAINTS
     WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'sessions' AND CONSTRAINT_NAME = 'fk_sessions_user'`
  );
  if (sessionsFkRows.length === 0) {
    try {
      await db.execute(
        `ALTER TABLE sessions
         ADD CONSTRAINT fk_sessions_user
         FOREIGN KEY (user_id) REFERENCES users(id)
         ON DELETE CASCADE ON UPDATE CASCADE`
      );
    } catch (err) {
      console.warn('Could not add fk_sessions_user yet:', err.message);
    }
  }

  await db.execute(
    `CREATE TABLE IF NOT EXISTS dials (
      id VARCHAR(36) NOT NULL,
      profile_id VARCHAR(36) NOT NULL,
      title VARCHAR(200) NOT NULL DEFAULT '',
      url VARCHAR(2048) NOT NULL,
      position INT NOT NULL DEFAULT 0,
      icon_path VARCHAR(512) NULL,
      settings_json LONGTEXT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );

  const [columns] = await db.execute(
    `SELECT COLUMN_NAME
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'profiles' AND COLUMN_NAME = 'user_id'`
  );

  if (columns.length === 0) {
    await db.execute('ALTER TABLE profiles ADD COLUMN user_id VARCHAR(36) NULL AFTER id');
  }

  const [userSettingsColumns] = await db.execute(
    `SELECT COLUMN_NAME
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'settings_json'`
  );
  if (userSettingsColumns.length === 0) {
    await db.execute('ALTER TABLE users ADD COLUMN settings_json LONGTEXT NULL AFTER is_active');
  }

  const [userIsAdminColumns] = await db.execute(
    `SELECT COLUMN_NAME
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'is_admin'`
  );
  if (userIsAdminColumns.length === 0) {
    await db.execute('ALTER TABLE users ADD COLUMN is_admin TINYINT(1) NOT NULL DEFAULT 0 AFTER is_active');
  }

  const [userEmailColumns] = await db.execute(
    `SELECT COLUMN_NAME
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'email'`
  );
  if (userEmailColumns.length === 0) {
    await db.execute('ALTER TABLE users ADD COLUMN email VARCHAR(255) NULL AFTER username');
    await db.execute('ALTER TABLE users ADD UNIQUE KEY uq_users_email (email)');
  }

  await db.execute(
    `CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id VARCHAR(36) NOT NULL,
      user_id VARCHAR(36) NOT NULL,
      token_hash CHAR(64) NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      expires_at DATETIME NOT NULL,
      used_at DATETIME NULL,
      PRIMARY KEY (id),
      UNIQUE KEY uq_reset_token_hash (token_hash),
      KEY idx_reset_user_id (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );

  const [resetFkRows] = await db.execute(
    `SELECT CONSTRAINT_NAME
     FROM INFORMATION_SCHEMA.REFERENTIAL_CONSTRAINTS
     WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'password_reset_tokens' AND CONSTRAINT_NAME = 'fk_reset_user'`
  );
  if (resetFkRows.length === 0) {
    try {
      await db.execute(
        `ALTER TABLE password_reset_tokens
         ADD CONSTRAINT fk_reset_user
         FOREIGN KEY (user_id) REFERENCES users(id)
         ON DELETE CASCADE ON UPDATE CASCADE`
      );
    } catch (err) {
      console.warn('Could not add fk_reset_user yet:', err.message);
    }
  }

  const [profileIndexRows] = await db.execute(
    `SELECT INDEX_NAME
     FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'profiles' AND INDEX_NAME = 'idx_profiles_user'`
  );
  if (profileIndexRows.length === 0) {
    await db.execute('CREATE INDEX idx_profiles_user ON profiles(user_id)');
  }

  const [profilePositionIndexRows] = await db.execute(
    `SELECT INDEX_NAME
     FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'profiles' AND INDEX_NAME = 'idx_profiles_user_position'`
  );
  if (profilePositionIndexRows.length === 0) {
    await db.execute('CREATE INDEX idx_profiles_user_position ON profiles(user_id, position, created_at)');
  }

  const [profilePropertiesColumns] = await db.execute(
    `SELECT COLUMN_NAME
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'profiles' AND COLUMN_NAME = 'properties_json'`
  );
  if (profilePropertiesColumns.length === 0) {
    await db.execute('ALTER TABLE profiles ADD COLUMN properties_json LONGTEXT NULL AFTER position');
  }

  const [dialSettingsColumns] = await db.execute(
    `SELECT COLUMN_NAME
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'dials' AND COLUMN_NAME = 'settings_json'`
  );
  if (dialSettingsColumns.length === 0) {
    await db.execute('ALTER TABLE dials ADD COLUMN settings_json LONGTEXT NULL AFTER icon_path');
  }

  const [dialPositionIndexRows] = await db.execute(
    `SELECT INDEX_NAME
     FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'dials' AND INDEX_NAME = 'idx_dials_profile_position'`
  );
  if (dialPositionIndexRows.length === 0) {
    await db.execute('CREATE INDEX idx_dials_profile_position ON dials(profile_id, position, created_at)');
  }

  const [dialFkRows] = await db.execute(
    `SELECT CONSTRAINT_NAME
     FROM INFORMATION_SCHEMA.REFERENTIAL_CONSTRAINTS
     WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'dials' AND CONSTRAINT_NAME = 'fk_dials_profile'`
  );
  if (dialFkRows.length === 0) {
    try {
      await db.execute(
        `ALTER TABLE dials
         ADD CONSTRAINT fk_dials_profile
         FOREIGN KEY (profile_id) REFERENCES profiles(id)
         ON DELETE CASCADE ON UPDATE CASCADE`
      );
    } catch (err) {
      console.warn('Could not add fk_dials_profile yet:', err.message);
    }
  }

  const [fkRows] = await db.execute(
    `SELECT CONSTRAINT_NAME
     FROM INFORMATION_SCHEMA.REFERENTIAL_CONSTRAINTS
     WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'profiles' AND CONSTRAINT_NAME = 'fk_profiles_user'`
  );
  if (fkRows.length === 0) {
    try {
      await db.execute(
        `ALTER TABLE profiles
         ADD CONSTRAINT fk_profiles_user
         FOREIGN KEY (user_id) REFERENCES users(id)
         ON DELETE CASCADE ON UPDATE CASCADE`
      );
    } catch (err) {
      console.warn('Could not add fk_profiles_user yet:', err.message);
    }
  }
}

async function addColumnIfMissing(table, column, definition) {
  const [rows] = await db.execute(
    `SELECT COLUMN_NAME
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column]
  );
  if (rows.length === 0) {
    await db.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

// ─── Multi-factor auth (TOTP, recovery codes, passkeys, login challenges) ────
async function ensureMfaSchema() {
  await addColumnIfMissing('users', 'totp_secret', 'VARCHAR(64) NULL AFTER password_hash');
  await addColumnIfMissing('users', 'totp_enabled', 'TINYINT(1) NOT NULL DEFAULT 0 AFTER totp_secret');
  await addColumnIfMissing('users', 'totp_last_step', 'BIGINT NULL AFTER totp_enabled');

  await db.execute(
    `CREATE TABLE IF NOT EXISTS mfa_recovery_codes (
      id VARCHAR(36) NOT NULL,
      user_id VARCHAR(36) NOT NULL,
      code_hash CHAR(64) NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      used_at DATETIME NULL,
      PRIMARY KEY (id),
      KEY idx_recovery_user_hash (user_id, code_hash),
      CONSTRAINT fk_recovery_user FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );

  await db.execute(
    `CREATE TABLE IF NOT EXISTS webauthn_credentials (
      id VARCHAR(36) NOT NULL,
      user_id VARCHAR(36) NOT NULL,
      credential_id VARCHAR(512) NOT NULL,
      public_key TEXT NOT NULL,
      counter BIGINT NOT NULL DEFAULT 0,
      transports VARCHAR(255) NULL,
      name VARCHAR(100) NOT NULL DEFAULT 'Passkey',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      last_used_at DATETIME NULL,
      PRIMARY KEY (id),
      UNIQUE KEY uq_webauthn_credential_id (credential_id),
      KEY idx_webauthn_user (user_id),
      CONSTRAINT fk_webauthn_user FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );

  await db.execute(
    `CREATE TABLE IF NOT EXISTS auth_challenges (
      id VARCHAR(36) NOT NULL,
      kind VARCHAR(32) NOT NULL,
      user_id VARCHAR(36) NULL,
      token_hash CHAR(64) NOT NULL,
      challenge VARCHAR(255) NULL,
      data VARCHAR(255) NULL,
      attempts INT NOT NULL DEFAULT 0,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      expires_at DATETIME NOT NULL,
      used_at DATETIME NULL,
      PRIMARY KEY (id),
      UNIQUE KEY uq_auth_challenges_token_hash (token_hash),
      KEY idx_auth_challenges_expires (expires_at),
      CONSTRAINT fk_auth_challenges_user FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );
}

async function seedInitialUser() {
  const username = (process.env.SYNC_DEFAULT_USERNAME || '').trim();
  const password = process.env.SYNC_DEFAULT_PASSWORD || '';
  if (!username || !password) return;

  try {
    const [rows] = await db.execute('SELECT id, is_admin FROM users WHERE username = ? LIMIT 1', [username]);
    if (rows.length > 0) {
      if (!rows[0].is_admin) {
        await db.execute('UPDATE users SET is_admin = 1 WHERE id = ?', [rows[0].id]);
        console.log(`Promoted default sync user to admin: ${username}`);
      }
      return;
    }
    await db.execute(
      'INSERT INTO users (id, username, password_hash, is_active, is_admin) VALUES (?, ?, ?, 1, 1)',
      [uuidv4(), username, await hashPassword(password)]
    );
    console.log(`Seeded default sync user (admin): ${username}`);
  } catch (err) {
    console.warn('Could not seed default user (ensure users table exists):', err.message);
  }
}

async function backfillLegacyProfilesToDefaultUser() {
  const username = (process.env.SYNC_DEFAULT_USERNAME || '').trim();
  if (!username) return;

  const [rows] = await db.execute('SELECT id FROM users WHERE username = ? LIMIT 1', [username]);
  if (rows.length === 0) return;

  const userId = rows[0].id;
  await db.execute('UPDATE profiles SET user_id = ? WHERE user_id IS NULL OR user_id = ""', [userId]);

  try {
    await db.execute('ALTER TABLE profiles MODIFY COLUMN user_id VARCHAR(36) NOT NULL');
  } catch (err) {
    console.warn('Could not enforce NOT NULL on profiles.user_id:', err.message);
  }
}

let serverInstance = null;

function validateRuntimeConfig() {
  if (!Number.isInteger(PORT) || PORT <= 0 || PORT > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535');
  }
  if (process.env.SMTP_HOST && process.env.SMTP_FROM && !(process.env.PUBLIC_URL || '').trim()) {
    console.warn('WARNING: SMTP is configured but PUBLIC_URL is not set — password-reset emails will not be sent until PUBLIC_URL is set.');
  }
}

async function startServer() {
  validateRuntimeConfig();
  await ensureSchema();
  await ensureMfaSchema();
  await seedInitialUser();
  await backfillLegacyProfilesToDefaultUser();

  await new Promise((resolve, reject) => {
    serverInstance = app.listen(PORT, () => {
      console.log(`Browser Dials server listening on port ${PORT}`);
      resolve();
    });
    serverInstance.once('error', reject);
  });

  return serverInstance;
}

async function stopServer() {
  if (!serverInstance) return;
  await new Promise((resolve, reject) => {
    serverInstance.close(err => (err ? reject(err) : resolve()));
  });
  serverInstance = null;
}

function installSignalHandlers() {
  const shutdown = async (signal) => {
    try {
      console.log(`Received ${signal}, shutting down...`);
      await stopServer();
      await db.end();
      process.exit(0);
    } catch (err) {
      console.error('Shutdown error:', err.message);
      process.exit(1);
    }
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

if (require.main === module) {
  installSignalHandlers();
  startServer().catch((err) => {
    console.error('Startup failed:', err.message);
    process.exit(1);
  });
}

module.exports = app;
module.exports.startServer = startServer;
module.exports.stopServer = stopServer;

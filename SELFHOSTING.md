# Self-Hosting Browser Dials

This is the single, authoritative guide to running your own Browser Dials sync server. It consolidates and supersedes the setup instructions scattered across `README.md`, `DEPLOYMENT.md`, `DOCKER.md`, and `examples/README.md` — those files still exist for reference but this page is kept current.

## Contents

- [How it fits together](#how-it-fits-together)
- [Requirements](#requirements)
- [Quick start (Docker)](#quick-start-docker)
- [Production deployment (Docker + nginx + SSL)](#production-deployment-docker--nginx--ssl)
- [Manual setup (no Docker)](#manual-setup-no-docker)
- [Configuration reference](#configuration-reference)
- [Creating users and admins](#creating-users-and-admins)
- [Authentication model](#authentication-model)
- [The account portal](#the-account-portal)
- [Connecting the extension](#connecting-the-extension)
- [Database](#database)
- [Common operations](#common-operations)
- [Troubleshooting](#troubleshooting)
- [Security notes](#security-notes)
- [Upgrading from an older version](#upgrading-from-an-older-version)

## How it fits together

Self-hosting Browser Dials means running one thing: a Node.js/Express server (`server/`) backed by MariaDB/MySQL. It serves three things on one port (`3737` by default):

- **The sync API** (`/api/...`) — what the browser extension talks to.
- **The account portal** (`/portal/`) — a browser-based UI for registering, logging in, managing your account, and (for admins) managing users and server settings. `/` redirects here.
- **Uploaded dial icons** (`/uploads/...`).

The extension itself needs no server — "Local only" mode works fully offline. You only need to self-host if you want to sync dials across multiple browsers/devices.

## Requirements

- Docker 20+ and Docker Compose 2.0+ (recommended path), **or** Node.js 20+ and a MariaDB/MySQL server for a manual install.
- A domain name and reverse proxy (nginx example included) if you want this reachable over the public internet with HTTPS — the server itself does not terminate TLS.
- Optionally, SMTP credentials if you want the "forgot password" flow to actually send emails (see [Configuration reference](#configuration-reference)).

## Quick start (Docker)

For local development, testing, or a small single-user/family deployment.

```bash
# From the repo root
cp .env.docker .env
# Edit .env — at minimum set DB_PASS and DB_ROOT_PASS to real passwords
docker-compose up -d
```

Or with the platform helper scripts (same result, plus some validation):

```bash
# Windows
.\docker-setup.bat

# Linux/macOS
chmod +x docker-setup.sh && ./docker-setup.sh
```

Or using the published image and example configs instead of building from source:

```bash
cp examples/docker-compose.simple.yml docker-compose.yml
cp examples/.env.simple .env
# Edit .env with your passwords
docker-compose up -d
```

Then create your first account (see [Creating users and admins](#creating-users-and-admins)) and confirm it's up:

```bash
curl http://localhost:3737/health
# {"ok":true}
```

Open `http://localhost:3737/` in a browser to see the account portal.

## Production deployment (Docker + nginx + SSL)

For a deployment reachable over the public internet. This adds an nginx reverse proxy in front of the server for TLS termination, security headers, and rate limiting, and keeps the database and app server off any exposed port.

```bash
cp examples/docker-compose.production.yml docker-compose.yml
cp examples/.env.production .env
# Generate strong secrets for each password:
openssl rand -base64 32
# Edit .env with the generated secrets and your PUBLIC_URL/domain
chmod 600 .env

# Get SSL certs (Let's Encrypt example) and place them at ./certs/fullchain.pem + ./certs/privkey.pem
certbot certonly --manual -d your-domain.com

# Point nginx at your domain
sed -i 's/your-domain.com/your-actual-domain.com/g' examples/nginx.conf
cp examples/nginx.conf nginx.conf

docker-compose up -d
```

`examples/nginx.conf` already includes HSTS/security headers, gzip, and rate limiting on `/api/` and the icon-upload endpoint. Verify it's live:

```bash
curl https://your-domain.com/health
```

For orchestrated environments (Swarm/Kubernetes), adapt `examples/docker-compose.production.yml`: drop the `build`/`container_name` fields, use the published image, and move secrets into your orchestrator's secret store instead of `.env`.

## Manual setup (no Docker)

```bash
cd server
npm install

# Point at your own MariaDB/MySQL instance
cp ../.env.docker .env
# Edit .env: DB_HOST, DB_USER, DB_PASS, DB_NAME, etc.

# Load the schema
mysql -u root -p browser_dials < schema.sql

npm start
# or, for auto-reload during development:
npm run dev
```

The server creates/migrates any tables it needs on boot (`ensureSchema()` in `index.js`) — running `schema.sql` first is the fast path for a brand-new database, but isn't strictly required.

## Configuration reference

All variables live in `.env` at the repo root (Docker) or `server/.env` (manual setup). See `.env.docker` for a template, or `examples/.env.simple` / `examples/.env.production` for pre-filled scenarios.

| Variable | Default | Description |
|---|---|---|
| `NODE_ENV` | `production` | Node environment |
| `PORT` / `SERVER_PORT` | `3737` | HTTP port the server listens on (`PORT` inside the container, `SERVER_PORT` for the host-side mapping in compose) |
| `DB_HOST` | `db` (Docker) / `localhost` | Database hostname |
| `DB_PORT` | `3306` | Database port |
| `DB_USER` | `browser_dials` | Database user |
| `DB_PASS` | *(required)* | Database password |
| `DB_NAME` | `browser_dials` | Database name |
| `DB_ROOT_PASS` | *(required, Docker only)* | MariaDB root password, used to provision the app database on first boot |
| `SYNC_DEFAULT_USERNAME` / `SYNC_DEFAULT_PASSWORD` | *(optional)* | Seeds a bootstrap account on first boot and promotes it to admin — the easiest way to get your first login without touching the CLI |
| `PUBLIC_URL` | *(required when SMTP is set)* | Public base URL used to build links in password-reset emails, e.g. `https://dials.example.com`. **If SMTP is configured and this is empty, reset emails are not sent** (the server logs a warning) — building links from the request's `Host` header would let an attacker email users a reset link pointing at their own site. Without SMTP, the logged reset URL falls back to the request host |
| `WEBAUTHN_RP_ID` | *(host of `PUBLIC_URL`)* | Domain passkeys are bound to. Defaults to the hostname of `PUBLIC_URL` (or of the address the portal was opened at when `PUBLIC_URL` is unset). Only set it to use a parent domain, e.g. `example.com` for a portal at `dials.example.com`. **Changing it later invalidates every registered passkey** |
| `WEBAUTHN_RP_NAME` | `Browser Dials` | Name shown in passkey prompts and as the issuer in authenticator apps |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` / `SMTP_SECURE` | *(optional)* | Outgoing mail for password-reset emails. If `SMTP_HOST`/`SMTP_FROM` are left blank, reset emails aren't sent — the server logs the reset URL instead, so self-service reset still "works" via the server logs |
| `TRUST_PROXY` | `1` | How many reverse-proxy hops to trust for `X-Forwarded-*` headers (client IP, protocol, host). Keep `1` behind a single nginx/Caddy/Traefik. **Set `false` if the server is exposed directly**, otherwise clients can fake their IP and bypass login rate limits. Also accepts Express values like `loopback` or a subnet |
| `ALLOWED_EXTENSION_IDS` | *(any)* | Comma-separated Chrome extension IDs allowed to call the API. Empty allows any `chrome-extension://` origin (handy for unpacked installs); set it to your installed extension's ID to lock it down |
| `DEBUG_HTTP` | *(off)* | Set to `1` to include (password-masked) request bodies in the HTTP log. Off by default because sync bodies contain every saved URL |
| `EXTRA_ALLOWED_ORIGINS` | *(none)* | Comma-separated list of extra origins allowed to call the API. The extension (`chrome-extension://...`), `localhost`/`127.0.0.1`, and the server's own origin (so the portal always works, regardless of what host/IP/domain it's reachable at — including behind a reverse proxy, see below) are already allowed — you only need this for a genuinely separate frontend domain calling the API |

There is no `API_KEY` anymore — see [Upgrading from an older version](#upgrading-from-an-older-version) if you're coming from a deployment that had one.

## Creating users and admins

Three ways to get an account:

1. **Bootstrap via env vars** (simplest): set `SYNC_DEFAULT_USERNAME`/`SYNC_DEFAULT_PASSWORD` in `.env` before first boot. This account is created (or promoted, if it already exists) as an **admin** automatically.
2. **CLI script**, useful for adding more accounts without going through the registration flow:
   ```bash
   docker-compose exec server node scripts/create-user.js <username> <password>
   # add --admin to make them an admin
   docker-compose exec server node scripts/create-user.js <username> <password> --admin
   ```
   (Manual/non-Docker install: run the same command from inside `server/`.)
3. **Self-service registration** via the extension or the [account portal](#the-account-portal) — requires a username, email, and password, and only works if registration is currently open (admins can toggle this — see below).

## Authentication model

Login (`POST /api/auth/login`) exchanges a username + password for a session token, returned in the response body and sent back on every subsequent request as the `X-Sync-Token` header. Sessions are stored server-side (hashed, never the raw token) with a 30-day sliding expiry, and can be individually revoked from the account portal's Account tab ("Active sessions" → "Log out") or all at once ("Log out everywhere").

Passwords are hashed with PBKDF2-SHA256 (120,000 iterations) and never stored or logged in plaintext.

**Registration** requires an email address and can be turned on/off server-wide by an admin — from the portal's Admin tab, or directly:
```bash
# after logging in as an admin and capturing the token from the login response
curl -X PATCH https://your-domain.com/api/admin/settings \
  -H "Content-Type: application/json" \
  -H "X-Sync-Token: $TOKEN" \
  -d '{"registration_enabled": false}'
```

**Forgot password**: `POST /api/auth/forgot-password` with an email always responds success (it never reveals whether that email is registered, to avoid leaking account existence). If it matches an active account, a single-use, 1-hour-expiry reset link is emailed via the SMTP settings above; without SMTP configured, the reset URL is written to the server logs instead so you can hand it to the user manually. The link opens `/portal/reset-password.html?token=...`, which posts to `POST /api/auth/reset-password` and revokes all of that user's existing sessions once the password changes.

### Two-factor authentication

Users can turn on a second factor from the portal's **Account → Two-factor authentication** section (re-entering their password):

- **Authenticator app (TOTP)** — any RFC 6238 app (Google Authenticator, 1Password, Aegis, …). Works for both portal and extension logins.
- **Passkeys** — security keys, Touch ID / Windows Hello, phone passkeys. Usable as the second factor *or* on their own via **Sign in with a passkey** on the portal's login screen. Passkeys need the portal served over **HTTPS** (or `localhost`) at a stable address, so set `PUBLIC_URL` in production; they aren't offered on plain-HTTP LAN addresses.
- **Recovery codes** — 10 single-use codes, issued when the first factor is added and shown once. They can be regenerated at any time.

With a second factor enabled, `POST /api/auth/login` answers `401 { code: "MFA_REQUIRED", mfa_ticket, methods }` instead of a token, and the login finishes with `POST /api/auth/mfa/verify` (TOTP or recovery code) or the `/api/auth/webauthn/authenticate/*` passkey endpoints. Tickets expire after 5 minutes and lock after 5 wrong codes. A password reset does **not** remove the second factor.

**Extension + passkeys:** a passkey belongs to the server's domain, so the extension's settings page can't use one directly. Its **Sign in via browser** button opens the portal in a new tab, where you sign in with any method and approve the extension. The portal hands back a one-time code bound to a PKCE challenge only that extension page knows, and the extension swaps it for its own session. Accounts with an authenticator app can also just type the code into the extension.

**Locked out?** An admin can use **Reset 2FA** on the user in the portal's Admin tab. That removes all of the user's factors and recovery codes and logs them out everywhere, so check who is asking before you do it.

## The account portal

Visit `/` (or `/portal/`) on your server. It's a small, dependency-free HTML/CSS/JS app served by the same process — no separate build or deploy step.

- **Logged out**: username/password login, with a "Create one" link (only shown if registration is open) and a "Forgot your password?" link.
- **Dashboard**: server health, your own profile/dial counts.
- **Account**: view/update your email, change your password, see and revoke active sessions, log out everywhere, and delete your account (requires re-entering your current password).
- **My Data**: a read-only tree of your synced profiles and dials — editing still happens in the extension.
- **Admin** (only visible to admins): server-wide stats, the registration on/off toggle, and a user table to enable/disable, promote/demote, or delete other accounts. Admins can't act on their own account here (use the Account tab instead), and the server refuses to demote or delete the last remaining admin.

## Connecting the extension

1. Open the Browser Dials extension settings (toolbar icon, or the Settings link on the new-tab page).
2. Open the **Sync** tab and choose **Sync with my server**.
3. Enter your **Server URL** (e.g. `https://your-domain.com`).
4. Enter your username and password and click **Sign in**, or switch to **Create account** if registration is open. With a passkey, use **Sign in via browser**.
5. Optionally click **Test connection** to check the server.

The extension never asks for an API key — that concept doesn't exist anymore (see below).

## Database

MariaDB 11.4 (Alpine) is the tested/recommended engine; any MySQL-compatible database works. Tables (see `server/schema.sql`): `users`, `sessions`, `password_reset_tokens`, `profiles`, `dials`, `server_settings`. Foreign keys cascade deletes (deleting a user removes their profiles, dials, sessions, and pending reset tokens).

Backups:
```bash
docker-compose exec db mysqldump -u browser_dials -p browser_dials > backup.sql
```

Restore by piping that file back into `mysql` against a fresh database, or mount it as `/docker-entrypoint-initdb.d/` on a clean volume.

## Common operations

```bash
docker-compose logs -f server        # tail server logs
docker-compose logs -f               # tail everything
docker-compose ps                    # container + health status
docker-compose restart server        # restart just the app
docker-compose down                  # stop everything, keep data
docker-compose down -v               # stop everything, DELETE volumes (data loss)
docker-compose exec db mysql -u browser_dials -p browser_dials   # DB console
docker-compose exec server sh        # shell inside the server container
docker-compose build --no-cache && docker-compose up -d          # rebuild after code changes
```

## Troubleshooting

**Containers won't start** — `docker-compose logs` and look for a port conflict (change `SERVER_PORT`/`DB_PORT` in `.env`) or a Docker resource limit.

**Server can't reach the database** — MariaDB can take 10–15 seconds to initialize on a first boot; `docker-compose restart server` once the `db` container reports healthy (`docker-compose ps`).

**`docker-compose ps` shows the server as unhealthy** — if you're on an older checkout, the Docker healthcheck may still be pointing at `/api/sync` (an authenticated endpoint that always 401s without a session, so `curl -f` sees it as a permanent failure). This repo's `Dockerfile` and example compose files now point at `/health` instead; pull the latest and rebuild if you still see this.

**Registration/login fails with "Registration is currently disabled"** — an admin turned it off (or it's the default-on state on a brand-new server that somehow got flipped). Log in as an admin and re-enable it from the portal's Admin tab, or via the CLI curl example under [Authentication model](#authentication-model).

**Forgot-password emails never arrive** — check `SMTP_*` are all set correctly, and check the server logs; if `SMTP_HOST`/`SMTP_FROM` are unset, this is expected — the reset URL is logged instead of emailed.

**Server logs `Unhandled error: CORS: origin not allowed` and the portal can't log in / sync fails with no request even hitting your routes** — the request's `Origin` header didn't match the allowlist. The portal's own origin is always allowed (whatever host/IP/domain the server is reachable at), including behind a reverse proxy — the server trusts one proxy hop by default (`TRUST_PROXY=1`) so it correctly sees `https://your-domain.com` via nginx's `X-Forwarded-Proto` header rather than the plain-HTTP connection between nginx and the server. This means **you don't need to add anything to `EXTRA_ALLOWED_ORIGINS` for the portal behind `examples/nginx.conf`** — it already sends `X-Forwarded-Proto`/forwards the original `Host` header, which is exactly what the self-origin check needs. Only add an origin there if you're calling the API from a genuinely separate frontend domain, or if your reverse proxy is more than one hop away from the server (set `TRUST_PROXY` to the number of hops). If you still see this after upgrading, rebuild/restart the server — the fix requires the latest code.

**SSL certificate issues (production)** — confirm `./certs/fullchain.pem` and `./certs/privkey.pem` exist and are readable, and check expiry: `openssl x509 -in certs/fullchain.pem -text -noout | grep -A2 Validity`.

## Security notes

- Use a reverse proxy with TLS for anything reachable outside your own machine — the server does not terminate HTTPS itself.
- The forgot-password endpoint has no rate limiting today; if you're exposed to the public internet, put nginx's rate limiting (already configured in `examples/nginx.conf`) or an equivalent in front of it.
- Session tokens are bearer credentials — treat `X-Sync-Token` like a password in transit. This is another reason to always deploy behind TLS.
- Only admins can disable/delete other accounts or toggle registration; the server enforces that the last remaining admin can't be demoted or deleted, so you can't lock yourself out entirely by accident.

## Upgrading from an older version

If you're upgrading a deployment that predates the account portal:

- The shared `API_KEY` config value and the `Authorization: Bearer` header are gone. Auth is now purely session-token-based: log in via `/api/auth/login` (or the portal), and the extension/portal use the returned `X-Sync-Token` from then on. Remove `API_KEY` from your `.env` — it's simply ignored if left in.
- You can optionally drop the now-unused `api_keys` table (`DROP TABLE api_keys;`) — this isn't done automatically, since dropping tables on boot is unsafe.
- Existing accounts get a `NULL` email until they set one from the portal's Account tab — email is only required for *new* registrations, and it's required to use the forgot-password flow.
- The server auto-migrates its schema on boot (`ensureSchema()`), so simply pulling the latest image/code and restarting is enough — no manual `ALTER TABLE` needed.

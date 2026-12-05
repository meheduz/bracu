# Security review (OWASP ASVS 4.0.3, Level 2)

Reviewed at the end of Phase 9 against the ASVS Level 2 chapters that apply to this system. Each row says how the
requirement is met, or why it is not. "Deviation" rows are accepted decisions that need sign-off from the project
owner; "Open" rows are work still to do.

## V1 Architecture

| Area | Status | How |
|---|---|---|
| Trust boundaries | Met | Browser → Caddy (TLS) → Next.js and FastAPI on a private Docker network → Supabase Postgres over TLS (`sslmode=require`). The app's tables live in the `krishi` schema, which Supabase's Data API does not expose and its `anon`/`authenticated` roles cannot use (verified). Supabase Auth and Storage are not used. |
| Access control in one place | Met | Every route goes through `require(permission)`; area scoping through `scope_area_ids` / `get_case` (`app/core/permissions.py`). |
| Secrets out of code | Met | All secrets come from `infra/.env` (not committed). The API refuses to start in production with a JWT secret under 32 characters. |
| Background work separated | Met | Scheduled jobs run in the `worker` container under a Postgres advisory lock, not in request handlers. |

## V2 Authentication

| Area | Status | How |
|---|---|---|
| Password storage | Met | Argon2id (`argon2-cffi` defaults). |
| Staff password policy | Met | At least 12 characters, at least 4 distinct characters, a block list of common passwords, maximum 128. No composition rules or forced rotation (ASVS 2.1.9, 2.1.10). |
| Brute force | Met | 5 failed attempts per address and account in 5 minutes, and 20 per account across all addresses in 30 minutes, then HTTP 429. Successful logins never count. Failed logins are audited. |
| Farmer PIN | **Deviation** | Farmers sign in with phone + 4-digit PIN set by their officer. ASVS 2.1.1 asks for 12+ characters. Accepted because the users are farmers on basic phones; mitigated by the per-account lockout above (at most 20 guesses per 30 minutes from anywhere, so a 4-digit PIN takes on average over 8 days of continuous guessing, which the audit log shows), farmer accounts can only see and report on their own cases, and officers can reset a PIN. |
| Multi-factor authentication | **Open** | Not implemented. Recommended for super admin and admin accounts before national roll-out (TOTP). |
| Credential recovery | Met | No self-service reset (no email or SMS channel yet); an admin resets, and the user must change the password at next login. |

## V3 Session management

| Area | Status | How |
|---|---|---|
| Tokens | Met | Short-lived access JWT (15 min) and a rotating opaque refresh token (7 days, stored hashed, reuse of an old token revokes the family). |
| Cookies | Met | `HttpOnly`, `Secure` in production, `SameSite=Lax`; the refresh cookie is scoped to the refresh path. |
| Logout and revocation | Met | Logout revokes the refresh token; deactivating a user or changing a password revokes all of that user's sessions. The browser also clears offline drafts and the outbox on logout. |

## V4 Access control

| Area | Status | How |
|---|---|---|
| Deny by default | Met | Permissions are explicit per role; routes without `require` are only health, login and machine endpoints. |
| Object-level (IDOR) | Met | Cases, farmers, follow-ups and referrals are loaded through area-scoped helpers; tests cover cross-area access (`tests/test_rbac.py`, `tests/test_care.py`). |
| CSRF | Met | `SameSite=Lax` cookies plus middleware that refuses unsafe methods whose `Origin` is another site. The device ingest and IVR event endpoints are exempt and authenticate with their own keys instead. |
| Admin functions | Met | Role, user and area management need super admin or admin permissions and are audited. |

## V5 Validation and output encoding

| Area | Status | How |
|---|---|---|
| Input validation | Met | Pydantic schemas with length and range limits on every body; unknown fields are ignored. |
| SQL injection | Met | SQLAlchemy expressions only; no string-built SQL. |
| XSS | Met | React escapes output; no `dangerouslySetInnerHTML`. CSP with `default-src 'self'` and `frame-ancestors 'none'`. **Open:** `script-src` still allows `'unsafe-inline'` (Next.js inline scripts); move to per-request nonces to harden it. |
| Request size | Met | Caddy caps bodies at 30 MB; the API refuses bodies over the upload limit + margin with 413. |

## V7 Errors and logging

| Area | Status | How |
|---|---|---|
| No stack traces to clients | Met | Unhandled errors return the standard `{error:{code,message_bn,message_en}}` envelope with HTTP 500; details go to the server log. |
| Audit log | Met | Logins, failed logins, user and role changes, case, advisory, IVR and referral actions, with actor, IP and time. The audit table has no update or delete route. |
| Log retention | **Open** | Docker log rotation is configured in the runbook; a retention period must be agreed with the ministry. |

## V8 Data protection

| Area | Status | How |
|---|---|---|
| Caching of sensitive data | Met | API responses carry `Cache-Control: no-store`; the service worker never caches `/api`. |
| Offline data on devices | Met | Drafts and the outbox hold only what the user typed, in `localStorage` on their own device, and are cleared on logout. Photos are not stored offline. |
| Personal data | Met | Farmer phone numbers are visible only within the officer's area. IVR calls require recorded consent. |
| Data location | **Deviation** | With Supabase, farmer and case records are stored outside Bangladesh (Mumbai or Singapore region). Needs confirmation from the data owner that this is allowed; the local-database mode keeps everything on the project's own server. |
| Backups | Met | Supabase daily backups, plus nightly `pg_dump` of the app schema + media, SHA-256 checksums, optional GPG encryption, restore tested (see RUNBOOK.md). |

## V9 Communications

| Area | Status | How |
|---|---|---|
| TLS | Met | Caddy obtains and renews certificates automatically; TLS 1.2+ only, HTTP redirects to HTTPS, HSTS (1 year). Verified locally with TLS 1.3. |
| Internal traffic | Accepted | Containers talk over an isolated Docker network on one host without TLS. The database connection to Supabase uses TLS. |

## V10 Malicious code and V14 Configuration

| Area | Status | How |
|---|---|---|
| Dependencies | Partly met | Versions are locked (`package-lock.json`, pinned Python ranges); `npm audit` reports 0 known issues. **Open:** add `pip-audit` and `npm audit` to CI. |
| Containers | Met | Slim base images, API and web run as non-root users, health checks on every service. |
| Headers | Met | HSTS, CSP, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `X-Frame-Options: DENY`. |
| Debug surfaces | Met | The OpenAPI docs and schema are disabled in production, and `/api/docs` is also blocked at Caddy. |

## V12 Files

| Area | Status | How |
|---|---|---|
| Uploads | Met | Case photos only: content type checked against the file's magic bytes, 8 MB limit, stored under random names outside the web root, served only through an access-checked route. 60 uploads per hour per address. |

## V13 API

| Area | Status | How |
|---|---|---|
| Machine endpoints | Met | Device ingest needs a per-station key (stored hashed, rotatable); IVR events need the gateway secret. |
| Rate limits | Met | Login, refresh, password change, photo upload and farmer self-report have per-address limits. |
| Rate limits across processes | **Deviation** | Limits live in API process memory. Correct for the shipped deployment (one API process). Before running several API replicas, move them to Redis or a Postgres table (`app/core/ratelimit.py` keeps the interface). A restart resets the counters. |

## Testing done

- 66 API tests (pytest), including permission, area-scoping and security tests (`tests/test_security.py`).
- Browser tests (Playwright, `apps/web/e2e`): service worker and offline page, the farmer report reaching the officer's clinic queue, and an axe scan of 18 pages against WCAG 2.1 A/AA with no violations.
- Load: 50 concurrent users for 30 s against the production stack over TLS: about 300 requests/s, p95 under 300 ms, no errors (`infra/loadtest.py`).
- Not done: an external penetration test. Recommended before public launch.

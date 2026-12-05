# Operations runbook

For the person running Krishi Surokkha on a Linux server. Commands run from the repository's `infra/` folder unless
stated. The Compose project is called `infra` (the folder name); add `-p <name>` everywhere if you use another.

## 1. What runs

| Service | Role | Health |
|---|---|---|
| `caddy` | TLS, HTTP→HTTPS redirect, routes `/api/*` to the API and the rest to the web app | ports 80/443 |
| `web` | Next.js (standalone) | — |
| `api` | FastAPI, one process (rate limits live in its memory) | `GET /api/health` |
| `worker` | Scheduled jobs: IVR dispatch and retries, follow-up calls, IoT monitor and simulator | heartbeat file |
| `migrate` | Runs `alembic upgrade head` once, then exits | — |
| database | **Supabase** Postgres (default), tables in the `krishi` schema. Or, with `COMPOSE_PROFILES=localdb`, a `db` container running PostgreSQL 17 on this server. | Supabase dashboard / `pg_isready` |

Volumes: `media` (case photos and voice files), `caddydata` (certificates), and `dbdata` only in local-database mode.
Photos stay on the server, not in Supabase Storage, so back up `media` either way.

## 2. First deployment

Server: Ubuntu 22.04/24.04 or Debian 12, 2 vCPU, 4 GB RAM, 40 GB disk is enough for one district. A DNS `A` record for
the domain must point at the server, and ports 80 and 443 must be open (Caddy needs both to get its certificate).

```bash
# Docker Engine with the Compose plugin: https://docs.docker.com/engine/install/
git clone <repository> /opt/krishi && cd /opt/krishi/infra
cp .env.example .env && chmod 600 .env
# Fill in .env: KS_DOMAIN, KS_JWT_SECRET (openssl rand -hex 32) and the database (section 2a)
docker compose up -d --build
docker compose ps                        # all healthy within about a minute
docker compose exec api python -m scripts.create_superadmin   # prompts for username and password (12+ characters)
```

Open `https://<domain>`, sign in, change nothing else until you have taken a first backup (section 4).

Limit container logs so they cannot fill the disk — `/etc/docker/daemon.json`:

```json
{ "log-driver": "json-file", "log-opts": { "max-size": "20m", "max-file": "5" } }
```

then `systemctl restart docker`.

### 2a. Supabase database

1. Create a Supabase project. Pick the region closest to Bangladesh (Mumbai, `ap-south-1`, or Singapore) and a strong
   database password. Use the Pro plan for real data: free projects pause after a week without activity.
2. Dashboard → **Connect** → **Session pooler**. Copy the URI into `.env` as `KS_DATABASE_URL`, changing
   `postgresql://` to `postgresql+psycopg://` and adding `?sslmode=require`. Use the session pooler (port 5432), not the
   transaction pooler (port 6543): the worker needs session-level locks. The direct `db.<ref>.supabase.co` address is
   IPv6-only, which Docker does not use by default.
3. Keep `KS_DB_SCHEMA=krishi`. Migrations create that schema; Supabase's Data API only exposes `public`, and its
   `anon` and `authenticated` roles have no access to `krishi`. **Never add `krishi` to the exposed schemas** in
   Settings → API. The app does not use Supabase Auth, Storage or the anon key.
4. Optional but sensible: turn off the Data API entirely (Settings → API), since nothing uses it.

Supabase's own daily backups (and point-in-time recovery on paid add-ons) are a second line. Still run `backup.sh`
(section 4): it is the only backup of the photos, and it lets you leave Supabase if you need to.

To run the database on this server instead: in `.env` remove the two `KS_DB*` lines and set
`COMPOSE_PROFILES=localdb` and `POSTGRES_PASSWORD` (see `.env.example`).

### External services

| Setting | Default in production | Notes |
|---|---|---|
| `KS_IVR_PROVIDER` | `disabled` | `simulator` for training (every call is marked simulation); `asterisk` once a SIP trunk and gateway exist, with `KS_IVR_GATEWAY_SECRET` set. |
| `KS_IOT_SIMULATOR` | `false` | `true` only for demos. Real stations post to `/api/iot/ingest` with their device key. |
| `KS_MQTT_URL` | unset | For MQTT devices run `scripts/mqtt_bridge.py` next to a Mosquitto broker. |

## 3. Certificates

Caddy obtains and renews Let's Encrypt certificates on its own and keeps them in the `caddydata` volume. If HTTPS
fails: check DNS points at this server, ports 80/443 are reachable from outside, then `docker compose logs caddy`.
Let's Encrypt limits repeated failures; fix the cause before restarting Caddy many times.

## 4. Backups

`backup.sh` dumps the app's schema (`pg_dump -Fc -n <schema>`, run from a one-off API container, so it works the same
for Supabase and the local database) and the media volume into `BACKUP_DIR/<UTC timestamp>/` with a
`SHA256SUMS` file, and deletes backups older than `KEEP_DAYS` (14).

```bash
sudo mkdir -p /var/backups/krishi
# optional encryption: a passphrase file readable only by root
sudo sh -c 'openssl rand -base64 32 > /root/krishi-backup.pass && chmod 600 /root/krishi-backup.pass'
sudo crontab -e
# 15 2 * * *  BACKUP_PASSPHRASE_FILE=/root/krishi-backup.pass /opt/krishi/infra/backup.sh >> /var/log/krishi-backup.log 2>&1
```

Copy `/var/backups/krishi` off the server every day (rclone or rsync to another machine or object storage). Keep the
passphrase somewhere other than the server; without it encrypted backups cannot be restored.

Check weekly: `tail /var/log/krishi-backup.log` shows a `done:` line for each night.

## 5. Restore

Destructive: replaces the current database and media with the backup. Users are signed out.

```bash
cd /opt/krishi/infra
ls /var/backups/krishi                              # pick a folder
sudo BACKUP_PASSPHRASE_FILE=/root/krishi-backup.pass ./restore.sh /var/backups/krishi/20261203T021500Z
# type the confirmation it asks for (or RESTORE_CONFIRM=yes for scripted drills)
```

The script verifies checksums, stops `api` and `worker`, drops and recreates only the app's schema (nothing else in
the Supabase project is touched), restores it and the media, runs migrations and starts everything again. If it stops
with an error, `api` and `worker` stay stopped: fix the cause and run it again.

**Restore drill.** Do this once before go-live and then every three months, ideally on a spare server: restore the
latest backup, sign in, open a recent case and one of its photos. Record the date and result. (Drills done on the
Phase 9 build, against a Supabase-like Postgres 17 and against the local database: a record deleted after the backup
came back after restore, and sign-in worked.)

`pg_dump` in the API image is version 17. If Supabase upgrades the project to a newer Postgres, rebuild the image on a
base whose client matches before the next backup, or `pg_dump` will refuse to run.

## 6. Upgrades

```bash
cd /opt/krishi && ./infra/backup.sh                 # always back up first
git pull
cd infra && docker compose up -d --build            # migrate runs before api starts
docker compose ps && docker compose logs --tail=50 api
```

Rollback: check out the previous commit and run `docker compose up -d --build`. If the failed release ran a
migration that the old code cannot use, restore the backup taken just before the upgrade (section 5).

## 7. Routine checks and common problems

| Symptom | Check |
|---|---|
| Site down | `docker compose ps`; `docker compose logs --tail=100 <service>` |
| `api` unhealthy | Database reachable? `docker compose logs migrate` — a failed migration keeps the API from starting. On Supabase: project paused, wrong pooler address, or password changed. |
| IVR calls or follow-ups not going out | `worker` healthy? `docker compose logs worker`; `KS_IVR_PROVIDER` not `disabled`. |
| Station shows offline | Device reporting? The monitor marks a station offline after three missed intervals. |
| Users see "too many attempts" | Wait 5 minutes (per address) or 30 minutes (per account). Restarting `api` clears all limits. |
| Disk filling | `docker system df`; log rotation set (section 2); backups older than `KEEP_DAYS` removed? |

Load test after hardware or configuration changes (from any machine, against a staging copy or outside working hours):

```bash
KS_URL=https://<domain> KS_USER=<admin> KS_PASSWORD=… CONCURRENCY=50 DURATION=60 python infra/loadtest.py
```

Phase 9 baseline on a laptop (one API process): about 300 requests/s at 50 concurrent users, p95 under 300 ms, no
errors.

## 8. Accounts and incidents

- A user leaves: deactivate them (Admin → Users). Their sessions end at once.
- Forgotten password: an admin resets it; the user must change it at next sign-in. Farmer PINs are reset by their officer.
- Suspected account compromise: deactivate, check the audit log (Admin → Audit) for that user and for
  `refresh_reuse_detected` or bursts of `login_failed`, then reset the password.
- Suspected server compromise: take the server off the network, keep the disk for investigation, rebuild on a new
  server from the repository and the last good off-site backup, and rotate the database password (Supabase dashboard or `POSTGRES_PASSWORD`), `KS_JWT_SECRET`,
  `KS_IVR_GATEWAY_SECRET` and every station device key.

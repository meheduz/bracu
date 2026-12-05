# Website on Vercel, API on Render, database on Supabase

| Part | Where |
|---|---|
| Website (`apps/web`) | Vercel, https://bracu-wine.vercel.app |
| API and background jobs (`apps/api`) | Render, one web service from `render.yaml` at the repository root |
| Database | Supabase, schema `krishi`, session pooler |

## 1. Before going public

The repository is public and `scripts/seed.py` contains the demo password. A public API must not run on demo data.
Empty the `krishi` schema (or use a new Supabase project, ideally in Singapore), run the migrations and create your own
administrator from your computer, with `apps/api/.env` pointing at that database:

```bash
cd apps/api
.venv/bin/alembic upgrade head
.venv/bin/python -m scripts.create_superadmin
```

## 2. Push the code

Render and Vercel build from GitHub, so commit and push first. Never commit an `.env` file.

## 3. Render

1. Sign up at https://render.com with GitHub.
2. New → **Blueprint** → choose the repository. Render reads `render.yaml`.
3. When asked for `KS_DATABASE_URL`, paste the value from your local `apps/api/.env` (everything after `=`).
4. Apply, and wait for the service to be live. `https://<service>.onrender.com/api/health` should show `"status":"ok"`.

## 4. Vercel

The website already proxies `/api` to `https://krishi-api-xntp.onrender.com` when built on Vercel (`next.config.ts`).
For a different backend: Project → Settings → Environment Variables: add `KS_API_URL` = `https://<service>.onrender.com` (no trailing slash,
no `/api`), then **redeploy**; the value is read at build time.

If the website address changes, update `KS_CORS_ORIGINS` in Render.

## Limits of the free plans

- Render free sleeps after a period without visitors: the next visit takes up to a minute, and scheduled calls,
  follow-ups and sensor checks do not run while it sleeps.
- Uploaded photos and voice files are lost on every restart or deploy. A paid plan with a disk mounted at
  `/data/media` fixes this; check after adding it that a photo upload works.
- Supabase free projects pause after a week without activity.

These are acceptable for a demonstration, not for real farmers. Backups: Supabase's own; `infra/backup.sh` is for the
Docker deployment in [RUNBOOK.md](RUNBOOK.md).

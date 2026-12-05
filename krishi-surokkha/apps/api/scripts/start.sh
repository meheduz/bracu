#!/bin/sh
# Single-service hosts (Render): apply migrations, then run one API process (rate limits are kept in memory).
set -e
alembic upgrade head
exec uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}" --proxy-headers --forwarded-allow-ips='*' --workers 1

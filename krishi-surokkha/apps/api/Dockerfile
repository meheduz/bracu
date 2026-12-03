FROM python:3.12-slim AS base
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
RUN apt-get update && apt-get install -y --no-install-recommends postgresql-client && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY pyproject.toml .
RUN pip install --upgrade pip && pip install .
COPY app ./app
COPY migrations ./migrations
COPY scripts ./scripts
COPY alembic.ini .
RUN useradd -r -u 10001 app && mkdir -p /data/media && chown -R app /app /data
USER app
ENV KS_MEDIA_DIR=/data/media
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=4)"
# One process: rate limits are kept in memory (see app/core/ratelimit.py). Scale with more cores per worker, not replicas.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips", "*", "--workers", "1"]

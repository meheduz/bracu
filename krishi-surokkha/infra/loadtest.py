"""Simple load test for a running Krishi Surokkha deployment.

Signs in once, then runs CONCURRENCY simulated users for DURATION seconds, each
looping over the read endpoints officers use most. Reports throughput, latency
percentiles and errors per endpoint. Needs only httpx.

    KS_URL=https://ks.example.org KS_USER=admin KS_PASSWORD=... python infra/loadtest.py
Options (env): CONCURRENCY=50 DURATION=60 KS_INSECURE=1 (accept a self-signed cert).
"""
import asyncio, os, random, statistics, sys, time
from collections import defaultdict

import httpx

URL = os.environ.get("KS_URL", "https://localhost").rstrip("/")
PATHS = ["/api/auth/me", "/api/cases", "/api/farmers", "/api/climate/alerts", "/api/advisories",
         "/api/ivr/campaigns", "/api/followups", "/api/iot/stations", "/api/reports/analytics", "/api/reports/map"]
CONC, DUR = int(os.environ.get("CONCURRENCY", 50)), float(os.environ.get("DURATION", 60))


async def main():
    verify = os.environ.get("KS_INSECURE") != "1"
    async with httpx.AsyncClient(base_url=URL, verify=verify, timeout=30,
                                 limits=httpx.Limits(max_connections=CONC)) as c:
        r = await c.post("/api/auth/login", json={"identifier": os.environ["KS_USER"], "password": os.environ["KS_PASSWORD"]})
        r.raise_for_status()
        lat, errs = defaultdict(list), defaultdict(int)
        stop = time.monotonic() + DUR

        async def user():
            while time.monotonic() < stop:
                p = random.choice(PATHS)
                t = time.perf_counter()
                try:
                    res = await c.get(p)
                    ok = res.status_code < 400
                except httpx.HTTPError:
                    ok = False
                lat[p].append((time.perf_counter() - t) * 1000)
                if not ok:
                    errs[p] += 1

        await asyncio.gather(*(user() for _ in range(CONC)))

    total = sum(len(v) for v in lat.values())
    print(f"{URL}  users={CONC}  duration={DUR:.0f}s  requests={total}  rps={total / DUR:.1f}  errors={sum(errs.values())}")
    print(f"{'endpoint':28} {'n':>6} {'p50':>7} {'p95':>7} {'p99':>7} {'err':>5}")
    allv = []
    for p in PATHS:
        v = sorted(lat[p]); allv += v
        if v:
            q = lambda f: v[min(len(v) - 1, int(f * len(v)))]
            print(f"{p:28} {len(v):6} {q(.5):7.0f} {q(.95):7.0f} {q(.99):7.0f} {errs[p]:5}")
    allv.sort()
    print(f"{'all (ms)':28} {len(allv):6} {statistics.median(allv):7.0f} {allv[int(.95 * len(allv))]:7.0f} {allv[int(.99 * len(allv))]:7.0f}")
    sys.exit(1 if sum(errs.values()) else 0)


asyncio.run(main())

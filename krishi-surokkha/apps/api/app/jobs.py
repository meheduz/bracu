"""Background jobs: follow-up calls, IVR dispatch, the sensor simulator and station monitoring.

In development they run inside the API process. In production they run in the separate worker (`python -m app.worker`)
so API replicas can scale without repeating them. Each tick takes a Postgres advisory lock, so even two runners never
work at the same time.
"""
import asyncio
import logging
from pathlib import Path

from sqlalchemy import text

from app.core.config import get_settings
from app.core.db import SessionLocal

log = logging.getLogger("krishi.jobs")
LOCK_ID = 7_441_001
TICK_SECONDS = 15


def _jobs():
    from app.modules.care.engine import dispatch_due as followups
    from app.modules.iot import engine as iot
    from app.modules.ivr.engine import dispatch

    yield "follow-up calls", followups
    yield "IVR dispatch", dispatch
    if get_settings().simulate_sensors:
        yield "sensor simulator", iot.simulate
    yield "station monitor", iot.monitor


def tick() -> None:
    with SessionLocal() as lock_db:
        if not lock_db.scalar(text("SELECT pg_try_advisory_lock(:k)"), {"k": LOCK_ID}):
            return  # another runner holds it
        try:
            for name, job in _jobs():
                try:
                    with SessionLocal() as db:
                        job(db)
                        db.commit()
                except Exception:  # one failing job must not stop the others
                    log.exception("%s failed", name)
        finally:
            lock_db.execute(text("SELECT pg_advisory_unlock(:k)"), {"k": LOCK_ID})


async def loop(heartbeat: str | None = None) -> None:
    while True:
        await asyncio.sleep(TICK_SECONDS)
        await asyncio.to_thread(tick)
        if heartbeat:
            Path(heartbeat).touch()

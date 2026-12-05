"""Production job runner: `python -m app.worker`."""
import asyncio
import logging

from app import models  # noqa: F401  (register all tables)
from app.jobs import loop

if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    logging.getLogger("krishi.jobs").info("worker started")
    asyncio.run(loop(heartbeat="/tmp/worker-alive"))

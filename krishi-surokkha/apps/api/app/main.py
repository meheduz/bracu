import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import models  # noqa: F401  (register all tables)
from app.core import errors, middleware
from app.core.config import get_settings
from app.modules.audit.router import router as audit_router
from app.modules.auth.router import router as auth_router
from app.modules.care.router import router as care_router
from app.modules.climate.router import router as climate_router
from app.modules.clinic.router import router as clinic_router
from app.modules.crops.router import router as crops_router
from app.modules.farmers.router import router as farmers_router
from app.modules.geo.router import router as geo_router
from app.modules.iot.router import router as iot_router
from app.modules.ivr.router import router as ivr_router
from app.modules.reports.analytics import router as analytics_router
from app.modules.reports.router import router as reports_router
from app.modules.roles.router import router as roles_router
from app.modules.users.router import router as users_router

log = logging.getLogger("krishi")


@asynccontextmanager
async def lifespan(_: FastAPI):
    from app.jobs import loop
    task = asyncio.create_task(loop()) if get_settings().jobs_in_api else None
    yield
    if task:
        task.cancel()


def create_app() -> FastAPI:
    s = get_settings()
    app = FastAPI(lifespan=lifespan, title="Krishi Surokkha API", version="0.1.0", docs_url=None if s.is_production else "/api/docs", openapi_url=None if s.is_production else "/api/openapi.json")
    errors.install(app)
    middleware.install(app)
    app.add_middleware(CORSMiddleware, allow_origins=s.cors_origins, allow_credentials=True, allow_methods=["*"], allow_headers=["*"])
    for r in (auth_router, geo_router, users_router, roles_router, audit_router, reports_router, crops_router, farmers_router, climate_router, clinic_router, ivr_router, iot_router, care_router, analytics_router):
        app.include_router(r, prefix="/api")

    @app.get("/api/health", tags=["system"])
    def health():
        return {"status": "ok", "env": s.env}

    return app


app = create_app()

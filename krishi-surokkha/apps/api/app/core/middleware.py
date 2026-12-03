"""Request guards that apply to every API route."""
import logging
from urllib.parse import urlsplit

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app.core.config import get_settings
from app.core.errors import _body

log = logging.getLogger("krishi")

UNSAFE = {"POST", "PUT", "PATCH", "DELETE"}
# Machine clients authenticate with their own secrets and send no browser Origin.
MACHINE_PATHS = ("/api/iot/ingest", "/api/ivr/events")
HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Frame-Options": "DENY",
    "Cache-Control": "no-store",  # responses carry personal data; never cache them in shared caches
}


def install(app: FastAPI) -> None:
    s = get_settings()
    allowed = {o.rstrip("/") for o in s.cors_origins}

    @app.middleware("http")
    async def guard(request: Request, call_next):
        # Cross-site request forgery: cookies are SameSite=Lax already; additionally refuse state changes whose
        # Origin is a different site. Browsers always send Origin on cross-site POST/PUT/PATCH/DELETE.
        origin = request.headers.get("origin")
        if request.method in UNSAFE and origin and not request.url.path.startswith(MACHINE_PATHS):
            host = request.headers.get("x-forwarded-host") or request.headers.get("host", "")
            if origin.rstrip("/") not in allowed and urlsplit(origin).netloc != host:
                return JSONResponse(_body("bad_origin", "অনুরোধটি অন্য সাইট থেকে এসেছে।", "Cross-site request refused."), status_code=403)
        length = request.headers.get("content-length")
        if length and length.isdigit() and int(length) > (s.max_upload_mb + 22) * 1024 * 1024:
            return JSONResponse(_body("too_large", "অনুরোধটি অনেক বড়।", "Request body too large."), status_code=413)
        try:
            response = await call_next(request)
        except Exception:
            log.exception("unhandled error on %s %s", request.method, request.url.path)
            response = JSONResponse(_body("server_error", "সার্ভারে সমস্যা হয়েছে। আবার চেষ্টা করুন।", "Something went wrong on the server. Please try again."), status_code=500)
        for k, v in HEADERS.items():
            response.headers.setdefault(k, v)
        return response

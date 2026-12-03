"""Sliding-window rate limits, kept in process memory.

That is correct for the deployment we ship (one API process; background jobs run in the separate worker). Running
several API replicas needs a shared store (Redis or a Postgres table) behind the same three functions.
"""
import time
from collections import defaultdict, deque
from threading import Lock

from fastapi import Depends, Request

from app.core.config import get_settings
from app.core.errors import AppError

_hits: dict[str, deque[float]] = defaultdict(deque)
_lock = Lock()

TOO_MANY = ("অনেকবার চেষ্টা হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।", "Too many requests. Try again in a few minutes.")


def _count(key: str, window: float, now: float) -> deque[float]:
    q = _hits[key]
    while q and now - q[0] > window:
        q.popleft()
    return q


def hit(key: str, limit: int, window: float) -> None:
    """Record one request and refuse it if the key is over its limit."""
    now = time.monotonic()
    with _lock:
        q = _count(key, window, now)
        if len(q) >= limit:
            raise AppError(429, "too_many_requests", *TOO_MANY)
        q.append(now)


# ---- login: only failures count, so a user who types correctly is never locked out ----

def check(key: str) -> None:
    s = get_settings()
    with _lock:
        if len(_count(key, s.login_window_seconds, time.monotonic())) >= s.login_max_attempts:
            raise AppError(429, "too_many_attempts", "অনেকবার ভুল চেষ্টা হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।", "Too many attempts. Try again in a few minutes.")


def check_account(identifier: str) -> None:
    """Across all addresses: stops slow password or PIN guessing against one account from many IPs."""
    s = get_settings()
    with _lock:
        if len(_count(f"acct:{identifier}", s.login_window_seconds * 6, time.monotonic())) >= s.login_max_attempts * 4:
            raise AppError(429, "too_many_attempts", "অনেকবার ভুল চেষ্টা হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।", "Too many attempts. Try again in a few minutes.")


def fail(key: str, identifier: str | None = None) -> None:
    with _lock:
        now = time.monotonic()
        _hits[key].append(now)
        if identifier:
            _hits[f"acct:{identifier}"].append(now)


def reset(key: str | None = None) -> None:
    with _lock:
        if key is None:
            _hits.clear()
        else:
            _hits.pop(key, None)


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def per_ip(name: str, limit: int, window: float):
    """Dependency: at most `limit` calls per `window` seconds from one address."""
    def dep(request: Request) -> None:
        hit(f"{name}:{client_ip(request)}", limit, window)
    return Depends(dep)

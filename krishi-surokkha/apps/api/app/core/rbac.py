"""Authentication dependency, permission checks and area scoping.

Scoping rule: a user sees records in their own area and every area beneath
it. A super admin, or a user with no area, sees everything only if they are a
super admin; any other user without an area sees nothing area-bound.
"""
from dataclasses import dataclass

from fastapi import Depends, Request
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.errors import forbidden, unauthorized
from app.core.security import decode_access_token
from app.modules.auth.models import User

ACCESS_COOKIE = "ks_access"


@dataclass(frozen=True)
class Actor:
    id: int
    role: str
    rank: int
    area_id: int | None
    permissions: frozenset[str]
    ip: str | None = None

    @property
    def is_super(self) -> bool:
        return self.role == "super_admin"

    def can(self, perm: str) -> bool:
        return perm in self.permissions


def _token(request: Request) -> str | None:
    auth = request.headers.get("authorization", "")
    if auth.lower().startswith("bearer "):
        return auth[7:]
    return request.cookies.get(ACCESS_COOKIE)


def actor_from_user(user: User, ip: str | None = None) -> Actor:
    return Actor(user.id, user.role.code, user.role.rank, user.area_id, frozenset(p.code for p in user.role.permissions), ip)


def current_actor(request: Request, db: Session = Depends(get_db)) -> Actor:
    token = _token(request)
    data = decode_access_token(token) if token else None
    if not data:
        raise unauthorized()
    user = db.get(User, int(data["sub"]))
    if not user or not user.is_active:
        raise unauthorized()
    return actor_from_user(user, request.client.host if request.client else None)


def require(*perms: str):
    def dep(actor: Actor = Depends(current_actor)) -> Actor:
        if not all(actor.can(p) for p in perms):
            raise forbidden()
        return actor

    return dep


_DESCENDANTS = text(
    """
    WITH RECURSIVE tree AS (
        SELECT id FROM areas WHERE id = :root
        UNION ALL
        SELECT a.id FROM areas a JOIN tree t ON a.parent_id = t.id
    ) SELECT id FROM tree
    """
)


def scope_area_ids(db: Session, actor: Actor) -> set[int] | None:
    """Area ids the actor may see. None means unrestricted."""
    if actor.is_super:
        return None
    if actor.area_id is None:
        return set()
    return {r[0] for r in db.execute(_DESCENDANTS, {"root": actor.area_id})}


def ensure_area_in_scope(db: Session, actor: Actor, area_id: int | None) -> None:
    scope = scope_area_ids(db, actor)
    if scope is None:
        return
    if area_id is None or area_id not in scope:
        raise forbidden()


def ensure_user_in_scope(db: Session, actor: Actor, user: User) -> None:
    if user.id == actor.id:
        return
    ensure_area_in_scope(db, actor, user.area_id)


__all__ = ["Actor", "current_actor", "require", "scope_area_ids", "ensure_area_in_scope", "ensure_user_in_scope", "select"]

from datetime import datetime

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, aliased

from app.core.db import get_db
from app.core.rbac import Actor, require, scope_area_ids
from app.modules.auth.models import AuditLog, User

router = APIRouter(prefix="/audit", tags=["audit"])


class AuditOut(BaseModel):
    id: int
    at: datetime
    actor_id: int | None
    actor_name: str | None
    action: str
    entity: str
    entity_id: str | None
    diff: dict | None
    ip: str | None


class AuditPage(BaseModel):
    items: list[AuditOut]
    total: int


@router.get("", response_model=AuditPage)
def list_audit(
    entity: str | None = None, action: str | None = None, actor_id: int | None = None,
    since: datetime | None = None, until: datetime | None = None,
    limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0),
    actor: Actor = Depends(require("audit:read")), db: Session = Depends(get_db),
):
    who = aliased(User)
    stmt = select(AuditLog, who.full_name).outerjoin(who, who.id == AuditLog.actor_id)
    scope = scope_area_ids(db, actor)
    if scope is not None:
        # Entries made by people in the caller's area (and failed logins against them).
        stmt = stmt.where(or_(who.area_id.in_(scope), AuditLog.actor_id == actor.id))
    if entity:
        stmt = stmt.where(AuditLog.entity == entity)
    if action:
        stmt = stmt.where(AuditLog.action == action)
    if actor_id:
        stmt = stmt.where(AuditLog.actor_id == actor_id)
    if since:
        stmt = stmt.where(AuditLog.at >= since)
    if until:
        stmt = stmt.where(AuditLog.at < until)
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.execute(stmt.order_by(AuditLog.id.desc()).limit(limit).offset(offset)).all()
    return AuditPage(total=total, items=[
        AuditOut(id=a.id, at=a.at, actor_id=a.actor_id, actor_name=name, action=a.action, entity=a.entity, entity_id=a.entity_id, diff=a.diff, ip=a.ip)
        for a, name in rows
    ])

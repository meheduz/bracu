from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.rbac import Actor, require, scope_area_ids
from app.modules.auth.models import Role, User
from app.modules.geo.models import Area, Village

router = APIRouter(prefix="/reports", tags=["reports"])


class Overview(BaseModel):
    users_by_role: dict[str, int]
    inactive_users: int
    never_logged_in: int
    active_last_7_days: int
    areas_by_level: dict[str, int]
    villages: int
    officers_without_area: int


@router.get("/overview", response_model=Overview)
def overview(actor: Actor = Depends(require("reports:read")), db: Session = Depends(get_db)):
    scope = scope_area_ids(db, actor)

    def scoped(stmt, col):
        return stmt if scope is None else stmt.where(col.in_(scope))

    by_role = dict(db.execute(scoped(select(Role.code, func.count(User.id)).join(User).where(User.is_active).group_by(Role.code), User.area_id)).all())
    week = datetime.now(UTC) - timedelta(days=7)
    count = lambda *w: db.scalar(scoped(select(func.count(User.id)).where(*w), User.area_id)) or 0  # noqa: E731
    return Overview(
        users_by_role=by_role,
        inactive_users=count(User.is_active.is_(False)),
        never_logged_in=count(User.is_active, User.last_login_at.is_(None)),
        active_last_7_days=count(User.last_login_at >= week),
        areas_by_level=dict(db.execute(scoped(select(Area.level, func.count()).group_by(Area.level), Area.id)).all()),
        villages=db.scalar(scoped(select(func.count(Village.id)), Village.area_id)) or 0,
        officers_without_area=0 if scope is not None else db.scalar(select(func.count(User.id)).join(Role).where(Role.code == "officer", User.area_id.is_(None))) or 0,
    )

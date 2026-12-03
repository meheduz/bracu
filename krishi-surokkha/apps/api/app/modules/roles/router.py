from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.audit import record
from app.core.db import get_db
from app.core.errors import AppError, forbidden, not_found
from app.core.rbac import Actor, current_actor, require
from app.modules.auth.models import Permission, Role

router = APIRouter(tags=["roles"])


class PermissionOut(BaseModel):
    code: str
    description: str


class RoleOut(BaseModel):
    code: str
    rank: int
    name_bn: str
    name_en: str
    permissions: list[str]


class RolePermsIn(BaseModel):
    permissions: list[str]


def _out(r: Role) -> RoleOut:
    return RoleOut(code=r.code, rank=r.rank, name_bn=r.name_bn, name_en=r.name_en, permissions=sorted(p.code for p in r.permissions))


@router.get("/permissions", response_model=list[PermissionOut])
def list_permissions(_: Actor = Depends(require("users:read")), db: Session = Depends(get_db)):
    return [PermissionOut(code=p.code, description=p.description) for p in db.scalars(select(Permission).order_by(Permission.code))]


@router.get("/roles", response_model=list[RoleOut])
def list_roles(actor: Actor = Depends(current_actor), db: Session = Depends(get_db)):
    if not (actor.can("users:read") or actor.can("roles:write")):
        raise forbidden()
    return [_out(r) for r in db.scalars(select(Role).order_by(Role.rank.desc()))]


@router.put("/roles/{code}/permissions", response_model=RoleOut)
def set_role_permissions(code: str, body: RolePermsIn, actor: Actor = Depends(require("roles:write")), db: Session = Depends(get_db)):
    role = db.scalar(select(Role).where(Role.code == code))
    if not role:
        raise not_found("role")
    if role.code == "super_admin":
        raise AppError(422, "locked_role", "সুপার অ্যাডমিনের অনুমতি পরিবর্তন করা যায় না।", "Super admin permissions cannot be changed.")
    perms = list(db.scalars(select(Permission).where(Permission.code.in_(body.permissions))))
    unknown = set(body.permissions) - {p.code for p in perms}
    if unknown:
        raise AppError(422, "unknown_permission", "অজানা অনুমতি।", "Unknown permission.", {"permissions": ", ".join(sorted(unknown))})
    if role.code == "farmer" and any(not p.code.startswith("self:") for p in perms):
        raise AppError(422, "farmer_scope", "কৃষক শুধু নিজের তথ্য দেখতে পারেন।", "Farmers can only hold self-service permissions.")
    before = sorted(p.code for p in role.permissions)
    role.permissions = perms
    record(db, actor, "set_permissions", "role", role.code, {"before": before, "after": sorted(p.code for p in perms)})
    db.commit()
    return _out(role)

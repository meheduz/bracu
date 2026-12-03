import re
from datetime import datetime

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.audit import record
from app.core.db import get_db
from app.core.errors import AppError, conflict, forbidden, not_found
from app.core.rbac import Actor, ensure_area_in_scope, ensure_user_in_scope, require, scope_area_ids
from app.core.security import hash_password
from app.modules.auth.models import Role, User
from app.modules.auth.service import check_password_policy, revoke_tokens, set_password

router = APIRouter(prefix="/users", tags=["users"])
PHONE = re.compile(r"^01[3-9]\d{8}$")


class UserOut(BaseModel):
    id: int
    username: str
    full_name: str
    phone: str | None
    role: str
    email: str | None
    area_id: int | None
    is_active: bool
    language: str
    last_login_at: datetime | None
    must_change_password: bool


class UserIn(BaseModel):
    username: str = Field(min_length=3, max_length=60, pattern=r"^[a-z0-9._\-]+$")
    full_name: str = Field(min_length=2, max_length=120)
    phone: str | None = None
    email: str | None = Field(default=None, max_length=160)
    role: str
    area_id: int | None
    password: str = Field(min_length=12, max_length=128)
    language: str = Field(default="bn", pattern="^(bn|en)$")

    @field_validator("phone")
    @classmethod
    def _phone(cls, v: str | None) -> str | None:
        if v is None or v == "":
            return None
        v = re.sub(r"\D", "", v)
        if not PHONE.match(v):
            raise ValueError("Bangladeshi mobile number: 11 digits starting with 01")
        return v


class UserPatch(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    phone: str | None = None
    email: str | None = Field(default=None, max_length=160)
    role: str | None = None
    area_id: int | None = None
    is_active: bool | None = None
    language: str | None = Field(default=None, pattern="^(bn|en)$")

    _phone = field_validator("phone")(UserIn._phone.__func__)


class ResetIn(BaseModel):
    new_password: str = Field(min_length=4, max_length=128)


class Page(BaseModel):
    items: list[UserOut]
    total: int


def _out(u: User) -> UserOut:
    return UserOut(
        id=u.id, username=u.username, full_name=u.full_name, phone=u.phone, email=u.email, role=u.role.code, area_id=u.area_id,
        is_active=u.is_active, language=u.language, last_login_at=u.last_login_at, must_change_password=u.must_change_password,
    )


def _managed(db: Session, actor: Actor, user_id: int) -> User:
    """A user the actor may change: in scope and strictly lower rank."""
    user = db.get(User, user_id)
    if not user:
        raise not_found("user")
    ensure_user_in_scope(db, actor, user)
    if user.id == actor.id or user.role.rank >= actor.rank:
        raise forbidden()
    return user


@router.get("", response_model=Page)
def list_users(
    q: str | None = None, role: str | None = None,
    limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0),
    actor: Actor = Depends(require("users:read")), db: Session = Depends(get_db),
):
    stmt = select(User).join(Role)
    scope = scope_area_ids(db, actor)
    if scope is not None:
        stmt = stmt.where(User.area_id.in_(scope))
    if role:
        stmt = stmt.where(Role.code == role)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(User.full_name.ilike(like), User.username.ilike(like), User.phone.ilike(like)))
    total = db.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = db.scalars(stmt.order_by(User.full_name).limit(limit).offset(offset)).all()
    return Page(items=[_out(u) for u in rows], total=total or 0)


@router.get("/{user_id}", response_model=UserOut)
def get_user(user_id: int, actor: Actor = Depends(require("users:read")), db: Session = Depends(get_db)):
    user = db.get(User, user_id)
    if not user:
        raise not_found("user")
    ensure_user_in_scope(db, actor, user)
    return _out(user)


@router.post("", response_model=UserOut, status_code=201)
def create_user(body: UserIn, actor: Actor = Depends(require("users:write")), db: Session = Depends(get_db)):
    role = db.scalar(select(Role).where(Role.code == body.role))
    if not role:
        raise AppError(422, "invalid_role", "ভূমিকা সঠিক নয়।", "Unknown role.", {"role": "Unknown role."})
    if role.rank >= actor.rank:
        raise forbidden()  # no creating peers or superiors
    if role.code == "farmer":
        raise AppError(422, "use_farmer_registration", "কৃষকের অ্যাকাউন্ট কৃষক নিবন্ধন থেকে তৈরি হয়।", "Farmer accounts are created through farmer registration.", {"role": "Farmer accounts are created through farmer registration."})
    ensure_area_in_scope(db, actor, body.area_id)
    if db.scalar(select(User.id).where(User.username == body.username)):
        raise conflict("এই ব্যবহারকারী নাম আগে থেকেই আছে।", "This username is taken.", "username")
    user = User(
        role_id=role.id, area_id=body.area_id, username=body.username, full_name=body.full_name.strip(), phone=body.phone,
        email=body.email, language=body.language, password_hash=hash_password(body.password), created_by=actor.id, must_change_password=True,
    )
    db.add(user)
    db.flush()
    record(db, actor, "create", "user", user.id, {"username": user.username, "role": role.code, "area_id": body.area_id})
    db.commit()
    db.refresh(user)
    return _out(user)


@router.patch("/{user_id}", response_model=UserOut)
def update_user(user_id: int, body: UserPatch, actor: Actor = Depends(require("users:write")), db: Session = Depends(get_db)):
    user = _managed(db, actor, user_id)
    changes = body.model_dump(exclude_unset=True)
    before = {k: getattr(user, k) if k != "role" else user.role.code for k in changes}
    if "role" in changes:
        role = db.scalar(select(Role).where(Role.code == changes["role"]))
        if not role or role.code == "farmer" or user.role.code == "farmer":
            raise AppError(422, "invalid_role", "ভূমিকা সঠিক নয়।", "This role change is not allowed.", {"role": "This role change is not allowed."})
        if role.rank >= actor.rank:
            raise forbidden()
        user.role_id = role.id
    if "area_id" in changes:
        ensure_area_in_scope(db, actor, changes["area_id"])
        user.area_id = changes["area_id"]
    for k in ("full_name", "phone", "email", "language"):
        if k in changes:
            setattr(user, k, changes[k].strip() if k == "full_name" else changes[k])
    if "is_active" in changes:
        user.is_active = changes["is_active"]
        if not user.is_active:
            revoke_tokens(db, user.id)  # end their sessions now
    record(db, actor, "update", "user", user.id, {"before": before, "after": changes})
    db.commit()
    db.refresh(user)
    return _out(user)


@router.post("/{user_id}/reset-password", response_model=UserOut)
def reset_password(user_id: int, body: ResetIn, actor: Actor = Depends(require("users:write")), db: Session = Depends(get_db)):
    user = _managed(db, actor, user_id)
    check_password_policy(user.role.code, body.new_password, "new_password")
    set_password(db, user, hash_password(body.new_password), must_change=True)
    revoke_tokens(db, user.id)
    record(db, actor, "reset_password", "user", user.id)
    db.commit()
    return _out(user)

from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core import ratelimit
from app.core.audit import record
from app.core.config import get_settings
from app.core.db import get_db
from app.core.errors import AppError, unauthorized
from app.core.rbac import ACCESS_COOKIE, Actor, actor_from_user, current_actor
from app.core.security import create_access_token, hash_password, hash_refresh, new_refresh_token, verify_password
from app.modules.auth.models import RefreshToken, User
from app.modules.auth.schemas import AreaRef, ChangePasswordIn, LoginIn, MeOut, PreferencesIn
from app.modules.auth.service import check_password_policy, revoke_tokens, set_password

router = APIRouter(prefix="/auth", tags=["auth"])
REFRESH_COOKIE = "ks_refresh"
REFRESH_PATH = "/api/auth"


def me_out(user: User) -> MeOut:
    return MeOut(
        id=user.id, username=user.username, full_name=user.full_name, role=user.role.code,
        role_name_bn=user.role.name_bn, role_name_en=user.role.name_en, language=user.language,
        area=AreaRef(id=user.area.id, level=user.area.level, name_bn=user.area.name_bn, name_en=user.area.name_en) if user.area else None,
        permissions=sorted(p.code for p in user.role.permissions), must_change_password=user.must_change_password,
    )


def _issue(db: Session, response: Response, user: User) -> None:
    s = get_settings()
    raw, hashed = new_refresh_token()
    db.add(RefreshToken(user_id=user.id, token_hash=hashed, expires_at=datetime.now(UTC) + timedelta(days=s.refresh_ttl_days)))
    common = {"httponly": True, "secure": s.cookie_secure, "samesite": "lax"}
    response.set_cookie(ACCESS_COOKIE, create_access_token(user.id, user.role.code), max_age=s.access_ttl_minutes * 60, path="/", **common)
    response.set_cookie(REFRESH_COOKIE, raw, max_age=s.refresh_ttl_days * 86400, path=REFRESH_PATH, **common)


def _clear(response: Response) -> None:
    response.delete_cookie(ACCESS_COOKIE, path="/")
    response.delete_cookie(REFRESH_COOKIE, path=REFRESH_PATH)


@router.post("/login", response_model=MeOut)
def login(body: LoginIn, request: Request, response: Response, db: Session = Depends(get_db)):
    ip = request.client.host if request.client else None
    ident = body.identifier.strip().lower()
    key = f"{ip}:{ident}"
    ratelimit.check(key)
    ratelimit.check_account(ident)
    user = db.scalar(select(User).where(User.username == body.identifier.strip().lower()))
    if not verify_password(body.password, user.password_hash if user else None) or not user or not user.is_active:
        ratelimit.fail(key, ident)
        record(db, None, "login_failed", "user", user.id if user else None, {"identifier": body.identifier.strip().lower()}, ip)
        db.commit()
        raise AppError(401, "invalid_credentials", "ব্যবহারকারী নাম বা পাসওয়ার্ড সঠিক নয়।", "Incorrect username or password.")
    ratelimit.reset(key)
    user.last_login_at = datetime.now(UTC)
    _issue(db, response, user)
    record(db, actor_from_user(user, ip), "login", "user", user.id)
    db.commit()
    return me_out(user)


@router.post("/refresh", response_model=MeOut, dependencies=[ratelimit.per_ip("refresh", 60, 60)])
def refresh(request: Request, response: Response, db: Session = Depends(get_db)):
    raw = request.cookies.get(REFRESH_COOKIE)
    token = db.scalar(select(RefreshToken).where(RefreshToken.token_hash == hash_refresh(raw))) if raw else None
    now = datetime.now(UTC)
    if not token or token.expires_at < now:
        _clear(response)
        raise unauthorized()
    if token.revoked_at is not None:
        # A revoked token was reused: assume theft and end every session for this user.
        db.execute(update(RefreshToken).where(RefreshToken.user_id == token.user_id, RefreshToken.revoked_at.is_(None)).values(revoked_at=now))
        record(db, None, "refresh_reuse_detected", "user", token.user_id)
        db.commit()
        _clear(response)
        raise unauthorized()
    user = db.get(User, token.user_id)
    if not user or not user.is_active:
        _clear(response)
        raise unauthorized()
    token.revoked_at = now  # rotation
    _issue(db, response, user)
    db.commit()
    return me_out(user)


@router.post("/logout", status_code=204)
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    raw = request.cookies.get(REFRESH_COOKIE)
    if raw:
        db.execute(update(RefreshToken).where(RefreshToken.token_hash == hash_refresh(raw)).values(revoked_at=datetime.now(UTC)))
        db.commit()
    _clear(response)
    response.status_code = 204
    return response


@router.get("/me", response_model=MeOut)
def me(actor: Actor = Depends(current_actor), db: Session = Depends(get_db)):
    return me_out(db.get(User, actor.id))


@router.post("/change-password", response_model=MeOut, dependencies=[ratelimit.per_ip("change_password", 10, 900)])
def change_password(body: ChangePasswordIn, request: Request, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)):
    user = db.get(User, actor.id)
    if not verify_password(body.current_password, user.password_hash):
        raise AppError(422, "wrong_password", "বর্তমান পাসওয়ার্ড সঠিক নয়।", "Current password is incorrect.", {"current_password": "Current password is incorrect."}, {"current_password": "বর্তমান পাসওয়ার্ড সঠিক নয়।"})
    check_password_policy(user.role.code, body.new_password, "new_password")
    if verify_password(body.new_password, user.password_hash):
        raise AppError(422, "same_password", "নতুন পাসওয়ার্ড আগেরটির থেকে আলাদা হতে হবে।", "Choose a different password.", {"new_password": "Choose a different password."}, {"new_password": "নতুন পাসওয়ার্ড আগেরটির থেকে আলাদা হতে হবে।"})
    set_password(db, user, hash_password(body.new_password), must_change=False)
    raw = request.cookies.get(REFRESH_COOKIE)
    revoke_tokens(db, user.id, keep_hash=hash_refresh(raw) if raw else None)  # sign out other devices
    record(db, actor, "change_password", "user", user.id)
    db.commit()
    return me_out(user)


@router.patch("/preferences", response_model=MeOut)
def preferences(body: PreferencesIn, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)):
    user = db.get(User, actor.id)
    user.language = body.language
    db.commit()
    return me_out(user)

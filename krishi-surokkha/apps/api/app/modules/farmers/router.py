from datetime import UTC, datetime

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.audit import record
from app.core.db import get_db
from app.core.errors import AppError, conflict, forbidden, not_found
from app.core.rbac import Actor, require, scope_area_ids
from app.core.security import hash_password
from app.modules.auth.models import Role, User
from app.modules.auth.service import revoke_tokens
from app.modules.crops.models import Crop
from app.modules.farmers import service as svc
from app.modules.farmers.models import Farmer, Field
from app.modules.farmers.schemas import FarmerDetail, FarmerIn, FarmerPage, FarmerPatch, FieldIn, FieldOut, FieldPatch, PinIn

router = APIRouter(tags=["farmers"])


def _jsonable(d: dict) -> dict:
    return {k: (str(v) if not isinstance(v, (str, int, float, bool, type(None))) else v) for k, v in d.items()}


def _phone_taken(db: Session, phone: str, except_id: int | None = None) -> bool:
    q = select(Farmer.id).where(Farmer.phone == phone, Farmer.deleted_at.is_(None))
    if except_id:
        q = q.where(Farmer.id != except_id)
    return db.scalar(q) is not None


PHONE_TAKEN = ("এই মোবাইল নম্বরে একজন কৃষক আগেই নিবন্ধিত।", "A farmer with this mobile number is already registered.")


# ---------- farmers ----------

@router.get("/farmers", response_model=FarmerPage)
def list_farmers(
    q: str | None = None, village_id: int | None = None, crop_id: int | None = None, officer_id: int | None = None,
    consent: bool | None = None, limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0),
    actor: Actor = Depends(require("farmers:read")), db: Session = Depends(get_db),
):
    stmt = select(Farmer).where(Farmer.deleted_at.is_(None))
    scope = scope_area_ids(db, actor)
    if scope is not None:
        stmt = stmt.where(Farmer.area_id.in_(scope))
    if q:
        term = q.strip()
        digits = "".join(c for c in term if c.isdigit())
        conds = [func.lower(Farmer.full_name).contains(term.lower()), Farmer.code.ilike(f"%{term}%")]
        if len(digits) >= 4:
            conds.append(Farmer.phone.contains(digits))
        stmt = stmt.where(or_(*conds))
    if village_id:
        stmt = stmt.where(Farmer.village_id == village_id)
    if officer_id:
        stmt = stmt.where(Farmer.officer_id == officer_id)
    if consent is not None:
        stmt = stmt.where(Farmer.ivr_consent.is_(consent))
    if crop_id:
        stmt = stmt.where(or_(Farmer.primary_crop_id == crop_id, Farmer.id.in_(select(Field.farmer_id).where(Field.crop_id == crop_id, Field.deleted_at.is_(None)))))
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(stmt.order_by(Farmer.id.desc()).limit(limit).offset(offset)).all()
    return FarmerPage(total=total, items=[svc.farmer_out(db, f) for f in rows])


@router.post("/farmers", response_model=FarmerDetail, status_code=201)
def create_farmer(body: FarmerIn, actor: Actor = Depends(require("farmers:write")), db: Session = Depends(get_db)):
    village = svc.village_in_scope(db, actor, body.village_id)
    officer = svc.resolve_officer(db, actor, body.officer_id, village)
    if body.primary_crop_id and not db.get(Crop, body.primary_crop_id):
        raise svc.bad("primary_crop_id", "Unknown crop.", "ফসলটি পাওয়া যায়নি।")
    if _phone_taken(db, body.phone):
        raise conflict(*PHONE_TAKEN, "phone")
    f = Farmer(
        full_name=body.full_name.strip(), phone=body.phone, village_id=village.id, area_id=village.area_id, phone_type=body.phone_type,
        language=body.language, primary_crop_id=body.primary_crop_id, officer_id=officer.id, ivr_consent=body.ivr_consent,
        ivr_consent_at=datetime.now(UTC) if body.ivr_consent else None, gps_consent=body.gps_consent, created_by=actor.id,
    )
    db.add(f)
    db.flush()
    db.refresh(f)
    record(db, actor, "create", "farmer", f.code, _jsonable(body.model_dump()))
    db.commit()
    return svc.farmer_out(db, f, detail=True)


@router.get("/farmers/{farmer_id}", response_model=FarmerDetail)
def get_farmer(farmer_id: int, actor: Actor = Depends(require("farmers:read")), db: Session = Depends(get_db)):
    return svc.farmer_out(db, svc.get_farmer(db, actor, farmer_id), detail=True)


@router.patch("/farmers/{farmer_id}", response_model=FarmerDetail)
def update_farmer(farmer_id: int, body: FarmerPatch, actor: Actor = Depends(require("farmers:write")), db: Session = Depends(get_db)):
    f = svc.get_farmer(db, actor, farmer_id)
    changes = body.model_dump(exclude_unset=True)
    before = {k: getattr(f, k) for k in changes}
    village = f.village
    if "village_id" in changes:
        village = svc.village_in_scope(db, actor, changes["village_id"])
        f.village_id, f.area_id = village.id, village.area_id
    if "officer_id" in changes or "village_id" in changes:
        f.officer_id = svc.resolve_officer(db, actor, changes.get("officer_id", f.officer_id), village).id
    if changes.get("primary_crop_id") and not db.get(Crop, changes["primary_crop_id"]):
        raise svc.bad("primary_crop_id", "Unknown crop.", "ফসলটি পাওয়া যায়নি।")
    if "phone" in changes and changes["phone"] != f.phone:
        if _phone_taken(db, changes["phone"], f.id):
            raise conflict(*PHONE_TAKEN, "phone")
        if f.user_id:  # portal login uses the phone number
            if db.scalar(select(User.id).where(User.username == changes["phone"], User.id != f.user_id)):
                raise conflict(*PHONE_TAKEN, "phone")
            user = db.get(User, f.user_id)
            user.username = user.phone = changes["phone"]
        f.phone = changes["phone"]
    for k in ("full_name", "phone_type", "language", "primary_crop_id", "gps_consent"):
        if k in changes:
            setattr(f, k, changes[k].strip() if k == "full_name" else changes[k])
    if "ivr_consent" in changes and changes["ivr_consent"] != f.ivr_consent:
        f.ivr_consent = changes["ivr_consent"]
        f.ivr_consent_at = datetime.now(UTC)
    if changes.get("gps_consent") is False:
        for fl in f.fields:  # withdrawing consent removes stored locations
            fl.latitude = fl.longitude = None
    record(db, actor, "update", "farmer", f.code, {"before": _jsonable(before), "after": _jsonable(changes)})
    db.commit()
    db.refresh(f)
    return svc.farmer_out(db, f, detail=True)


@router.delete("/farmers/{farmer_id}", status_code=204)
def delete_farmer(farmer_id: int, actor: Actor = Depends(require("farmers:write")), db: Session = Depends(get_db)):
    """Soft delete: the record stays for history and audit, but leaves every list and campaign."""
    f = svc.get_farmer(db, actor, farmer_id)
    now = datetime.now(UTC)
    f.deleted_at = now
    for fl in f.fields:
        fl.deleted_at = now
    if f.user_id:
        db.get(User, f.user_id).is_active = False
        revoke_tokens(db, f.user_id)
    record(db, actor, "delete", "farmer", f.code)
    db.commit()


class OfficerOption(BaseModel):
    id: int
    full_name: str


@router.get("/villages/{village_id}/officers", response_model=list[OfficerOption])
def village_officers(village_id: int, actor: Actor = Depends(require("farmers:write")), db: Session = Depends(get_db)):
    village = svc.village_in_scope(db, actor, village_id)
    return [OfficerOption(id=u.id, full_name=u.full_name) for u in svc.officers_for_village(db, village)]


# ---------- portal access (farmer login) ----------

@router.post("/farmers/{farmer_id}/portal", response_model=FarmerDetail)
def set_portal_pin(farmer_id: int, body: PinIn, actor: Actor = Depends(require("farmers:write")), db: Session = Depends(get_db)):
    """Create the farmer's portal login (username = phone) or reset its PIN. The farmer must change it at first sign-in."""
    f = svc.get_farmer(db, actor, farmer_id)
    if f.user_id:
        user = db.get(User, f.user_id)
        user.password_hash, user.must_change_password, user.is_active = hash_password(body.pin), True, True
        revoke_tokens(db, user.id)
        action = "reset_password"
    else:
        if db.scalar(select(User.id).where(User.username == f.phone)):
            raise conflict("এই নম্বরে আরেকটি অ্যাকাউন্ট আছে।", "Another account already uses this mobile number.", "phone")
        role = db.scalar(select(Role).where(Role.code == "farmer"))
        user = User(role_id=role.id, area_id=f.area_id, username=f.phone, phone=f.phone, full_name=f.full_name, language=f.language,
                    password_hash=hash_password(body.pin), must_change_password=True, created_by=actor.id)
        db.add(user)
        db.flush()
        f.user_id = user.id
        action = "create"
    record(db, actor, action, "farmer_portal", f.code)
    db.commit()
    db.refresh(f)
    return svc.farmer_out(db, f, detail=True)


@router.delete("/farmers/{farmer_id}/portal", response_model=FarmerDetail)
def disable_portal(farmer_id: int, actor: Actor = Depends(require("farmers:write")), db: Session = Depends(get_db)):
    f = svc.get_farmer(db, actor, farmer_id)
    if not f.user_id:
        raise not_found("portal account")
    db.get(User, f.user_id).is_active = False
    revoke_tokens(db, f.user_id)
    record(db, actor, "disable", "farmer_portal", f.code)
    db.commit()
    return svc.farmer_out(db, f, detail=True)


# ---------- fields ----------

def _apply_field(db: Session, actor: Actor, farmer: Farmer, fl: Field, data: dict) -> None:
    crop_id = data.get("crop_id", fl.crop_id)
    if "crop_id" in data and data["crop_id"] != fl.crop_id:
        # a new crop invalidates the old variety and stage unless new ones are given
        data.setdefault("variety_id", None)
        data.setdefault("stage_id", None)
    svc.check_crop_refs(db, crop_id, data.get("variety_id", fl.variety_id), data.get("stage_id", fl.stage_id))
    if data.get("village_id"):
        svc.village_in_scope(db, actor, data["village_id"])
    has_gps = data.get("latitude") is not None or data.get("longitude") is not None
    if has_gps:
        if not farmer.gps_consent:
            raise AppError(422, "no_gps_consent", "কৃষকের সম্মতি ছাড়া জমির অবস্থান সংরক্ষণ করা যায় না।", "GPS location needs the farmer's consent.",
                           {"latitude": "GPS location needs the farmer's consent."}, {"latitude": "কৃষকের সম্মতি ছাড়া অবস্থান সংরক্ষণ করা যায় না।"})
        lat, lon = data.get("latitude", fl.latitude), data.get("longitude", fl.longitude)
        if (lat is None) != (lon is None):
            raise svc.bad("longitude", "Give both latitude and longitude.", "অক্ষাংশ ও দ্রাঘিমাংশ দুটোই দিন।")
    for k, v in data.items():
        if k != "farmer_id":
            setattr(fl, k, v)
    db.flush()
    db.refresh(fl)
    svc.expected_maturity(fl)


@router.post("/fields", response_model=FieldOut, status_code=201)
def create_field(body: FieldIn, actor: Actor = Depends(require("farmers:write")), db: Session = Depends(get_db)):
    farmer = svc.get_farmer(db, actor, body.farmer_id)
    data = body.model_dump()
    data["village_id"] = data["village_id"] or farmer.village_id
    fl = Field(farmer_id=farmer.id, crop_id=body.crop_id, village_id=data["village_id"], season=body.season, land_decimals=body.land_decimals, created_by=actor.id)
    db.add(fl)
    _apply_field(db, actor, farmer, fl, data)
    record(db, actor, "create", "field", fl.code, _jsonable({**data, "farmer": farmer.code}))
    db.commit()
    return svc.field_out(fl)


@router.patch("/fields/{field_id}", response_model=FieldOut)
def update_field(field_id: int, body: FieldPatch, actor: Actor = Depends(require("farmers:write")), db: Session = Depends(get_db)):
    fl = svc.get_field(db, actor, field_id)
    data = body.model_dump(exclude_unset=True)
    before = {k: getattr(fl, k) for k in data}
    _apply_field(db, actor, db.get(Farmer, fl.farmer_id), fl, data)
    record(db, actor, "update", "field", fl.code, {"before": _jsonable(before), "after": _jsonable(data)})
    db.commit()
    return svc.field_out(fl)


@router.delete("/fields/{field_id}", status_code=204)
def delete_field(field_id: int, actor: Actor = Depends(require("farmers:write")), db: Session = Depends(get_db)):
    fl = svc.get_field(db, actor, field_id)
    fl.deleted_at = datetime.now(UTC)
    record(db, actor, "delete", "field", fl.code)
    db.commit()


# ---------- farmer self-service ----------

@router.get("/me/farmer", response_model=FarmerDetail)
def my_farm(actor: Actor = Depends(require("self:read")), db: Session = Depends(get_db)):
    f = db.scalar(select(Farmer).where(Farmer.user_id == actor.id, Farmer.deleted_at.is_(None)))
    if not f:
        raise forbidden()
    return svc.farmer_out(db, f, detail=True)

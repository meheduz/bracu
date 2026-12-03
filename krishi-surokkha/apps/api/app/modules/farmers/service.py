from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError, forbidden, not_found
from app.core.rbac import Actor, ensure_area_in_scope, scope_area_ids
from app.modules.auth.models import Role, User
from app.modules.crops.models import Crop, CropVariety, GrowthStage
from app.modules.farmers.models import Farmer, Field
from app.modules.farmers.schemas import FarmerDetail, FarmerOut, FieldOut, Named, Person, StageRef
from app.modules.geo.models import Area, Village


def bad(field: str, en: str, bn: str) -> AppError:
    return AppError(422, "invalid_reference", bn, en, {field: en}, {field: bn})


def get_farmer(db: Session, actor: Actor, farmer_id: int) -> Farmer:
    f = db.get(Farmer, farmer_id)
    if not f or f.deleted_at is not None:
        raise not_found("farmer")
    ensure_area_in_scope(db, actor, f.area_id)
    return f


def get_field(db: Session, actor: Actor, field_id: int) -> Field:
    fl = db.get(Field, field_id)
    if not fl or fl.deleted_at is not None:
        raise not_found("field")
    get_farmer(db, actor, fl.farmer_id)
    return fl


def village_in_scope(db: Session, actor: Actor, village_id: int) -> Village:
    v = db.get(Village, village_id)
    if not v:
        raise bad("village_id", "Unknown village.", "গ্রামটি পাওয়া যায়নি।")
    scope = scope_area_ids(db, actor)
    if scope is not None and v.area_id not in scope:
        raise bad("village_id", "This village is outside your area.", "গ্রামটি আপনার এলাকার বাইরে।")
    return v


def resolve_officer(db: Session, actor: Actor, officer_id: int | None, village: Village) -> User:
    """The assigned SAAO must be an active officer whose area covers the village."""
    if officer_id is None:
        if actor.role != "officer":
            raise bad("officer_id", "Choose the assigned officer.", "দায়িত্বপ্রাপ্ত কর্মকর্তা নির্বাচন করুন।")
        officer_id = actor.id
    officer = db.get(User, officer_id)
    if not officer or not officer.is_active or officer.role.code != "officer" or officer.area_id is None:
        raise bad("officer_id", "Choose an active agricultural officer.", "একজন সক্রিয় কৃষি কর্মকর্তা নির্বাচন করুন।")
    covered = scope_area_ids(db, Actor(officer.id, "officer", 50, officer.area_id, frozenset()))
    if village.area_id not in (covered or set()):
        raise bad("officer_id", "This officer does not cover the selected village.", "এই কর্মকর্তা নির্বাচিত গ্রামের দায়িত্বে নেই।")
    return officer


def officers_for_village(db: Session, village: Village) -> list[User]:
    """Officers whose area contains the village: walk up from the village's area."""
    chain, area = [], db.get(Area, village.area_id)
    while area:
        chain.append(area.id)
        area = area.parent
    return list(db.scalars(
        select(User).join(Role).where(Role.code == "officer", User.is_active, User.area_id.in_(chain)).order_by(User.full_name)
    ))


def check_crop_refs(db: Session, crop_id: int, variety_id: int | None, stage_id: int | None) -> tuple[Crop, CropVariety | None]:
    crop = db.get(Crop, crop_id)
    if not crop:
        raise bad("crop_id", "Unknown crop.", "ফসলটি পাওয়া যায়নি।")
    variety = db.get(CropVariety, variety_id) if variety_id else None
    if variety_id and (not variety or variety.crop_id != crop.id):
        raise bad("variety_id", "This variety does not belong to the crop.", "জাতটি এই ফসলের নয়।")
    if stage_id:
        stage = db.get(GrowthStage, stage_id)
        if not stage or stage.crop_id != crop.id:
            raise bad("stage_id", "This growth stage does not belong to the crop.", "পর্যায়টি এই ফসলের নয়।")
    return crop, variety


def expected_maturity(field: Field) -> None:
    days = field.variety.maturity_days if field.variety else None
    field.expected_maturity = field.planting_date + timedelta(days=days) if field.planting_date and days else None


def location_path(db: Session, area_id: int) -> list[Named]:
    out, area = [], db.get(Area, area_id)
    while area:
        out.append(Named(id=area.id, name_bn=area.name_bn, name_en=area.name_en))
        area = area.parent
    return out[::-1]


def named(x) -> Named:
    return Named(id=x.id, name_bn=x.name_bn, name_en=x.name_en)


def field_out(f: Field) -> FieldOut:
    return FieldOut(
        id=f.id, code=f.code, farmer_id=f.farmer_id, village=named(f.village), crop=named(f.crop), variety=f.variety.name if f.variety else None,
        variety_id=f.variety_id, season=f.season, land_decimals=float(f.land_decimals), planting_date=f.planting_date, expected_maturity=f.expected_maturity,
        stage=StageRef(id=f.stage.id, code=f.stage.code, name_bn=f.stage.name_bn, name_en=f.stage.name_en) if f.stage else None,
        irrigation_source=f.irrigation_source, soil_type=f.soil_type, flood_exposure=f.flood_exposure,
        latitude=float(f.latitude) if f.latitude is not None else None, longitude=float(f.longitude) if f.longitude is not None else None,
    )


def farmer_out(db: Session, f: Farmer, detail: bool = False) -> FarmerOut | FarmerDetail:
    officer = db.get(User, f.officer_id)
    portal = db.get(User, f.user_id) if f.user_id else None
    base = dict(
        id=f.id, code=f.code, full_name=f.full_name, phone=f.phone, village=named(f.village), phone_type=f.phone_type, language=f.language,
        primary_crop=named(f.primary_crop) if f.primary_crop else None, officer=Person(id=officer.id, full_name=officer.full_name),
        ivr_consent=f.ivr_consent, ivr_consent_at=f.ivr_consent_at, gps_consent=f.gps_consent,
        has_portal=portal is not None, portal_active=bool(portal and portal.is_active), field_count=len(f.fields), created_at=f.created_at,
    )
    if not detail:
        return FarmerOut(**base)
    return FarmerDetail(**base, location=location_path(db, f.village.area_id) + [named(f.village)], fields=[field_out(x) for x in f.fields])


def require_writer(actor: Actor) -> None:
    if not actor.can("farmers:write"):
        raise forbidden()

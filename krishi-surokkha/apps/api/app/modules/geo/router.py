from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import exists, select
from sqlalchemy.orm import Session

from app.core.audit import record
from app.core.db import get_db
from app.core.errors import AppError, conflict, not_found
from app.core.rbac import Actor, ensure_area_in_scope, require, scope_area_ids
from app.modules.auth.models import User
from app.modules.geo.models import AREA_LEVELS, Area, Village

router = APIRouter(tags=["areas"])


class AreaOut(BaseModel):
    id: int
    parent_id: int | None
    level: str
    code: str
    name_bn: str
    name_en: str


class AreaIn(BaseModel):
    parent_id: int | None
    level: str = Field(pattern="^(" + "|".join(AREA_LEVELS) + ")$")
    code: str = Field(min_length=2, max_length=40, pattern=r"^[A-Za-z0-9_\-]+$")
    name_bn: str = Field(min_length=1, max_length=120)
    name_en: str = Field(min_length=1, max_length=120)


class VillageIn(BaseModel):
    area_id: int
    name_bn: str = Field(min_length=1, max_length=120)
    name_en: str = Field(min_length=1, max_length=120)


class VillageOut(VillageIn):
    id: int


def _out(a: Area) -> AreaOut:
    return AreaOut(id=a.id, parent_id=a.parent_id, level=a.level, code=a.code, name_bn=a.name_bn, name_en=a.name_en)


@router.get("/areas", response_model=list[AreaOut])
def list_areas(actor: Actor = Depends(require("areas:read")), db: Session = Depends(get_db)):
    """Flat list of areas in the caller's scope, ordered by level then name. The UI builds the tree."""
    q = select(Area).order_by(Area.level, Area.name_en)
    scope = scope_area_ids(db, actor)
    if scope is not None:
        q = q.where(Area.id.in_(scope))
    return [_out(a) for a in db.scalars(q)]


@router.post("/areas", response_model=AreaOut, status_code=201)
def create_area(body: AreaIn, actor: Actor = Depends(require("areas:write")), db: Session = Depends(get_db)):
    level_idx = AREA_LEVELS.index(body.level)
    if body.parent_id is None:
        if level_idx != 0 or not actor.is_super:
            raise AppError(422, "invalid_parent", "উপরের স্তরের এলাকা নির্বাচন করুন।", "Choose a parent area.", {"parent_id": "Choose a parent area."})
    else:
        parent = db.get(Area, body.parent_id)
        if not parent or AREA_LEVELS.index(parent.level) != level_idx - 1:
            raise AppError(422, "invalid_parent", "উপরের স্তরের এলাকাটি সঠিক নয়।", "Parent must be the level directly above.", {"parent_id": "Parent must be the level directly above."})
        ensure_area_in_scope(db, actor, parent.id)
    if db.scalar(select(Area.id).where(Area.code == body.code)):
        raise conflict("এই কোড আগে থেকেই আছে।", "This code is already used.", "code")
    area = Area(**body.model_dump())
    db.add(area)
    db.flush()
    record(db, actor, "create", "area", area.id, body.model_dump())
    db.commit()
    return _out(area)


@router.get("/villages", response_model=list[VillageOut])
def list_villages(area_id: int | None = None, actor: Actor = Depends(require("areas:read")), db: Session = Depends(get_db)):
    q = select(Village).order_by(Village.name_en)
    scope = scope_area_ids(db, actor)
    if scope is not None:
        q = q.where(Village.area_id.in_(scope))
    if area_id is not None:
        q = q.where(Village.area_id == area_id)
    return [VillageOut(id=v.id, area_id=v.area_id, name_bn=v.name_bn, name_en=v.name_en) for v in db.scalars(q)]


@router.post("/villages", response_model=VillageOut, status_code=201)
def create_village(body: VillageIn, actor: Actor = Depends(require("areas:write")), db: Session = Depends(get_db)):
    area = db.get(Area, body.area_id)
    if not area or area.level not in ("union", "service_area"):
        raise AppError(422, "invalid_area", "গ্রাম একটি ইউনিয়ন বা সেবা এলাকার অধীনে হতে হবে।", "A village must belong to a union or service area.", {"area_id": "A village must belong to a union or service area."})
    ensure_area_in_scope(db, actor, area.id)
    v = Village(**body.model_dump())
    db.add(v)
    db.flush()
    record(db, actor, "create", "village", v.id, body.model_dump())
    db.commit()
    return VillageOut(id=v.id, **body.model_dump())


class AreaPatch(BaseModel):
    code: str | None = Field(default=None, min_length=2, max_length=40, pattern=r"^[A-Za-z0-9_\-]+$")
    name_bn: str | None = Field(default=None, min_length=1, max_length=120)
    name_en: str | None = Field(default=None, min_length=1, max_length=120)


class VillagePatch(BaseModel):
    name_bn: str | None = Field(default=None, min_length=1, max_length=120)
    name_en: str | None = Field(default=None, min_length=1, max_length=120)


def _area(db: Session, actor: Actor, area_id: int) -> Area:
    area = db.get(Area, area_id)
    if not area:
        raise not_found("area")
    ensure_area_in_scope(db, actor, area.id)
    if area.id == actor.area_id and not actor.is_super:
        raise AppError(403, "own_area", "নিজের দায়িত্বপ্রাপ্ত এলাকা পরিবর্তন করা যায় না।", "You cannot change your own assigned area.")
    return area


@router.patch("/areas/{area_id}", response_model=AreaOut)
def update_area(area_id: int, body: AreaPatch, actor: Actor = Depends(require("areas:write")), db: Session = Depends(get_db)):
    area = _area(db, actor, area_id)
    changes = body.model_dump(exclude_unset=True)
    if "code" in changes and changes["code"] != area.code and db.scalar(select(Area.id).where(Area.code == changes["code"])):
        raise conflict("এই কোড আগে থেকেই আছে।", "This code is already used.", "code")
    before = {k: getattr(area, k) for k in changes}
    for k, v in changes.items():
        setattr(area, k, v)
    record(db, actor, "update", "area", area.id, {"before": before, "after": changes})
    db.commit()
    return _out(area)


@router.delete("/areas/{area_id}", status_code=204)
def delete_area(area_id: int, actor: Actor = Depends(require("areas:write")), db: Session = Depends(get_db)):
    area = _area(db, actor, area_id)
    in_use = db.scalar(select(
        exists().where(Area.parent_id == area.id) | exists().where(User.area_id == area.id) | exists().where(Village.area_id == area.id)
    ))
    if in_use:
        raise AppError(409, "area_in_use", "এই এলাকার অধীনে এলাকা, গ্রাম বা ব্যবহারকারী আছে।", "This area still has sub-areas, villages or users.")
    record(db, actor, "delete", "area", area.id, {"code": area.code, "name_en": area.name_en})
    db.delete(area)
    db.commit()


@router.patch("/villages/{village_id}", response_model=VillageOut)
def update_village(village_id: int, body: VillagePatch, actor: Actor = Depends(require("areas:write")), db: Session = Depends(get_db)):
    v = db.get(Village, village_id)
    if not v:
        raise not_found("village")
    ensure_area_in_scope(db, actor, v.area_id)
    changes = body.model_dump(exclude_unset=True)
    for k, val in changes.items():
        setattr(v, k, val)
    record(db, actor, "update", "village", v.id, changes)
    db.commit()
    return VillageOut(id=v.id, area_id=v.area_id, name_bn=v.name_bn, name_en=v.name_en)

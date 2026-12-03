from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.audit import record
from app.core.db import get_db
from app.core.errors import AppError, forbidden, not_found
from app.core.rbac import Actor, ensure_area_in_scope, require, scope_area_ids
from app.modules.auth.models import User
from app.modules.care import engine
from app.modules.care.models import FollowUp, Referral, Resource
from app.modules.clinic.models import Case
from app.modules.clinic.router import get_case, move
from app.modules.farmers.schemas import Named

router = APIRouter(tags=["care"])

Outcome = Literal["solved", "improving", "unchanged", "worse", "talk_to_officer"]


def _name(db: Session, uid: int | None) -> str | None:
    return db.get(User, uid).full_name if uid else None


def _scope_cases(db: Session, actor: Actor, q, col=Case.area_id):
    scope = scope_area_ids(db, actor)
    return q if scope is None else q.where(col.in_(scope))


# ---------- follow-ups ----------

class FollowUpOut(BaseModel):
    id: int
    case_id: int
    case_code: str
    case_status: str
    farmer_id: int
    farmer_name: str
    farmer_phone: str
    due_at: datetime
    method: str
    status: str
    outcome: str | None
    recorded_via: str | None
    recorded_at: datetime | None
    recorded_by: str | None
    note: str | None
    overdue: bool


class FollowUpIn(BaseModel):
    due_at: datetime
    method: Literal["ivr", "field_visit"]


class OutcomeIn(BaseModel):
    outcome: Outcome
    note: str | None = Field(None, max_length=500)


def _fu_out(db: Session, f: FollowUp) -> FollowUpOut:
    c = f.case
    return FollowUpOut(id=f.id, case_id=c.id, case_code=c.code, case_status=c.status, farmer_id=c.farmer.id, farmer_name=c.farmer.full_name,
                       farmer_phone=c.farmer.phone, due_at=f.due_at, method=f.method, status=f.status, outcome=f.outcome, recorded_via=f.recorded_via,
                       recorded_at=f.recorded_at, recorded_by=_name(db, f.recorded_by), note=f.note,
                       overdue=f.status in ("scheduled", "missed") and f.due_at <= datetime.now(UTC))


def _get_fu(db: Session, actor: Actor, fid: int) -> FollowUp:
    f = db.get(FollowUp, fid)
    if not f:
        raise not_found("follow-up")
    get_case(db, actor, f.case_id)
    return f


@router.get("/followups", response_model=list[FollowUpOut])
def list_followups(status: Literal["open", "done", "all"] = "open", actor: Actor = Depends(require("cases:read")), db: Session = Depends(get_db)):
    q = _scope_cases(db, actor, select(FollowUp).join(Case, FollowUp.case_id == Case.id))
    if status == "open":
        q = q.where(FollowUp.status.in_(("scheduled", "calling", "missed")))
    elif status == "done":
        q = q.where(FollowUp.status == "done")
    q = q.order_by(FollowUp.due_at if status == "open" else FollowUp.recorded_at.desc()).limit(300)
    return [_fu_out(db, f) for f in db.scalars(q).unique()]


@router.get("/cases/{case_id}/followups", response_model=list[FollowUpOut])
def case_followups(case_id: int, actor: Actor = Depends(require("cases:read")), db: Session = Depends(get_db)):
    get_case(db, actor, case_id)
    return [_fu_out(db, f) for f in db.scalars(select(FollowUp).where(FollowUp.case_id == case_id).order_by(FollowUp.due_at))]


@router.post("/cases/{case_id}/followups", response_model=FollowUpOut, status_code=201)
def add_followup(case_id: int, body: FollowUpIn, actor: Actor = Depends(require("cases:write")), db: Session = Depends(get_db)):
    c = get_case(db, actor, case_id)
    if body.method == "ivr" and not c.farmer.ivr_consent:
        raise AppError(422, "no_consent", "কৃষক IVR কলে সম্মতি দেননি।", "The farmer has not consented to IVR calls.", {"method": "No IVR consent."})
    f = FollowUp(case_id=c.id, due_at=body.due_at, method=body.method)
    db.add(f)
    db.flush()
    record(db, actor, "create", "followup", c.code, body.model_dump(mode="json"))
    db.commit()
    return _fu_out(db, f)


@router.post("/followups/{fid}/outcome", response_model=FollowUpOut)
def record_outcome(fid: int, body: OutcomeIn, actor: Actor = Depends(require("cases:write")), db: Session = Depends(get_db)):
    f = _get_fu(db, actor, fid)
    if f.status in ("done", "cancelled"):
        raise AppError(409, "conflict", "এই ফলো-আপ আগেই সম্পন্ন।", "This follow-up is already closed.")
    engine.record_outcome(db, f, body.outcome, "officer", actor.id, body.note)
    record(db, actor, "followup_outcome", "case", f.case.code, {"outcome": body.outcome})
    db.commit()
    return _fu_out(db, f)


@router.post("/followups/{fid}/call-now", response_model=FollowUpOut)
def call_now(fid: int, actor: Actor = Depends(require("ivr:write")), db: Session = Depends(get_db)):
    """Bring an IVR follow-up forward (or retry a missed one) and place the call on the next dispatch."""
    f = _get_fu(db, actor, fid)
    if f.method != "ivr" or f.status not in ("scheduled", "missed"):
        raise AppError(409, "conflict", "এই ফলো-আপে এখন কল করা যায় না।", "This follow-up cannot be called now.")
    f.status, f.due_at = "scheduled", datetime.now(UTC)
    db.flush()  # sessions do not autoflush; the dispatcher must see the new due time
    engine.dispatch_due(db)
    from app.modules.ivr.engine import dispatch
    dispatch(db)
    record(db, actor, "followup_call", "case", f.case.code, None)
    db.commit()
    return _fu_out(db, f)


@router.post("/followups/{fid}/cancel", response_model=FollowUpOut)
def cancel_followup(fid: int, actor: Actor = Depends(require("cases:write")), db: Session = Depends(get_db)):
    f = _get_fu(db, actor, fid)
    if f.status not in ("scheduled", "missed"):
        raise AppError(409, "conflict", "এই ফলো-আপ বাতিল করা যায় না।", "This follow-up cannot be cancelled.")
    f.status = "cancelled"
    record(db, actor, "cancel", "followup", f.case.code, None)
    db.commit()
    return _fu_out(db, f)


# ---------- referrals ----------

class ReferralIn(BaseModel):
    level: Literal["l1", "l2", "l3", "supporting"]
    institution: str = Field(min_length=2, max_length=160)
    reason: str = Field(min_length=5, max_length=2000)


class AnswerIn(BaseModel):
    recommendation: str = Field(min_length=5, max_length=4000)


class CloseIn(BaseModel):
    note: str = Field(min_length=3, max_length=1000)


class ReferralOut(BaseModel):
    id: int
    code: str
    case_id: int
    case_code: str
    case_status: str
    farmer_name: str
    crop: Named | None
    area: Named
    level: str
    institution: str
    reason: str
    status: str
    specialist: str | None
    recommendation: str | None
    created_by: str | None
    created_at: datetime
    accepted_at: datetime | None
    answered_at: datetime | None
    closed_at: datetime | None
    close_note: str | None


def _ref_out(db: Session, r: Referral) -> ReferralOut:
    c = r.case
    from app.modules.geo.models import Area
    a = db.get(Area, r.area_id)
    return ReferralOut(id=r.id, code=r.code, case_id=c.id, case_code=c.code, case_status=c.status, farmer_name=c.farmer.full_name,
                       crop=Named(id=c.crop.id, name_bn=c.crop.name_bn, name_en=c.crop.name_en) if c.crop else None,
                       area=Named(id=a.id, name_bn=a.name_bn, name_en=a.name_en), level=r.level, institution=r.institution, reason=r.reason,
                       status=r.status, specialist=_name(db, r.specialist_id), recommendation=r.recommendation, created_by=_name(db, r.created_by),
                       created_at=r.created_at, accepted_at=r.accepted_at, answered_at=r.answered_at, closed_at=r.closed_at, close_note=r.close_note)


def _get_ref(db: Session, actor: Actor, rid: int) -> Referral:
    r = db.get(Referral, rid)
    scope = scope_area_ids(db, actor)
    if not r or (scope is not None and r.area_id not in scope):
        raise not_found("referral")
    return r


@router.get("/referrals", response_model=list[ReferralOut])
def list_referrals(status: str | None = None, case_id: int | None = None, actor: Actor = Depends(require("referrals:read")), db: Session = Depends(get_db)):
    q = _scope_cases(db, actor, select(Referral), Referral.area_id).order_by(Referral.created_at.desc()).limit(300)
    if status == "open":
        q = q.where(Referral.status.in_(("sent", "accepted")))
    elif status:
        q = q.where(Referral.status == status)
    if case_id:
        q = q.where(Referral.case_id == case_id)
    return [_ref_out(db, r) for r in db.scalars(q).unique()]


@router.get("/referrals/counts")
def referral_counts(actor: Actor = Depends(require("referrals:read")), db: Session = Depends(get_db)):
    q = _scope_cases(db, actor, select(Referral.status, func.count()).group_by(Referral.status), Referral.area_id)
    return dict(db.execute(q).all())


@router.get("/referrals/{rid}", response_model=ReferralOut)
def get_referral(rid: int, actor: Actor = Depends(require("referrals:read")), db: Session = Depends(get_db)):
    return _ref_out(db, _get_ref(db, actor, rid))


@router.post("/cases/{case_id}/referrals", response_model=ReferralOut, status_code=201)
def create_referral(case_id: int, body: ReferralIn, actor: Actor = Depends(require("cases:write")), db: Session = Depends(get_db)):
    c = get_case(db, actor, case_id)
    if db.scalar(select(Referral.id).where(Referral.case_id == c.id, Referral.status.in_(("sent", "accepted")))):
        raise AppError(409, "conflict", "এই কেসের একটি রেফারেল এখনও খোলা আছে।", "This case already has an open referral.")
    r = Referral(case_id=c.id, area_id=c.area_id, created_by=actor.id, **body.model_dump())
    db.add(r)
    db.flush()
    db.refresh(r)
    move(db, c, "referred", actor, note=f"{r.code}: {r.institution}", auto=True)
    record(db, actor, "create", "referral", r.code, {"case": c.code, "level": r.level})
    db.commit()
    return _ref_out(db, r)


@router.post("/referrals/{rid}/accept", response_model=ReferralOut)
def accept_referral(rid: int, actor: Actor = Depends(require("referrals:answer")), db: Session = Depends(get_db)):
    r = _get_ref(db, actor, rid)
    if r.status != "sent":
        raise AppError(409, "conflict", "রেফারেলটি আগেই গ্রহণ করা হয়েছে।", "The referral is no longer waiting.")
    r.status, r.specialist_id, r.accepted_at = "accepted", actor.id, datetime.now(UTC)
    record(db, actor, "accept", "referral", r.code, None)
    db.commit()
    return _ref_out(db, r)


@router.post("/referrals/{rid}/answer", response_model=ReferralOut)
def answer_referral(rid: int, body: AnswerIn, actor: Actor = Depends(require("referrals:answer")), db: Session = Depends(get_db)):
    r = _get_ref(db, actor, rid)
    if r.status not in ("sent", "accepted"):
        raise AppError(409, "conflict", "রেফারেলটির উত্তর আগেই দেওয়া হয়েছে।", "The referral has already been answered.")
    if r.specialist_id and r.specialist_id != actor.id and not actor.is_super:
        raise forbidden()
    t = datetime.now(UTC)
    r.status, r.specialist_id, r.recommendation, r.answered_at = "answered", actor.id, body.recommendation, t
    r.accepted_at = r.accepted_at or t
    record(db, actor, "answer", "referral", r.code, None)
    db.commit()
    return _ref_out(db, r)


@router.post("/referrals/{rid}/close", response_model=ReferralOut)
def close_referral(rid: int, body: CloseIn, actor: Actor = Depends(require("cases:write")), db: Session = Depends(get_db)):
    """The local officer has passed the recommendation on to the farmer."""
    r = _get_ref(db, actor, rid)
    if r.status != "answered":
        raise AppError(409, "conflict", "বিশেষজ্ঞের উত্তরের পরেই রেফারেল বন্ধ করা যায়।", "A referral can be closed only after the specialist answers.")
    r.status, r.closed_at, r.close_note = "closed", datetime.now(UTC), body.note
    record(db, actor, "close", "referral", r.code, None)
    db.commit()
    return _ref_out(db, r)


# ---------- resources directory ----------

class ResourceIn(BaseModel):
    area_id: int
    kind: Literal["equipment", "lab_kit", "input_supplier", "machinery"]
    name: str = Field(min_length=2, max_length=160)
    contact: str | None = Field(None, max_length=160)
    availability: Literal["available", "limited", "unavailable"] = "available"
    notes: str | None = Field(None, max_length=1000)


class ResourceOut(ResourceIn):
    id: int
    area: Named
    updated_at: datetime


def _res_out(r: Resource) -> ResourceOut:
    return ResourceOut(id=r.id, area_id=r.area_id, kind=r.kind, name=r.name, contact=r.contact, availability=r.availability, notes=r.notes,
                       area=Named(id=r.area.id, name_bn=r.area.name_bn, name_en=r.area.name_en), updated_at=r.updated_at)


def _visible_resource_areas(db: Session, actor: Actor) -> set[int] | None:
    """Resources in the actor's area, inside it, or above it (a district lab serves every block)."""
    scope = scope_area_ids(db, actor)
    if scope is None:
        return None
    from app.modules.climate.engine import ancestors
    return scope | (ancestors(db, actor.area_id) if actor.area_id else set())


@router.get("/resources", response_model=list[ResourceOut])
def list_resources(kind: str | None = None, q: str | None = Query(None, max_length=80), actor: Actor = Depends(require("areas:read")), db: Session = Depends(get_db)):
    stmt = select(Resource).order_by(Resource.kind, Resource.name)
    areas = _visible_resource_areas(db, actor)
    if areas is not None:
        stmt = stmt.where(Resource.area_id.in_(areas))
    if kind:
        stmt = stmt.where(Resource.kind == kind)
    if q:
        stmt = stmt.where(Resource.name.ilike(f"%{q}%"))
    return [_res_out(r) for r in db.scalars(stmt)]


@router.post("/resources", response_model=ResourceOut, status_code=201)
def create_resource(body: ResourceIn, actor: Actor = Depends(require("resources:write")), db: Session = Depends(get_db)):
    ensure_area_in_scope(db, actor, body.area_id)
    r = Resource(**body.model_dump(), updated_by=actor.id)
    db.add(r)
    db.flush()
    db.refresh(r)
    record(db, actor, "create", "resource", str(r.id), {"name": r.name, "kind": r.kind})
    db.commit()
    return _res_out(r)


@router.put("/resources/{rid}", response_model=ResourceOut)
def update_resource(rid: int, body: ResourceIn, actor: Actor = Depends(require("resources:write")), db: Session = Depends(get_db)):
    r = db.get(Resource, rid)
    if not r:
        raise not_found("resource")
    ensure_area_in_scope(db, actor, r.area_id)
    ensure_area_in_scope(db, actor, body.area_id)
    for k, v in body.model_dump().items():
        setattr(r, k, v)
    r.updated_by = actor.id
    record(db, actor, "update", "resource", str(r.id), body.model_dump())
    db.commit()
    db.refresh(r)
    return _res_out(r)


@router.delete("/resources/{rid}", status_code=204)
def delete_resource(rid: int, actor: Actor = Depends(require("resources:write")), db: Session = Depends(get_db)):
    r = db.get(Resource, rid)
    if not r:
        raise not_found("resource")
    ensure_area_in_scope(db, actor, r.area_id)
    record(db, actor, "delete", "resource", str(r.id), {"name": r.name})
    db.delete(r)
    db.commit()

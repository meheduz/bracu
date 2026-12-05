from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core import ratelimit, storage
from app.core.audit import record
from app.core.db import get_db
from app.core.errors import AppError, forbidden, not_found
from app.core.rbac import Actor, current_actor, require, scope_area_ids
from app.modules.auth.models import User
from app.modules.clinic.models import TRANSITIONS, Case, CaseEvent, CasePhoto, Diagnosis, DiagnosticTest, Prescription
from app.modules.clinic.schemas import (
    CaseDetail,
    CaseIn,
    CaseOut,
    CasePage,
    CasePatch,
    DiagnosisIn,
    DiagnosisOut,
    EventOut,
    FarmerReportIn,
    PhotoOut,
    PrescriptionIn,
    PrescriptionOut,
    StatusIn,
    TestIn,
    TestOut,
)
from app.modules.crops.models import Crop
from app.modules.farmers import service as farmers
from app.modules.farmers.models import Farmer, Field
from app.modules.farmers.schemas import Named

router = APIRouter(tags=["clinic"])


# ---------- helpers ----------

def _name(db: Session, uid: int | None) -> str | None:
    u = db.get(User, uid) if uid else None
    return u.full_name if u else None


def _named(x) -> Named:
    return Named(id=x.id, name_bn=x.name_bn, name_en=x.name_en)


def move(db: Session, case: Case, to: str, actor: Actor, note: str | None = None, auto: bool = False) -> None:
    """Change status with a history row. Automatic moves only go forward and never error."""
    if case.status == to:
        return
    if to not in TRANSITIONS[case.status]:
        if auto:
            return
        raise AppError(409, "bad_transition", "এই অবস্থা থেকে সেখানে যাওয়া যায় না।", f"A case cannot move from {case.status} to {to}.")
    if case.status in ("recovered", "referred") and to == "examination":
        case.reopened_count += 1
        case.closed_at = None
    if to in ("recovered",):
        case.closed_at = datetime.now(UTC)
    db.add(CaseEvent(case_id=case.id, from_status=case.status, to_status=to, note=note, actor_id=actor.id))
    case.status = to


def _test_out(db: Session, t: DiagnosticTest) -> TestOut:
    return TestOut(**{k: getattr(t, k) for k in TestOut.model_fields if k != "tested_by"}, tested_by=_name(db, t.tested_by))


def _dx_out(db: Session, d: Diagnosis) -> DiagnosisOut:
    return DiagnosisOut(id=d.id, summary=d.summary, category=d.category, preliminary=d.preliminary, officer=_name(db, d.officer_id), created_at=d.created_at)


def _rx_out(db: Session, r: Prescription) -> PrescriptionOut:
    return PrescriptionOut(id=r.id, code=r.code, diagnosis=_dx_out(db, r.diagnosis), items=r.items, follow_up_days=r.follow_up_days,
                           follow_up_due=r.approved_at + timedelta(days=r.follow_up_days) if r.follow_up_days else None,
                           voice_bn=r.voice_bn, approved_by=_name(db, r.approved_by) or "", approved_at=r.approved_at)


def case_out(db: Session, c: Case) -> CaseOut:
    return CaseOut(
        id=c.id, code=c.code, farmer={"id": c.farmer.id, "code": c.farmer.code, "full_name": c.farmer.full_name, "phone": c.farmer.phone},
        village=_named(c.farmer.village), field={"id": c.field.id, "code": c.field.code} if c.field else None, crop=_named(c.crop) if c.crop else None,
        source=c.source, complaint_at=c.complaint_at, symptoms=c.symptoms, priority=c.priority, category=c.category, status=c.status,
        officer=_name(db, c.assigned_officer_id) or "", reopened_count=c.reopened_count, created_at=c.created_at, updated_at=c.updated_at,
    )


def case_detail(db: Session, c: Case, for_farmer: bool = False) -> CaseDetail:
    db.refresh(c)
    return CaseDetail(
        **case_out(db, c).model_dump(),
        affected_decimals=float(c.affected_decimals) if c.affected_decimals is not None else None, duration_days=c.duration_days,
        previous_treatment=c.previous_treatment, history=None if for_farmer else c.history, examination=None if for_farmer else c.examination,
        allowed_next=[] if for_farmer else sorted(TRANSITIONS[c.status]),
        events=[EventOut(from_status=e.from_status, to_status=e.to_status, note=None if for_farmer else e.note, actor=_name(db, e.actor_id), at=e.at) for e in c.events],
        photos=[PhotoOut(id=p.id, url=f"/api/photos/{p.id}", caption=p.caption, at=p.at) for p in c.photos if not p.content_type.startswith("audio/")],
        recordings=[PhotoOut(id=p.id, url=f"/api/photos/{p.id}", caption=p.caption, at=p.at) for p in c.photos if p.content_type.startswith("audio/")],
        tests=[] if for_farmer else [_test_out(db, t) for t in c.tests],
        diagnoses=[_dx_out(db, d) for d in c.diagnoses if not for_farmer or not d.preliminary or c.prescriptions],
        prescriptions=[_rx_out(db, r) for r in c.prescriptions],
    )


def _scoped(db: Session, actor: Actor):
    q = select(Case)
    scope = scope_area_ids(db, actor)
    return q if scope is None else q.where(Case.area_id.in_(scope))


def get_case(db: Session, actor: Actor, case_id: int) -> Case:
    c = db.scalar(_scoped(db, actor).where(Case.id == case_id))
    if not c:
        raise not_found("case")
    return c


def _own_farmer(db: Session, actor: Actor) -> Farmer:
    f = db.scalar(select(Farmer).where(Farmer.user_id == actor.id, Farmer.deleted_at.is_(None)))
    if not f:
        raise forbidden()
    return f


# ---------- cases (staff) ----------

@router.get("/cases", response_model=CasePage)
def list_cases(
    status: str | None = None, priority: str | None = None, q: str | None = None, mine: bool = False, open: bool | None = None,
    farmer_id: int | None = None, limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0),
    actor: Actor = Depends(require("cases:read")), db: Session = Depends(get_db),
):
    stmt = _scoped(db, actor)
    if status:
        stmt = stmt.where(Case.status == status)
    if open is not None:
        closed = Case.status.in_(("recovered", "referred"))
        stmt = stmt.where(~closed if open else closed)
    if priority:
        stmt = stmt.where(Case.priority == priority)
    if mine:
        stmt = stmt.where(Case.assigned_officer_id == actor.id)
    if farmer_id:
        stmt = stmt.where(Case.farmer_id == farmer_id)
    if q:
        stmt = stmt.join(Farmer, Case.farmer_id == Farmer.id).where(or_(Case.code.ilike(f"%{q}%"), func.lower(Farmer.full_name).contains(q.lower()), Farmer.phone.contains(q), Farmer.code.ilike(f"%{q}%")))
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    # urgent first, then oldest open complaint first
    order = func.array_position(["urgent", "high", "routine"], Case.priority)
    rows = db.scalars(stmt.order_by(order, Case.complaint_at).limit(limit).offset(offset)).unique().all()
    return CasePage(total=total, items=[case_out(db, c) for c in rows])


def _check_field(db: Session, farmer: Farmer, field_id: int | None) -> Field | None:
    if field_id is None:
        return None
    fl = db.get(Field, field_id)
    if not fl or fl.farmer_id != farmer.id or fl.deleted_at is not None:
        raise AppError(422, "invalid_reference", "জমিটি এই কৃষকের নয়।", "This field does not belong to the farmer.", {"field_id": "This field does not belong to the farmer."})
    return fl


def _new_case(db: Session, actor: Actor, farmer: Farmer, data: dict, source: str) -> Case:
    fl = _check_field(db, farmer, data.pop("field_id", None))
    crop_id = data.pop("crop_id", None) or (fl.crop_id if fl else farmer.primary_crop_id)
    if crop_id and not db.get(Crop, crop_id):
        raise AppError(422, "invalid_reference", "ফসলটি পাওয়া যায়নি।", "Unknown crop.", {"crop_id": "Unknown crop."})
    data["complaint_at"] = data.get("complaint_at") or datetime.now(UTC)
    c = Case(**data, farmer_id=farmer.id, field_id=fl.id if fl else None, crop_id=crop_id, area_id=farmer.area_id, source=source,
             assigned_officer_id=farmer.officer_id, created_by=actor.id)
    db.add(c)
    db.flush()
    db.add(CaseEvent(case_id=c.id, from_status=None, to_status="registered", actor_id=actor.id))
    db.refresh(c)
    record(db, actor, "create", "case", c.code, {"farmer": farmer.code, "source": source})
    return c


@router.post("/cases", response_model=CaseDetail, status_code=201)
def create_case(body: CaseIn, actor: Actor = Depends(require("cases:write")), db: Session = Depends(get_db)):
    farmer = farmers.get_farmer(db, actor, body.farmer_id)
    data = body.model_dump(exclude={"farmer_id", "source"})
    c = _new_case(db, actor, farmer, data, body.source)
    db.commit()
    return case_detail(db, c)


@router.get("/cases/{case_id}", response_model=CaseDetail)
def read_case(case_id: int, actor: Actor = Depends(require("cases:read")), db: Session = Depends(get_db)):
    return case_detail(db, get_case(db, actor, case_id))


@router.patch("/cases/{case_id}", response_model=CaseDetail)
def update_case(case_id: int, body: CasePatch, actor: Actor = Depends(require("cases:write")), db: Session = Depends(get_db)):
    c = get_case(db, actor, case_id)
    changes = body.model_dump(exclude_unset=True)
    for k, v in changes.items():
        setattr(c, k, v)
    if changes.get("examination") and c.status == "registered":
        move(db, c, "examination", actor, auto=True)
    record(db, actor, "update", "case", c.code, {k: str(v) for k, v in changes.items()})
    db.commit()
    return case_detail(db, c)


@router.post("/cases/{case_id}/status", response_model=CaseDetail)
def change_status(case_id: int, body: StatusIn, actor: Actor = Depends(require("cases:write")), db: Session = Depends(get_db)):
    c = get_case(db, actor, case_id)
    if body.to == "treated" and not c.prescriptions:
        raise AppError(409, "bad_transition", "চিকিৎসা দেওয়ার আগে প্রেসক্রিপশন দিন।", "Issue a prescription before marking treatment provided.")
    if body.to == "diagnosed" and not c.diagnoses:
        raise AppError(409, "bad_transition", "আগে রোগনির্ণয় লিখুন।", "Record a diagnosis first.")
    before = c.status
    move(db, c, body.to, actor, body.note)
    record(db, actor, "status", "case", c.code, {"from": before, "to": body.to, "note": body.note})
    db.commit()
    return case_detail(db, c)


# ---------- photos ----------

def _photo_access(db: Session, actor: Actor, case_id: int) -> Case:
    if actor.role == "farmer":
        c = db.get(Case, case_id)
        if not c or c.farmer_id != _own_farmer(db, actor).id:
            raise not_found("case")
        return c
    if not actor.can("cases:read"):
        raise forbidden()
    return get_case(db, actor, case_id)


@router.post("/cases/{case_id}/photos", response_model=PhotoOut, status_code=201, dependencies=[ratelimit.per_ip("photo", 60, 3600)])
async def upload_photo(case_id: int, file: UploadFile = File(...), caption: str | None = Form(None), actor: Actor = Depends(current_actor), db: Session = Depends(get_db)):
    c = _photo_access(db, actor, case_id)
    if actor.role != "farmer" and not actor.can("cases:write") and not actor.can("lab:write"):
        raise forbidden()
    if actor.role == "farmer" and not actor.can("self:report"):
        raise forbidden()
    if sum(not p.content_type.startswith("audio/") for p in c.photos) >= 10:
        raise AppError(409, "too_many", "একটি কেসে সর্বোচ্চ ১০টি ছবি।", "A case can hold at most 10 photos.")
    key = storage.save(f"cases/{c.id}", await file.read(), file.content_type or "")
    p = CasePhoto(case_id=c.id, object_key=key, content_type=file.content_type, caption=(caption or "")[:200] or None, uploaded_by=actor.id)
    db.add(p)
    db.flush()
    db.refresh(p)
    record(db, actor, "upload", "case_photo", c.code)
    db.commit()
    return PhotoOut(id=p.id, url=f"/api/photos/{p.id}", caption=p.caption, at=p.at)


@router.post("/cases/{case_id}/audio", response_model=PhotoOut, status_code=201, dependencies=[ratelimit.per_ip("photo", 60, 3600)])
async def upload_audio(case_id: int, file: UploadFile = File(...), actor: Actor = Depends(current_actor), db: Session = Depends(get_db)):
    """A spoken description of the problem (M06: symptoms by text or voice). Stored with the case's other attachments."""
    c = _photo_access(db, actor, case_id)
    if actor.role == "farmer" and not actor.can("self:report"):
        raise forbidden()
    if actor.role != "farmer" and not actor.can("cases:write"):
        raise forbidden()
    if sum(p.content_type.startswith("audio/") for p in c.photos) >= 3:
        raise AppError(409, "too_many", "একটি কেসে সর্বোচ্চ ৩টি রেকর্ডিং।", "A case can hold at most 3 recordings.")
    content_type = (file.content_type or "").split(";")[0].strip()
    key = storage.save(f"cases/{c.id}", await file.read(), content_type, kind="audio")
    p = CasePhoto(case_id=c.id, object_key=key, content_type=content_type, uploaded_by=actor.id)
    db.add(p)
    db.flush()
    db.refresh(p)
    record(db, actor, "upload", "case_audio", c.code)
    db.commit()
    return PhotoOut(id=p.id, url=f"/api/photos/{p.id}", caption=p.caption, at=p.at)


@router.get("/photos/{photo_id}")
def get_photo(photo_id: int, actor: Actor = Depends(current_actor), db: Session = Depends(get_db)):
    p = db.get(CasePhoto, photo_id)
    if not p:
        raise not_found("photo")
    _photo_access(db, actor, p.case_id)
    return FileResponse(storage.path_for(p.object_key), media_type=p.content_type, headers={"Cache-Control": "private, max-age=3600"})


# ---------- lab tests (M07) ----------

@router.post("/cases/{case_id}/tests", response_model=CaseDetail, status_code=201)
def add_test(case_id: int, body: TestIn, actor: Actor = Depends(require("lab:write")), db: Session = Depends(get_db)):
    c = get_case(db, actor, case_id)
    t = DiagnosticTest(**body.model_dump(), case_id=c.id, tested_by=actor.id)
    db.add(t)
    db.flush()
    db.refresh(t)
    if c.status in ("registered", "examination"):
        move(db, c, "testing", actor, auto=True)
    record(db, actor, "create", "lab_test", t.code, {"case": c.code, "confirmed": t.confirmed})
    db.commit()
    return case_detail(db, c)


@router.patch("/tests/{test_id}", response_model=CaseDetail)
def update_test(test_id: int, body: TestIn, actor: Actor = Depends(require("lab:write")), db: Session = Depends(get_db)):
    t = db.get(DiagnosticTest, test_id)
    if not t:
        raise not_found("test")
    c = get_case(db, actor, t.case_id)
    for k, v in body.model_dump().items():
        setattr(t, k, v)
    record(db, actor, "update", "lab_test", t.code)
    db.commit()
    return case_detail(db, c)


# ---------- diagnosis and prescription (M06 steps 5–6, M08) ----------

@router.post("/cases/{case_id}/diagnoses", response_model=CaseDetail, status_code=201)
def add_diagnosis(case_id: int, body: DiagnosisIn, actor: Actor = Depends(require("cases:write")), db: Session = Depends(get_db)):
    c = get_case(db, actor, case_id)
    db.add(Diagnosis(**body.model_dump(), case_id=c.id, officer_id=actor.id))
    c.category = body.category
    db.flush()
    move(db, c, "diagnosed", actor, auto=True)
    record(db, actor, "diagnose", "case", c.code, {"category": body.category, "preliminary": body.preliminary})
    db.commit()
    return case_detail(db, c)


@router.post("/cases/{case_id}/prescriptions", response_model=CaseDetail, status_code=201)
def add_prescription(case_id: int, body: PrescriptionIn, actor: Actor = Depends(require("prescriptions:write")), db: Session = Depends(get_db)):
    c = get_case(db, actor, case_id)
    dx = db.get(Diagnosis, body.diagnosis_id)
    if not dx or dx.case_id != c.id:
        raise AppError(422, "invalid_reference", "রোগনির্ণয়টি এই কেসের নয়।", "This diagnosis is not on this case.", {"diagnosis_id": "This diagnosis is not on this case."})
    rx = Prescription(case_id=c.id, diagnosis_id=dx.id, items=[i.model_dump() for i in body.items], follow_up_days=body.follow_up_days,
                      voice_bn=body.voice_bn, approved_by=actor.id)
    db.add(rx)
    db.flush()
    db.refresh(rx)
    move(db, c, "treated", actor, auto=True)
    from app.modules.care.engine import schedule_for_prescription
    schedule_for_prescription(db, c, rx)
    record(db, actor, "create", "prescription", rx.code, {"case": c.code})
    db.commit()
    return case_detail(db, c)


# ---------- farmer self-service ----------

@router.get("/me/cases", response_model=list[CaseOut])
def my_cases(actor: Actor = Depends(require("self:read")), db: Session = Depends(get_db)):
    f = _own_farmer(db, actor)
    return [case_out(db, c) for c in db.scalars(select(Case).where(Case.farmer_id == f.id).order_by(Case.complaint_at.desc())).unique()]


@router.post("/me/cases", response_model=CaseDetail, status_code=201, dependencies=[ratelimit.per_ip("self_report", 10, 3600)])
def report_problem(body: FarmerReportIn, actor: Actor = Depends(require("self:report")), db: Session = Depends(get_db)):
    """A farmer reports a crop problem from the portal; it lands in their officer's clinic queue."""
    f = _own_farmer(db, actor)
    c = _new_case(db, actor, f, {"field_id": body.field_id, "symptoms": body.symptoms.strip()}, "portal")
    db.commit()
    return case_detail(db, c, for_farmer=True)


@router.get("/me/cases/{case_id}", response_model=CaseDetail)
def my_case(case_id: int, actor: Actor = Depends(require("self:read")), db: Session = Depends(get_db)):
    c = db.get(Case, case_id)
    if not c or c.farmer_id != _own_farmer(db, actor).id:
        raise not_found("case")
    return case_detail(db, c, for_farmer=True)

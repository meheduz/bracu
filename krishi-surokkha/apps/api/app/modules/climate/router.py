from datetime import UTC, datetime

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.audit import record
from app.core.db import get_db
from app.core.errors import AppError, forbidden, not_found
from app.core.rbac import Actor, ensure_area_in_scope, require, scope_area_ids
from app.modules.auth.models import User
from app.modules.climate import engine
from app.modules.climate.models import Advisory, CropRule, WeatherAlert
from app.modules.climate.schemas import (
    AdvisoryDetail,
    AdvisoryField,
    AdvisoryOut,
    AlertCreated,
    AlertIn,
    AlertOut,
    ApproveIn,
    DismissIn,
    RuleIn,
    RuleOut,
)
from app.modules.crops.models import Crop
from app.modules.farmers.schemas import Named

router = APIRouter(tags=["climate"])


def _named(x) -> Named:
    return Named(id=x.id, name_bn=x.name_bn, name_en=x.name_en)


def _is_active(a: WeatherAlert, now: datetime) -> bool:
    return a.cancelled_at is None and a.valid_from <= now and (a.valid_to is None or a.valid_to > now)


def _alert_out(db: Session, a: WeatherAlert) -> AlertOut:
    n = db.scalar(select(func.count()).where(Advisory.alert_id == a.id)) or 0
    return AlertOut(id=a.id, code=a.code, type=a.type, severity=a.severity, area=_named(a.area), source=a.source, valid_from=a.valid_from,
                    valid_to=a.valid_to, detail=a.detail, value=float(a.value) if a.value is not None else None, unit=a.unit,
                    cancelled_at=a.cancelled_at, active=_is_active(a, datetime.now(UTC)), created_at=a.created_at, advisories=n)


def _username(db: Session, uid: int | None) -> str | None:
    return db.get(User, uid).full_name if uid else None


def _rule_out(db: Session, r: CropRule) -> RuleOut:
    return RuleOut(id=r.id, code=r.code, version=r.version, title_bn=r.title_bn, title_en=r.title_en, crop=_named(r.crop) if r.crop else None,
                   stage_codes=r.stage_codes, trigger=r.trigger, action_bn=r.action_bn, action_en=r.action_en, status=r.status,
                   approved_at=r.approved_at, approved_by=_username(db, r.approved_by), created_at=r.created_at)


def _visible_alert_areas(db: Session, actor: Actor) -> set[int] | None:
    """An alert is visible if it covers the actor's area (raised above it) or lies inside it."""
    scope = scope_area_ids(db, actor)
    if scope is None:
        return None
    return scope | (engine.ancestors(db, actor.area_id) if actor.area_id else set())


# ---------- alerts ----------

@router.get("/climate/alerts", response_model=list[AlertOut])
def list_alerts(active: bool | None = None, limit: int = Query(100, le=500), actor: Actor = Depends(require("climate:read")), db: Session = Depends(get_db)):
    q = select(WeatherAlert).order_by(WeatherAlert.valid_from.desc()).limit(limit)
    areas = _visible_alert_areas(db, actor)
    if areas is not None:
        q = q.where(WeatherAlert.area_id.in_(areas))
    now = datetime.now(UTC)
    if active is not None:
        cond = (WeatherAlert.cancelled_at.is_(None)) & (WeatherAlert.valid_from <= now) & or_(WeatherAlert.valid_to.is_(None), WeatherAlert.valid_to > now)
        q = q.where(cond if active else ~cond)
    return [_alert_out(db, a) for a in db.scalars(q)]


@router.post("/climate/alerts", response_model=AlertCreated, status_code=201)
def create_alert(body: AlertIn, actor: Actor = Depends(require("climate:write")), db: Session = Depends(get_db)):
    ensure_area_in_scope(db, actor, body.area_id)
    a = WeatherAlert(**body.model_dump(exclude={"valid_from"}), valid_from=body.valid_from or datetime.now(UTC), created_by=actor.id)
    db.add(a)
    db.flush()
    db.refresh(a)
    drafts = engine.evaluate(db, [a]) if _is_active(a, datetime.now(UTC)) else []
    record(db, actor, "create", "alert", a.code, {"type": a.type, "severity": a.severity, "area_id": a.area_id, "source": a.source, "drafts": len(drafts)})
    db.commit()
    return AlertCreated(**_alert_out(db, a).model_dump(), drafts_created=len(drafts))


@router.post("/climate/alerts/{alert_id}/cancel", response_model=AlertOut)
def cancel_alert(alert_id: int, actor: Actor = Depends(require("climate:write")), db: Session = Depends(get_db)):
    a = db.get(WeatherAlert, alert_id)
    if not a:
        raise not_found("alert")
    ensure_area_in_scope(db, actor, a.area_id)
    now = datetime.now(UTC)
    a.cancelled_at = a.cancelled_at or now
    for adv in db.scalars(select(Advisory).where(Advisory.alert_id == a.id, Advisory.status == "draft")):
        adv.status, adv.note, adv.decided_by, adv.decided_at = "dismissed", "Alert cancelled", actor.id, now
    record(db, actor, "cancel", "alert", a.code)
    db.commit()
    return _alert_out(db, a)


# ---------- rules ----------

@router.get("/rules", response_model=list[RuleOut])
def list_rules(_: Actor = Depends(require("rules:read")), db: Session = Depends(get_db)):
    return [_rule_out(db, r) for r in db.scalars(select(CropRule).order_by(CropRule.code, CropRule.version.desc()))]


def _check_rule_refs(db: Session, body: RuleIn) -> None:
    if body.crop_id:
        crop = db.get(Crop, body.crop_id)
        if not crop:
            raise AppError(422, "invalid_reference", "ফসলটি পাওয়া যায়নি।", "Unknown crop.", {"crop_id": "Unknown crop."})
        bad = set(body.stage_codes) - {s.code for s in crop.stages}
        if bad:
            raise AppError(422, "invalid_reference", "পর্যায়টি এই ফসলের নয়।", "A stage does not belong to this crop.", {"stage_codes": "A stage does not belong to this crop."})


@router.post("/rules", response_model=RuleOut, status_code=201)
def create_rule(body: RuleIn, actor: Actor = Depends(require("rules:approve")), db: Session = Depends(get_db)):
    """A new rule, or a new draft version of an existing code. The approved version keeps running until the draft is approved."""
    _check_rule_refs(db, body)
    if db.scalar(select(CropRule.id).where(CropRule.code == body.code, CropRule.status == "draft")):
        raise AppError(409, "conflict", "এই কোডের একটি খসড়া আগেই আছে।", "A draft of this rule already exists.", {"code": "A draft of this rule already exists."})
    version = (db.scalar(select(func.max(CropRule.version)).where(CropRule.code == body.code)) or 0) + 1
    r = CropRule(**body.model_dump(exclude={"trigger"}), trigger=body.trigger.model_dump(exclude_none=True), version=version, created_by=actor.id)
    db.add(r)
    db.flush()
    db.refresh(r)
    record(db, actor, "create", "rule", f"{r.code} v{r.version}")
    db.commit()
    return _rule_out(db, r)


def _draft(db: Session, rule_id: int) -> CropRule:
    r = db.get(CropRule, rule_id)
    if not r:
        raise not_found("rule")
    return r


@router.put("/rules/{rule_id}", response_model=RuleOut)
def update_rule(rule_id: int, body: RuleIn, actor: Actor = Depends(require("rules:approve")), db: Session = Depends(get_db)):
    r = _draft(db, rule_id)
    if r.status != "draft" or body.code != r.code:
        raise AppError(409, "conflict", "শুধু খসড়া নিয়ম সম্পাদনা করা যায়।", "Only draft rules can be edited; create a new version instead.")
    _check_rule_refs(db, body)
    for k, v in body.model_dump(exclude={"trigger", "code"}).items():
        setattr(r, k, v)
    r.trigger = body.trigger.model_dump(exclude_none=True)
    record(db, actor, "update", "rule", f"{r.code} v{r.version}")
    db.commit()
    db.refresh(r)
    return _rule_out(db, r)


@router.post("/rules/{rule_id}/approve", response_model=RuleOut)
def approve_rule(rule_id: int, actor: Actor = Depends(require("rules:approve")), db: Session = Depends(get_db)):
    """Approve a draft. The previous approved version of the same code is retired, and active alerts are re-checked against the new rule."""
    r = _draft(db, rule_id)
    if r.status != "draft":
        raise AppError(409, "conflict", "শুধু খসড়া নিয়ম অনুমোদন করা যায়।", "Only draft rules can be approved.")
    for old in db.scalars(select(CropRule).where(CropRule.code == r.code, CropRule.status == "approved")):
        old.status = "retired"
    r.status, r.approved_by, r.approved_at = "approved", actor.id, datetime.now(UTC)
    db.flush()
    drafts = engine.evaluate(db, engine.active_alerts(db), [r])
    record(db, actor, "approve", "rule", f"{r.code} v{r.version}", {"drafts": len(drafts)})
    db.commit()
    return _rule_out(db, r)


@router.post("/rules/{rule_id}/retire", response_model=RuleOut)
def retire_rule(rule_id: int, actor: Actor = Depends(require("rules:approve")), db: Session = Depends(get_db)):
    r = _draft(db, rule_id)
    r.status = "retired"
    record(db, actor, "retire", "rule", f"{r.code} v{r.version}")
    db.commit()
    return _rule_out(db, r)


# ---------- advisories ----------

def _adv_query(db: Session, actor: Actor):
    q = select(Advisory)
    if actor.role == "officer":
        return q.where(Advisory.officer_id == actor.id)
    scope = scope_area_ids(db, actor)
    return q if scope is None else q.where(Advisory.area_id.in_(scope))


def _adv_out(db: Session, a: Advisory, detail: bool = False) -> AdvisoryOut | AdvisoryDetail:
    farmers = {f.farmer_id: f.farmer for f in a.fields}
    base = dict(id=a.id, code=a.code, status=a.status, message_bn=a.message_bn, original_bn=a.original_bn, note=a.note, simulated=a.simulated,
                rule=_rule_out(db, a.rule), alert=_alert_out(db, a.alert), officer=_username(db, a.officer_id) or "", field_count=len(a.fields),
                farmer_count=len(farmers), reachable=sum(1 for f in farmers.values() if f.ivr_consent and f.deleted_at is None),
                decided_by=_username(db, a.decided_by), decided_at=a.decided_at, created_at=a.created_at)
    if not detail:
        return AdvisoryOut(**base)
    return AdvisoryDetail(**base, fields=[AdvisoryField(
        id=f.id, code=f.code, crop=_named(f.crop), stage=_named(f.stage) if f.stage else None, land_decimals=float(f.land_decimals), village=_named(f.village),
        farmer_id=f.farmer_id, farmer_code=f.farmer.code, farmer_name=f.farmer.full_name, phone=f.farmer.phone, ivr_consent=f.farmer.ivr_consent,
    ) for f in a.fields])


def _get_adv(db: Session, actor: Actor, adv_id: int) -> Advisory:
    a = db.scalar(_adv_query(db, actor).where(Advisory.id == adv_id))
    if not a:
        raise not_found("advisory")
    return a


@router.get("/advisories", response_model=list[AdvisoryOut])
def list_advisories(status: str | None = None, alert_id: int | None = None, actor: Actor = Depends(require("climate:read")), db: Session = Depends(get_db)):
    q = _adv_query(db, actor).order_by(Advisory.created_at.desc()).limit(200)
    if status:
        q = q.where(Advisory.status == status)
    if alert_id:
        q = q.where(Advisory.alert_id == alert_id)
    return [_adv_out(db, a) for a in db.scalars(q)]


@router.get("/advisories/{adv_id}", response_model=AdvisoryDetail)
def get_advisory(adv_id: int, actor: Actor = Depends(require("climate:read")), db: Session = Depends(get_db)):
    return _adv_out(db, _get_adv(db, actor, adv_id), detail=True)


def _decide(db: Session, actor: Actor, adv_id: int) -> Advisory:
    if not actor.can("advisories:approve"):
        raise forbidden()
    a = _get_adv(db, actor, adv_id)
    if a.status != "draft":
        raise AppError(409, "conflict", "এই পরামর্শের সিদ্ধান্ত আগেই নেওয়া হয়েছে।", "This advisory has already been decided.")
    return a


@router.post("/advisories/{adv_id}/approve", response_model=AdvisoryDetail)
def approve_advisory(adv_id: int, body: ApproveIn, actor: Actor = Depends(require("climate:read")), db: Session = Depends(get_db)):
    """Approve as drafted, or with a revised Bengali message (status 'revised'). Approved advice is what IVR campaigns send."""
    a = _decide(db, actor, adv_id)
    revised = bool(body.message_bn and body.message_bn.strip() != a.message_bn.strip())
    if revised:
        a.message_bn = body.message_bn.strip()
    a.status, a.note, a.decided_by, a.decided_at = ("revised" if revised else "approved"), body.note, actor.id, datetime.now(UTC)
    record(db, actor, a.status, "advisory", a.code, {"message_bn": a.message_bn} if revised else None)
    db.commit()
    return _adv_out(db, a, detail=True)


@router.post("/advisories/{adv_id}/dismiss", response_model=AdvisoryDetail)
def dismiss_advisory(adv_id: int, body: DismissIn, actor: Actor = Depends(require("climate:read")), db: Session = Depends(get_db)):
    a = _decide(db, actor, adv_id)
    a.status, a.note, a.decided_by, a.decided_at = "dismissed", body.note, actor.id, datetime.now(UTC)
    record(db, actor, "dismiss", "advisory", a.code, {"note": body.note})
    db.commit()
    return _adv_out(db, a, detail=True)

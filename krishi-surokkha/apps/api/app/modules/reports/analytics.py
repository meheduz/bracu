"""Dashboards for admins and officers: clinic, IVR, follow-up, referral and impact figures, disease surveillance and the risk map."""
from collections import Counter, defaultdict
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.rbac import Actor, require, scope_area_ids
from app.modules.care.models import FollowUp, Referral
from app.modules.climate.engine import active_alerts, ancestors
from app.modules.climate.models import SEVERITIES, Advisory
from app.modules.clinic.models import Case
from app.modules.farmers.models import Farmer, Field
from app.modules.geo.models import Village
from app.modules.iot.models import Station
from app.modules.ivr.models import CallbackRequest, CallLog, Campaign, IvrResponse

router = APIRouter(prefix="/reports", tags=["reports"])

SURGE_WINDOW_DAYS = 14
SURGE_BASELINE_WEEKS = 8
SURGE_MIN_CASES = 3
SURGE_FACTOR = 2.0
REFERRAL_OVERDUE_DAYS = 3


def _months(n: int, now: datetime) -> list[str]:
    y, m = now.year, now.month
    out = []
    for _ in range(n):
        out.append(f"{y:04d}-{m:02d}")
        y, m = (y, m - 1) if m > 1 else (y - 1, 12)
    return out[::-1]


@router.get("/analytics")
def analytics(months: int = Query(6, ge=1, le=24), actor: Actor = Depends(require("reports:read")), db: Session = Depends(get_db)):
    scope = scope_area_ids(db, actor)

    def sc(q, col):
        return q if scope is None else q.where(col.in_(scope))

    now = datetime.now(UTC)
    keys = _months(months, now)
    start = datetime.fromisoformat(keys[0] + "-01T00:00:00+00:00")

    cases = db.scalars(sc(select(Case), Case.area_id)).unique().all()
    by_cat = Counter(c.category or "uncategorized" for c in cases)
    reg, res = Counter(), Counter()
    for c in cases:
        if c.created_at >= start:
            reg[c.created_at.strftime("%Y-%m")] += 1
        if c.status == "recovered" and c.closed_at and c.closed_at >= start:
            res[c.closed_at.strftime("%Y-%m")] += 1
    monthly = [{"month": k, "registered": reg[k], "resolved": res[k]} for k in keys]

    calls = db.execute(sc(select(CallLog.result, Campaign.kind).join(Campaign, CallLog.campaign_id == Campaign.id, isouter=True)
                          .join(Farmer, CallLog.farmer_id == Farmer.id).where(CallLog.direction == "out"), Farmer.area_id)).all()
    kinds: dict[str, Counter] = defaultdict(Counter)
    for result, kind in calls:
        kinds[kind or "general"][result] += 1
    placed = sum(1 for r, _ in calls if r != "skipped_no_consent")
    answered = sum(1 for r, _ in calls if r == "answered")
    keypad = dict(db.execute(sc(select(IvrResponse.interpreted_as, func.count()).join(CallLog).join(Farmer, CallLog.farmer_id == Farmer.id)
                                .group_by(IvrResponse.interpreted_as), Farmer.area_id)).all())
    inbound = db.scalar(sc(select(func.count(CallLog.id)).join(Farmer, CallLog.farmer_id == Farmer.id).where(CallLog.direction == "in"), Farmer.area_id)) or 0
    callbacks_open = db.scalar(sc(select(func.count(CallbackRequest.id)).where(CallbackRequest.status == "open"), CallbackRequest.area_id)) or 0

    fus = db.scalars(sc(select(FollowUp).join(Case, FollowUp.case_id == Case.id), Case.area_id)).unique().all()
    outcomes = Counter(f.outcome for f in fus if f.outcome)
    fu_open = sum(1 for f in fus if f.status in ("scheduled", "calling", "missed"))
    fu_overdue = sum(1 for f in fus if f.status in ("scheduled", "missed") and f.due_at <= now)

    refs = db.scalars(sc(select(Referral), Referral.area_id)).unique().all()
    answered_h = [(r.answered_at - r.created_at).total_seconds() / 3600 for r in refs if r.answered_at]
    ref_overdue = sum(1 for r in refs if r.status in ("sent", "accepted") and now - r.created_at > timedelta(days=REFERRAL_OVERDUE_DAYS))

    farmers = db.scalar(sc(select(func.count(Farmer.id)).where(Farmer.deleted_at.is_(None)), Farmer.area_id)) or 0
    fields = db.scalar(sc(select(func.count(Field.id)).join(Farmer).where(Field.deleted_at.is_(None), Farmer.deleted_at.is_(None)), Farmer.area_id)) or 0
    adv = dict(db.execute(sc(select(Advisory.status, func.count()).group_by(Advisory.status), Advisory.area_id)).all())
    reached = db.scalar(sc(select(func.count(func.distinct(CallLog.farmer_id))).join(Farmer, CallLog.farmer_id == Farmer.id)
                           .where(CallLog.result == "answered", CallLog.direction == "out"), Farmer.area_id)) or 0
    recovered = sum(1 for c in cases if c.status == "recovered")
    closed = recovered + sum(1 for c in cases if c.status == "referred")
    days = [(c.closed_at - c.created_at).total_seconds() / 86400 for c in cases if c.status == "recovered" and c.closed_at]

    return {
        "cases_by_category": dict(by_cat),
        "monthly": monthly,
        "ivr": {"placed": placed, "answered": answered, "answer_rate": round(answered * 100 / placed) if placed else None,
                "no_consent": sum(1 for r, _ in calls if r == "skipped_no_consent"), "by_kind": {k: dict(v) for k, v in kinds.items()},
                "keypad": keypad, "inbound": inbound, "callbacks_open": callbacks_open},
        "followups": {"outcomes": dict(outcomes), "open": fu_open, "overdue": fu_overdue},
        "referrals": {"by_status": dict(Counter(r.status for r in refs)), "by_level": dict(Counter(r.level for r in refs)), "overdue": ref_overdue,
                      "avg_answer_hours": round(sum(answered_h) / len(answered_h), 1) if answered_h else None},
        "impact": {"farmers": farmers, "fields": fields, "advisories_approved": adv.get("approved", 0) + adv.get("revised", 0),
                   "advisories_pending": adv.get("draft", 0), "farmers_reached": reached, "cases": len(cases),
                   "ivr_cases": sum(1 for c in cases if c.source == "ivr"), "recovered": recovered,
                   "recovery_rate": round(recovered * 100 / closed) if closed else None, "reopened": sum(1 for c in cases if c.reopened_count),
                   "avg_days_to_recover": round(sum(days) / len(days), 1) if days else None},
        "surveillance": surveillance(db, scope, now),
    }


def surveillance(db: Session, scope: set[int] | None, now: datetime) -> list[dict]:
    """Unusual symptom clusters: a village/category pair with at least SURGE_MIN_CASES cases in the last two weeks and at least
    twice its usual two-week count over the previous eight weeks."""
    since = now - timedelta(days=SURGE_WINDOW_DAYS)
    base_from = since - timedelta(weeks=SURGE_BASELINE_WEEKS)
    q = select(Case).join(Farmer, Case.farmer_id == Farmer.id).where(Case.created_at >= base_from)
    if scope is not None:
        q = q.where(Case.area_id.in_(scope))
    recent, base = Counter(), Counter()
    villages = {}
    for c in db.scalars(q).unique():
        key = (c.farmer.village_id, c.category or "uncategorized")
        villages[c.farmer.village_id] = c.farmer.village
        (recent if c.created_at >= since else base)[key] += 1
    periods = SURGE_BASELINE_WEEKS * 7 / SURGE_WINDOW_DAYS
    out = []
    for (vid, cat), n in recent.items():
        usual = base[(vid, cat)] / periods
        if n >= SURGE_MIN_CASES and n >= SURGE_FACTOR * max(usual, 0.5):
            v = villages[vid]
            out.append({"village": {"id": v.id, "name_bn": v.name_bn, "name_en": v.name_en}, "category": cat, "cases": n, "usual": round(usual, 1)})
    return sorted(out, key=lambda x: -x["cases"])


@router.get("/map")
def risk_map(actor: Actor = Depends(require("reports:read")), db: Session = Depends(get_db)):
    """Villages with coverage and risk, plus sensor stations. Risk combines active climate alerts over the village and open cases."""
    scope = scope_area_ids(db, actor)
    vq = select(Village)
    if scope is not None:
        vq = vq.where(Village.area_id.in_(scope))
    alerts = active_alerts(db)
    since = datetime.now(UTC) - timedelta(days=30)
    out = []
    for v in db.scalars(vq):
        if v.latitude is None:
            continue
        farmers = db.scalar(select(func.count(Farmer.id)).where(Farmer.village_id == v.id, Farmer.deleted_at.is_(None))) or 0
        open_cases = db.scalar(select(func.count(Case.id)).join(Farmer, Case.farmer_id == Farmer.id)
                               .where(Farmer.village_id == v.id, Case.status.notin_(("recovered", "referred")))) or 0
        recent = db.scalar(select(func.count(Case.id)).join(Farmer, Case.farmer_id == Farmer.id).where(Farmer.village_id == v.id, Case.created_at >= since)) or 0
        up = ancestors(db, v.area_id)
        mine = [a for a in alerts if a.area_id in up]
        top = max((SEVERITIES.index(a.severity) for a in mine), default=-1)
        risk = "high" if top == 2 or open_cases >= 3 else "medium" if top >= 0 or open_cases else "low"
        out.append({"id": v.id, "name_bn": v.name_bn, "name_en": v.name_en, "lat": float(v.latitude), "lon": float(v.longitude), "farmers": farmers,
                    "open_cases": open_cases, "cases_30d": recent, "risk": risk,
                    "alerts": [{"code": a.code, "type": a.type, "severity": a.severity, "source": a.source} for a in mine]})
    sq = select(Station).where(Station.latitude.is_not(None))
    if scope is not None:
        sq = sq.where(Station.area_id.in_(scope))
    stations = [{"id": s.id, "code": s.code, "name": s.name, "lat": float(s.latitude), "lon": float(s.longitude), "status": s.status} for s in db.scalars(sq)]
    return {"villages": out, "stations": stations}

"""Climate-to-action decision engine (PDF M04).

alert + approved rule + field condition → draft advisory per officer.
The engine never sends anything: an officer approves, revises or dismisses each draft.
"""
from datetime import UTC, datetime

from sqlalchemy import or_, select, text
from sqlalchemy.orm import Session

from app.modules.auth.models import User
from app.modules.climate.models import SEVERITIES, Advisory, CropRule, WeatherAlert
from app.modules.farmers.models import Farmer, Field
from app.modules.geo.models import Village

_SUBTREE = text("WITH RECURSIVE t AS (SELECT id FROM areas WHERE id = :root UNION ALL SELECT a.id FROM areas a JOIN t ON a.parent_id = t.id) SELECT id FROM t")
_ANCESTORS = text("WITH RECURSIVE t AS (SELECT id, parent_id FROM areas WHERE id = :leaf UNION ALL SELECT a.id, a.parent_id FROM areas a JOIN t ON a.id = t.parent_id) SELECT id FROM t")


def subtree(db: Session, area_id: int) -> set[int]:
    return {r[0] for r in db.execute(_SUBTREE, {"root": area_id})}


def ancestors(db: Session, area_id: int) -> set[int]:
    return {r[0] for r in db.execute(_ANCESTORS, {"leaf": area_id})}


def active_alerts(db: Session, now: datetime | None = None) -> list[WeatherAlert]:
    now = now or datetime.now(UTC)
    return list(db.scalars(select(WeatherAlert).where(
        WeatherAlert.cancelled_at.is_(None), WeatherAlert.valid_from <= now, or_(WeatherAlert.valid_to.is_(None), WeatherAlert.valid_to > now))))


def rule_matches_field(db: Session, rule: CropRule, field: Field, active_by_type: dict[str, list[WeatherAlert]]) -> bool:
    trig = rule.trigger
    if rule.crop_id and field.crop_id != rule.crop_id:
        return False
    if rule.stage_codes and (not field.stage or field.stage.code not in rule.stage_codes):
        return False
    if trig.get("flood_exposure") and field.flood_exposure not in trig["flood_exposure"]:
        return False
    if trig.get("salinity_sensitive") is not None and field.crop.salinity_sensitive != trig["salinity_sensitive"]:
        return False
    if trig.get("also_active"):  # every listed condition must also be in force over this field
        covering = ancestors(db, field.village.area_id)
        for kind in trig["also_active"]:
            if not any(a.area_id in covering for a in active_by_type.get(kind, [])):
                return False
    return True


def evaluate(db: Session, alerts: list[WeatherAlert], rules: list[CropRule] | None = None) -> list[Advisory]:
    """Create draft advisories for the given alerts. Idempotent: an existing (rule, alert, officer) draft is extended, not duplicated."""
    rules = rules if rules is not None else list(db.scalars(select(CropRule).where(CropRule.status == "approved")))
    active = active_alerts(db)
    by_type: dict[str, list[WeatherAlert]] = {}
    for a in active:
        by_type.setdefault(a.type, []).append(a)
    created: list[Advisory] = []
    for alert in alerts:
        relevant = [r for r in rules if r.status == "approved" and alert.type in r.trigger.get("alert_types", [])
                    and SEVERITIES.index(alert.severity) >= SEVERITIES.index(r.trigger.get("min_severity", "watch"))]
        if not relevant:
            continue
        fields = db.scalars(select(Field).join(Farmer).join(Village, Field.village_id == Village.id).where(
            Field.deleted_at.is_(None), Farmer.deleted_at.is_(None), Village.area_id.in_(subtree(db, alert.area_id)))).all()
        for rule in relevant:
            groups: dict[int, list[Field]] = {}
            for f in fields:
                if rule_matches_field(db, rule, f, by_type):
                    groups.setdefault(f.farmer.officer_id, []).append(f)
            for officer_id, matched in groups.items():
                adv = db.scalar(select(Advisory).where(Advisory.rule_id == rule.id, Advisory.alert_id == alert.id, Advisory.officer_id == officer_id))
                if adv:
                    if adv.status == "draft":
                        adv.fields = list({x.id: x for x in [*adv.fields, *matched]}.values())
                    continue
                officer = db.get(User, officer_id)
                adv = Advisory(rule_id=rule.id, alert_id=alert.id, officer_id=officer_id, area_id=officer.area_id or matched[0].farmer.area_id,
                               message_bn=rule.action_bn, original_bn=rule.action_bn, simulated=alert.source == "simulator", fields=matched)
                db.add(adv)
                created.append(adv)
    db.flush()
    return created

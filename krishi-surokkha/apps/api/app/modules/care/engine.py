"""Follow-up scheduling and outcomes (PDF M09, rule R08).

Outcome rules: 1 solved closes the case as recovered; 2 improving books another check in a week; 3 unchanged or 4 worse
reopen the case for examination at raised priority (R08); 5 asks the officer to call back.
"""
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.rbac import Actor
from app.modules.care.models import FollowUp
from app.modules.clinic.models import Case, Prescription

FOLLOWUP_MENU = {"1": "solved", "2": "improving", "3": "unchanged", "4": "worse", "5": "talk_to_officer"}
FOLLOWUP_PROMPT = ("আপনার ফসলের অবস্থা জানাতে চাপুন: সমস্যা মিটে গেলে ১, উন্নতি হলে ২, একই রকম থাকলে ৩, "
                   "খারাপ হলে ৪, কর্মকর্তার সাথে কথা বলতে ৫।")
OUTCOME_REPLY = {
    "solved": "ধন্যবাদ। আপনার কেস সমাধান হিসেবে বন্ধ করা হলো।",
    "improving": "ধন্যবাদ। এক সপ্তাহ পরে আবার খোঁজ নেওয়া হবে।",
    "unchanged": "ধন্যবাদ। কৃষি কর্মকর্তা আবার আপনার ফসল পরীক্ষা করবেন।",
    "worse": "ধন্যবাদ। কৃষি কর্মকর্তা দ্রুত আপনার সাথে যোগাযোগ করবেন।",
    "talk_to_officer": "ধন্যবাদ। আপনার কৃষি কর্মকর্তা আপনাকে ফোন করবেন।",
}
IMPROVING_RECHECK_DAYS = 7
OUTCOME_BN = {"solved": "সমস্যা মিটেছে", "improving": "উন্নতি হচ্ছে", "unchanged": "একই রকম", "worse": "খারাপ হয়েছে", "talk_to_officer": "কর্মকর্তার সাথে কথা বলতে চান"}


def _actor(user_id: int | None) -> Actor:
    return Actor(user_id or 0, "system", 0, None, frozenset())


def _move(db: Session, case: Case, to: str, actor: Actor, note: str | None = None) -> None:
    from app.modules.clinic.router import move
    move(db, case, to, actor, note=note, auto=True)


def schedule_for_prescription(db: Session, case: Case, rx: Prescription) -> FollowUp | None:
    if not rx.follow_up_days:
        return None
    fu = FollowUp(case_id=case.id, prescription_id=rx.id, due_at=datetime.now(UTC) + timedelta(days=rx.follow_up_days),
                  method="ivr" if case.farmer.ivr_consent else "field_visit")
    db.add(fu)
    db.flush()
    return fu


def record_outcome(db: Session, fu: FollowUp, outcome: str, via: str, user_id: int | None, note: str | None = None, call_log_id: int | None = None) -> None:
    t = datetime.now(UTC)
    fu.status, fu.outcome, fu.recorded_via, fu.recorded_at, fu.recorded_by, fu.note = "done", outcome, via, t, user_id, note
    case = fu.case
    actor = _actor(user_id or case.assigned_officer_id)
    _move(db, case, "follow_up", actor)
    if outcome == "solved":
        _move(db, case, "recovered", actor, "ফলো-আপ: সমস্যা মিটেছে")
    elif outcome == "improving":
        db.add(FollowUp(case_id=case.id, prescription_id=fu.prescription_id, due_at=t + timedelta(days=IMPROVING_RECHECK_DAYS), method=fu.method))
    elif outcome in ("unchanged", "worse"):
        # R08: reopen and escalate
        _move(db, case, "examination", actor, f"R08: ফলো-আপে জানা গেছে, {OUTCOME_BN[outcome]}")
        case.reopened_count += 1
        case.closed_at = None
        case.priority = "urgent" if outcome == "worse" else ("high" if case.priority == "routine" else case.priority)
    elif outcome == "talk_to_officer":
        from app.modules.ivr.models import CallbackRequest
        f = case.farmer
        db.add(CallbackRequest(farmer_id=f.id, call_log_id=call_log_id, area_id=f.area_id, assigned_to=case.assigned_officer_id,
                               simulated=via == "ivr" and get_settings().telephony == "simulator", reason=f"ফলো-আপ {case.code}: কৃষক কর্মকর্তার সাথে কথা বলতে চান"))
    db.flush()


def dispatch_due(db: Session, now: datetime | None = None) -> int:
    """Place an IVR call for every follow-up that is due, and mark unreached ones as missed so the officer visits instead."""
    from app.modules.ivr import engine as ivr
    from app.modules.ivr.models import Campaign, CampaignRecipient

    now = now or datetime.now(UTC)
    provider = get_settings().telephony
    started = 0
    if provider != "disabled":
        for fu in db.scalars(select(FollowUp).where(FollowUp.status == "scheduled", FollowUp.method == "ivr", FollowUp.due_at <= now)):
            case = fu.case
            c = Campaign(title=f"ফলো-আপ {case.code}", kind="followup", followup_id=fu.id, script_bn=f"কৃষি সুরক্ষা থেকে বলছি। {case.code} কেসের ফলো-আপ।",
                         area_id=case.area_id, max_retries=2, retry_interval_min=60, created_by=case.assigned_officer_id)
            db.add(c)
            db.flush()
            ivr.launch(db, c, [case.farmer], provider)
            fu.status = "calling"
            _move(db, case, "follow_up", _actor(case.assigned_officer_id), "ফলো-আপ কল")
            started += 1
    for fu in db.scalars(select(FollowUp).where(FollowUp.status == "calling")):
        c = db.scalar(select(Campaign).where(Campaign.followup_id == fu.id).order_by(Campaign.id.desc()))
        r = c and db.scalar(select(CampaignRecipient).where(CampaignRecipient.campaign_id == c.id))
        if r and r.status in ("unreached", "no_consent", "cancelled"):
            fu.status = "missed"
    db.flush()
    return started

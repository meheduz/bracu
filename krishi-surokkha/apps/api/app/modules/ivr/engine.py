"""IVR call engine. Provider-neutral: the simulator and the Asterisk ARI gateway both
report call progress through `handle_result` and `handle_digit`, so the business
rules (consent, retries, keypad actions) are the same whichever places the call."""
import secrets
from datetime import UTC, datetime, timedelta

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.rbac import Actor
from app.modules.auth.models import User
from app.modules.climate.models import Advisory, WeatherAlert
from app.modules.clinic.models import Case, CaseEvent, Prescription
from app.modules.farmers.models import Farmer, Field
from app.modules.ivr.models import CallbackRequest, CallLog, Campaign, CampaignRecipient, IvrResponse

# Keypad after a campaign message, announced at the end of every message.
CAMPAIGN_MENU = {"1": "understood", "2": "report_problem", "3": "repeat", "5": "callback"}
# Farmer-side menu for inbound calls (PDF §6, Module 05).
MAIN_MENU = {"1": "weather_alerts", "2": "report_problem", "3": "officer_advice", "4": "prescription", "5": "callback", "6": "clinic_info", "0": "main_menu"}


def now() -> datetime:
    return datetime.now(UTC)


def system_actor(user_id: int | None) -> Actor:
    """Actions taken by the phone system are recorded against the farmer's officer."""
    return Actor(user_id or 0, "system", 0, None, frozenset())


def resolve_recipients(db: Session, c: Campaign, scope: set[int] | None) -> list[Farmer]:
    if c.advisory_id:
        adv = db.get(Advisory, c.advisory_id)
        farmers = {f.farmer.id: f.farmer for f in adv.fields}.values()
    elif c.prescription_id:
        rx = db.get(Prescription, c.prescription_id)
        farmers = [db.get(Case, rx.case_id).farmer]
    else:
        f = c.filter or {}
        q = select(Farmer).where(Farmer.deleted_at.is_(None))
        if f.get("village_ids"):
            q = q.where(Farmer.village_id.in_(f["village_ids"]))
        crops, stages = f.get("crop_ids"), f.get("stage_codes")
        if crops or stages:
            from app.modules.crops.models import GrowthStage
            sub = select(Field.farmer_id).where(Field.deleted_at.is_(None))
            if crops:
                sub = sub.where(Field.crop_id.in_(crops))
            if stages:
                sub = sub.join(GrowthStage, Field.stage_id == GrowthStage.id).where(GrowthStage.code.in_(stages))
            cond = Farmer.id.in_(sub)
            if crops and not stages:  # a farmer whose main crop matches counts even before fields are recorded
                cond = or_(cond, Farmer.primary_crop_id.in_(crops))
            q = q.where(cond)
        farmers = db.scalars(q).all()
    return [f for f in farmers if f.deleted_at is None and (scope is None or f.area_id in scope)]


def launch(db: Session, c: Campaign, farmers: list[Farmer], provider: str) -> None:
    """Snapshot recipients. Farmers without IVR consent are recorded and never called."""
    t = now()
    start = max(c.scheduled_at or t, t)
    for f in farmers:
        r = CampaignRecipient(campaign_id=c.id, farmer_id=f.id)
        if not f.ivr_consent:
            r.status, r.last_result = "no_consent", "skipped_no_consent"
            db.add(r)
            db.flush()
            db.add(CallLog(campaign_id=c.id, recipient_id=r.id, farmer_id=f.id, attempt=0, result="skipped_no_consent", provider=provider, ended_at=t))
        else:
            r.next_attempt_at = start
            db.add(r)
    c.provider, c.launched_at = provider, t
    c.status = "running" if start <= t else "scheduled"
    db.flush()


def dispatch(db: Session, at: datetime | None = None) -> int:
    """Place every call that is due. Returns how many calls were started."""
    at = at or now()
    for c in db.scalars(select(Campaign).where(Campaign.status == "scheduled", Campaign.scheduled_at <= at)):
        c.status = "running"
    due = db.scalars(select(CampaignRecipient).join(Campaign).where(
        Campaign.status == "running", CampaignRecipient.status == "pending", CampaignRecipient.next_attempt_at <= at)).all()
    for r in due:
        c = db.get(Campaign, r.campaign_id)
        r.attempts += 1
        r.status, r.next_attempt_at = "calling", None
        db.add(CallLog(campaign_id=c.id, recipient_id=r.id, farmer_id=r.farmer_id, attempt=r.attempts, provider=c.provider or "simulator",
                       provider_call_id=f"{c.provider}-{secrets.token_hex(6)}"))
        # With Asterisk the gateway picks up ringing calls and originates them; the simulator shows them on its keypad page.
    db.flush()
    _complete_finished(db)
    return len(due)


def _complete_finished(db: Session) -> None:
    for c in db.scalars(select(Campaign).where(Campaign.status == "running")):
        open_ = db.scalar(select(CampaignRecipient.id).where(CampaignRecipient.campaign_id == c.id, CampaignRecipient.status.in_(("pending", "calling"))).limit(1))
        if open_ is None:
            c.status, c.completed_at = "completed", now()


def handle_result(db: Session, call: CallLog, result: str) -> None:
    """Call outcome from the provider: answered, no_answer, busy or failed."""
    if call.result != "ringing":
        return
    t = now()
    call.result = result
    if result == "answered":
        call.answered_at = t
    else:
        call.ended_at = t
    r = db.get(CampaignRecipient, call.recipient_id) if call.recipient_id else None
    if r:
        c = db.get(Campaign, r.campaign_id)
        r.last_result = result
        if result == "answered":
            r.status = "answered"
        elif r.attempts <= c.max_retries and c.status == "running":
            r.status, r.next_attempt_at = "pending", t + timedelta(minutes=c.retry_interval_min)
        else:
            r.status = "unreached"
    db.flush()
    _complete_finished(db)


def hang_up(db: Session, call: CallLog) -> None:
    if call.ended_at is None:
        call.ended_at = now()


def _officer(db: Session, farmer: Farmer) -> int:
    return farmer.officer_id


def menu_for(db: Session, call: CallLog) -> str:
    if call.direction == "in":
        return "main"
    c = db.get(Campaign, call.campaign_id) if call.campaign_id else None
    return "followup" if c and c.kind == "followup" else "campaign"


def opening(db: Session, call: CallLog) -> str:
    """What an answered outbound call says first."""
    from app.modules.care.engine import FOLLOWUP_PROMPT
    c = db.get(Campaign, call.campaign_id) if call.campaign_id else None
    if not c:
        return ""
    return f"{c.script_bn} {FOLLOWUP_PROMPT if c.kind == 'followup' else CAMPAIGN_PROMPT}"


def handle_digit(db: Session, call: CallLog, digit: str, menu: str) -> IvrResponse:
    """Act on a keypad press. 2 opens a clinic case, 5 asks the officer to call back; on follow-up calls the digit is the outcome."""
    from app.modules.care import engine as care
    table = {"campaign": CAMPAIGN_MENU, "followup": care.FOLLOWUP_MENU}.get(menu, MAIN_MENU)
    meaning = table.get(digit, "invalid")
    farmer = call.farmer
    resp = IvrResponse(call_log_id=call.id, menu=menu, digit=digit, interpreted_as=meaning)
    simulated = call.provider == "simulator"
    if menu == "followup":
        from app.modules.care.models import FollowUp
        c = db.get(Campaign, call.campaign_id)
        fu = db.get(FollowUp, c.followup_id) if c.followup_id else None
        if fu and meaning != "invalid" and fu.status in ("calling", "scheduled", "missed"):
            care.record_outcome(db, fu, meaning, "ivr", None, call_log_id=call.id)
            resp.case_id = fu.case_id
        db.add(resp)
        db.flush()
        return resp
    if meaning == "report_problem":
        case = Case(farmer_id=farmer.id, area_id=farmer.area_id, source="ivr", complaint_at=now(), priority="high" if menu == "campaign" else "routine",
                    symptoms="IVR: কৃষক কি-প্যাডে ২ চেপে ফসলের সমস্যা জানিয়েছেন। কৃষকের সাথে যোগাযোগ করে বিস্তারিত লিখুন।" + (" (সিমুলেশন)" if simulated else ""),
                    crop_id=farmer.primary_crop_id, assigned_officer_id=_officer(db, farmer), field_id=farmer.fields[0].id if len(farmer.fields) == 1 else None)
        db.add(case)
        db.flush()
        db.add(CaseEvent(case_id=case.id, from_status=None, to_status="registered", note="IVR"))
        resp.case_id = case.id
    elif meaning == "callback":
        cb = CallbackRequest(farmer_id=farmer.id, call_log_id=call.id, area_id=farmer.area_id, assigned_to=_officer(db, farmer), simulated=simulated,
                             reason=f"IVR {'campaign' if menu == 'campaign' else 'menu'}: farmer pressed 5")
        db.add(cb)
        db.flush()
        resp.callback_id = cb.id
    db.add(resp)
    db.flush()
    return resp


def spoken(db: Session, call: CallLog, meaning: str) -> str:
    """What the system says for an inbound menu choice. Shown as text by the simulator; read by TTS or recordings on Asterisk."""
    f = call.farmer
    if meaning == "weather_alerts":
        from app.modules.climate.engine import active_alerts, ancestors
        mine = ancestors(db, f.area_id)
        alerts = [a for a in active_alerts(db) if a.area_id in mine]
        return "আপনার এলাকায় এখন কোনো আবহাওয়া সতর্কতা নেই।" if not alerts else " ".join(f"{_alert_bn(a)} সতর্কতা।" for a in alerts)
    if meaning == "officer_advice":
        adv = db.scalar(select(Advisory).where(Advisory.status.in_(("approved", "revised")), Advisory.fields.any(Field.farmer_id == f.id)).order_by(Advisory.decided_at.desc()))
        return adv.message_bn if adv else "আপনার জন্য নতুন কোনো পরামর্শ নেই।"
    if meaning == "prescription":
        rx = db.scalar(select(Prescription).join(Case).where(Case.farmer_id == f.id).order_by(Prescription.approved_at.desc()))
        if not rx:
            return "আপনার কোনো প্রেসক্রিপশন নেই।"
        return rx.voice_bn or " ".join(i["action"] for i in rx.items)
    if meaning == "clinic_info":
        officer = db.get(User, f.officer_id)
        return f"আপনার কৃষি কর্মকর্তা {officer.full_name}। কৃষি ক্লিনিক রবিবার থেকে বৃহস্পতিবার সকাল ৯টা থেকে বিকেল ৪টা পর্যন্ত খোলা।"
    if meaning == "report_problem":
        return "ধন্যবাদ। আপনার সমস্যা কৃষি ক্লিনিকে নথিভুক্ত হয়েছে। কর্মকর্তা শীঘ্রই যোগাযোগ করবেন।"
    if meaning == "callback":
        return "ধন্যবাদ। আপনার কৃষি কর্মকর্তা আপনাকে ফোন করবেন।"
    if meaning in ("main_menu", "invalid"):
        return MAIN_PROMPT
    return ""


def _alert_bn(a: WeatherAlert) -> str:
    names = {"flood": "বন্যা", "heavy_rain": "ভারী বৃষ্টি", "heat": "তাপপ্রবাহ", "cold": "শৈত্যপ্রবাহ", "drought": "খরা", "low_soil_moisture": "মাটির কম আর্দ্রতা",
             "saturated_soil": "জলাবদ্ধ মাটি", "salinity": "লবণাক্ততা", "cyclone": "ঘূর্ণিঝড়", "disease_risk": "রোগের ঝুঁকি"}
    return names.get(a.type, a.type)


MAIN_PROMPT = ("আবহাওয়া সতর্কতা শুনতে ১, ফসলের সমস্যা জানাতে ২, কর্মকর্তার পরামর্শ শুনতে ৩, প্রেসক্রিপশন শুনতে ৪, "
               "কর্মকর্তার সাথে কথা বলতে ৫, ক্লিনিকের তথ্য জানতে ৬, আবার শুনতে ০ চাপুন।")
CAMPAIGN_PROMPT = "বুঝে থাকলে ১, ফসলের সমস্যা জানাতে ২, আবার শুনতে ৩, কর্মকর্তার সাথে কথা বলতে ৫ চাপুন।"

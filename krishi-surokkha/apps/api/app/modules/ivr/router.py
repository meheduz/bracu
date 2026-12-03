import hmac
from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, Header, Query, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core import storage
from app.core.audit import record
from app.core.config import get_settings
from app.core.db import get_db
from app.core.errors import AppError, forbidden, not_found
from app.core.rbac import Actor, require, scope_area_ids
from app.modules.auth.models import User
from app.modules.climate.models import Advisory
from app.modules.clinic.models import Case, Prescription
from app.modules.farmers import service as farmers_svc
from app.modules.ivr import engine
from app.modules.ivr.models import CallbackRequest, CallLog, Campaign, CampaignRecipient, VoiceMessage

router = APIRouter(prefix="/ivr", tags=["ivr"])


def _provider() -> str:
    return get_settings().telephony


@router.get("/status")
def ivr_status(_: Actor = Depends(require("ivr:read"))):
    return {"provider": _provider()}


# ---------- voice library ----------

class VoiceOut(BaseModel):
    id: int
    title: str
    language: str
    duration_s: int | None
    url: str
    uploaded_by: str | None
    created_at: datetime


def _voice_out(db: Session, v: VoiceMessage) -> VoiceOut:
    u = db.get(User, v.uploaded_by) if v.uploaded_by else None
    return VoiceOut(id=v.id, title=v.title, language=v.language, duration_s=v.duration_s, url=f"/api/ivr/voices/{v.id}/audio",
                    uploaded_by=u.full_name if u else None, created_at=v.created_at)


def _voices(db: Session, actor: Actor):
    scope = scope_area_ids(db, actor)
    q = select(VoiceMessage).order_by(VoiceMessage.created_at.desc())
    return q if scope is None else q.where(or_(VoiceMessage.area_id.in_(scope), VoiceMessage.area_id.is_(None)))


@router.get("/voices", response_model=list[VoiceOut])
def list_voices(actor: Actor = Depends(require("ivr:read")), db: Session = Depends(get_db)):
    return [_voice_out(db, v) for v in db.scalars(_voices(db, actor))]


@router.post("/voices", response_model=VoiceOut, status_code=201)
async def upload_voice(file: UploadFile = File(...), title: str = Form(..., min_length=2, max_length=160), duration_s: int | None = Form(None),
                       actor: Actor = Depends(require("ivr:write")), db: Session = Depends(get_db)):
    key = storage.save("voices", await file.read(), file.content_type or "", kind="audio")
    v = VoiceMessage(title=title.strip(), object_key=key, content_type=(file.content_type or "").split(";")[0], duration_s=duration_s, area_id=actor.area_id, uploaded_by=actor.id)
    db.add(v)
    db.flush()
    db.refresh(v)
    record(db, actor, "upload", "voice_message", v.id, {"title": v.title})
    db.commit()
    return _voice_out(db, v)


@router.get("/voices/{voice_id}/audio")
def voice_audio(voice_id: int, actor: Actor = Depends(require("ivr:read")), db: Session = Depends(get_db)):
    v = db.scalar(_voices(db, actor).where(VoiceMessage.id == voice_id))
    if not v:
        raise not_found("voice message")
    return FileResponse(storage.path_for(v.object_key), media_type=v.content_type)


# ---------- campaigns ----------

class FilterIn(BaseModel):
    village_ids: list[int] = []
    crop_ids: list[int] = []
    stage_codes: list[str] = []


class CampaignIn(BaseModel):
    title: str = Field(min_length=3, max_length=160)
    kind: Literal["advisory", "prescription", "general"]
    advisory_id: int | None = None
    prescription_id: int | None = None
    voice_message_id: int | None = None
    script_bn: str | None = Field(default=None, max_length=2000)
    filter: FilterIn | None = None
    scheduled_at: datetime | None = None
    max_retries: int = Field(default=2, ge=0, le=5)
    retry_interval_min: int = Field(default=30, ge=5, le=1440)

    @model_validator(mode="after")
    def _source(self):
        if self.kind == "advisory" and not self.advisory_id:
            raise ValueError("Choose the approved advisory to send")
        if self.kind == "prescription" and not self.prescription_id:
            raise ValueError("Choose the prescription to send")
        return self


class Counts(BaseModel):
    total: int = 0
    no_consent: int = 0
    pending: int = 0
    calling: int = 0
    answered: int = 0
    unreached: int = 0
    cancelled: int = 0


class CampaignOut(BaseModel):
    id: int
    code: str
    title: str
    kind: str
    status: str
    script_bn: str
    voice: VoiceOut | None
    advisory_id: int | None
    prescription_id: int | None
    filter: dict | None
    scheduled_at: datetime | None
    max_retries: int
    retry_interval_min: int
    provider: str | None
    created_by: str | None
    launched_at: datetime | None
    completed_at: datetime | None
    created_at: datetime
    counts: Counts


class RecipientOut(BaseModel):
    farmer_id: int
    farmer_code: str
    farmer_name: str
    phone: str
    status: str
    attempts: int
    last_result: str | None
    next_attempt_at: datetime | None
    responses: list[str]


class CampaignDetail(CampaignOut):
    recipients: list[RecipientOut]


def _counts(c: Campaign) -> Counts:
    n = Counts(total=len(c.recipients))
    for r in c.recipients:
        setattr(n, r.status, getattr(n, r.status) + 1)
    return n


def _campaign_out(db: Session, c: Campaign, detail: bool = False) -> CampaignOut | CampaignDetail:
    u = db.get(User, c.created_by) if c.created_by else None
    base = dict(id=c.id, code=c.code, title=c.title, kind=c.kind, status=c.status, script_bn=c.script_bn, voice=_voice_out(db, c.voice) if c.voice else None,
                advisory_id=c.advisory_id, prescription_id=c.prescription_id, filter=c.filter, scheduled_at=c.scheduled_at, max_retries=c.max_retries,
                retry_interval_min=c.retry_interval_min, provider=c.provider, created_by=u.full_name if u else None, launched_at=c.launched_at,
                completed_at=c.completed_at, created_at=c.created_at, counts=_counts(c))
    if not detail:
        return CampaignOut(**base)
    digits = {}
    for log in db.scalars(select(CallLog).where(CallLog.campaign_id == c.id)):
        for resp in log.responses:
            digits.setdefault(log.farmer_id, []).append(resp.interpreted_as)
    return CampaignDetail(**base, recipients=[RecipientOut(
        farmer_id=r.farmer_id, farmer_code=r.farmer.code, farmer_name=r.farmer.full_name, phone=r.farmer.phone, status=r.status, attempts=r.attempts,
        last_result=r.last_result, next_attempt_at=r.next_attempt_at, responses=digits.get(r.farmer_id, [])) for r in c.recipients])


def _campaigns(db: Session, actor: Actor):
    scope = scope_area_ids(db, actor)
    q = select(Campaign)
    return q if scope is None else q.where(or_(Campaign.area_id.in_(scope), Campaign.created_by == actor.id))


def _get_campaign(db: Session, actor: Actor, cid: int) -> Campaign:
    c = db.scalar(_campaigns(db, actor).where(Campaign.id == cid))
    if not c:
        raise not_found("campaign")
    return c


def _build(db: Session, actor: Actor, body: CampaignIn) -> Campaign:
    script = body.script_bn
    scope = scope_area_ids(db, actor)
    if body.kind == "advisory":
        adv = db.get(Advisory, body.advisory_id)
        if not adv or adv.status not in ("approved", "revised") or (scope is not None and adv.area_id not in scope):
            raise AppError(422, "invalid_reference", "শুধু অনুমোদিত পরামর্শ পাঠানো যায়।", "Only an approved advisory can be sent.", {"advisory_id": "Only an approved advisory can be sent."})
        script = script or adv.message_bn
    if body.kind == "prescription":
        rx = db.get(Prescription, body.prescription_id)
        case = db.get(Case, rx.case_id) if rx else None
        if not case or (scope is not None and case.area_id not in scope):
            raise AppError(422, "invalid_reference", "প্রেসক্রিপশনটি পাওয়া যায়নি।", "Prescription not found.", {"prescription_id": "Prescription not found."})
        script = script or rx.voice_bn or " ".join(i["action"] for i in rx.items)
    if body.voice_message_id and not db.scalar(_voices(db, actor).where(VoiceMessage.id == body.voice_message_id)):
        raise AppError(422, "invalid_reference", "ভয়েস বার্তাটি পাওয়া যায়নি।", "Voice message not found.", {"voice_message_id": "Voice message not found."})
    if not script or len(script.strip()) < 5:
        raise AppError(422, "validation_error", "বার্তার লেখা দিন।", "Write the message text.", {"script_bn": "Write the message text."})
    if body.kind == "general" and not (body.filter and (body.filter.village_ids or body.filter.crop_ids or body.filter.stage_codes)) and actor.area_id is None:
        raise AppError(422, "validation_error", "অন্তত একটি গ্রাম, ফসল বা পর্যায় বেছে নিন।", "Pick at least one village, crop or stage.", {"filter": "Pick at least one village, crop or stage."})
    return Campaign(title=body.title.strip(), kind=body.kind, advisory_id=body.advisory_id if body.kind == "advisory" else None,
                    prescription_id=body.prescription_id if body.kind == "prescription" else None, voice_message_id=body.voice_message_id,
                    script_bn=script.strip(), filter=body.filter.model_dump() if body.kind == "general" and body.filter else None, area_id=actor.area_id,
                    scheduled_at=body.scheduled_at, max_retries=body.max_retries, retry_interval_min=body.retry_interval_min, created_by=actor.id)


class Preview(BaseModel):
    total: int
    consenting: int
    names: list[str]


@router.post("/campaigns/preview", response_model=Preview)
def preview(body: CampaignIn, actor: Actor = Depends(require("ivr:write")), db: Session = Depends(get_db)):
    c = _build(db, actor, body)
    farmers = engine.resolve_recipients(db, c, scope_area_ids(db, actor))
    db.rollback()
    return Preview(total=len(farmers), consenting=sum(f.ivr_consent for f in farmers), names=[f.full_name for f in farmers[:20]])


@router.get("/campaigns", response_model=list[CampaignOut])
def list_campaigns(status: str | None = None, actor: Actor = Depends(require("ivr:read")), db: Session = Depends(get_db)):
    q = _campaigns(db, actor).order_by(Campaign.created_at.desc()).limit(200)
    if status:
        q = q.where(Campaign.status == status)
    return [_campaign_out(db, c) for c in db.scalars(q)]


@router.post("/campaigns", response_model=CampaignDetail, status_code=201)
def create_campaign(body: CampaignIn, actor: Actor = Depends(require("ivr:write")), db: Session = Depends(get_db)):
    c = _build(db, actor, body)
    db.add(c)
    db.flush()
    db.refresh(c)
    record(db, actor, "create", "campaign", c.code, {"kind": c.kind})
    db.commit()
    return _campaign_out(db, c, detail=True)


@router.get("/campaigns/{cid}", response_model=CampaignDetail)
def get_campaign(cid: int, actor: Actor = Depends(require("ivr:read")), db: Session = Depends(get_db)):
    return _campaign_out(db, _get_campaign(db, actor, cid), detail=True)


@router.post("/campaigns/{cid}/launch", response_model=CampaignDetail)
def launch_campaign(cid: int, actor: Actor = Depends(require("ivr:write")), db: Session = Depends(get_db)):
    c = _get_campaign(db, actor, cid)
    provider = _provider()
    if provider == "disabled":
        raise AppError(409, "telephony_disabled", "টেলিফোন সংযোগ চালু নেই, তাই কল করা যাবে না।", "Telephony is not configured, so no calls can be placed.")
    if c.status != "draft":
        raise AppError(409, "conflict", "ক্যাম্পেইন আগেই চালু হয়েছে।", "This campaign has already been launched.")
    farmers = engine.resolve_recipients(db, c, scope_area_ids(db, actor))
    if not farmers:
        raise AppError(409, "no_recipients", "কোনো প্রাপক পাওয়া যায়নি।", "No recipients match this campaign.")
    engine.launch(db, c, farmers, provider)
    engine.dispatch(db)
    db.expire(c, ["recipients"])
    record(db, actor, "launch", "campaign", c.code, {"recipients": len(farmers), "provider": provider})
    db.commit()
    db.refresh(c)
    return _campaign_out(db, c, detail=True)


@router.post("/campaigns/{cid}/cancel", response_model=CampaignDetail)
def cancel_campaign(cid: int, actor: Actor = Depends(require("ivr:write")), db: Session = Depends(get_db)):
    c = _get_campaign(db, actor, cid)
    if c.status in ("completed", "cancelled"):
        raise AppError(409, "conflict", "ক্যাম্পেইন আগেই শেষ হয়েছে।", "This campaign has already finished.")
    c.status = "cancelled"
    for r in c.recipients:
        if r.status == "pending":
            r.status, r.next_attempt_at = "cancelled", None
    record(db, actor, "cancel", "campaign", c.code)
    db.commit()
    db.refresh(c)
    return _campaign_out(db, c, detail=True)


# ---------- call logs ----------

class CallOut(BaseModel):
    id: int
    campaign_id: int | None
    campaign_code: str | None
    kind: str | None
    farmer_id: int
    farmer_name: str
    phone: str
    direction: str
    attempt: int
    result: str
    provider: str
    started_at: datetime
    answered_at: datetime | None
    ended_at: datetime | None
    script_bn: str | None
    voice_url: str | None
    responses: list[dict]


def _call_out(db: Session, log: CallLog) -> CallOut:
    c = db.get(Campaign, log.campaign_id) if log.campaign_id else None
    return CallOut(id=log.id, campaign_id=log.campaign_id, campaign_code=c.code if c else None, kind=c.kind if c else None, farmer_id=log.farmer_id, farmer_name=log.farmer.full_name,
                   phone=log.farmer.phone, direction=log.direction, attempt=log.attempt, result=log.result, provider=log.provider, started_at=log.started_at,
                   answered_at=log.answered_at, ended_at=log.ended_at, script_bn=c.script_bn if c else None,
                   voice_url=f"/api/ivr/voices/{c.voice_message_id}/audio" if c and c.voice_message_id else None,
                   responses=[{"digit": r.digit, "meaning": r.interpreted_as, "case_id": r.case_id, "callback_id": r.callback_id, "at": r.at} for r in log.responses])


def _calls(db: Session, actor: Actor):
    from app.modules.farmers.models import Farmer
    scope = scope_area_ids(db, actor)
    q = select(CallLog).join(Farmer, CallLog.farmer_id == Farmer.id)
    return q if scope is None else q.where(Farmer.area_id.in_(scope))


@router.get("/calls", response_model=list[CallOut])
def list_calls(campaign_id: int | None = None, result: str | None = None, limit: int = Query(100, le=500), actor: Actor = Depends(require("ivr:read")), db: Session = Depends(get_db)):
    q = _calls(db, actor).order_by(CallLog.id.desc()).limit(limit)
    if campaign_id:
        q = q.where(CallLog.campaign_id == campaign_id)
    if result:
        q = q.where(CallLog.result == result)
    return [_call_out(db, x) for x in db.scalars(q).unique()]


# ---------- simulator (development and demos; same rules as real calls) ----------

class SimResult(BaseModel):
    result: Literal["answered", "no_answer", "busy", "failed"]


class SimDigit(BaseModel):
    digit: str = Field(pattern=r"^[0-9]$")


class SimInbound(BaseModel):
    farmer_id: int


class SimReply(BaseModel):
    call: CallOut
    spoken: str


def _sim(actor: Actor) -> None:
    if _provider() != "simulator":
        raise AppError(409, "not_simulator", "সিমুলেটর চালু নেই।", "The IVR simulator is not enabled on this server.")
    if not actor.can("ivr:write"):
        raise forbidden()


def _sim_call(db: Session, actor: Actor, call_id: int) -> CallLog:
    log = db.scalar(_calls(db, actor).where(CallLog.id == call_id, CallLog.provider == "simulator"))
    if not log:
        raise not_found("call")
    return log


@router.get("/sim/calls", response_model=list[CallOut])
def sim_calls(actor: Actor = Depends(require("ivr:read")), db: Session = Depends(get_db)):
    """Calls currently ringing or in progress on the simulator."""
    _sim(actor)
    engine.dispatch(db)
    db.commit()
    q = _calls(db, actor).where(CallLog.provider == "simulator", CallLog.ended_at.is_(None), CallLog.result.in_(("ringing", "answered"))).order_by(CallLog.id)
    return [_call_out(db, x) for x in db.scalars(q).unique()]


@router.post("/sim/calls/{call_id}/result", response_model=SimReply)
def sim_result(call_id: int, body: SimResult, actor: Actor = Depends(require("ivr:write")), db: Session = Depends(get_db)):
    _sim(actor)
    log = _sim_call(db, actor, call_id)
    engine.handle_result(db, log, body.result)
    db.commit()
    c = db.get(Campaign, log.campaign_id) if log.campaign_id else None
    spoken = engine.opening(db, log) if c and body.result == "answered" else ""
    return SimReply(call=_call_out(db, log), spoken=spoken)


@router.post("/sim/calls/{call_id}/digit", response_model=SimReply)
def sim_digit(call_id: int, body: SimDigit, actor: Actor = Depends(require("ivr:write")), db: Session = Depends(get_db)):
    _sim(actor)
    log = _sim_call(db, actor, call_id)
    if log.result != "answered" or log.ended_at:
        raise AppError(409, "conflict", "কলটি চলমান নেই।", "The call is not in progress.")
    menu = engine.menu_for(db, log)
    resp = engine.handle_digit(db, log, body.digit, menu)
    c = db.get(Campaign, log.campaign_id) if log.campaign_id else None
    if menu == "followup":
        from app.modules.care.engine import FOLLOWUP_PROMPT, OUTCOME_REPLY
        spoken = OUTCOME_REPLY.get(resp.interpreted_as, FOLLOWUP_PROMPT)
    elif menu == "campaign":
        spoken = {"understood": "ধন্যবাদ।", "repeat": f"{c.script_bn} {engine.CAMPAIGN_PROMPT}", "invalid": engine.CAMPAIGN_PROMPT}.get(resp.interpreted_as) or engine.spoken(db, log, resp.interpreted_as)
    else:
        spoken = engine.spoken(db, log, resp.interpreted_as)
    db.commit()
    db.refresh(log)
    return SimReply(call=_call_out(db, log), spoken=spoken)


@router.post("/sim/calls/{call_id}/hangup", response_model=SimReply)
def sim_hangup(call_id: int, actor: Actor = Depends(require("ivr:write")), db: Session = Depends(get_db)):
    _sim(actor)
    log = _sim_call(db, actor, call_id)
    engine.hang_up(db, log)
    db.commit()
    return SimReply(call=_call_out(db, log), spoken="")


@router.post("/sim/inbound", response_model=SimReply, status_code=201)
def sim_inbound(body: SimInbound, actor: Actor = Depends(require("ivr:write")), db: Session = Depends(get_db)):
    """A farmer calls the helpline: the main menu (PDF farmer-side IVR)."""
    _sim(actor)
    farmer = farmers_svc.get_farmer(db, actor, body.farmer_id)
    log = CallLog(farmer_id=farmer.id, direction="in", result="answered", provider="simulator", answered_at=engine.now())
    db.add(log)
    db.commit()
    db.refresh(log)
    return SimReply(call=_call_out(db, log), spoken=f"কৃষি সুরক্ষায় স্বাগতম। {engine.MAIN_PROMPT}")


@router.post("/sim/advance", response_model=dict)
def sim_advance(actor: Actor = Depends(require("ivr:write")), db: Session = Depends(get_db)):
    """Skip the retry wait: make every pending retry due now (simulator only)."""
    _sim(actor)
    for r in db.scalars(select(CampaignRecipient).where(CampaignRecipient.status == "pending")):
        r.next_attempt_at = engine.now()
    n = engine.dispatch(db)
    db.commit()
    return {"started": n}


# ---------- gateway webhook (Asterisk ARI sidecar) ----------

class GatewayEvent(BaseModel):
    provider_call_id: str
    event: Literal["answered", "no_answer", "busy", "failed", "digit", "hangup"]
    digit: str | None = Field(default=None, pattern=r"^[0-9*#]$")


@router.post("/events", status_code=204)
def gateway_event(body: GatewayEvent, x_gateway_secret: str = Header(""), db: Session = Depends(get_db)):
    """Call progress from the telephony gateway. The gateway authenticates with KS_IVR_GATEWAY_SECRET."""
    secret = get_settings().ivr_gateway_secret
    if not secret or not hmac.compare_digest(secret, x_gateway_secret):
        raise forbidden()
    log = db.scalar(select(CallLog).where(CallLog.provider_call_id == body.provider_call_id))
    if not log:
        raise not_found("call")
    if body.event == "digit" and body.digit:
        engine.handle_digit(db, log, body.digit, engine.menu_for(db, log))
    elif body.event == "hangup":
        engine.hang_up(db, log)
    else:
        engine.handle_result(db, log, body.event)
    db.commit()


# ---------- callbacks ----------

class CallbackOut(BaseModel):
    id: int
    farmer_id: int
    farmer_code: str
    farmer_name: str
    phone: str
    reason: str
    status: str
    assigned_to: str
    note: str | None
    simulated: bool
    created_at: datetime
    resolved_at: datetime | None


class ResolveIn(BaseModel):
    note: str = Field(min_length=3, max_length=1000)


def _cb_out(db: Session, cb: CallbackRequest) -> CallbackOut:
    return CallbackOut(id=cb.id, farmer_id=cb.farmer_id, farmer_code=cb.farmer.code, farmer_name=cb.farmer.full_name, phone=cb.farmer.phone, reason=cb.reason,
                       status=cb.status, assigned_to=db.get(User, cb.assigned_to).full_name, note=cb.note, simulated=cb.simulated, created_at=cb.created_at, resolved_at=cb.resolved_at)


def _cbs(db: Session, actor: Actor):
    if actor.role == "officer":
        return select(CallbackRequest).where(CallbackRequest.assigned_to == actor.id)
    scope = scope_area_ids(db, actor)
    q = select(CallbackRequest)
    return q if scope is None else q.where(CallbackRequest.area_id.in_(scope))


@router.get("/callbacks", response_model=list[CallbackOut])
def list_callbacks(status: str | None = "open", actor: Actor = Depends(require("ivr:read")), db: Session = Depends(get_db)):
    q = _cbs(db, actor).order_by(CallbackRequest.created_at.desc()).limit(200)
    if status:
        q = q.where(CallbackRequest.status == status)
    return [_cb_out(db, x) for x in db.scalars(q).unique()]


@router.get("/callbacks/count")
def callback_count(actor: Actor = Depends(require("ivr:read")), db: Session = Depends(get_db)):
    return {"open": db.scalar(select(func.count()).select_from(_cbs(db, actor).where(CallbackRequest.status == "open").subquery())) or 0}


@router.post("/callbacks/{cb_id}/resolve", response_model=CallbackOut)
def resolve_callback(cb_id: int, body: ResolveIn, actor: Actor = Depends(require("ivr:write")), db: Session = Depends(get_db)):
    cb = db.scalar(_cbs(db, actor).where(CallbackRequest.id == cb_id))
    if not cb:
        raise not_found("callback")
    if cb.status == "done":
        raise AppError(409, "conflict", "এটি আগেই সম্পন্ন হয়েছে।", "This callback is already done.")
    cb.status, cb.note, cb.resolved_by, cb.resolved_at = "done", body.note, actor.id, engine.now()
    record(db, actor, "resolve", "callback", cb.id, {"note": body.note})
    db.commit()
    return _cb_out(db, cb)

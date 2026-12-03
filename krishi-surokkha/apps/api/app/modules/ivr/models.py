from datetime import datetime

from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Integer, Sequence, String, Text, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base, Timestamped
from app.modules.farmers.models import Farmer

campaign_code_seq = Sequence("campaign_code_seq")

KINDS = ("advisory", "prescription", "followup", "general")
CAMPAIGN_STATUS = ("draft", "scheduled", "running", "completed", "cancelled")
RECIPIENT_STATUS = ("pending", "calling", "answered", "unreached", "no_consent", "cancelled")
CALL_RESULTS = ("ringing", "answered", "no_answer", "busy", "failed", "skipped_no_consent")


class VoiceMessage(Base):
    __tablename__ = "voice_messages"
    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(160))
    language: Mapped[str] = mapped_column(String(2), server_default="bn")
    object_key: Mapped[str] = mapped_column(String(200))
    content_type: Mapped[str] = mapped_column(String(40))
    duration_s: Mapped[int | None] = mapped_column(Integer)
    area_id: Mapped[int | None] = mapped_column(ForeignKey("areas.id", ondelete="SET NULL"), index=True)
    uploaded_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))


class Campaign(Timestamped, Base):
    __tablename__ = "ivr_campaigns"
    __table_args__ = (
        CheckConstraint(f"kind IN {KINDS}", name="kind"),
        CheckConstraint(f"status IN {CAMPAIGN_STATUS}", name="status"),
        CheckConstraint("max_retries BETWEEN 0 AND 5", name="retries"),
        CheckConstraint("retry_interval_min BETWEEN 5 AND 1440", name="retry_interval"),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(12), unique=True, server_default=text("'CP-' || lpad(nextval('campaign_code_seq')::text, 5, '0')"))
    title: Mapped[str] = mapped_column(String(160))
    kind: Mapped[str] = mapped_column(String(12))
    advisory_id: Mapped[int | None] = mapped_column(ForeignKey("advisories.id", ondelete="SET NULL"), index=True)
    prescription_id: Mapped[int | None] = mapped_column(ForeignKey("prescriptions.id", ondelete="SET NULL"), index=True)
    followup_id: Mapped[int | None] = mapped_column(ForeignKey("followups.id", ondelete="SET NULL"), index=True)
    voice_message_id: Mapped[int | None] = mapped_column(ForeignKey("voice_messages.id", ondelete="SET NULL"))
    script_bn: Mapped[str] = mapped_column(Text)  # read by TTS or the simulator when there is no recording
    filter: Mapped[dict | None] = mapped_column(JSONB)  # {village_ids, crop_ids, stage_codes} for general campaigns
    area_id: Mapped[int | None] = mapped_column(ForeignKey("areas.id", ondelete="SET NULL"), index=True)
    scheduled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    max_retries: Mapped[int] = mapped_column(Integer, server_default="2")
    retry_interval_min: Mapped[int] = mapped_column(Integer, server_default="30")
    status: Mapped[str] = mapped_column(String(10), server_default="draft", index=True)
    provider: Mapped[str | None] = mapped_column(String(12))  # simulator | asterisk, fixed at launch
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    launched_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    voice: Mapped[VoiceMessage | None] = relationship(lazy="joined")
    recipients: Mapped[list["CampaignRecipient"]] = relationship(lazy="selectin", order_by="CampaignRecipient.id")


class CampaignRecipient(Base):
    __tablename__ = "ivr_campaign_recipients"
    __table_args__ = (UniqueConstraint("campaign_id", "farmer_id"), CheckConstraint(f"status IN {RECIPIENT_STATUS}", name="status"))
    id: Mapped[int] = mapped_column(primary_key=True)
    campaign_id: Mapped[int] = mapped_column(ForeignKey("ivr_campaigns.id", ondelete="CASCADE"), index=True)
    farmer_id: Mapped[int] = mapped_column(ForeignKey("farmers.id", ondelete="CASCADE"), index=True)
    status: Mapped[str] = mapped_column(String(10), server_default="pending")
    attempts: Mapped[int] = mapped_column(Integer, server_default="0")
    next_attempt_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), index=True)
    last_result: Mapped[str | None] = mapped_column(String(20))
    farmer: Mapped[Farmer] = relationship(lazy="joined")


class CallLog(Base):
    __tablename__ = "ivr_call_logs"
    __table_args__ = (CheckConstraint(f"result IN {CALL_RESULTS}", name="result"), CheckConstraint("direction IN ('out', 'in')", name="direction"))
    id: Mapped[int] = mapped_column(primary_key=True)
    campaign_id: Mapped[int | None] = mapped_column(ForeignKey("ivr_campaigns.id", ondelete="SET NULL"), index=True)
    recipient_id: Mapped[int | None] = mapped_column(ForeignKey("ivr_campaign_recipients.id", ondelete="SET NULL"))
    farmer_id: Mapped[int] = mapped_column(ForeignKey("farmers.id", ondelete="CASCADE"), index=True)
    direction: Mapped[str] = mapped_column(String(3), server_default="out")
    attempt: Mapped[int] = mapped_column(Integer, server_default="1")
    result: Mapped[str] = mapped_column(String(20), server_default="ringing", index=True)
    provider: Mapped[str] = mapped_column(String(12))
    provider_call_id: Mapped[str | None] = mapped_column(String(80))
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))
    answered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    farmer: Mapped[Farmer] = relationship(lazy="joined")
    responses: Mapped[list["IvrResponse"]] = relationship(lazy="selectin", order_by="IvrResponse.id")


class IvrResponse(Base):
    __tablename__ = "ivr_responses"
    id: Mapped[int] = mapped_column(primary_key=True)
    call_log_id: Mapped[int] = mapped_column(ForeignKey("ivr_call_logs.id", ondelete="CASCADE"), index=True)
    menu: Mapped[str] = mapped_column(String(20))  # campaign | main
    digit: Mapped[str] = mapped_column(String(1))
    interpreted_as: Mapped[str] = mapped_column(String(30))
    case_id: Mapped[int | None] = mapped_column(ForeignKey("cases.id", ondelete="SET NULL"))
    callback_id: Mapped[int | None] = mapped_column(ForeignKey("callback_requests.id", ondelete="SET NULL"))
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))


class CallbackRequest(Base):
    __tablename__ = "callback_requests"
    __table_args__ = (CheckConstraint("status IN ('open', 'done')", name="status"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    farmer_id: Mapped[int] = mapped_column(ForeignKey("farmers.id", ondelete="CASCADE"), index=True)
    call_log_id: Mapped[int | None] = mapped_column(ForeignKey("ivr_call_logs.id", ondelete="SET NULL"))
    area_id: Mapped[int] = mapped_column(ForeignKey("areas.id", ondelete="RESTRICT"), index=True)
    reason: Mapped[str] = mapped_column(String(200))
    status: Mapped[str] = mapped_column(String(6), server_default="open", index=True)
    assigned_to: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), index=True)
    note: Mapped[str | None] = mapped_column(Text)
    simulated: Mapped[bool] = mapped_column(Boolean, server_default="false")
    resolved_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))
    farmer: Mapped[Farmer] = relationship(lazy="joined")

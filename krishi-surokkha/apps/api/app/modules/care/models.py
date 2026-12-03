from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Sequence, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base, Timestamped
from app.modules.clinic.models import Case
from app.modules.geo.models import Area

referral_code_seq = Sequence("referral_code_seq")

FOLLOWUP_METHODS = ("ivr", "field_visit")
FOLLOWUP_STATUS = ("scheduled", "calling", "done", "missed", "cancelled")
OUTCOMES = ("solved", "improving", "unchanged", "worse", "talk_to_officer")
REFERRAL_LEVELS = ("l1", "l2", "l3", "supporting")
REFERRAL_STATUS = ("sent", "accepted", "answered", "closed")
RESOURCE_KINDS = ("equipment", "lab_kit", "input_supplier", "machinery")
AVAILABILITY = ("available", "limited", "unavailable")


class FollowUp(Timestamped, Base):
    """A check on a treated case (PDF M09). IVR follow-ups are called automatically when due."""
    __tablename__ = "followups"
    __table_args__ = (
        CheckConstraint(f"method IN {FOLLOWUP_METHODS}", name="method"),
        CheckConstraint(f"status IN {FOLLOWUP_STATUS}", name="status"),
        CheckConstraint(f"outcome IS NULL OR outcome IN {OUTCOMES}", name="outcome"),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    case_id: Mapped[int] = mapped_column(ForeignKey("cases.id", ondelete="CASCADE"), index=True)
    prescription_id: Mapped[int | None] = mapped_column(ForeignKey("prescriptions.id", ondelete="SET NULL"))
    due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    method: Mapped[str] = mapped_column(String(12))
    status: Mapped[str] = mapped_column(String(10), server_default="scheduled", index=True)
    outcome: Mapped[str | None] = mapped_column(String(16))
    recorded_via: Mapped[str | None] = mapped_column(String(10))  # ivr | officer
    recorded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    recorded_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    note: Mapped[str | None] = mapped_column(Text)
    case: Mapped[Case] = relationship(lazy="joined")


class Referral(Timestamped, Base):
    """A case sent up the referral network (PDF M10). The specialist's answer returns to the local officer."""
    __tablename__ = "referrals"
    __table_args__ = (CheckConstraint(f"level IN {REFERRAL_LEVELS}", name="level"), CheckConstraint(f"status IN {REFERRAL_STATUS}", name="status"))
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(12), unique=True, server_default=text("'RF-' || lpad(nextval('referral_code_seq')::text, 5, '0')"))
    case_id: Mapped[int] = mapped_column(ForeignKey("cases.id", ondelete="CASCADE"), index=True)
    area_id: Mapped[int] = mapped_column(ForeignKey("areas.id", ondelete="RESTRICT"), index=True)
    level: Mapped[str] = mapped_column(String(12))
    institution: Mapped[str] = mapped_column(String(160))
    reason: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(10), server_default="sent", index=True)
    specialist_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    recommendation: Mapped[str | None] = mapped_column(Text)
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    answered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    close_note: Mapped[str | None] = mapped_column(Text)  # how the officer passed it on to the farmer
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    case: Mapped[Case] = relationship(lazy="joined")


class Resource(Timestamped, Base):
    """Equipment, lab kits, input suppliers and machinery an officer can point farmers to (FR-14)."""
    __tablename__ = "resources"
    __table_args__ = (CheckConstraint(f"kind IN {RESOURCE_KINDS}", name="kind"), CheckConstraint(f"availability IN {AVAILABILITY}", name="availability"))
    id: Mapped[int] = mapped_column(primary_key=True)
    area_id: Mapped[int] = mapped_column(ForeignKey("areas.id", ondelete="RESTRICT"), index=True)
    kind: Mapped[str] = mapped_column(String(16))
    name: Mapped[str] = mapped_column(String(160))
    contact: Mapped[str | None] = mapped_column(String(160))
    availability: Mapped[str] = mapped_column(String(12), server_default="available")
    notes: Mapped[str | None] = mapped_column(Text)
    updated_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    area: Mapped[Area] = relationship(lazy="joined")

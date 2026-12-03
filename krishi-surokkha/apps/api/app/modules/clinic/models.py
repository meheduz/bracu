from datetime import datetime
from decimal import Decimal

from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Integer, Numeric, Sequence, String, Text, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base, Timestamped
from app.modules.crops.models import Crop
from app.modules.farmers.models import Farmer, Field

case_code_seq = Sequence("case_code_seq")
test_code_seq = Sequence("test_code_seq")
rx_code_seq = Sequence("rx_code_seq")

SOURCES = ("clinic", "ivr", "portal")
PRIORITIES = ("routine", "high", "urgent")
CATEGORIES = ("pest_disease", "nutrient", "water_stress", "salinity", "other")
# PDF M06 statuses, in workflow order
STATUSES = ("registered", "examination", "testing", "diagnosed", "treated", "follow_up", "recovered", "referred")
SAMPLES = ("soil", "water", "plant", "seed", "insect", "other")

# Allowed moves. Moving forward by recording work (exam, test, diagnosis, prescription) happens automatically;
# these are also the moves an officer may make by hand.
TRANSITIONS: dict[str, set[str]] = {
    "registered": {"examination", "testing", "diagnosed", "referred"},  # an officer may diagnose on the spot
    "examination": {"testing", "diagnosed", "referred"},
    "testing": {"examination", "diagnosed", "referred"},
    "diagnosed": {"testing", "treated", "referred"},
    "treated": {"follow_up", "recovered", "referred"},
    "follow_up": {"recovered", "referred", "examination"},
    "recovered": {"examination"},  # reopen
    "referred": {"examination", "recovered"},
}


class Case(Timestamped, Base):
    __tablename__ = "cases"
    __table_args__ = (
        CheckConstraint(f"source IN {SOURCES}", name="source"),
        CheckConstraint(f"priority IN {PRIORITIES}", name="priority"),
        CheckConstraint(f"category IS NULL OR category IN {CATEGORIES}", name="category"),
        CheckConstraint(f"status IN {STATUSES}", name="status"),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(12), unique=True, server_default=text("'KC-' || lpad(nextval('case_code_seq')::text, 5, '0')"))
    farmer_id: Mapped[int] = mapped_column(ForeignKey("farmers.id", ondelete="RESTRICT"), index=True)
    field_id: Mapped[int | None] = mapped_column(ForeignKey("fields.id", ondelete="SET NULL"), index=True)
    crop_id: Mapped[int | None] = mapped_column(ForeignKey("crops.id", ondelete="RESTRICT"))
    area_id: Mapped[int] = mapped_column(ForeignKey("areas.id", ondelete="RESTRICT"), index=True)  # farmer's area, for scoping
    source: Mapped[str] = mapped_column(String(10), server_default="clinic")
    complaint_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    symptoms: Mapped[str] = mapped_column(Text)
    affected_decimals: Mapped[Decimal | None] = mapped_column(Numeric(8, 2))
    duration_days: Mapped[int | None] = mapped_column(Integer)
    previous_treatment: Mapped[str | None] = mapped_column(Text)
    history: Mapped[str | None] = mapped_column(Text)       # step 2: field history
    examination: Mapped[str | None] = mapped_column(Text)   # step 3: what the officer saw
    category: Mapped[str | None] = mapped_column(String(20))
    priority: Mapped[str] = mapped_column(String(10), server_default="routine")
    status: Mapped[str] = mapped_column(String(12), server_default="registered", index=True)
    assigned_officer_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), index=True)
    reopened_count: Mapped[int] = mapped_column(Integer, server_default="0")
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))

    farmer: Mapped[Farmer] = relationship(lazy="joined")
    field: Mapped[Field | None] = relationship(lazy="joined")
    crop: Mapped[Crop | None] = relationship(lazy="joined")
    events: Mapped[list["CaseEvent"]] = relationship(lazy="selectin", order_by="CaseEvent.id")
    photos: Mapped[list["CasePhoto"]] = relationship(lazy="selectin", order_by="CasePhoto.id")
    tests: Mapped[list["DiagnosticTest"]] = relationship(lazy="selectin", order_by="DiagnosticTest.id")
    diagnoses: Mapped[list["Diagnosis"]] = relationship(lazy="selectin", order_by="Diagnosis.id")
    prescriptions: Mapped[list["Prescription"]] = relationship(lazy="selectin", order_by="Prescription.id")


class CaseEvent(Base):
    __tablename__ = "case_events"
    id: Mapped[int] = mapped_column(primary_key=True)
    case_id: Mapped[int] = mapped_column(ForeignKey("cases.id", ondelete="CASCADE"), index=True)
    from_status: Mapped[str | None] = mapped_column(String(12))
    to_status: Mapped[str] = mapped_column(String(12))
    note: Mapped[str | None] = mapped_column(Text)
    actor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))


class CasePhoto(Base):
    __tablename__ = "case_photos"
    id: Mapped[int] = mapped_column(primary_key=True)
    case_id: Mapped[int] = mapped_column(ForeignKey("cases.id", ondelete="CASCADE"), index=True)
    object_key: Mapped[str] = mapped_column(String(200))
    content_type: Mapped[str] = mapped_column(String(40))
    caption: Mapped[str | None] = mapped_column(String(200))
    uploaded_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))


class DiagnosticTest(Timestamped, Base):
    __tablename__ = "diagnostic_tests"
    __table_args__ = (CheckConstraint(f"sample_type IN {SAMPLES}", name="sample_type"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(12), unique=True, server_default=text("'DT-' || lpad(nextval('test_code_seq')::text, 5, '0')"))
    case_id: Mapped[int] = mapped_column(ForeignKey("cases.id", ondelete="CASCADE"), index=True)
    sample_type: Mapped[str] = mapped_column(String(10))
    test_type: Mapped[str] = mapped_column(String(80))      # pH, EC, moisture, pest identification…
    result_value: Mapped[str | None] = mapped_column(String(80))
    unit: Mapped[str | None] = mapped_column(String(20))
    reference_range: Mapped[str | None] = mapped_column(String(80))
    interpretation: Mapped[str | None] = mapped_column(Text)
    confirmed: Mapped[bool] = mapped_column(Boolean, server_default="false")  # false = preliminary screening (PDF M07)
    referral_required: Mapped[bool] = mapped_column(Boolean, server_default="false")
    tested_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


class Diagnosis(Timestamped, Base):
    __tablename__ = "diagnoses"
    __table_args__ = (CheckConstraint(f"category IN {CATEGORIES}", name="category"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    case_id: Mapped[int] = mapped_column(ForeignKey("cases.id", ondelete="CASCADE"), index=True)
    summary: Mapped[str] = mapped_column(Text)
    category: Mapped[str] = mapped_column(String(20))
    preliminary: Mapped[bool] = mapped_column(Boolean, server_default="true")
    officer_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


class Prescription(Timestamped, Base):
    __tablename__ = "prescriptions"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(12), unique=True, server_default=text("'RX-' || lpad(nextval('rx_code_seq')::text, 5, '0')"))
    case_id: Mapped[int] = mapped_column(ForeignKey("cases.id", ondelete="CASCADE"), index=True)
    diagnosis_id: Mapped[int] = mapped_column(ForeignKey("diagnoses.id", ondelete="RESTRICT"))
    items: Mapped[list[dict]] = mapped_column(JSONB)  # [{action, dose, timing}]
    follow_up_days: Mapped[int | None] = mapped_column(Integer)
    voice_bn: Mapped[str | None] = mapped_column(Text)  # short Bengali text for the IVR voice message (Phase 6)
    approved_by: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    approved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))
    diagnosis: Mapped[Diagnosis] = relationship(lazy="joined")

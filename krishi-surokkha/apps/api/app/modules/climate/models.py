from datetime import datetime
from decimal import Decimal

from sqlalchemy import Boolean, CheckConstraint, Column, DateTime, ForeignKey, Integer, Numeric, Sequence, String, Table, Text, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base, Timestamped
from app.modules.crops.models import Crop
from app.modules.farmers.models import Field
from app.modules.geo.models import Area

alert_code_seq = Sequence("alert_code_seq")
advisory_code_seq = Sequence("advisory_code_seq")

ALERT_TYPES = ("flood", "heavy_rain", "heat", "cold", "drought", "low_soil_moisture", "saturated_soil", "salinity", "cyclone", "disease_risk")
SEVERITIES = ("watch", "warning", "severe")  # ordered: a rule's min_severity matches this level and above
SOURCES = ("bmd", "ffwc", "bamis", "iot", "officer", "simulator")
RULE_STATUS = ("draft", "approved", "retired")
ADVISORY_STATUS = ("draft", "approved", "revised", "dismissed")


class WeatherAlert(Timestamped, Base):
    __tablename__ = "weather_alerts"
    __table_args__ = (
        CheckConstraint(f"type IN {ALERT_TYPES}", name="type"),
        CheckConstraint(f"severity IN {SEVERITIES}", name="severity"),
        CheckConstraint(f"source IN {SOURCES}", name="source"),
        CheckConstraint("valid_to IS NULL OR valid_to > valid_from", name="validity"),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(12), unique=True, server_default=text("'AL-' || lpad(nextval('alert_code_seq')::text, 5, '0')"))
    type: Mapped[str] = mapped_column(String(30))
    severity: Mapped[str] = mapped_column(String(10))
    area_id: Mapped[int] = mapped_column(ForeignKey("areas.id", ondelete="RESTRICT"), index=True)
    source: Mapped[str] = mapped_column(String(12))
    valid_from: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    valid_to: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    detail: Mapped[str | None] = mapped_column(Text)
    value: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))  # e.g. rainfall mm, water level m, EC dS/m
    unit: Mapped[str | None] = mapped_column(String(12))
    raw: Mapped[dict | None] = mapped_column(JSONB)  # provider payload, kept for traceability
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    area: Mapped[Area] = relationship(lazy="joined")


class CropRule(Timestamped, Base):
    """A decision rule. Triggers are data so admins can manage them without a deploy.

    trigger = {"alert_types": [...], "min_severity": "warning", "flood_exposure": ["medium","high"] | null,
               "salinity_sensitive": true | null}
    """
    __tablename__ = "crop_rules"
    __table_args__ = (
        CheckConstraint(f"status IN {RULE_STATUS}", name="status"),
        UniqueConstraint("code", "version"),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(10))
    version: Mapped[int] = mapped_column(Integer, server_default="1")
    title_bn: Mapped[str] = mapped_column(String(160))
    title_en: Mapped[str] = mapped_column(String(160))
    crop_id: Mapped[int | None] = mapped_column(ForeignKey("crops.id", ondelete="RESTRICT"))  # null = any crop
    stage_codes: Mapped[list[str]] = mapped_column(ARRAY(String(30)), server_default="{}")  # empty = any stage
    trigger: Mapped[dict] = mapped_column(JSONB)
    action_bn: Mapped[str] = mapped_column(Text)
    action_en: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(10), server_default="draft")
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    approved_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    crop: Mapped[Crop | None] = relationship(lazy="joined")


advisory_fields = Table(
    "advisory_fields", Base.metadata,
    Column("advisory_id", ForeignKey("advisories.id", ondelete="CASCADE"), primary_key=True),
    Column("field_id", ForeignKey("fields.id", ondelete="CASCADE"), primary_key=True),
)


class Advisory(Timestamped, Base):
    """Draft advice produced by the engine for one officer's fields. Nothing reaches a farmer until the officer approves it."""
    __tablename__ = "advisories"
    __table_args__ = (
        CheckConstraint(f"status IN {ADVISORY_STATUS}", name="status"),
        UniqueConstraint("rule_id", "alert_id", "officer_id"),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(12), unique=True, server_default=text("'AD-' || lpad(nextval('advisory_code_seq')::text, 5, '0')"))
    rule_id: Mapped[int] = mapped_column(ForeignKey("crop_rules.id", ondelete="RESTRICT"), index=True)
    alert_id: Mapped[int] = mapped_column(ForeignKey("weather_alerts.id", ondelete="CASCADE"), index=True)
    officer_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), index=True)
    area_id: Mapped[int] = mapped_column(ForeignKey("areas.id", ondelete="RESTRICT"), index=True)  # officer's area, for scoping
    status: Mapped[str] = mapped_column(String(10), server_default="draft")
    message_bn: Mapped[str] = mapped_column(Text)
    original_bn: Mapped[str] = mapped_column(Text)  # engine text, kept when the officer revises
    note: Mapped[str | None] = mapped_column(Text)
    simulated: Mapped[bool] = mapped_column(Boolean, server_default="false")  # came from a simulated alert
    decided_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    rule: Mapped[CropRule] = relationship(lazy="joined")
    alert: Mapped[WeatherAlert] = relationship(lazy="joined")
    fields: Mapped[list[Field]] = relationship(secondary=advisory_fields, lazy="selectin")

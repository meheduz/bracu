from datetime import date, datetime

from sqlalchemy import Boolean, CheckConstraint, Date, DateTime, ForeignKey, Index, Numeric, Sequence, String, func, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base, Timestamped
from app.modules.crops.models import Crop, CropVariety, GrowthStage
from app.modules.geo.models import Village

farmer_code_seq = Sequence("farmer_code_seq")
field_code_seq = Sequence("field_code_seq")

PHONE_TYPES = ("feature", "smart")
SEASONS = ("boro", "aman", "aus", "rabi", "kharif1", "kharif2")
FLOOD = ("low", "medium", "high")
IRRIGATION = ("canal", "shallow_tube_well", "deep_tube_well", "river", "pond", "rainfed", "other")
SOILS = ("clay", "clay_loam", "loam", "sandy_loam", "sandy", "silt_loam", "peat", "other")


class Farmer(Timestamped, Base):
    __tablename__ = "farmers"
    __table_args__ = (
        CheckConstraint(f"phone_type IN {PHONE_TYPES}", name="phone_type"),
        CheckConstraint("language IN ('bn', 'en')", name="language"),
        Index("uq_farmers_phone_active", "phone", unique=True, postgresql_where=text("deleted_at IS NULL")),
        Index("ix_farmers_name_trgm", func.lower(text("full_name"))),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(12), unique=True, server_default=text("'KS-' || lpad(nextval('farmer_code_seq')::text, 5, '0')"))
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), unique=True)
    full_name: Mapped[str] = mapped_column(String(120))
    phone: Mapped[str] = mapped_column(String(11))
    village_id: Mapped[int] = mapped_column(ForeignKey("villages.id", ondelete="RESTRICT"), index=True)
    area_id: Mapped[int] = mapped_column(ForeignKey("areas.id", ondelete="RESTRICT"), index=True)  # copied from village for scoping
    phone_type: Mapped[str] = mapped_column(String(10), server_default="feature")
    language: Mapped[str] = mapped_column(String(2), server_default="bn")
    primary_crop_id: Mapped[int | None] = mapped_column(ForeignKey("crops.id", ondelete="SET NULL"))
    officer_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), index=True)
    ivr_consent: Mapped[bool] = mapped_column(Boolean, server_default="false")
    ivr_consent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    gps_consent: Mapped[bool] = mapped_column(Boolean, server_default="false")
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    village: Mapped[Village] = relationship(lazy="joined")
    primary_crop: Mapped[Crop | None] = relationship(lazy="joined")
    fields: Mapped[list["Field"]] = relationship(back_populates="farmer", primaryjoin="and_(Field.farmer_id == Farmer.id, Field.deleted_at.is_(None))", order_by="Field.id", viewonly=True, lazy="selectin")


class Field(Timestamped, Base):
    __tablename__ = "fields"
    __table_args__ = (
        CheckConstraint(f"season IN {SEASONS}", name="season"),
        CheckConstraint(f"flood_exposure IN {FLOOD}", name="flood_exposure"),
        CheckConstraint("land_decimals > 0", name="land_positive"),
        CheckConstraint("(latitude IS NULL) = (longitude IS NULL)", name="gps_pair"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(12), unique=True, server_default=text("'FL-' || lpad(nextval('field_code_seq')::text, 5, '0')"))
    farmer_id: Mapped[int] = mapped_column(ForeignKey("farmers.id", ondelete="RESTRICT"), index=True)
    village_id: Mapped[int] = mapped_column(ForeignKey("villages.id", ondelete="RESTRICT"))
    crop_id: Mapped[int] = mapped_column(ForeignKey("crops.id", ondelete="RESTRICT"), index=True)
    variety_id: Mapped[int | None] = mapped_column(ForeignKey("crop_varieties.id", ondelete="SET NULL"))
    season: Mapped[str] = mapped_column(String(10))
    land_decimals: Mapped[float] = mapped_column(Numeric(8, 2))
    planting_date: Mapped[date | None] = mapped_column(Date)
    expected_maturity: Mapped[date | None] = mapped_column(Date)
    stage_id: Mapped[int | None] = mapped_column(ForeignKey("growth_stages.id", ondelete="SET NULL"), index=True)
    irrigation_source: Mapped[str | None] = mapped_column(String(30))
    soil_type: Mapped[str | None] = mapped_column(String(30))
    flood_exposure: Mapped[str] = mapped_column(String(10), server_default="medium")
    latitude: Mapped[float | None] = mapped_column(Numeric(9, 6))
    longitude: Mapped[float | None] = mapped_column(Numeric(9, 6))
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    farmer: Mapped[Farmer] = relationship(back_populates="fields", foreign_keys=[farmer_id])
    village: Mapped[Village] = relationship(lazy="joined")
    crop: Mapped[Crop] = relationship(lazy="joined")
    variety: Mapped[CropVariety | None] = relationship(lazy="joined")
    stage: Mapped[GrowthStage | None] = relationship(lazy="joined")

from datetime import datetime
from decimal import Decimal

from sqlalchemy import BigInteger, Boolean, CheckConstraint, DateTime, ForeignKey, Index, Integer, Numeric, Sequence, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base, Timestamped
from app.modules.geo.models import Area

station_code_seq = Sequence("station_code_seq")

SENSOR_KINDS = ("soil_moisture", "rainfall", "water_level", "temperature", "humidity", "ec")
STATION_STATUS = ("pending", "online", "offline", "maintenance")
QUALITY = ("ok", "suspect", "missing")
EVENT_KINDS = ("offline", "missing_data", "calibration_due", "out_of_range")


class Station(Timestamped, Base):
    __tablename__ = "stations"
    __table_args__ = (CheckConstraint(f"status IN {STATION_STATUS}", name="status"), CheckConstraint("interval_seconds >= 10", name="interval"))
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(12), unique=True, server_default=text("'ST-' || lpad(nextval('station_code_seq')::text, 4, '0')"))
    name: Mapped[str] = mapped_column(String(120))
    area_id: Mapped[int] = mapped_column(ForeignKey("areas.id", ondelete="RESTRICT"), index=True)
    latitude: Mapped[Decimal | None] = mapped_column(Numeric(9, 6))
    longitude: Mapped[Decimal | None] = mapped_column(Numeric(9, 6))
    status: Mapped[str] = mapped_column(String(12), server_default="pending")
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    interval_seconds: Mapped[int] = mapped_column(Integer, server_default="300")  # expected reporting interval
    is_simulated: Mapped[bool] = mapped_column(Boolean, server_default="false")
    sim_paused: Mapped[bool] = mapped_column(Boolean, server_default="false")  # simulator only: stop sending, to exercise offline detection
    device_key_hash: Mapped[str] = mapped_column(String(64))
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    area: Mapped[Area] = relationship(lazy="joined")
    sensors: Mapped[list["Sensor"]] = relationship(back_populates="station", order_by="Sensor.id", cascade="all, delete-orphan")


class Sensor(Timestamped, Base):
    __tablename__ = "sensors"
    __table_args__ = (CheckConstraint(f"kind IN {SENSOR_KINDS}", name="kind"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    station_id: Mapped[int] = mapped_column(ForeignKey("stations.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(20))
    unit: Mapped[str] = mapped_column(String(12))
    valid_min: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))  # physically plausible range; outside it a reading is "suspect"
    valid_max: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    low_threshold: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))  # crossing raises a climate alert
    high_threshold: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    calibrated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    calibration_due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    active: Mapped[bool] = mapped_column(Boolean, server_default="true")
    station: Mapped[Station] = relationship(back_populates="sensors")


class SensorReading(Base):
    """One measurement. Monthly partitioning is deferred until volume needs it; the (sensor_id, measured_at) index serves history queries."""
    __tablename__ = "sensor_readings"
    __table_args__ = (
        CheckConstraint(f"quality IN {QUALITY}", name="quality"),
        Index("ix_sensor_readings_sensor_time", "sensor_id", "measured_at"),
    )
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    sensor_id: Mapped[int] = mapped_column(ForeignKey("sensors.id", ondelete="CASCADE"))
    value: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    measured_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))
    quality: Mapped[str] = mapped_column(String(8), server_default="ok")
    source: Mapped[str] = mapped_column(String(12))  # device | mqtt | simulator


class StationEvent(Base):
    """A monitoring condition on a station or sensor. Open while closed_at is null."""
    __tablename__ = "station_events"
    __table_args__ = (CheckConstraint(f"kind IN {EVENT_KINDS}", name="kind"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    station_id: Mapped[int] = mapped_column(ForeignKey("stations.id", ondelete="CASCADE"), index=True)
    sensor_id: Mapped[int | None] = mapped_column(ForeignKey("sensors.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(20))
    detail: Mapped[str | None] = mapped_column(Text)
    opened_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    station: Mapped[Station] = relationship(lazy="joined")

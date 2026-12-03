from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from app.modules.farmers.schemas import Named

Kind = Literal["soil_moisture", "rainfall", "water_level", "temperature", "humidity", "ec"]


class SensorIn(BaseModel):
    kind: Kind
    unit: str | None = Field(None, max_length=12)
    valid_min: float | None = None
    valid_max: float | None = None
    low_threshold: float | None = None
    high_threshold: float | None = None
    calibrated_at: datetime | None = None
    calibration_due_at: datetime | None = None


class SensorPatch(BaseModel):
    valid_min: float | None = None
    valid_max: float | None = None
    low_threshold: float | None = None
    high_threshold: float | None = None
    calibrated_at: datetime | None = None
    calibration_due_at: datetime | None = None
    active: bool | None = None


class StationIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    area_id: int
    latitude: float | None = Field(None, ge=20, le=27)  # Bangladesh
    longitude: float | None = Field(None, ge=88, le=93)
    interval_seconds: int = Field(300, ge=10, le=86400)
    is_simulated: bool = False
    sensors: list[SensorIn] = Field(default_factory=list)

    @model_validator(mode="after")
    def _unique_kinds(self):
        kinds = [s.kind for s in self.sensors]
        if len(kinds) != len(set(kinds)):
            raise ValueError("Each sensor kind can appear only once per station")
        return self


class StationPatch(BaseModel):
    name: str | None = Field(None, min_length=2, max_length=120)
    latitude: float | None = Field(None, ge=20, le=27)
    longitude: float | None = Field(None, ge=88, le=93)
    interval_seconds: int | None = Field(None, ge=10, le=86400)
    maintenance: bool | None = None


class LatestReading(BaseModel):
    value: float | None
    measured_at: datetime
    quality: str


class SensorOut(BaseModel):
    id: int
    kind: str
    unit: str
    valid_min: float | None
    valid_max: float | None
    low_threshold: float | None
    high_threshold: float | None
    calibrated_at: datetime | None
    calibration_due_at: datetime | None
    active: bool
    latest: LatestReading | None


class EventOut(BaseModel):
    id: int
    station_id: int
    station_code: str
    station_name: str
    sensor_id: int | None
    sensor_kind: str | None
    kind: str
    detail: str | None
    opened_at: datetime
    closed_at: datetime | None


class StationOut(BaseModel):
    id: int
    code: str
    name: str
    area: Named
    latitude: float | None
    longitude: float | None
    status: str
    last_seen_at: datetime | None
    interval_seconds: int
    is_simulated: bool
    sim_paused: bool
    sensors: list[SensorOut]
    open_events: list[EventOut]


class StationCreated(StationOut):
    device_key: str  # shown once


class Point(BaseModel):
    t: datetime
    v: float | None
    q: str


class ReadingIn(BaseModel):
    kind: Kind
    value: float | None
    measured_at: datetime | None = None


class IngestIn(BaseModel):
    station: str = Field(max_length=12)
    readings: list[ReadingIn] = Field(min_length=1, max_length=50)


class SimReadingIn(BaseModel):
    kind: Kind
    value: float


class PauseIn(BaseModel):
    paused: bool

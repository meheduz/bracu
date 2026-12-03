import re
from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field, field_validator

PHONE = re.compile(r"^01[3-9]\d{8}$")
PHONE_MSG = "Bangladeshi mobile number: 11 digits starting with 01"

Season = Literal["boro", "aman", "aus", "rabi", "kharif1", "kharif2"]
Flood = Literal["low", "medium", "high"]
Irrigation = Literal["canal", "shallow_tube_well", "deep_tube_well", "river", "pond", "rainfed", "other"]
Soil = Literal["clay", "clay_loam", "loam", "sandy_loam", "sandy", "silt_loam", "peat", "other"]


def normalise_phone(v: str | None) -> str | None:
    if v is None:
        return None
    digits = re.sub(r"\D", "", v)
    if digits.startswith("880"):
        digits = digits[2:]
    if not PHONE.match(digits):
        raise ValueError(PHONE_MSG)
    return digits


class FarmerIn(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    phone: str
    village_id: int
    phone_type: Literal["feature", "smart"] = "feature"
    language: Literal["bn", "en"] = "bn"
    primary_crop_id: int | None = None
    officer_id: int | None = None
    ivr_consent: bool = False
    gps_consent: bool = False

    _phone = field_validator("phone")(normalise_phone)


class FarmerPatch(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    phone: str | None = None
    village_id: int | None = None
    phone_type: Literal["feature", "smart"] | None = None
    language: Literal["bn", "en"] | None = None
    primary_crop_id: int | None = None
    officer_id: int | None = None
    ivr_consent: bool | None = None
    gps_consent: bool | None = None

    _phone = field_validator("phone")(normalise_phone)


class FieldIn(BaseModel):
    farmer_id: int
    village_id: int | None = None  # defaults to the farmer's village
    crop_id: int
    variety_id: int | None = None
    season: Season
    land_decimals: Decimal = Field(gt=0, le=100000, decimal_places=2)
    planting_date: date | None = None
    stage_id: int | None = None
    irrigation_source: Irrigation | None = None
    soil_type: Soil | None = None
    flood_exposure: Flood = "medium"
    latitude: Decimal | None = Field(default=None, ge=20.5, le=26.7)   # Bangladesh bounding box
    longitude: Decimal | None = Field(default=None, ge=88.0, le=92.7)


class FieldPatch(BaseModel):
    village_id: int | None = None
    crop_id: int | None = None
    variety_id: int | None = None
    season: Season | None = None
    land_decimals: Decimal | None = Field(default=None, gt=0, le=100000, decimal_places=2)
    planting_date: date | None = None
    stage_id: int | None = None
    irrigation_source: Irrigation | None = None
    soil_type: Soil | None = None
    flood_exposure: Flood | None = None
    latitude: Decimal | None = Field(default=None, ge=20.5, le=26.7)
    longitude: Decimal | None = Field(default=None, ge=88.0, le=92.7)


class PinIn(BaseModel):
    pin: str = Field(pattern=r"^\d{4,6}$")


class Named(BaseModel):
    id: int
    name_bn: str
    name_en: str


class StageRef(Named):
    code: str


class Person(BaseModel):
    id: int
    full_name: str


class FieldOut(BaseModel):
    id: int
    code: str
    farmer_id: int
    village: Named
    crop: Named
    variety: str | None
    variety_id: int | None
    season: str
    land_decimals: float
    planting_date: date | None
    expected_maturity: date | None
    stage: StageRef | None
    irrigation_source: str | None
    soil_type: str | None
    flood_exposure: str
    latitude: float | None
    longitude: float | None


class FarmerOut(BaseModel):
    id: int
    code: str
    full_name: str
    phone: str
    village: Named
    phone_type: str
    language: str
    primary_crop: Named | None
    officer: Person
    ivr_consent: bool
    ivr_consent_at: datetime | None
    gps_consent: bool
    has_portal: bool
    portal_active: bool
    field_count: int
    created_at: datetime


class FarmerDetail(FarmerOut):
    location: list[Named]  # division → … → service area
    fields: list[FieldOut]


class FarmerPage(BaseModel):
    items: list[FarmerOut]
    total: int

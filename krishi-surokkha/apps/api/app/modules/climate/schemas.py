from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from app.modules.farmers.schemas import Named

AlertType = Literal["flood", "heavy_rain", "heat", "cold", "drought", "low_soil_moisture", "saturated_soil", "salinity", "cyclone", "disease_risk"]
Severity = Literal["watch", "warning", "severe"]
# Sources an officer may pick by hand. bmd/ffwc/bamis/iot are written by adapters only.
ManualSource = Literal["officer", "simulator"]


class AlertIn(BaseModel):
    type: AlertType
    severity: Severity
    area_id: int
    source: ManualSource = "officer"
    valid_from: datetime | None = None
    valid_to: datetime | None = None
    detail: str | None = Field(default=None, max_length=2000)
    value: Decimal | None = None
    unit: str | None = Field(default=None, max_length=12)

    @model_validator(mode="after")
    def _window(self):
        if self.valid_to and self.valid_from and self.valid_to <= self.valid_from:
            raise ValueError("End time must be after start time")
        return self


class AlertOut(BaseModel):
    id: int
    code: str
    type: str
    severity: str
    area: Named
    source: str
    valid_from: datetime
    valid_to: datetime | None
    detail: str | None
    value: float | None
    unit: str | None
    cancelled_at: datetime | None
    active: bool
    created_at: datetime
    advisories: int


class AlertCreated(AlertOut):
    drafts_created: int


class Trigger(BaseModel):
    alert_types: list[AlertType] = Field(min_length=1)
    min_severity: Severity = "watch"
    flood_exposure: list[Literal["low", "medium", "high"]] | None = None
    salinity_sensitive: bool | None = None
    also_active: list[AlertType] | None = None


class RuleIn(BaseModel):
    code: str = Field(pattern=r"^R\d{2,3}$")
    title_bn: str = Field(min_length=3, max_length=160)
    title_en: str = Field(min_length=3, max_length=160)
    crop_id: int | None = None
    stage_codes: list[str] = []
    trigger: Trigger
    action_bn: str = Field(min_length=5, max_length=2000)
    action_en: str = Field(min_length=5, max_length=2000)


class RuleOut(BaseModel):
    id: int
    code: str
    version: int
    title_bn: str
    title_en: str
    crop: Named | None
    stage_codes: list[str]
    trigger: dict
    action_bn: str
    action_en: str
    status: str
    approved_at: datetime | None
    approved_by: str | None
    created_at: datetime


class AdvisoryField(BaseModel):
    id: int
    code: str
    crop: Named
    stage: Named | None
    land_decimals: float
    village: Named
    farmer_id: int
    farmer_code: str
    farmer_name: str
    phone: str
    ivr_consent: bool


class AdvisoryOut(BaseModel):
    id: int
    code: str
    status: str
    message_bn: str
    original_bn: str
    note: str | None
    simulated: bool
    rule: RuleOut
    alert: AlertOut
    officer: str
    field_count: int
    farmer_count: int
    reachable: int  # farmers with IVR consent
    decided_by: str | None
    decided_at: datetime | None
    created_at: datetime


class AdvisoryDetail(AdvisoryOut):
    fields: list[AdvisoryField]


class ApproveIn(BaseModel):
    message_bn: str | None = Field(default=None, min_length=5, max_length=2000)
    note: str | None = Field(default=None, max_length=1000)


class DismissIn(BaseModel):
    note: str = Field(min_length=3, max_length=1000)

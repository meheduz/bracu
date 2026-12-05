from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field

from app.modules.farmers.schemas import Named

Priority = Literal["routine", "high", "urgent"]
Category = Literal["pest_disease", "nutrient", "water_stress", "salinity", "other"]
Status = Literal["registered", "examination", "testing", "diagnosed", "treated", "follow_up", "recovered", "referred"]
Sample = Literal["soil", "water", "plant", "seed", "insect", "other"]


class CaseIn(BaseModel):
    farmer_id: int
    field_id: int | None = None
    crop_id: int | None = None
    source: Literal["clinic", "ivr"] = "clinic"
    complaint_at: datetime | None = None
    symptoms: str = Field(min_length=3, max_length=4000)
    affected_decimals: Decimal | None = Field(default=None, gt=0, le=100000)
    duration_days: int | None = Field(default=None, ge=0, le=3650)
    previous_treatment: str | None = Field(default=None, max_length=2000)
    priority: Priority = "routine"
    category: Category | None = None


class CasePatch(BaseModel):
    symptoms: str | None = Field(default=None, min_length=3, max_length=4000)
    affected_decimals: Decimal | None = Field(default=None, gt=0, le=100000)
    duration_days: int | None = Field(default=None, ge=0, le=3650)
    previous_treatment: str | None = Field(default=None, max_length=2000)
    history: str | None = Field(default=None, max_length=4000)
    examination: str | None = Field(default=None, max_length=4000)
    priority: Priority | None = None
    category: Category | None = None


class StatusIn(BaseModel):
    to: Status
    note: str | None = Field(default=None, max_length=1000)


class TestIn(BaseModel):
    sample_type: Sample
    test_type: str = Field(min_length=2, max_length=80)
    result_value: str | None = Field(default=None, max_length=80)
    unit: str | None = Field(default=None, max_length=20)
    reference_range: str | None = Field(default=None, max_length=80)
    interpretation: str | None = Field(default=None, max_length=2000)
    confirmed: bool = False
    referral_required: bool = False


class DiagnosisIn(BaseModel):
    summary: str = Field(min_length=3, max_length=2000)
    category: Category
    preliminary: bool = True


class RxItem(BaseModel):
    action: str = Field(min_length=2, max_length=300)
    dose: str | None = Field(default=None, max_length=120)
    timing: str | None = Field(default=None, max_length=120)


class PrescriptionIn(BaseModel):
    diagnosis_id: int
    items: list[RxItem] = Field(min_length=1, max_length=20)
    follow_up_days: int | None = Field(default=None, ge=1, le=120)
    voice_bn: str | None = Field(default=None, max_length=1000)


class FarmerReportIn(BaseModel):
    field_id: int | None = None
    symptoms: str = Field(min_length=3, max_length=4000)


class EventOut(BaseModel):
    from_status: str | None
    to_status: str
    note: str | None
    actor: str | None
    at: datetime


class PhotoOut(BaseModel):
    id: int
    url: str
    caption: str | None
    at: datetime


class TestOut(BaseModel):
    id: int
    code: str
    sample_type: str
    test_type: str
    result_value: str | None
    unit: str | None
    reference_range: str | None
    interpretation: str | None
    confirmed: bool
    referral_required: bool
    tested_by: str | None
    created_at: datetime


class DiagnosisOut(BaseModel):
    id: int
    summary: str
    category: str
    preliminary: bool
    officer: str | None
    created_at: datetime


class PrescriptionOut(BaseModel):
    id: int
    code: str
    diagnosis: DiagnosisOut
    items: list[RxItem]
    follow_up_days: int | None
    follow_up_due: datetime | None
    voice_bn: str | None
    approved_by: str
    approved_at: datetime


class CaseOut(BaseModel):
    id: int
    code: str
    farmer: dict  # {id, code, full_name, phone}
    village: Named
    field: dict | None  # {id, code}
    crop: Named | None
    source: str
    complaint_at: datetime
    symptoms: str
    priority: str
    category: str | None
    status: str
    officer: str
    reopened_count: int
    created_at: datetime
    updated_at: datetime


class CaseDetail(CaseOut):
    affected_decimals: float | None
    duration_days: int | None
    previous_treatment: str | None
    history: str | None
    examination: str | None
    allowed_next: list[str]
    events: list[EventOut]
    photos: list[PhotoOut]
    recordings: list[PhotoOut]  # spoken descriptions of the problem
    tests: list[TestOut]
    diagnoses: list[DiagnosisOut]
    prescriptions: list[PrescriptionOut]


class CasePage(BaseModel):
    items: list[CaseOut]
    total: int

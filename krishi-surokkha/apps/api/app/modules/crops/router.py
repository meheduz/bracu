from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.rbac import Actor, current_actor
from app.modules.crops.models import Crop

router = APIRouter(tags=["crops"])


class StageOut(BaseModel):
    id: int
    code: str
    position: int
    name_bn: str
    name_en: str


class VarietyOut(BaseModel):
    id: int
    name: str
    maturity_days: int | None


class CropOut(BaseModel):
    id: int
    code: str
    name_bn: str
    name_en: str
    varieties: list[VarietyOut]
    stages: list[StageOut]


@router.get("/crops", response_model=list[CropOut])
def list_crops(_: Actor = Depends(current_actor), db: Session = Depends(get_db)):
    return [
        CropOut(id=c.id, code=c.code, name_bn=c.name_bn, name_en=c.name_en,
                varieties=[VarietyOut(id=v.id, name=v.name, maturity_days=v.maturity_days) for v in c.varieties],
                stages=[StageOut(id=s.id, code=s.code, position=s.position, name_bn=s.name_bn, name_en=s.name_en) for s in c.stages])
        for c in db.scalars(select(Crop).order_by(Crop.id))
    ]

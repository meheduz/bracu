from sqlalchemy import Boolean, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base


class Crop(Base):
    __tablename__ = "crops"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(30), unique=True)  # paddy, wheat, maize…
    name_bn: Mapped[str] = mapped_column(String(80))
    name_en: Mapped[str] = mapped_column(String(80))
    salinity_sensitive: Mapped[bool] = mapped_column(Boolean, server_default="false")
    varieties: Mapped[list["CropVariety"]] = relationship(lazy="selectin", order_by="CropVariety.name")
    stages: Mapped[list["GrowthStage"]] = relationship(lazy="selectin", order_by="GrowthStage.position")


class CropVariety(Base):
    __tablename__ = "crop_varieties"
    id: Mapped[int] = mapped_column(primary_key=True)
    crop_id: Mapped[int] = mapped_column(ForeignKey("crops.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(80))
    maturity_days: Mapped[int | None] = mapped_column(Integer)  # planting → harvest; used for expected maturity


class GrowthStage(Base):
    __tablename__ = "growth_stages"
    id: Mapped[int] = mapped_column(primary_key=True)
    crop_id: Mapped[int] = mapped_column(ForeignKey("crops.id", ondelete="CASCADE"), index=True)
    code: Mapped[str] = mapped_column(String(30))  # seedling, tillering, flowering, grain_filling, maturity…
    position: Mapped[int] = mapped_column(Integer)
    name_bn: Mapped[str] = mapped_column(String(80))
    name_en: Mapped[str] = mapped_column(String(80))

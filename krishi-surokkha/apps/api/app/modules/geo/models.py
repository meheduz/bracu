from decimal import Decimal

from sqlalchemy import CheckConstraint, ForeignKey, Numeric, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base, Timestamped

AREA_LEVELS = ("division", "district", "upazila", "union", "service_area")


class Area(Timestamped, Base):
    """Administrative hierarchy: division > district > upazila > union > service area."""

    __tablename__ = "areas"
    __table_args__ = (CheckConstraint(f"level IN {AREA_LEVELS}", name="level"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    parent_id: Mapped[int | None] = mapped_column(ForeignKey("areas.id", ondelete="RESTRICT"), index=True)
    level: Mapped[str] = mapped_column(String(20))
    code: Mapped[str] = mapped_column(String(40), unique=True)
    name_bn: Mapped[str] = mapped_column(String(120))
    name_en: Mapped[str] = mapped_column(String(120))

    parent: Mapped["Area | None"] = relationship(remote_side=[id])


class Village(Timestamped, Base):
    __tablename__ = "villages"

    id: Mapped[int] = mapped_column(primary_key=True)
    area_id: Mapped[int] = mapped_column(ForeignKey("areas.id", ondelete="RESTRICT"), index=True)
    name_bn: Mapped[str] = mapped_column(String(120))
    name_en: Mapped[str] = mapped_column(String(120))
    latitude: Mapped[Decimal | None] = mapped_column(Numeric(9, 6))  # village centre, for the coverage and risk maps
    longitude: Mapped[Decimal | None] = mapped_column(Numeric(9, 6))

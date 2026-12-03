"""Seed roles, permissions, a sample area tree and one account per role.

Development and demo only: refuses to run when KS_ENV=production. Production
creates the first super admin with scripts/create_superadmin.py.

Dev accounts (all share DEV_PASSWORD below):
  superadmin, admin.sunamganj, officer.salma, specialist.district, lab.tahirpur
  farmer: 01712345678 (Lokkhi)
"""
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import models  # noqa: F401
from app.core.config import get_settings
from app.core.db import SessionLocal
from app.core.permissions import PERMISSIONS, ROLES
from app.core.security import hash_password
from app.modules.auth.models import Permission, Role, User
from app.modules.farmers.models import Farmer, Field
from app.modules.geo.models import Area, Village
from scripts.reference_data import sync_crops, sync_rules

DEV_PASSWORD = "krishi-dev-2026"
FARMER_PIN = "2580"

AREAS = [  # (code, parent_code, level, bn, en)
    ("BD-SYL", None, "division", "সিলেট", "Sylhet"),
    ("SUN", "BD-SYL", "district", "সুনামগঞ্জ", "Sunamganj"),
    ("SUN-SADAR", "SUN", "upazila", "সুনামগঞ্জ সদর", "Sunamganj Sadar"),
    ("SUN-TAHIR", "SUN", "upazila", "তাহিরপুর", "Tahirpur"),
    ("SUN-SADAR-SURMA", "SUN-SADAR", "union", "সুরমা", "Surma"),
    ("SUN-TAHIR-BADAGHAT", "SUN-TAHIR", "union", "বাদাঘাট", "Badaghat"),
    ("SUN-SADAR-SURMA-B1", "SUN-SADAR-SURMA", "service_area", "সুরমা ব্লক ১", "Surma Block 1"),
    ("SUN-TAHIR-BADAGHAT-B1", "SUN-TAHIR-BADAGHAT", "service_area", "বাদাঘাট ব্লক ১", "Badaghat Block 1"),
]
# Approximate village centres (development data) for the coverage and risk maps.
VILLAGES = [("SUN-SADAR-SURMA-B1", "চরপাড়া", "Charpara", 25.0745, 91.3931), ("SUN-SADAR-SURMA-B1", "নয়াবাজার", "Nayabazar", 25.0631, 91.4102),
            ("SUN-TAHIR-BADAGHAT-B1", "বাদাঘাট", "Badaghat", 25.1612, 91.1795)]
USERS = [  # (username, role, area_code, name, phone)
    ("superadmin", "super_admin", None, "System Administrator", None),
    ("admin.sunamganj", "admin", "SUN", "জেলা প্রশাসক (কৃষি)", None),
    ("officer.salma", "officer", "SUN-SADAR-SURMA-B1", "সালমা আক্তার", "01711000001"),
    ("specialist.district", "specialist", "SUN", "ড. রফিকুল ইসলাম", None),
    ("lab.tahirpur", "lab_technician", "SUN-TAHIR", "মিজানুর রহমান", None),
    ("01712345678", "farmer", "SUN-SADAR-SURMA-B1", "লক্ষ্মী বেগম", "01712345678"),
]


def sync_roles(db: Session) -> None:
    """Idempotent: safe to run on every deploy to add new permissions."""
    perms = {p.code: p for p in db.scalars(select(Permission))}
    for code, desc in PERMISSIONS.items():
        if code not in perms:
            perms[code] = Permission(code=code, description=desc)
            db.add(perms[code])
    db.flush()
    for code, spec in ROLES.items():
        role = db.scalar(select(Role).where(Role.code == code)) or Role(code=code)
        role.rank, role.name_bn, role.name_en = spec["rank"], spec["bn"], spec["en"]
        role.permissions = [perms[p] for p in sorted(spec["perms"])]
        db.add(role)
    db.flush()


def seed(db: Session) -> None:
    if get_settings().is_production:
        raise SystemExit("Refusing to seed demo data in production.")
    sync_roles(db)
    sync_crops(db)
    sync_rules(db)
    areas: dict[str, Area] = {a.code: a for a in db.scalars(select(Area))}
    for code, parent, level, bn, en in AREAS:
        if code not in areas:
            areas[code] = Area(code=code, parent_id=areas[parent].id if parent else None, level=level, name_bn=bn, name_en=en)
            db.add(areas[code])
            db.flush()
    for area_code, bn, en, lat, lon in VILLAGES:
        v = db.scalar(select(Village).where(Village.name_en == en))
        if not v:
            db.add(Village(area_id=areas[area_code].id, name_bn=bn, name_en=en, latitude=lat, longitude=lon))
        elif v.latitude is None:
            v.latitude, v.longitude = lat, lon
    roles = {r.code: r for r in db.scalars(select(Role))}
    for username, role, area_code, name, phone in USERS:
        if not db.scalar(select(User.id).where(User.username == username)):
            db.add(User(
                username=username, role_id=roles[role].id, area_id=areas[area_code].id if area_code else None, full_name=name, phone=phone,
                password_hash=hash_password(FARMER_PIN if role == "farmer" else DEV_PASSWORD),
            ))
    db.flush()
    _approve_dev_rules(db)
    _seed_farmers(db)
    _seed_stations(db)
    _seed_resources(db)
    db.commit()


def _seed_farmers(db: Session) -> None:
    """Lokkhi (spec §20) with a portal login, plus two neighbours without one."""
    from app.modules.crops.models import Crop

    if db.scalar(select(Farmer.id).limit(1)):
        return
    officer = db.scalar(select(User).where(User.username == "officer.salma"))
    crops = {c.code: c for c in db.scalars(select(Crop))}
    villages = {v.name_en: v for v in db.scalars(select(Village))}
    stage = lambda crop, code: next(s.id for s in crops[crop].stages if s.code == code)  # noqa: E731
    variety = lambda crop, name: next(v.id for v in crops[crop].varieties if v.name == name)  # noqa: E731
    rows = [
        ("লক্ষ্মী বেগম", "01712345678", "Charpara", "paddy", "BRRI dhan28", "maturity", 50, "high", "01712345678"),
        ("রহিমা খাতুন", "01922703344", "Charpara", "paddy", "BRRI dhan89", "tillering", 75, "high", None),
        ("আব্দুল করিম", "01819445522", "Nayabazar", "maize", "BARI Hybrid Maize 9", "flowering", 120, "low", None),
    ]
    for name, phone, village, crop, var, st, land, flood, login in rows:
        v = villages[village]
        user_id = db.scalar(select(User.id).where(User.username == login)) if login else None
        f = Farmer(full_name=name, phone=phone, village_id=v.id, area_id=v.area_id, primary_crop_id=crops[crop].id, officer_id=officer.id,
                   ivr_consent=True, user_id=user_id, created_by=officer.id)
        db.add(f)
        db.flush()
        db.add(Field(farmer_id=f.id, village_id=v.id, crop_id=crops[crop].id, variety_id=variety(crop, var), season="boro" if crop == "paddy" else "rabi",
                     land_decimals=land, stage_id=stage(crop, st), irrigation_source="canal", soil_type="clay_loam", flood_exposure=flood, created_by=officer.id))


def _seed_stations(db: Session) -> None:
    """Two simulated stations near Lokkhi's village. The river gauge's level sensor is overdue for calibration on purpose."""
    from datetime import UTC, datetime, timedelta

    from app.modules.iot.engine import DEFAULTS, new_device_key
    from app.modules.iot.models import Sensor, Station

    if db.scalar(select(Station.id).limit(1)):
        return
    areas = {a.code: a for a in db.scalars(select(Area))}
    now = datetime.now(UTC)
    specs = [
        ("চরপাড়া মাঠ স্টেশন", "SUN-SADAR-SURMA-B1", 25.0732, 91.3954, ["soil_moisture", "rainfall", "temperature", "humidity", "ec"], None),
        ("সুরমা নদী গেজ", "SUN-SADAR-SURMA", 25.0658, 91.4012, ["water_level", "rainfall"], "water_level"),
    ]
    for name, area, lat, lon, kinds, overdue in specs:
        sensors = []
        for k in kinds:
            unit, vmin, vmax, low, high = DEFAULTS[k]
            cal = now - timedelta(days=200 if k == overdue else 60)
            sensors.append(Sensor(kind=k, unit=unit, valid_min=vmin, valid_max=vmax, low_threshold=low, high_threshold=high,
                                  calibrated_at=cal, calibration_due_at=cal + timedelta(days=180)))
        db.add(Station(name=name, area_id=areas[area].id, latitude=lat, longitude=lon, interval_seconds=60, is_simulated=True,
                       device_key_hash=new_device_key()[1], sensors=sensors))
    db.flush()


def _seed_resources(db: Session) -> None:
    from app.modules.care.models import Resource

    if db.scalar(select(Resource.id).limit(1)):
        return
    areas = {a.code: a for a in db.scalars(select(Area))}
    for area, kind, name, contact, avail in [
        ("SUN", "lab_kit", "জেলা মৃত্তিকা পরীক্ষাগার (SRDI)", "সুনামগঞ্জ শহর · 0871-00000", "available"),
        ("SUN-SADAR", "equipment", "পোর্টেবল EC ও pH মিটার", "উপজেলা কৃষি অফিস, সদর", "limited"),
        ("SUN-SADAR-SURMA-B1", "machinery", "কম্বাইন হারভেস্টার (ভাড়া)", "চরপাড়া কৃষক সমবায়", "available"),
        ("SUN-SADAR-SURMA-B1", "input_supplier", "অনুমোদিত বীজ ও সার বিক্রেতা", "নয়াবাজার বাজার", "available"),
    ]:
        db.add(Resource(area_id=areas[area].id, kind=kind, name=name, contact=contact, availability=avail))
    db.flush()


def _approve_dev_rules(db: Session) -> None:
    """Development only: approve the placeholder rules so alerts produce drafts. In production an admin approves each rule."""
    from datetime import UTC, datetime

    from app.modules.climate.models import CropRule

    admin = db.scalar(select(User).where(User.username == "superadmin"))
    for rule in db.scalars(select(CropRule).where(CropRule.status == "draft", CropRule.version == 1)):
        rule.status, rule.approved_by, rule.approved_at = "approved", admin.id if admin else None, datetime.now(UTC)
    db.commit()


if __name__ == "__main__":
    with SessionLocal() as session:
        seed(session)
    print("Seeded. See scripts/seed.py for the development accounts.")


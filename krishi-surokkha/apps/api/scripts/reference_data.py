"""Reference data needed in every environment (roles, permissions, crop catalogue).
Idempotent: run on every deploy. Crop maturity days are typical published
durations and are only used to estimate the expected maturity date; specialists
should review them before field use (PDF §5: thresholds must be validated).
"""
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.crops.models import Crop, CropVariety, GrowthStage

STAGES = {
    "cereal": [("seedling", "চারা", "Seedling"), ("tillering", "কুশি", "Tillering"), ("panicle_initiation", "থোড়", "Panicle initiation"),
               ("flowering", "ফুল আসা", "Flowering"), ("grain_filling", "দানা পুষ্ট", "Grain filling"), ("maturity", "পরিপক্বতা", "Maturity")],
    "maize": [("seedling", "চারা", "Seedling"), ("vegetative", "বাড়ন্ত", "Vegetative"), ("flowering", "ফুল আসা (মোচা)", "Flowering (tasselling)"),
              ("grain_filling", "দানা পুষ্ট", "Grain filling"), ("maturity", "পরিপক্বতা", "Maturity")],
    "generic": [("seedling", "চারা", "Seedling"), ("vegetative", "বাড়ন্ত", "Vegetative"), ("flowering", "ফুল আসা", "Flowering"),
                ("fruiting", "ফল/দানা ধরা", "Fruiting"), ("maturity", "পরিপক্বতা", "Maturity")],
}

CROPS = [  # code, bn, en, salinity sensitive, stage set, [(variety, maturity days)]
    ("paddy", "ধান", "Paddy", True, "cereal", [("BRRI dhan28", 140), ("BRRI dhan29", 160), ("BRRI dhan49", 135), ("BRRI dhan89", 155), ("BR11", 145)]),
    ("wheat", "গম", "Wheat", True, "cereal", [("BARI Gom 30", 105), ("BARI Gom 33", 110)]),
    ("maize", "ভুট্টা", "Maize", False, "maize", [("BARI Hybrid Maize 9", 145), ("BARI Hybrid Maize 7", 140)]),
    ("jute", "পাট", "Jute", False, "generic", [("O-9897", 110), ("BJRI Tossa Pat 8", 115)]),
    ("potato", "আলু", "Potato", True, "generic", [("Diamant", 90), ("Cardinal", 95)]),
    ("mustard", "সরিষা", "Mustard", False, "generic", [("BARI Sarisha 14", 85)]),
    ("lentil", "মসুর", "Lentil", True, "generic", [("BARI Masur 8", 110)]),
    ("vegetables", "সবজি", "Vegetables", True, "generic", []),
]


def sync_crops(db: Session) -> None:
    existing = {c.code: c for c in db.scalars(select(Crop))}
    for code, bn, en, saline, stage_set, varieties in CROPS:
        crop = existing.get(code) or Crop(code=code)
        crop.name_bn, crop.name_en, crop.salinity_sensitive = bn, en, saline
        db.add(crop)
        db.flush()
        have_v = {v.name for v in crop.varieties}
        for name, days in varieties:
            if name not in have_v:
                db.add(CropVariety(crop_id=crop.id, name=name, maturity_days=days))
        have_s = {s.code for s in crop.stages}
        for i, (scode, sbn, sen) in enumerate(STAGES[stage_set]):
            if scode not in have_s:
                db.add(GrowthStage(crop_id=crop.id, code=scode, position=i, name_bn=sbn, name_en=sen))
    db.flush()


# PDF §5 rules R01–R07. Thresholds are placeholders until specialists validate them, so
# they are created as drafts: the engine ignores a rule until an admin approves it.
# R08 (persistent symptoms after treatment) is case-driven and arrives with the clinic in Phase 5.
RULES = [
    ("R01", "paddy", ["grain_filling", "maturity"], {"alert_types": ["flood"], "min_severity": "warning"},
     "বন্যা সতর্কতা + পরিপক্ব ধান", "Flood warning + mature paddy",
     "বন্যার পানি আসার আগে নিরাপদে আগাম ধান কাটা যায় কিনা যাচাই করুন। কাটা ধান উঁচু ও শুকনো জায়গায় রাখুন।",
     "Assess safe early harvesting before flood water arrives. Store harvested paddy on high, dry ground."),
    ("R02", "paddy", ["seedling", "tillering", "panicle_initiation", "flowering"], {"alert_types": ["flood"], "min_severity": "warning"},
     "বন্যা সতর্কতা + অপরিপক্ব ধান", "Flood warning + immature paddy",
     "জমির পানি নিষ্কাশনের পথ পরিষ্কার রাখুন এবং আইল উঁচু করে বন্যা থেকে রক্ষার ব্যবস্থা নিন।",
     "Assess drainage and flood protection: clear drainage channels and raise field bunds."),
    ("R03", "maize", ["flowering"], {"alert_types": ["low_soil_moisture", "drought"], "min_severity": "watch"},
     "মাটির কম আর্দ্রতা + ভুট্টার ফুল আসা", "Low soil moisture + maize flowering",
     "ভুট্টার মোচা আসার সময় মাটি শুকিয়ে গেলে ফলন কমে। অগ্রাধিকার দিয়ে সেচ দেওয়ার প্রয়োজন যাচাই করুন।",
     "Prioritise an irrigation assessment: moisture stress at tasselling reduces yield."),
    ("R04", "wheat", ["grain_filling"], {"alert_types": ["heat"], "min_severity": "warning"},
     "তাপপ্রবাহ + গমের দানা পুষ্ট", "Heat warning + wheat grain filling",
     "মাটির আর্দ্রতা ও তাপজনিত চাপ পরীক্ষা করুন। প্রয়োজনে হালকা সেচ দিন।",
     "Review soil moisture and heat-stress management; give light irrigation if needed."),
    ("R05", None, [], {"alert_types": ["salinity"], "min_severity": "watch", "salinity_sensitive": True},
     "লবণাক্ততা বৃদ্ধি + সংবেদনশীল ফসল", "Elevated salinity + sensitive crop",
     "সেচের আগে মাটি ও পানির লবণাক্ততা পরীক্ষা করে নিশ্চিত হোন।",
     "Conduct confirmatory soil and water salinity testing before irrigating."),
    ("R06", None, [], {"alert_types": ["heavy_rain"], "min_severity": "warning", "also_active": ["saturated_soil"]},
     "ভারী বৃষ্টি + ভেজা মাটি", "Heavy rainfall + saturated soil",
     "পানি নিষ্কাশনের ব্যবস্থা দেখুন এবং অপ্রয়োজনীয় সেচ বন্ধ রাখুন।",
     "Review drainage and suspend unnecessary irrigation."),
    ("R07", None, [], {"alert_types": ["disease_risk"], "min_severity": "watch"},
     "রোগের অনুকূল আবহাওয়া", "Disease-favourable conditions",
     "ফসলে রোগের লক্ষণ আছে কিনা পরীক্ষা করুন। লক্ষণ দেখা দিলে কৃষি ক্লিনিকে জানান।",
     "Recommend a crop examination; report any symptoms to the krishi clinic."),
]


def sync_rules(db: Session) -> None:
    from app.modules.climate.models import CropRule

    crops = {c.code: c.id for c in db.scalars(select(Crop))}
    have = set(db.scalars(select(CropRule.code)))
    for code, crop, stages, trigger, tbn, ten, abn, aen in RULES:
        if code not in have:
            db.add(CropRule(code=code, crop_id=crops[crop] if crop else None, stage_codes=stages, trigger=trigger,
                            title_bn=tbn, title_en=ten, action_bn=abn, action_en=aen, status="draft"))
    db.commit()

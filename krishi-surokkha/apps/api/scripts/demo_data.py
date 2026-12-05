"""Demonstration data for a presentation: sample areas, accounts, farmers, and cases at different stages.

All people and readings are made up. Calls and sensor readings are produced by the simulators and marked as such.
Passwords are typed when the script runs; none is stored in the repository. It refuses to run if the database
already has farmers.

    python -m scripts.demo_data          # uses the database configured in .env

Story created (the same steps an officer would take in the app):
  Lokkhi (KS-00001)  flood alert → approved advice → voice call → key 2 → case → test → prescription → follow-up → recovered
  Rahima (KS-00002)  treated, follow-up still scheduled
  Karim  (KS-00003)  referred to the district specialist, awaiting an answer
"""
import getpass
import os
import sys
from datetime import UTC, datetime, timedelta

# This process only: simulators on, no background jobs. The deployed server keeps its own settings.
os.environ["KS_ENV"] = "development"
os.environ["KS_IVR_PROVIDER"] = "simulator"
os.environ["KS_IOT_SIMULATOR"] = "true"
os.environ["KS_RUN_JOBS_IN_API"] = "false"

from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import select  # noqa: E402

from app.core.db import SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.modules.farmers.models import Farmer  # noqa: E402
from app.modules.iot.engine import simulate  # noqa: E402
from scripts import seed  # noqa: E402


def ask_secrets() -> tuple[str, str]:
    pw = os.environ.get("DEMO_PASSWORD") or getpass.getpass("New password for the demo staff accounts (min 12): ")
    if len(pw) < 12 or pw == seed.DEV_PASSWORD or (not os.environ.get("DEMO_PASSWORD") and pw != getpass.getpass("Repeat: ")):
        raise SystemExit("Passwords must match, be at least 12 characters and not be the old development password.")
    pin = os.environ.get("DEMO_PIN") or getpass.getpass("4-digit PIN for the demo farmer: ")
    if not (pin.isdigit() and len(pin) == 4) or pin in (seed.FARMER_PIN, "1234", "0000"):
        raise SystemExit("Choose a 4-digit PIN that is not 2580, 1234 or 0000.")
    return pw, pin


def ok(response):
    if response.status_code >= 300:
        raise SystemExit(f"{response.request.method} {response.request.url.path} failed: {response.status_code} {response.text}")
    return response.json() if response.content else None


def sign_in(username: str, password: str) -> TestClient:
    client = TestClient(app)
    ok(client.post("/api/auth/login", json={"identifier": username, "password": password}))
    return client


def story(password: str) -> None:
    officer = sign_in("officer.salma", password)
    admin = sign_in("admin.sunamganj", password)
    farmer = lambda code: ok(officer.get("/api/farmers", params={"q": code}))["items"][0]  # noqa: E731
    district = next(a for a in ok(admin.get("/api/areas")) if a["code"] == "SUN")

    alert = ok(admin.post("/api/climate/alerts", json={"type": "flood", "severity": "warning", "area_id": district["id"],
                                                       "source": "simulator", "detail": "প্রদর্শনী সতর্কতা: উজানে ভারী বৃষ্টি, পানি বাড়ছে"}))
    advice = next(a for a in ok(officer.get("/api/advisories", params={"alert_id": alert["id"]})) if a["rule"]["code"] == "R01")
    advice = ok(officer.post(f"/api/advisories/{advice['id']}/approve",
                             json={"message_bn": "লক্ষ্মী আপা, আজই পাকা ধান কেটে উঁচু জায়গায় রাখুন।"}))

    campaign = ok(officer.post("/api/ivr/campaigns", json={"title": "বন্যা সতর্কতা", "kind": "advisory", "advisory_id": advice["id"]}))
    ok(officer.post(f"/api/ivr/campaigns/{campaign['id']}/launch"))
    call = next(c for c in ok(officer.get("/api/ivr/sim/calls")) if c["campaign_id"] == campaign["id"] and c["farmer_id"] == farmer("KS-00001")["id"])
    ok(officer.post(f"/api/ivr/sim/calls/{call['id']}/result", json={"result": "answered"}))
    case_id = ok(officer.post(f"/api/ivr/sim/calls/{call['id']}/digit", json={"digit": "2"}))["call"]["responses"][-1]["case_id"]
    ok(officer.post(f"/api/ivr/sim/calls/{call['id']}/hangup"))

    ok(officer.patch(f"/api/cases/{case_id}", json={"examination": "পানিতে ডোবা ধান, গোড়া পচা শুরু"}))
    ok(officer.post(f"/api/cases/{case_id}/tests", json={"sample_type": "water", "test_type": "EC", "result_value": "1.2", "unit": "dS/m"}))
    case = ok(officer.post(f"/api/cases/{case_id}/diagnoses", json={"summary": "জলাবদ্ধতাজনিত গোড়া পচা", "category": "water_stress"}))
    ok(officer.post(f"/api/cases/{case_id}/prescriptions", json={"diagnosis_id": case["diagnoses"][-1]["id"], "follow_up_days": 5,
                                                                  "items": [{"action": "জমির পানি বের করে দিন"}], "voice_bn": "জমির পানি বের করে দিন।"}))
    followup = ok(officer.get(f"/api/cases/{case_id}/followups"))[0]
    ok(officer.post(f"/api/followups/{followup['id']}/outcome", json={"outcome": "solved", "note": "ফসল সুস্থ হয়েছে"}))

    second = ok(officer.post("/api/cases", json={"farmer_id": farmer("KS-00002")["id"], "symptoms": "পাতা হলুদ হয়ে যাচ্ছে"}))
    second = ok(officer.post(f"/api/cases/{second['id']}/diagnoses", json={"summary": "নাইট্রোজেনের ঘাটতি", "category": "nutrient"}))
    ok(officer.post(f"/api/cases/{second['id']}/prescriptions", json={"diagnosis_id": second["diagnoses"][-1]["id"], "follow_up_days": 7,
                                                                      "items": [{"action": "ইউরিয়া উপরি প্রয়োগ করুন"}]}))

    third = ok(officer.post("/api/cases", json={"farmer_id": farmer("KS-00003")["id"], "symptoms": "ভুট্টার মোচায় অজানা ছত্রাক"}))
    ok(officer.post(f"/api/cases/{third['id']}/referrals", json={"level": "l2", "institution": "জেলা উদ্ভিদ রোগ বিশেষজ্ঞ",
                                                                  "reason": "অজানা ছত্রাক, পরীক্ষাগারে শনাক্ত করা দরকার"}))


def sensor_history() -> None:
    """Six hours of simulated readings so the sensor charts have something to show."""
    now = datetime.now(UTC)
    with SessionLocal() as db:
        for step in range(36, -1, -1):
            simulate(db, now - timedelta(minutes=10 * step))
            db.commit()


def main() -> None:
    with SessionLocal() as db:
        if db.scalar(select(Farmer.id).limit(1)):
            raise SystemExit("This database already has farmers; demo data was not added.")
    print(f"Adding demonstration data to {engine.url.host or engine.url.database}.")
    if not os.environ.get("DEMO_PASSWORD") and input("Type yes to continue: ").strip().lower() != "yes":
        raise SystemExit("Cancelled.")
    password, pin = ask_secrets()
    seed.DEV_PASSWORD, seed.FARMER_PIN = password, pin
    seed.USERS = [u for u in seed.USERS if u[1] != "super_admin"]  # keep the real administrator as the only one
    print("Creating areas, accounts and farmers…")
    with SessionLocal() as db:
        seed.seed(db)
    print("Creating cases, alert, advice and calls…")
    story(password)
    print("Creating sensor readings…")
    sensor_history()
    print("\nDone. Sign in with:")
    for username, role, *_ in seed.USERS:
        print(f"  {username:22} {role}" + ("  (farmer tab, your PIN)" if role == "farmer" else ""))


if __name__ == "__main__":
    sys.exit(main())

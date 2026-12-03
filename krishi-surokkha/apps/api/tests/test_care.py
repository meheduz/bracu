"""Follow-ups (M09, R08), referrals (M10), resources and analytics, ending with the full Lokkhi cycle (architecture §8)."""


def _area(c, code):
    return next(a for a in c.get("/api/areas").json() if a["code"] == code)


def _farmer(c, code):
    return c.get("/api/farmers", params={"q": code}).json()["items"][0]


def _treated_case(c, code, follow_up_days=3):
    f = _farmer(c, code)
    case = c.post("/api/cases", json={"farmer_id": f["id"], "symptoms": "পাতা হলুদ হয়ে যাচ্ছে"}).json()
    case = c.post(f"/api/cases/{case['id']}/diagnoses", json={"summary": "নাইট্রোজেনের ঘাটতি", "category": "nutrient"}).json()
    c.post(f"/api/cases/{case['id']}/prescriptions", json={"diagnosis_id": case["diagnoses"][0]["id"], "follow_up_days": follow_up_days,
                                                          "items": [{"action": "ইউরিয়া উপরি প্রয়োগ"}]})
    return c.get(f"/api/cases/{case['id']}").json()


def _relogin(c, as_user, who):
    c.post("/api/auth/logout")
    c.cookies.clear()
    return as_user(who)


def test_prescription_schedules_followup_and_worse_reopens_case(as_user):
    c = as_user("officer.salma")
    case = _treated_case(c, "KS-00002")
    fus = c.get(f"/api/cases/{case['id']}/followups").json()
    assert len(fus) == 1 and fus[0]["method"] == "ivr" and fus[0]["status"] == "scheduled"
    r = c.post(f"/api/followups/{fus[0]['id']}/outcome", json={"outcome": "worse", "note": "মাঠ পরিদর্শন"})
    assert r.status_code == 200 and r.json()["status"] == "done"
    case = c.get(f"/api/cases/{case['id']}").json()
    assert case["status"] == "examination" and case["priority"] == "urgent"
    assert any(e["note"] and e["note"].startswith("R08") for e in case["events"])
    assert c.post(f"/api/followups/{fus[0]['id']}/outcome", json={"outcome": "solved"}).status_code == 409


def test_improving_books_another_check_and_talk_creates_callback(as_user):
    c = as_user("officer.salma")
    case = _treated_case(c, "KS-00002")
    fu = c.get(f"/api/cases/{case['id']}/followups").json()[0]
    c.post(f"/api/followups/{fu['id']}/outcome", json={"outcome": "improving"})
    fus = c.get(f"/api/cases/{case['id']}/followups").json()
    assert len(fus) == 2 and fus[1]["status"] == "scheduled"
    assert c.get(f"/api/cases/{case['id']}").json()["status"] == "follow_up"
    before = len(c.get("/api/ivr/callbacks").json())
    c.post(f"/api/followups/{fus[1]['id']}/outcome", json={"outcome": "talk_to_officer"})
    assert len(c.get("/api/ivr/callbacks").json()) == before + 1


def test_unreached_followup_call_becomes_missed(as_user):
    from app.core.db import SessionLocal
    from app.modules.care.engine import dispatch_due

    c = as_user("officer.salma")
    case = _treated_case(c, "KS-00002")
    fu = c.get(f"/api/cases/{case['id']}/followups").json()[0]
    r = c.post(f"/api/followups/{fu['id']}/call-now")
    assert r.status_code == 200, r.text
    for _ in range(3):  # first try plus two retries
        call = next(x for x in c.get("/api/ivr/sim/calls").json() if x["farmer_id"] == case["farmer"]["id"] and x["kind"] == "followup" and x["result"] == "ringing")
        c.post(f"/api/ivr/sim/calls/{call['id']}/result", json={"result": "no_answer"})
        c.post("/api/ivr/sim/advance")
    with SessionLocal() as db:
        dispatch_due(db)
        db.commit()
    assert c.get(f"/api/cases/{case['id']}/followups").json()[0]["status"] == "missed"
    assert any(f["id"] == fu["id"] and f["status"] == "missed" for f in c.get("/api/followups").json())


def test_referral_round_trip(as_user, client):
    c = as_user("officer.salma")
    f = _farmer(c, "KS-00003")
    case = c.post("/api/cases", json={"farmer_id": f["id"], "symptoms": "ভুট্টার মোচায় অজানা ছত্রাক"}).json()
    ref = c.post(f"/api/cases/{case['id']}/referrals", json={"level": "l2", "institution": "জেলা উদ্ভিদ রোগ বিশেষজ্ঞ", "reason": "অজানা ছত্রাক, পরীক্ষাগারে শনাক্ত করা দরকার"})
    assert ref.status_code == 201, ref.text
    ref = ref.json()
    assert c.get(f"/api/cases/{case['id']}").json()["status"] == "referred"
    assert c.post(f"/api/cases/{case['id']}/referrals", json={"level": "l3", "institution": "BARI", "reason": "দ্বিতীয় মত চাই"}).status_code == 409
    assert c.post(f"/api/referrals/{ref['id']}/answer", json={"recommendation": "x x x x x"}).status_code == 403
    assert c.post(f"/api/referrals/{ref['id']}/close", json={"note": "early"}).status_code == 409

    s = _relogin(c, as_user, "specialist.district")
    assert any(r["id"] == ref["id"] for r in s.get("/api/referrals", params={"status": "open"}).json())
    assert s.get(f"/api/cases/{case['id']}").status_code == 200  # the specialist sees the full case package
    assert s.post(f"/api/referrals/{ref['id']}/accept").json()["status"] == "accepted"
    ans = s.post(f"/api/referrals/{ref['id']}/answer", json={"recommendation": "ম্যানকোজেব ২ গ্রাম/লিটার স্প্রে করুন; আক্রান্ত মোচা সরিয়ে ফেলুন।"}).json()
    assert ans["status"] == "answered" and ans["specialist"]

    c = _relogin(s, as_user, "officer.salma")
    done = c.post(f"/api/referrals/{ref['id']}/close", json={"note": "কৃষককে ফোনে জানানো হয়েছে"}).json()
    assert done["status"] == "closed"


def test_resources_directory_scope(as_user):
    c = as_user("officer.salma")
    listed = c.get("/api/resources").json()
    district_lab = next(r for r in listed if "SRDI" in r["name"])  # the district lab is visible from the block
    r = c.post("/api/resources", json={"area_id": _area(c, "SUN-SADAR-SURMA-B1")["id"], "kind": "equipment", "name": "স্প্রে মেশিন", "availability": "limited"})
    assert r.status_code == 201
    assert c.post("/api/resources", json={"area_id": district_lab["area_id"], "kind": "equipment", "name": "জেলা যন্ত্র"}).status_code == 403
    assert c.delete(f"/api/resources/{r.json()['id']}").status_code == 204


def test_lokkhi_full_cycle(as_user):
    """Architecture §8, API path: alert → R01 draft → revised approval → call → key 2 → case → test → prescription → voice → follow-up → 1 closes."""
    c = as_user("officer.salma")
    lokkhi = _farmer(c, "KS-00001")
    a = _relogin(c, as_user, "admin.sunamganj")
    alert = a.post("/api/climate/alerts", json={"type": "flood", "severity": "warning", "area_id": _area(a, "SUN")["id"], "source": "simulator", "detail": "FFWC"}).json()
    c = _relogin(a, as_user, "officer.salma")
    adv = next(x for x in c.get("/api/advisories", params={"alert_id": alert["id"]}).json() if x["rule"]["code"] == "R01")
    adv = c.post(f"/api/advisories/{adv['id']}/approve", json={"message_bn": "লক্ষ্মী আপা, আজই পাকা ধান কেটে উঁচু জায়গায় রাখুন।"}).json()
    assert adv["status"] == "revised"
    camp = c.post("/api/ivr/campaigns", json={"title": "বন্যা", "kind": "advisory", "advisory_id": adv["id"]}).json()
    c.post(f"/api/ivr/campaigns/{camp['id']}/launch")
    call = next(x for x in c.get("/api/ivr/sim/calls").json() if x["campaign_id"] == camp["id"])
    c.post(f"/api/ivr/sim/calls/{call['id']}/result", json={"result": "answered"})
    case_id = c.post(f"/api/ivr/sim/calls/{call['id']}/digit", json={"digit": "2"}).json()["call"]["responses"][-1]["case_id"]
    c.post(f"/api/ivr/sim/calls/{call['id']}/hangup")
    case = c.patch(f"/api/cases/{case_id}", json={"examination": "পানিতে ডোবা ধান, গোড়া পচা শুরু"}).json()
    case = c.post(f"/api/cases/{case_id}/tests", json={"sample_type": "water", "test_type": "EC", "result_value": "1.2", "unit": "dS/m"}).json()
    r = c.post(f"/api/cases/{case_id}/diagnoses", json={"summary": "জলাবদ্ধতাজনিত গোড়া পচা", "category": "water_stress"})
    assert r.status_code == 201, r.text
    case = r.json()
    case = c.post(f"/api/cases/{case_id}/prescriptions", json={"diagnosis_id": case["diagnoses"][-1]["id"], "follow_up_days": 5,
                                                              "items": [{"action": "জমির পানি বের করে দিন"}], "voice_bn": "জমির পানি বের করে দিন।"}).json()
    rx = case["prescriptions"][-1]
    voice = c.post("/api/ivr/campaigns", json={"title": "প্রেসক্রিপশন", "kind": "prescription", "prescription_id": rx["id"]}).json()
    assert c.post(f"/api/ivr/campaigns/{voice['id']}/launch").json()["counts"]["calling"] == 1

    fu = c.get(f"/api/cases/{case_id}/followups").json()[0]
    c.post(f"/api/followups/{fu['id']}/call-now")
    call = next(x for x in c.get("/api/ivr/sim/calls").json() if x["farmer_id"] == lokkhi["id"] and x["kind"] == "followup")
    opening = c.post(f"/api/ivr/sim/calls/{call['id']}/result", json={"result": "answered"}).json()["spoken"]
    assert "উন্নতি হলে ২" in opening
    reply = c.post(f"/api/ivr/sim/calls/{call['id']}/digit", json={"digit": "1"}).json()["spoken"]
    assert "বন্ধ" in reply
    assert c.get(f"/api/cases/{case_id}").json()["status"] == "recovered"

    a = _relogin(c, as_user, "admin.sunamganj")
    stats = a.get("/api/reports/analytics").json()
    assert stats["followups"]["outcomes"].get("solved", 0) >= 1 and stats["impact"]["recovered"] >= 1 and stats["impact"]["ivr_cases"] >= 1
    assert stats["monthly"][-1]["registered"] >= 1
    m = a.get("/api/reports/map").json()
    charpara = next(v for v in m["villages"] if v["name_en"] == "Charpara")
    assert charpara["risk"] in ("medium", "high") and charpara["alerts"]
    assert m["stations"]

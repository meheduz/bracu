PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64


def _lokkhi(c):
    return next(f for f in c.get("/api/farmers", params={"q": "KS-00001"}).json()["items"])


def test_case_runs_registration_to_prescription(as_user):
    c = as_user("officer.salma")
    farmer = c.get(f"/api/farmers/{_lokkhi(c)['id']}").json()
    r = c.post("/api/cases", json={"farmer_id": farmer["id"], "field_id": farmer["fields"][0]["id"], "symptoms": "পাতায় বাদামি দাগ", "priority": "high", "duration_days": 5})
    assert r.status_code == 201, r.text
    case = r.json()
    assert case["code"].startswith("KC-") and case["status"] == "registered" and case["crop"]["name_en"] == "Paddy"

    case = c.patch(f"/api/cases/{case['id']}", json={"history": "গত বছরও হয়েছিল", "examination": "পাতার কিনারায় হলুদ-বাদামি দাগ"}).json()
    assert case["status"] == "examination"

    up = c.post(f"/api/cases/{case['id']}/photos", files={"file": ("leaf.png", PNG, "image/png")}, data={"caption": "পাতা"})
    assert up.status_code == 201, up.text
    assert c.get(up.json()["url"]).status_code == 200
    bad = c.post(f"/api/cases/{case['id']}/photos", files={"file": ("x.png", b"not an image", "image/png")})
    assert bad.status_code == 422

    case = c.post(f"/api/cases/{case['id']}/tests", json={"sample_type": "soil", "test_type": "EC", "result_value": "3.1", "unit": "dS/m", "reference_range": "< 2"}).json()
    assert case["status"] == "testing" and case["tests"][0]["confirmed"] is False

    assert c.post(f"/api/cases/{case['id']}/status", json={"to": "treated"}).status_code == 409
    case = c.post(f"/api/cases/{case['id']}/diagnoses", json={"summary": "ব্যাকটেরিয়াজনিত পাতা ঝলসানো (প্রাথমিক)", "category": "pest_disease"}).json()
    assert case["status"] == "diagnosed"
    rx = c.post(f"/api/cases/{case['id']}/prescriptions", json={"diagnosis_id": case["diagnoses"][0]["id"], "follow_up_days": 7,
                                                               "items": [{"action": "জমির পানি সরিয়ে দিন", "timing": "আজই"}, {"action": "পটাশ সার দিন", "dose": "৫ কেজি/বিঘা"}]})
    assert rx.status_code == 201, rx.text
    case = rx.json()
    assert case["status"] == "treated" and case["prescriptions"][0]["code"].startswith("RX-") and case["prescriptions"][0]["follow_up_due"]
    assert [e["to_status"] for e in case["events"]] == ["registered", "examination", "testing", "diagnosed", "treated"]

    case = c.post(f"/api/cases/{case['id']}/status", json={"to": "recovered", "note": "ভালো আছে"}).json()
    assert case["status"] == "recovered"
    case = c.post(f"/api/cases/{case['id']}/status", json={"to": "examination", "note": "আবার দেখা দিয়েছে"}).json()
    assert case["reopened_count"] == 1


def test_farmer_reports_and_tracks(as_user):
    c = as_user("01712345678")
    me = c.get("/api/me/farmer").json()
    r = c.post("/api/me/cases", json={"field_id": me["fields"][0]["id"], "symptoms": "ধানের গাছ শুকিয়ে যাচ্ছে"})
    assert r.status_code == 201 and r.json()["source"] == "portal" and r.json()["tests"] == []
    case_id = r.json()["id"]
    assert c.post(f"/api/cases/{case_id}/photos", files={"file": ("a.png", PNG, "image/png")}).status_code == 201
    assert any(x["id"] == case_id for x in c.get("/api/me/cases").json())
    assert c.get("/api/cases").status_code == 403
    c.post("/api/auth/logout")
    c.cookies.clear()
    o = as_user("officer.salma")
    queue = o.get("/api/cases", params={"open": True}).json()["items"]
    assert any(x["id"] == case_id and x["source"] == "portal" for x in queue)


def test_lab_and_scope(as_user):
    c = as_user("lab.tahirpur")
    assert c.get("/api/cases").json()["total"] == 0  # Charpara cases are outside Tahirpur
    assert c.post("/api/cases", json={"farmer_id": 1, "symptoms": "x x x"}).status_code == 403


def test_other_farmers_field_rejected(as_user):
    c = as_user("officer.salma")
    items = c.get("/api/farmers").json()["items"]
    a, b = items[0], items[1]
    b_field = c.get(f"/api/farmers/{b['id']}").json()["fields"][0]["id"]
    r = c.post("/api/cases", json={"farmer_id": a["id"], "field_id": b_field, "symptoms": "পাতা হলুদ"})
    assert r.status_code == 422 and "field_id" in r.json()["error"]["fields"]


def test_diagnose_on_the_spot_moves_status(as_user):
    c = as_user("officer.salma")
    farmer = _lokkhi(c)
    case = c.post("/api/cases", json={"farmer_id": farmer["id"], "symptoms": "মাজরা পোকা দেখা যাচ্ছে"}).json()
    case = c.post(f"/api/cases/{case['id']}/diagnoses", json={"summary": "মাজরা পোকা", "category": "pest_disease"}).json()
    assert case["status"] == "diagnosed"
    case = c.post(f"/api/cases/{case['id']}/prescriptions", json={"diagnosis_id": case["diagnoses"][0]["id"], "items": [{"action": "আলোর ফাঁদ দিন"}]}).json()
    assert case["status"] == "treated"


def test_voice_description_is_kept_apart_from_photos(as_user):
    c = as_user("officer.salma")
    farmer = c.get("/api/farmers", params={"q": "KS-00002"}).json()["items"][0]
    case = c.post("/api/cases", json={"farmer_id": farmer["id"], "symptoms": "কণ্ঠে বলা হয়েছে"}).json()
    clip = b"\x1a\x45\xdf\xa3" + b"0" * 200
    r = c.post(f"/api/cases/{case['id']}/audio", files={"file": ("voice.webm", clip, "audio/webm;codecs=opus")})
    assert r.status_code == 201, r.text
    detail = c.get(f"/api/cases/{case['id']}").json()
    assert len(detail["recordings"]) == 1 and detail["photos"] == []
    assert c.get(detail["recordings"][0]["url"]).headers["content-type"] == "audio/webm"
    bad = c.post(f"/api/cases/{case['id']}/audio", files={"file": ("x.webm", b"not audio at all", "audio/webm")})
    assert bad.status_code == 422

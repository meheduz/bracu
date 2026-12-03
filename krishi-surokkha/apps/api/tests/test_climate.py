def _area(c, code):
    return next(a for a in c.get("/api/areas").json() if a["code"] == code)


def test_flood_alert_creates_r01_r02_drafts_for_matching_fields_only(as_user):
    c = as_user("admin.sunamganj")
    r = c.post("/api/climate/alerts", json={"type": "flood", "severity": "warning", "area_id": _area(c, "SUN")["id"], "source": "simulator", "detail": "FFWC test"})
    assert r.status_code == 201, r.text
    alert = r.json()
    assert alert["active"] and alert["drafts_created"] >= 1
    advs = c.get("/api/advisories", params={"alert_id": alert["id"]}).json()
    codes = {a["rule"]["code"] for a in advs}
    assert "R01" in codes and codes <= {"R01", "R02"}  # maize fields get nothing from a flood rule
    r01 = next(a for a in advs if a["rule"]["code"] == "R01")
    assert r01["status"] == "draft" and r01["simulated"]
    detail = c.get(f"/api/advisories/{r01['id']}").json()
    assert {f["farmer_code"] for f in detail["fields"]} == {"KS-00001"}


def test_officer_revises_and_specialist_cannot_decide(as_user, client):
    c = as_user("officer.salma")
    drafts = c.get("/api/advisories", params={"status": "draft"}).json()
    assert drafts, "officer should see drafts for their own farmers"
    target = drafts[0]
    c.post("/api/auth/logout")
    c.cookies.clear()
    s = as_user("specialist.district")
    assert s.post(f"/api/advisories/{target['id']}/approve", json={}).status_code in (403, 404)
    s.post("/api/auth/logout")
    s.cookies.clear()
    c = as_user("officer.salma")
    r = c.post(f"/api/advisories/{target['id']}/approve", json={"message_bn": "আজই পাকা ধান কেটে উঁচু জায়গায় রাখুন।"})
    assert r.status_code == 200 and r.json()["status"] == "revised" and r.json()["original_bn"] != r.json()["message_bn"]
    assert c.post(f"/api/advisories/{target['id']}/dismiss", json={"note": "late"}).status_code == 409


def test_salinity_rule_only_hits_sensitive_crops(as_user):
    c = as_user("admin.sunamganj")
    alert = c.post("/api/climate/alerts", json={"type": "salinity", "severity": "watch", "area_id": _area(c, "SUN")["id"], "value": 6.5, "unit": "dS/m"}).json()
    for a in c.get("/api/advisories", params={"alert_id": alert["id"]}).json():
        assert a["rule"]["code"] == "R05"
        crops = {f["crop"]["name_en"] for f in c.get(f"/api/advisories/{a['id']}").json()["fields"]}
        assert "Maize" not in crops


def test_r06_needs_saturated_soil_too(as_user):
    c = as_user("admin.sunamganj")
    sun = _area(c, "SUN")["id"]
    rain = c.post("/api/climate/alerts", json={"type": "heavy_rain", "severity": "warning", "area_id": sun}).json()
    assert rain["drafts_created"] == 0
    c.post("/api/climate/alerts", json={"type": "saturated_soil", "severity": "watch", "area_id": sun})
    rain2 = c.post("/api/climate/alerts", json={"type": "heavy_rain", "severity": "warning", "area_id": sun}).json()
    assert rain2["drafts_created"] >= 1


def test_cancel_dismisses_open_drafts_and_officer_scope(as_user):
    c = as_user("admin.sunamganj")
    sun = _area(c, "SUN")["id"]
    alert = c.post("/api/climate/alerts", json={"type": "disease_risk", "severity": "watch", "area_id": _area(c, "SUN")["id"]}).json()
    assert c.post(f"/api/climate/alerts/{alert['id']}/cancel").json()["active"] is False
    assert all(a["status"] == "dismissed" for a in c.get("/api/advisories", params={"alert_id": alert["id"]}).json())
    c.post("/api/auth/logout")
    c.cookies.clear()
    o = as_user("officer.salma")
    assert any(a["id"] == alert["id"] for a in o.get("/api/climate/alerts").json())  # district alert visible below
    assert o.post("/api/climate/alerts", json={"type": "flood", "severity": "watch", "area_id": sun}).status_code == 403


def test_rule_versioning(as_user):
    c = as_user("admin.sunamganj")
    r01 = next(r for r in c.get("/api/rules").json() if r["code"] == "R01" and r["status"] == "approved")
    body = {k: r01[k] for k in ("code", "title_bn", "title_en", "stage_codes", "trigger", "action_bn", "action_en")} | {"crop_id": r01["crop"]["id"]}
    body["action_bn"] += " (সংশোধিত)"
    v2 = c.post("/api/rules", json=body)
    assert v2.status_code == 201 and v2.json()["version"] == 2 and v2.json()["status"] == "draft"
    assert c.post("/api/rules", json=body).status_code == 409
    assert c.post(f"/api/rules/{v2.json()['id']}/approve").json()["status"] == "approved"
    statuses = {r["version"]: r["status"] for r in c.get("/api/rules").json() if r["code"] == "R01"}
    assert statuses == {1: "retired", 2: "approved"}

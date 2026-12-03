def _ids(c):
    crops = c.get("/api/crops").json()
    paddy = next(x for x in crops if x["code"] == "paddy")
    village = c.get("/api/villages").json()[0]
    return paddy, village


def test_officer_registers_farmer_and_field(as_user):
    c = as_user("officer.salma")
    paddy, village = _ids(c)
    r = c.post("/api/farmers", json={"full_name": "নতুন কৃষক", "phone": "+8801799000111", "village_id": village["id"], "phone_type": "feature",
                                     "language": "bn", "primary_crop_id": paddy["id"], "ivr_consent": True, "gps_consent": False})
    assert r.status_code == 201, r.text
    f = r.json()
    assert f["phone"] == "01799000111" and f["code"].startswith("KS-") and f["ivr_consent_at"]
    assert f["location"][-1]["id"] == village["id"]

    dup = c.post("/api/farmers", json={"full_name": "অন্য কৃষক", "phone": "01799000111", "village_id": village["id"]})
    assert dup.status_code == 409

    variety = paddy["varieties"][0]
    field = c.post("/api/fields", json={"farmer_id": f["id"], "crop_id": paddy["id"], "variety_id": variety["id"], "season": "boro",
                                        "land_decimals": 33, "planting_date": "2026-11-20"})
    assert field.status_code == 201, field.text
    assert field.json()["expected_maturity"] and field.json()["village"]["id"] == village["id"]

    gps = c.post("/api/fields", json={"farmer_id": f["id"], "crop_id": paddy["id"], "season": "boro", "land_decimals": 10, "latitude": 24.9, "longitude": 91.4})
    assert gps.status_code == 422 and gps.json()["error"]["code"] == "no_gps_consent"

    found = c.get("/api/farmers", params={"q": "99000111"}).json()
    assert found["total"] == 1 and found["items"][0]["field_count"] == 1

    assert c.delete(f"/api/farmers/{f['id']}").status_code == 204
    assert c.get(f"/api/farmers/{f['id']}").status_code == 404


def test_portal_pin_and_self_view(as_user, client):
    c = as_user("officer.salma")
    paddy, village = _ids(c)
    f = c.post("/api/farmers", json={"full_name": "পোর্টাল কৃষক", "phone": "01799000222", "village_id": village["id"]}).json()
    r = c.post(f"/api/farmers/{f['id']}/portal", json={"pin": "4826"})
    assert r.status_code == 200 and r.json()["has_portal"]
    c.post("/api/auth/logout")
    c.cookies.clear()
    assert c.post("/api/auth/login", json={"identifier": "01799000222", "password": "4826"}).status_code == 200
    me = c.get("/api/me/farmer")
    assert me.status_code == 200 and me.json()["id"] == f["id"]
    assert c.get("/api/farmers").status_code == 403


def test_seeded_farmer_sees_own_fields(as_user):
    c = as_user("01712345678")
    me = c.get("/api/me/farmer").json()
    assert me["code"] == "KS-00001" and len(me["fields"]) >= 1


def test_specialist_cannot_write(as_user):
    c = as_user("specialist.district")
    assert c.get("/api/farmers").status_code == 200
    assert c.post("/api/farmers", json={"full_name": "অন্য কৃষক", "phone": "01799000333", "village_id": 1}).status_code == 403


def test_variety_must_match_crop(as_user):
    c = as_user("officer.salma")
    crops = c.get("/api/crops").json()
    paddy = next(x for x in crops if x["code"] == "paddy")
    maize = next(x for x in crops if x["code"] == "maize")
    farmer = c.get("/api/farmers").json()["items"][0]
    r = c.post("/api/fields", json={"farmer_id": farmer["id"], "crop_id": maize["id"], "variety_id": paddy["varieties"][0]["id"], "season": "rabi", "land_decimals": 5})
    assert r.status_code == 422 and "variety_id" in r.json()["error"]["fields"]

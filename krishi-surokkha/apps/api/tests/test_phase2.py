import uuid

from scripts.seed import DEV_PASSWORD


def _new_officer(client, area_code="SUN-TAHIR-BADAGHAT-B1"):
    areas = {a["code"]: a["id"] for a in client.get("/api/areas").json()}
    username = f"officer.{uuid.uuid4().hex[:6]}"
    r = client.post("/api/users", json={"username": username, "full_name": "Temp Officer", "role": "officer", "area_id": areas[area_code], "password": "initial-pass-1"})
    assert r.status_code == 201, r.text
    assert r.json()["must_change_password"] is True
    return r.json(), username, areas


def test_new_user_must_change_password_then_can(client, as_user):
    as_user("admin.sunamganj")
    _, username, _ = _new_officer(client)
    client.cookies.clear()
    me = client.post("/api/auth/login", json={"identifier": username, "password": "initial-pass-1"}).json()
    assert me["must_change_password"] is True
    bad = client.post("/api/auth/change-password", json={"current_password": "nope", "new_password": "brand-new-pass"})
    assert bad.status_code == 422 and "current_password" in bad.json()["error"]["fields_bn"]
    short = client.post("/api/auth/change-password", json={"current_password": "initial-pass-1", "new_password": "short1"})
    assert short.status_code == 422 and short.json()["error"]["fields_bn"]["new_password"].startswith("পাসওয়ার্ড")
    ok = client.post("/api/auth/change-password", json={"current_password": "initial-pass-1", "new_password": "brand-new-pass"})
    assert ok.status_code == 200 and ok.json()["must_change_password"] is False


def test_admin_edits_and_deactivates_user_which_ends_sessions(client, as_user):
    from fastapi.testclient import TestClient

    from app.main import app

    as_user("admin.sunamganj")
    user, username, areas = _new_officer(client)
    other = TestClient(app)
    other.post("/api/auth/login", json={"identifier": username, "password": "initial-pass-1"})
    r = client.patch(f"/api/users/{user['id']}", json={"full_name": "Renamed Officer", "area_id": areas["SUN-SADAR-SURMA-B1"], "role": "specialist"})
    assert r.status_code == 200 and r.json()["full_name"] == "Renamed Officer" and r.json()["role"] == "specialist"
    assert client.patch(f"/api/users/{user['id']}", json={"is_active": False}).json()["is_active"] is False
    assert other.post("/api/auth/refresh").status_code == 401
    other.cookies.clear()
    assert other.post("/api/auth/login", json={"identifier": username, "password": "initial-pass-1"}).status_code == 401


def test_admin_cannot_edit_self_peer_or_promote(client, as_user):
    me = as_user("admin.sunamganj").get("/api/auth/me").json()
    assert client.patch(f"/api/users/{me['id']}", json={"full_name": "x y"}).status_code == 403
    user, _, _ = _new_officer(client)
    assert client.patch(f"/api/users/{user['id']}", json={"role": "admin"}).status_code == 403
    assert client.patch(f"/api/users/{user['id']}", json={"role": "farmer"}).status_code == 422


def test_reset_password_forces_change(client, as_user):
    as_user("admin.sunamganj")
    user, username, _ = _new_officer(client)
    r = client.post(f"/api/users/{user['id']}/reset-password", json={"new_password": "reset-pass-123"})
    assert r.status_code == 200 and r.json()["must_change_password"] is True
    client.cookies.clear()
    assert client.post("/api/auth/login", json={"identifier": username, "password": "reset-pass-123"}).status_code == 200


def test_super_admin_edits_role_permissions_only(client, as_user):
    as_user("superadmin")
    roles = {r["code"]: r for r in client.get("/api/roles").json()}
    lab = roles["lab_technician"]["permissions"]
    r = client.put("/api/roles/lab_technician/permissions", json={"permissions": [*lab, "farmers:read"]})
    assert r.status_code == 200 and "farmers:read" in r.json()["permissions"]
    assert client.put("/api/roles/lab_technician/permissions", json={"permissions": lab}).status_code == 200
    assert client.put("/api/roles/super_admin/permissions", json={"permissions": []}).status_code == 422
    assert client.put("/api/roles/farmer/permissions", json={"permissions": ["cases:write"]}).status_code == 422
    assert client.put("/api/roles/officer/permissions", json={"permissions": ["made:up"]}).status_code == 422
    client.cookies.clear()
    as_user("admin.sunamganj")
    assert client.put("/api/roles/lab_technician/permissions", json={"permissions": lab}).status_code == 403


def test_area_edit_and_delete_rules(client, as_user):
    as_user("admin.sunamganj")
    areas = {a["code"]: a for a in client.get("/api/areas").json()}
    # own assigned area is protected
    assert client.patch(f"/api/areas/{areas['SUN']['id']}", json={"name_en": "X"}).status_code == 403
    r = client.patch(f"/api/areas/{areas['SUN-TAHIR']['id']}", json={"name_en": "Tahirpur Upazila"})
    assert r.status_code == 200 and r.json()["name_en"] == "Tahirpur Upazila"
    assert client.delete(f"/api/areas/{areas['SUN-TAHIR']['id']}").status_code == 409  # has children
    code = f"SUN-{uuid.uuid4().hex[:5]}"
    new = client.post("/api/areas", json={"parent_id": areas["SUN"]["id"], "level": "upazila", "code": code, "name_bn": "খ", "name_en": "Temp"}).json()
    assert client.delete(f"/api/areas/{new['id']}").status_code == 204


def test_audit_log_scoped_and_overview(client, as_user):
    as_user("officer.salma")
    assert client.get("/api/audit").status_code == 403
    assert client.get("/api/reports/overview").status_code == 200
    client.cookies.clear()
    as_user("admin.sunamganj")
    page = client.get("/api/audit?entity=user&limit=5").json()
    assert page["total"] > 0 and all(i["entity"] == "user" for i in page["items"])
    ov = client.get("/api/reports/overview").json()
    assert ov["users_by_role"].get("officer", 0) >= 1 and ov["areas_by_level"]["district"] == 1


def test_bengali_field_messages(client, as_user):
    as_user("superadmin")
    r = client.post("/api/users", json={"username": "AB", "full_name": "x", "role": "officer", "area_id": None, "password": "short", "phone": "123"})
    bn = r.json()["error"]["fields_bn"]
    assert bn["phone"].startswith("১১ অঙ্কের") and bn["password"] == "কমপক্ষে ১২ অক্ষর দিন।" and bn["username"] == "কমপক্ষে ৩ অক্ষর দিন।"


def test_preferences_language(client, as_user):
    as_user("officer.salma")
    assert client.patch("/api/auth/preferences", json={"language": "en"}).json()["language"] == "en"
    client.patch("/api/auth/preferences", json={"language": "bn"})
    assert DEV_PASSWORD

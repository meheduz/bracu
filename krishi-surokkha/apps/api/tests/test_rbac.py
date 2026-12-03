import uuid


def _codes(client):
    return {a["code"] for a in client.get("/api/areas").json()}


def test_super_admin_sees_all_areas(as_user, client):
    as_user("superadmin")
    assert {"BD-SYL", "SUN-TAHIR-BADAGHAT-B1"} <= _codes(client)


def test_officer_sees_only_own_service_area(as_user, client):
    as_user("officer.salma")
    assert _codes(client) == {"SUN-SADAR-SURMA-B1"}
    names = {v["name_en"] for v in client.get("/api/villages").json()}
    assert names == {"Charpara", "Nayabazar"}


def test_lab_technician_scoped_to_upazila(as_user, client):
    as_user("lab.tahirpur")
    assert _codes(client) == {"SUN-TAHIR", "SUN-TAHIR-BADAGHAT", "SUN-TAHIR-BADAGHAT-B1"}


def test_farmer_cannot_list_areas_or_users(as_user, client):
    as_user("01712345678")
    assert client.get("/api/areas").status_code == 403
    assert client.get("/api/users").status_code == 403


def test_admin_creates_officer_in_scope(as_user, client):
    as_user("admin.sunamganj")
    areas = {a["code"]: a["id"] for a in client.get("/api/areas").json()}
    name = f"officer.{uuid.uuid4().hex[:6]}"
    r = client.post("/api/users", json={"username": name, "full_name": "নতুন কর্মকর্তা", "phone": "01811-222333", "role": "officer", "area_id": areas["SUN-TAHIR-BADAGHAT-B1"], "password": "long-enough-pass"})
    assert r.status_code == 201, r.text
    assert r.json()["phone"] == "01811222333"
    # duplicate username
    r = client.post("/api/users", json={"username": name, "full_name": "x y", "role": "officer", "area_id": areas["SUN"], "password": "long-enough-pass"})
    assert r.status_code == 409 and r.json()["error"]["fields"] == {"username": "This username is taken."}


def test_admin_cannot_create_peer_or_super(as_user, client):
    as_user("admin.sunamganj")
    sun = next(a["id"] for a in client.get("/api/areas").json() if a["code"] == "SUN")
    for role in ("admin", "super_admin"):
        r = client.post("/api/users", json={"username": f"x.{uuid.uuid4().hex[:6]}", "full_name": "X Y", "role": role, "area_id": sun, "password": "long-enough-pass"})
        assert r.status_code == 403


def test_officer_cannot_create_users(as_user, client):
    as_user("officer.salma")
    r = client.post("/api/users", json={"username": "x.y.z", "full_name": "X Y", "role": "farmer", "area_id": 1, "password": "long-enough-pass"})
    assert r.status_code == 403


def test_area_hierarchy_enforced(as_user, client):
    as_user("superadmin")
    areas = {a["code"]: a["id"] for a in client.get("/api/areas").json()}
    bad = client.post("/api/areas", json={"parent_id": areas["SUN"], "level": "union", "code": f"X{uuid.uuid4().hex[:5]}", "name_bn": "ক", "name_en": "K"})
    assert bad.status_code == 422 and bad.json()["error"]["code"] == "invalid_parent"
    ok = client.post("/api/areas", json={"parent_id": areas["SUN"], "level": "upazila", "code": f"SUN-{uuid.uuid4().hex[:5]}", "name_bn": "ধর্মপাশা", "name_en": "Dharmapasha"})
    assert ok.status_code == 201


def test_validation_error_envelope(as_user, client):
    as_user("superadmin")
    r = client.post("/api/users", json={"username": "AB", "full_name": "x", "role": "officer", "area_id": None, "password": "short", "phone": "123"})
    assert r.status_code == 422
    fields = r.json()["error"]["fields"]
    assert {"username", "password", "phone", "full_name"} <= set(fields)


def test_audit_log_written(as_user, client):
    from sqlalchemy import select

    from app.core.db import SessionLocal
    from app.modules.auth.models import AuditLog

    as_user("officer.salma")
    with SessionLocal() as db:
        assert db.scalar(select(AuditLog).where(AuditLog.action == "login").order_by(AuditLog.id.desc())) is not None

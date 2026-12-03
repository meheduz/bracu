from scripts.seed import DEV_PASSWORD


def test_login_sets_httponly_cookies_and_me(client):
    r = client.post("/api/auth/login", json={"identifier": "officer.salma", "password": DEV_PASSWORD})
    assert r.status_code == 200
    body = r.json()
    assert body["role"] == "officer" and "cases:write" in body["permissions"] and "users:write" not in body["permissions"]
    assert body["area"]["level"] == "service_area"
    cookies = r.headers.get_list("set-cookie")
    assert any(c.startswith("ks_access=") and "HttpOnly" in c for c in cookies)
    assert any(c.startswith("ks_refresh=") and "Path=/api/auth" in c for c in cookies)
    assert client.get("/api/auth/me").json()["username"] == "officer.salma"


def test_wrong_password_gives_error_envelope(client):
    r = client.post("/api/auth/login", json={"identifier": "officer.salma", "password": "wrong-password"})
    assert r.status_code == 401
    err = r.json()["error"]
    assert err["code"] == "invalid_credentials" and err["message_bn"] and err["message_en"]


def test_unknown_user_same_error(client):
    r = client.post("/api/auth/login", json={"identifier": "nobody.here", "password": "whatever-123"})
    assert r.status_code == 401 and r.json()["error"]["code"] == "invalid_credentials"


def test_rate_limit_after_repeated_failures(client):
    for _ in range(5):
        client.post("/api/auth/login", json={"identifier": "admin.sunamganj", "password": "bad-password"})
    r = client.post("/api/auth/login", json={"identifier": "admin.sunamganj", "password": DEV_PASSWORD})
    assert r.status_code == 429


def test_farmer_logs_in_with_phone_and_pin(as_user, client):
    as_user("01712345678")
    me = client.get("/api/auth/me").json()
    assert me["role"] == "farmer" and me["permissions"] == ["self:read", "self:report"]


def test_requires_auth(client):
    r = client.get("/api/auth/me")
    assert r.status_code == 401 and r.json()["error"]["code"] == "unauthorized"


def test_refresh_rotates_and_reuse_revokes_all(client):
    client.post("/api/auth/login", json={"identifier": "specialist.district", "password": DEV_PASSWORD})
    old = client.cookies.get("ks_refresh")
    assert client.post("/api/auth/refresh").status_code == 200
    new = client.cookies.get("ks_refresh")
    assert new and new != old
    # Replaying the old (rotated) token is treated as theft.
    client.cookies.set("ks_refresh", old, path="/api/auth")
    assert client.post("/api/auth/refresh").status_code == 401
    client.cookies.set("ks_refresh", new, path="/api/auth")
    assert client.post("/api/auth/refresh").status_code == 401


def test_logout_revokes_refresh(client):
    client.post("/api/auth/login", json={"identifier": "lab.tahirpur", "password": DEV_PASSWORD})
    token = client.cookies.get("ks_refresh")
    assert client.post("/api/auth/logout").status_code == 204
    client.cookies.set("ks_refresh", token, path="/api/auth")
    assert client.post("/api/auth/refresh").status_code == 401

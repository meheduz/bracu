from app.core import ratelimit


def test_cross_site_post_refused_and_headers_set(as_user, client):
    c = as_user("officer.salma")
    r = c.post("/api/cases", json={"farmer_id": 1, "symptoms": "x x x"}, headers={"Origin": "https://evil.example"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "bad_origin"
    ok = c.get("/api/auth/me", headers={"Origin": "https://evil.example"})  # reads are not state changes
    assert ok.status_code == 200
    assert ok.headers["x-content-type-options"] == "nosniff" and ok.headers["cache-control"] == "no-store"
    same = c.post("/api/auth/logout", headers={"Origin": "http://localhost:3000"})
    assert same.status_code in (200, 204)


def test_account_lockout_spans_addresses(client):
    for i in range(20):
        ratelimit.fail(f"10.0.0.{i}:officer.salma", "officer.salma")
    r = client.post("/api/auth/login", json={"identifier": "officer.salma", "password": "krishi-dev-2026"})
    assert r.status_code == 429


def test_self_report_rate_limited(as_user):
    c = as_user("01712345678")
    me = c.get("/api/me/farmer").json()
    codes = [c.post("/api/me/cases", json={"field_id": me["fields"][0]["id"], "symptoms": "পাতা হলুদ হচ্ছে"}).status_code for _ in range(11)]
    assert codes[:10] == [201] * 10 and codes[10] == 429


def test_oversized_body_refused(client):
    r = client.post("/api/auth/login", content=b"{}", headers={"content-length": str(200 * 1024 * 1024), "content-type": "application/json"})
    assert r.status_code == 413

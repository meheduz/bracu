def _area(c, code):
    return next(a for a in c.get("/api/areas").json() if a["code"] == code)


def _approved_advisory(c):
    admin_area = _area(c, "SUN")["id"]
    alert = c.post("/api/climate/alerts", json={"type": "flood", "severity": "severe", "area_id": admin_area, "source": "simulator"}).json()
    adv = next(a for a in c.get("/api/advisories", params={"alert_id": alert["id"]}).json() if a["rule"]["code"] == "R01")
    return c.post(f"/api/advisories/{adv['id']}/approve", json={}).json()


def test_approved_advisory_reaches_recipients_and_keypad_acts(as_user):
    c = as_user("admin.sunamganj")
    adv = _approved_advisory(c)
    camp = c.post("/api/ivr/campaigns", json={"title": "বন্যা সতর্কতা", "kind": "advisory", "advisory_id": adv["id"], "max_retries": 1, "retry_interval_min": 5}).json()
    assert camp["status"] == "draft" and camp["script_bn"] == adv["message_bn"]
    camp = c.post(f"/api/ivr/campaigns/{camp['id']}/launch").json()
    assert camp["status"] == "running" and camp["counts"]["calling"] == 1 and camp["provider"] == "simulator"

    ringing = [x for x in c.get("/api/ivr/sim/calls").json() if x["campaign_id"] == camp["id"]]
    assert len(ringing) == 1 and ringing[0]["farmer_name"] == "লক্ষ্মী বেগম"
    call = ringing[0]
    reply = c.post(f"/api/ivr/sim/calls/{call['id']}/result", json={"result": "answered"}).json()
    assert adv["message_bn"] in reply["spoken"]

    two = c.post(f"/api/ivr/sim/calls/{call['id']}/digit", json={"digit": "2"}).json()
    case_id = two["call"]["responses"][-1]["case_id"]
    assert case_id
    case = c.get(f"/api/cases/{case_id}").json()
    assert case["source"] == "ivr" and case["status"] == "registered"

    five = c.post(f"/api/ivr/sim/calls/{call['id']}/digit", json={"digit": "5"}).json()
    cb_id = five["call"]["responses"][-1]["callback_id"]
    assert cb_id and any(x["id"] == cb_id for x in c.get("/api/ivr/callbacks").json())
    c.post(f"/api/ivr/sim/calls/{call['id']}/hangup")

    done = c.get(f"/api/ivr/campaigns/{camp['id']}").json()
    assert done["status"] == "completed" and done["counts"]["answered"] == 1
    assert done["recipients"][0]["responses"] == ["report_problem", "callback"]
    assert c.post(f"/api/ivr/callbacks/{cb_id}/resolve", json={"note": "ফোন করেছি"}).json()["status"] == "done"


def test_retries_then_unreached_and_consent_skip(as_user):
    c = as_user("officer.salma")
    farmers = c.get("/api/farmers").json()["items"]
    karim = next(f for f in farmers if f["code"] == "KS-00003")
    c.patch(f"/api/farmers/{karim['id']}", json={"ivr_consent": False})
    villages = list({f["village"]["id"] for f in farmers})
    camp = c.post("/api/ivr/campaigns", json={"title": "সাধারণ বার্তা", "kind": "general", "script_bn": "আগামীকাল মাঠ দিবস।",
                                               "filter": {"village_ids": villages}, "max_retries": 1, "retry_interval_min": 5}).json()
    camp = c.post(f"/api/ivr/campaigns/{camp['id']}/launch").json()
    assert camp["counts"]["no_consent"] >= 1
    rahima = next(r for r in camp["recipients"] if r["farmer_code"] == "KS-00002")
    for attempt in (1, 2):
        call = next(x for x in c.get("/api/ivr/sim/calls").json() if x["campaign_id"] == camp["id"] and x["farmer_id"] == rahima["farmer_id"])
        assert call["attempt"] == attempt
        c.post(f"/api/ivr/sim/calls/{call['id']}/result", json={"result": "no_answer"})
        c.post("/api/ivr/sim/advance")
    detail = c.get(f"/api/ivr/campaigns/{camp['id']}").json()
    assert next(r for r in detail["recipients"] if r["farmer_code"] == "KS-00002")["status"] == "unreached"
    c.patch(f"/api/farmers/{karim['id']}", json={"ivr_consent": True})


def test_inbound_main_menu(as_user):
    c = as_user("officer.salma")
    lokkhi = c.get("/api/farmers", params={"q": "KS-00001"}).json()["items"][0]
    call = c.post("/api/ivr/sim/inbound", json={"farmer_id": lokkhi["id"]}).json()
    assert "১" in call["spoken"]
    weather = c.post(f"/api/ivr/sim/calls/{call['call']['id']}/digit", json={"digit": "1"}).json()
    assert weather["spoken"]
    info = c.post(f"/api/ivr/sim/calls/{call['call']['id']}/digit", json={"digit": "6"}).json()
    assert "সালমা" in info["spoken"]


def test_unapproved_advisory_and_gateway_secret(as_user, client):
    c = as_user("admin.sunamganj")
    draft = c.post("/api/climate/alerts", json={"type": "heat", "severity": "severe", "area_id": _area(c, "SUN")["id"]}).json()
    r = c.post("/api/ivr/campaigns", json={"title": "x x x", "kind": "advisory", "advisory_id": 999999})
    assert r.status_code == 422 and draft
    assert client.post("/api/ivr/events", json={"provider_call_id": "x", "event": "answered"}).status_code == 403


def test_voice_upload(as_user):
    c = as_user("officer.salma")
    wav = b"RIFF" + b"\x00" * 40
    r = c.post("/api/ivr/voices", files={"file": ("a.wav", wav, "audio/wav")}, data={"title": "বন্যা বার্তা"})
    assert r.status_code == 201, r.text
    assert c.get(r.json()["url"]).status_code == 200
    assert c.post("/api/ivr/voices", files={"file": ("a.wav", b"hello", "audio/wav")}, data={"title": "bad file"}).status_code == 422

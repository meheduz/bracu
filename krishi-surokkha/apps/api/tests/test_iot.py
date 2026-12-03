from datetime import UTC, datetime, timedelta

from app.core.db import SessionLocal
from app.modules.iot import engine
from app.modules.iot.models import Station


def _area(c, code):
    return next(a for a in c.get("/api/areas").json() if a["code"] == code)


def _new_station(c, **kw):
    body = {"name": "Test station", "area_id": _area(c, "SUN-SADAR-SURMA-B1")["id"], "interval_seconds": 60,
            "sensors": [{"kind": "soil_moisture"}, {"kind": "rainfall"}, {"kind": "temperature"}], **kw}
    r = c.post("/api/iot/stations", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def test_device_ingest_requires_key_and_stores_readings(as_user, client):
    c = as_user("admin.sunamganj")
    st = _new_station(c)
    assert st["status"] == "pending" and st["device_key"].startswith("ksd_")
    payload = {"station": st["code"], "readings": [{"kind": "soil_moisture", "value": 31.5}, {"kind": "temperature", "value": 120}]}
    assert client.post("/api/iot/ingest", json=payload, headers={"X-Device-Key": "wrong"}).status_code == 401
    r = client.post("/api/iot/ingest", json=payload, headers={"X-Device-Key": st["device_key"]})
    assert r.status_code == 202 and r.json()["stored"] == 2
    bad = client.post("/api/iot/ingest", json={"station": st["code"], "readings": [{"kind": "ec", "value": 1}]}, headers={"X-Device-Key": st["device_key"]})
    assert bad.status_code == 422
    detail = c.get(f"/api/iot/stations/{st['id']}").json()
    assert detail["status"] == "online"
    temp = next(s for s in detail["sensors"] if s["kind"] == "temperature")
    assert temp["latest"]["quality"] == "suspect"  # 120 °C is outside the plausible range
    assert any(e["kind"] == "out_of_range" for e in detail["open_events"])
    soil = next(s for s in detail["sensors"] if s["kind"] == "soil_moisture")
    pts = c.get(f"/api/iot/sensors/{soil['id']}/readings").json()
    assert pts[-1]["v"] == 31.5


def test_low_soil_moisture_raises_alert_and_r03_draft_for_maize(as_user):
    c = as_user("admin.sunamganj")
    st = _new_station(c, is_simulated=True)
    r = c.post(f"/api/iot/stations/{st['id']}/sim/reading", json={"kind": "soil_moisture", "value": 12})
    assert r.status_code == 200, r.text
    alerts = [a for a in c.get("/api/climate/alerts").json() if a["type"] == "low_soil_moisture" and st["code"] in (a["detail"] or "")]
    assert len(alerts) == 1 and alerts[0]["source"] == "simulator" and alerts[0]["severity"] == "warning"
    codes = {a["rule"]["code"] for a in c.get("/api/advisories", params={"alert_id": alerts[0]["id"]}).json()}
    assert codes == {"R03"}  # Karim's maize at flowering in Nayabazar
    # a second dry reading extends the same alert rather than opening another
    c.post(f"/api/iot/stations/{st['id']}/sim/reading", json={"kind": "soil_moisture", "value": 14})
    again = [a for a in c.get("/api/climate/alerts").json() if a["type"] == "low_soil_moisture" and st["code"] in (a["detail"] or "")]
    assert len(again) == 1


def test_heavy_rain_on_saturated_soil_fires_r06(as_user):
    c = as_user("admin.sunamganj")
    st = _new_station(c, is_simulated=True)
    c.post(f"/api/iot/stations/{st['id']}/sim/reading", json={"kind": "rainfall", "value": 60})
    c.post(f"/api/iot/stations/{st['id']}/sim/reading", json={"kind": "soil_moisture", "value": 70})
    rain = next(a for a in c.get("/api/climate/alerts").json() if a["type"] == "heavy_rain" and st["code"] in (a["detail"] or ""))
    assert "R06" in {a["rule"]["code"] for a in c.get("/api/advisories", params={"alert_id": rain["id"]}).json()}


def test_silent_station_goes_offline_and_recovers(as_user):
    c = as_user("admin.sunamganj")
    st = _new_station(c, is_simulated=True)
    c.post(f"/api/iot/stations/{st['id']}/sim/reading", json={"kind": "temperature", "value": 28})
    later = datetime.now(UTC) + timedelta(minutes=10)
    with SessionLocal() as db:
        engine.monitor(db, later)
        db.commit()
        assert db.get(Station, st["id"]).status == "offline"
    detail = c.get(f"/api/iot/stations/{st['id']}").json()
    assert detail["status"] == "offline" and any(e["kind"] == "offline" for e in detail["open_events"])
    assert any(e["station_id"] == st["id"] and e["kind"] == "offline" for e in c.get("/api/iot/events").json())
    c.post(f"/api/iot/stations/{st['id']}/sim/reading", json={"kind": "temperature", "value": 28})
    detail = c.get(f"/api/iot/stations/{st['id']}").json()
    assert detail["status"] == "online" and not any(e["kind"] == "offline" for e in detail["open_events"])


def test_simulator_sends_for_due_stations_only(as_user):
    c = as_user("admin.sunamganj")
    st = _new_station(c, is_simulated=True)
    with SessionLocal() as db:
        assert engine.simulate(db) >= 1
        db.commit()
        assert engine.simulate(db) == 0 or db.get(Station, st["id"]).last_seen_at is not None
    detail = c.get(f"/api/iot/stations/{st['id']}").json()
    assert all(s["latest"] and s["latest"]["quality"] == "ok" for s in detail["sensors"])
    c.post(f"/api/iot/stations/{st['id']}/sim/pause", json={"paused": True})
    with SessionLocal() as db:
        engine.simulate(db, datetime.now(UTC) + timedelta(minutes=5))
        db.commit()
    assert c.get(f"/api/iot/stations/{st['id']}").json()["last_seen_at"] == detail["last_seen_at"]


def test_calibration_due_warning_and_recalibration(as_user):
    c = as_user("admin.sunamganj")
    st = _new_station(c, sensors=[{"kind": "ec", "calibration_due_at": (datetime.now(UTC) - timedelta(days=1)).isoformat()}])
    with SessionLocal() as db:
        engine.monitor(db)
        db.commit()
    detail = c.get(f"/api/iot/stations/{st['id']}").json()
    assert any(e["kind"] == "calibration_due" for e in detail["open_events"])
    sensor = detail["sensors"][0]
    now = datetime.now(UTC)
    r = c.patch(f"/api/iot/sensors/{sensor['id']}", json={"calibrated_at": now.isoformat(), "calibration_due_at": (now + timedelta(days=180)).isoformat()})
    assert not any(e["kind"] == "calibration_due" for e in r.json()["open_events"])


def test_officer_reads_but_cannot_manage(as_user):
    c = as_user("officer.salma")
    stations = c.get("/api/iot/stations").json()
    assert stations and all(s["area"]["name_en"] == "Surma Block 1" for s in stations)  # the river gauge sits on the union, outside her block
    assert c.post("/api/iot/stations", json={"name": "x station", "area_id": 1}).status_code == 403
    assert c.post(f"/api/iot/stations/{stations[0]['id']}/sim/pause", json={"paused": True}).status_code == 403


def test_duplicate_sensor_kinds_rejected(as_user):
    c = as_user("admin.sunamganj")
    r = c.post("/api/iot/stations", json={"name": "Dup", "area_id": _area(c, "SUN")["id"], "sensors": [{"kind": "ec"}, {"kind": "ec"}]})
    assert r.status_code == 422

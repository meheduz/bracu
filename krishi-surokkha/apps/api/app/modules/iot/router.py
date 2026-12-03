import hmac
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, Header, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core import ratelimit
from app.core.audit import record
from app.core.config import get_settings
from app.core.db import get_db
from app.core.errors import AppError, conflict, not_found
from app.core.rbac import Actor, ensure_area_in_scope, require, scope_area_ids
from app.modules.farmers.schemas import Named
from app.modules.iot import engine
from app.modules.iot.models import Sensor, SensorReading, Station, StationEvent
from app.modules.iot.schemas import (
    EventOut,
    IngestIn,
    LatestReading,
    PauseIn,
    Point,
    SensorIn,
    SensorOut,
    SensorPatch,
    SimReadingIn,
    StationCreated,
    StationIn,
    StationOut,
    StationPatch,
)

router = APIRouter(prefix="/iot", tags=["iot"])


def _f(x) -> float | None:
    return float(x) if x is not None else None


def _event_out(e: StationEvent, sensors: dict[int, Sensor] | None = None) -> EventOut:
    s = (sensors or {}).get(e.sensor_id) if e.sensor_id else None
    return EventOut(id=e.id, station_id=e.station_id, station_code=e.station.code, station_name=e.station.name, sensor_id=e.sensor_id,
                    sensor_kind=s.kind if s else None, kind=e.kind, detail=e.detail, opened_at=e.opened_at, closed_at=e.closed_at)


def _station_out(db: Session, st: Station) -> StationOut:
    sensors = []
    for s in st.sensors:
        last = db.scalar(select(SensorReading).where(SensorReading.sensor_id == s.id).order_by(SensorReading.measured_at.desc()).limit(1))
        sensors.append(SensorOut(id=s.id, kind=s.kind, unit=s.unit, valid_min=_f(s.valid_min), valid_max=_f(s.valid_max), low_threshold=_f(s.low_threshold),
                                 high_threshold=_f(s.high_threshold), calibrated_at=s.calibrated_at, calibration_due_at=s.calibration_due_at, active=s.active,
                                 latest=LatestReading(value=_f(last.value), measured_at=last.measured_at, quality=last.quality) if last else None))
    by_id = {s.id: s for s in st.sensors}
    events = db.scalars(select(StationEvent).where(StationEvent.station_id == st.id, StationEvent.closed_at.is_(None)).order_by(StationEvent.opened_at)).all()
    return StationOut(id=st.id, code=st.code, name=st.name, area=Named(id=st.area.id, name_bn=st.area.name_bn, name_en=st.area.name_en),
                      latitude=_f(st.latitude), longitude=_f(st.longitude), status=st.status, last_seen_at=st.last_seen_at,
                      interval_seconds=st.interval_seconds, is_simulated=st.is_simulated, sim_paused=st.sim_paused, sensors=sensors,
                      open_events=[_event_out(e, by_id) for e in events])


def _get_station(db: Session, actor: Actor, station_id: int) -> Station:
    st = db.get(Station, station_id)
    if not st:
        raise not_found("station")
    scope = scope_area_ids(db, actor)
    if scope is not None and st.area_id not in scope:
        raise not_found("station")
    return st


def _sensor(kind_in: SensorIn) -> Sensor:
    unit, vmin, vmax, low, high = engine.DEFAULTS[kind_in.kind]
    d = kind_in.model_dump(exclude_unset=True)
    return Sensor(kind=kind_in.kind, unit=d.get("unit") or unit, valid_min=d.get("valid_min", vmin), valid_max=d.get("valid_max", vmax),
                  low_threshold=d.get("low_threshold", low), high_threshold=d.get("high_threshold", high), calibrated_at=kind_in.calibrated_at,
                  calibration_due_at=kind_in.calibration_due_at)


def _require_simulator(st: Station) -> None:
    if not st.is_simulated or not get_settings().simulate_sensors:
        raise AppError(409, "not_simulated", "এটি সিমুলেটেড স্টেশন নয়।", "This is not a simulated station, or the simulator is off.")


@router.get("/status")
def status(_: Actor = Depends(require("iot:read"))):
    return {"simulator": get_settings().simulate_sensors, "offline_after_intervals": engine.OFFLINE_AFTER}


@router.get("/stations", response_model=list[StationOut])
def list_stations(actor: Actor = Depends(require("iot:read")), db: Session = Depends(get_db)):
    q = select(Station).order_by(Station.code)
    scope = scope_area_ids(db, actor)
    if scope is not None:
        q = q.where(Station.area_id.in_(scope))
    return [_station_out(db, s) for s in db.scalars(q).unique()]


@router.post("/stations", response_model=StationCreated, status_code=201)
def create_station(body: StationIn, actor: Actor = Depends(require("iot:write")), db: Session = Depends(get_db)):
    ensure_area_in_scope(db, actor, body.area_id)
    if body.is_simulated and not get_settings().simulate_sensors:
        raise AppError(409, "simulator_off", "সেন্সর সিমুলেটর বন্ধ আছে।", "The sensor simulator is turned off on this server.")
    key, digest = engine.new_device_key()
    st = Station(name=body.name, area_id=body.area_id, latitude=body.latitude, longitude=body.longitude, interval_seconds=body.interval_seconds,
                 is_simulated=body.is_simulated, device_key_hash=digest, created_by=actor.id, sensors=[_sensor(s) for s in body.sensors])
    db.add(st)
    db.flush()
    db.refresh(st)
    record(db, actor, "create", "station", st.code, {"name": st.name, "area_id": st.area_id, "simulated": st.is_simulated, "sensors": [s.kind for s in st.sensors]})
    db.commit()
    return StationCreated(**_station_out(db, st).model_dump(), device_key=key)


@router.get("/stations/{station_id}", response_model=StationOut)
def get_station(station_id: int, actor: Actor = Depends(require("iot:read")), db: Session = Depends(get_db)):
    return _station_out(db, _get_station(db, actor, station_id))


@router.patch("/stations/{station_id}", response_model=StationOut)
def update_station(station_id: int, body: StationPatch, actor: Actor = Depends(require("iot:write")), db: Session = Depends(get_db)):
    st = _get_station(db, actor, station_id)
    d = body.model_dump(exclude_unset=True)
    maintenance = d.pop("maintenance", None)
    for k, v in d.items():
        setattr(st, k, v)
    if maintenance is True:
        st.status = "maintenance"
    elif maintenance is False and st.status == "maintenance":
        st.status = "pending"  # the monitor gives it a fresh grace period from now
    record(db, actor, "update", "station", st.code, body.model_dump(exclude_unset=True))
    db.commit()
    return _station_out(db, st)


@router.post("/stations/{station_id}/key")
def rotate_key(station_id: int, actor: Actor = Depends(require("iot:write")), db: Session = Depends(get_db)):
    st = _get_station(db, actor, station_id)
    key, st.device_key_hash = engine.new_device_key()
    record(db, actor, "rotate_key", "station", st.code, None)
    db.commit()
    return {"device_key": key}


@router.post("/stations/{station_id}/sensors", response_model=StationOut, status_code=201)
def add_sensor(station_id: int, body: SensorIn, actor: Actor = Depends(require("iot:write")), db: Session = Depends(get_db)):
    st = _get_station(db, actor, station_id)
    if any(s.kind == body.kind for s in st.sensors):
        raise conflict("এই স্টেশনে এই ধরনের সেন্সর আগেই আছে।", "This station already has a sensor of this kind.", "kind")
    st.sensors.append(_sensor(body))
    record(db, actor, "add_sensor", "station", st.code, {"kind": body.kind})
    db.commit()
    return _station_out(db, st)


@router.patch("/sensors/{sensor_id}", response_model=StationOut)
def update_sensor(sensor_id: int, body: SensorPatch, actor: Actor = Depends(require("iot:write")), db: Session = Depends(get_db)):
    s = db.get(Sensor, sensor_id)
    if not s:
        raise not_found("sensor")
    st = _get_station(db, actor, s.station_id)
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(s, k, v)
    record(db, actor, "update_sensor", "station", st.code, {"sensor": s.kind, **body.model_dump(exclude_unset=True, mode="json")})
    engine.monitor(db)
    db.commit()
    return _station_out(db, st)


@router.get("/sensors/{sensor_id}/readings", response_model=list[Point])
def readings(sensor_id: int, hours: int = Query(24, ge=1, le=24 * 31), actor: Actor = Depends(require("iot:read")), db: Session = Depends(get_db)):
    s = db.get(Sensor, sensor_id)
    if not s:
        raise not_found("sensor")
    _get_station(db, actor, s.station_id)
    since = datetime.now(UTC) - timedelta(hours=hours)
    rows = db.scalars(select(SensorReading).where(SensorReading.sensor_id == sensor_id, SensorReading.measured_at >= since)
                      .order_by(SensorReading.measured_at).limit(5000))
    return [Point(t=r.measured_at, v=_f(r.value), q=r.quality) for r in rows]


@router.get("/events", response_model=list[EventOut])
def events(open: bool = True, station_id: int | None = None, actor: Actor = Depends(require("iot:read")), db: Session = Depends(get_db)):
    q = select(StationEvent).join(Station).order_by(StationEvent.opened_at.desc()).limit(200)
    if open:
        q = q.where(StationEvent.closed_at.is_(None))
    if station_id:
        q = q.where(StationEvent.station_id == station_id)
    scope = scope_area_ids(db, actor)
    if scope is not None:
        q = q.where(Station.area_id.in_(scope))
    rows = db.scalars(q).all()
    sensors = {s.id: s for s in db.scalars(select(Sensor).where(Sensor.id.in_({e.sensor_id for e in rows if e.sensor_id})))}
    return [_event_out(e, sensors) for e in rows]


# ---- device ingest ----------------------------------------------------------------------------------------------------

@router.post("/ingest", status_code=202)
def ingest(body: IngestIn, x_device_key: str = Header(...), db: Session = Depends(get_db)):
    """Readings from a field device (directly over HTTPS, or relayed by the MQTT bridge). Authenticated by the station's device key."""
    ratelimit.hit(f"ingest:{body.station}", 120, 60)  # a device reports every few minutes; this only stops floods
    st = db.scalar(select(Station).where(Station.code == body.station))
    if not st or not hmac.compare_digest(st.device_key_hash, engine.hash_key(x_device_key)):
        raise AppError(401, "bad_device_key", "ডিভাইস কী সঠিক নয়।", "Unknown station or wrong device key.")
    if st.status == "maintenance":
        raise AppError(409, "maintenance", "স্টেশনটি রক্ষণাবেক্ষণে আছে।", "The station is in maintenance mode.")
    kinds = {s.kind for s in st.sensors if s.active}
    unknown = sorted({r.kind for r in body.readings} - kinds)
    if unknown:
        raise AppError(422, "unknown_sensor", "এই স্টেশনে এমন সেন্সর নেই।", f"No active sensor of kind: {', '.join(unknown)}")
    now = datetime.now(UTC)
    if any(r.measured_at and r.measured_at > now + timedelta(minutes=5) for r in body.readings):
        raise AppError(422, "future_reading", "রিডিংয়ের সময় ভবিষ্যতের।", "A reading is timestamped in the future.")
    stored = engine.ingest(db, st, [r.model_dump() for r in body.readings], "device", now)
    db.commit()
    return {"stored": len(stored)}


# ---- simulator controls (development and demo servers only) ----------------------------------------------------------

@router.post("/stations/{station_id}/sim/pause", response_model=StationOut)
def sim_pause(station_id: int, body: PauseIn, actor: Actor = Depends(require("iot:write")), db: Session = Depends(get_db)):
    st = _get_station(db, actor, station_id)
    _require_simulator(st)
    st.sim_paused = body.paused
    record(db, actor, "sim_pause" if body.paused else "sim_resume", "station", st.code, None)
    db.commit()
    return _station_out(db, st)


@router.post("/stations/{station_id}/sim/reading", response_model=StationOut)
def sim_reading(station_id: int, body: SimReadingIn, actor: Actor = Depends(require("iot:write")), db: Session = Depends(get_db)):
    st = _get_station(db, actor, station_id)
    _require_simulator(st)
    if body.kind not in {s.kind for s in st.sensors if s.active}:
        raise conflict("এই স্টেশনে এমন সেন্সর নেই।", "No active sensor of this kind on the station.", "kind")
    engine.ingest(db, st, [{"kind": body.kind, "value": body.value}], "simulator")
    record(db, actor, "sim_reading", "station", st.code, body.model_dump())
    db.commit()
    return _station_out(db, st)

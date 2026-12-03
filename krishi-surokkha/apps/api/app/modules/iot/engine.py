"""Sensor ingest, station monitoring and the development simulator.

Readings that cross a sensor's threshold become climate alerts (source "iot", or "simulator" for simulated stations),
so the same approved crop rules that handle BMD/FFWC alerts (R03 low soil moisture, R06 heavy rain on saturated soil, ...)
turn them into draft advisories for officers.
"""
import hashlib
import logging
import math
import random
import secrets
from datetime import UTC, datetime, timedelta
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.modules.climate import engine as climate
from app.modules.climate.models import WeatherAlert
from app.modules.iot.models import Sensor, SensorReading, Station, StationEvent

log = logging.getLogger("krishi.iot")

OFFLINE_AFTER = 3  # missed intervals before a station counts as offline
ALERT_HOURS = 6  # an IoT alert stays valid this long after the last reading that crossed the threshold

# kind -> (alert type when below low threshold, alert type when above high threshold)
ALERT_FOR = {
    "soil_moisture": ("low_soil_moisture", "saturated_soil"),
    "rainfall": (None, "heavy_rain"),
    "water_level": (None, "flood"),
    "temperature": ("cold", "heat"),
    "humidity": (None, None),
    "ec": (None, "salinity"),
}

KIND_BN = {"soil_moisture": "মাটির আর্দ্রতা", "rainfall": "বৃষ্টিপাত", "water_level": "পানির স্তর", "temperature": "তাপমাত্রা", "humidity": "আর্দ্রতা", "ec": "লবণাক্ততা (EC)"}

# Defaults applied when a sensor is created without its own: unit, plausible range, low/high alert thresholds.
DEFAULTS = {
    "soil_moisture": ("%", 0, 100, 20, 45),
    "rainfall": ("mm/h", 0, 300, None, 30),
    "water_level": ("m", 0, 20, None, 6.5),
    "temperature": ("°C", -5, 55, 10, 38),
    "humidity": ("%", 0, 100, None, None),
    "ec": ("dS/m", 0, 40, None, 4),
}


def new_device_key() -> tuple[str, str]:
    key = "ksd_" + secrets.token_urlsafe(24)
    return key, hash_key(key)


def hash_key(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


def _open_event(db: Session, station: Station, kind: str, sensor: Sensor | None = None, detail: str | None = None) -> None:
    q = select(StationEvent).where(StationEvent.station_id == station.id, StationEvent.kind == kind, StationEvent.closed_at.is_(None))
    q = q.where(StationEvent.sensor_id == sensor.id) if sensor else q.where(StationEvent.sensor_id.is_(None))
    if not db.scalar(q):
        db.add(StationEvent(station_id=station.id, sensor_id=sensor.id if sensor else None, kind=kind, detail=detail))


def _close_events(db: Session, station: Station, kind: str, now: datetime, sensor: Sensor | None = None) -> None:
    q = select(StationEvent).where(StationEvent.station_id == station.id, StationEvent.kind == kind, StationEvent.closed_at.is_(None))
    if sensor:
        q = q.where(StationEvent.sensor_id == sensor.id)
    for e in db.scalars(q):
        e.closed_at = now


def _quality(sensor: Sensor, value: float | None) -> str:
    if value is None:
        return "missing"
    if (sensor.valid_min is not None and value < float(sensor.valid_min)) or (sensor.valid_max is not None and value > float(sensor.valid_max)):
        return "suspect"
    return "ok"


def ingest(db: Session, station: Station, readings: list[dict], source: str, now: datetime | None = None) -> list[SensorReading]:
    """Store readings ({kind, value, measured_at?}) for one station and act on them. Unknown kinds are rejected by the caller."""
    now = now or datetime.now(UTC)
    by_kind = {s.kind: s for s in station.sensors if s.active}
    stored: list[SensorReading] = []
    crossings: list[tuple[Sensor, str, float, float]] = []
    for r in readings:
        sensor = by_kind[r["kind"]]
        value = r.get("value")
        measured = r.get("measured_at") or now
        q = _quality(sensor, value)
        row = SensorReading(sensor_id=sensor.id, value=Decimal(str(round(value, 2))) if value is not None else None, measured_at=measured,
                            received_at=now, quality=q, source=source)
        db.add(row)
        stored.append(row)
        if q == "suspect":
            _open_event(db, station, "out_of_range", sensor, f"{value} {sensor.unit}")
        elif q == "ok":
            _close_events(db, station, "out_of_range", now, sensor)
            _close_events(db, station, "missing_data", now, sensor)
            low, high = ALERT_FOR[sensor.kind]
            if low and sensor.low_threshold is not None and value < float(sensor.low_threshold):
                crossings.append((sensor, low, value, float(sensor.low_threshold)))
            if high and sensor.high_threshold is not None and value > float(sensor.high_threshold):
                crossings.append((sensor, high, value, float(sensor.high_threshold)))
    station.last_seen_at = now
    if station.status in ("pending", "offline"):
        station.status = "online"
    _close_events(db, station, "offline", now)
    db.flush()
    raise_alerts(db, station, crossings, now)
    return stored


def _severity(threshold: float, value: float) -> str:
    """Warning once a reading is 20% past its threshold, watch before that. R06 needs heavy rain at warning level."""
    return "warning" if abs(value - threshold) / max(abs(threshold), 1) >= 0.2 else "watch"


def raise_alerts(db: Session, station: Station, crossings: list[tuple[Sensor, str, float, float]], now: datetime) -> list[WeatherAlert]:
    """Turn threshold crossings into climate alerts: one open alert per (station, type), extended while the condition persists."""
    source = "simulator" if station.is_simulated else "iot"
    fresh: list[WeatherAlert] = []
    for sensor, alert_type, value, threshold in crossings:
        severity = _severity(threshold, value)
        existing = db.scalar(select(WeatherAlert).where(
            WeatherAlert.type == alert_type, WeatherAlert.source == source, WeatherAlert.cancelled_at.is_(None),
            WeatherAlert.valid_to > now, WeatherAlert.raw["station_id"].as_integer() == station.id))
        if existing:
            existing.valid_to = now + timedelta(hours=ALERT_HOURS)
            existing.value, existing.raw = Decimal(str(round(value, 2))), {**existing.raw, "last_value": value, "last_at": now.isoformat()}
            if severity == "warning" and existing.severity == "watch":
                existing.severity = "warning"
                fresh.append(existing)  # re-evaluate: rules with min_severity warning may now match
            continue
        alert = WeatherAlert(type=alert_type, severity=severity, area_id=station.area_id, source=source, valid_from=now,
                             valid_to=now + timedelta(hours=ALERT_HOURS), value=Decimal(str(round(value, 2))), unit=sensor.unit,
                             detail=f"{station.code} {station.name}: {KIND_BN[sensor.kind]} {value:g} {sensor.unit}",
                             raw={"station_id": station.id, "station": station.code, "sensor_id": sensor.id, "first_value": value})
        db.add(alert)
        fresh.append(alert)
    if fresh:
        db.flush()
        climate.evaluate(db, fresh)
        # Saturated soil arriving after heavy rain completes R06 for that rain alert, so re-check rain alerts in the area too.
        if any(a.type == "saturated_soil" for a in fresh):
            rain = [a for a in climate.active_alerts(db, now) if a.type == "heavy_rain" and a not in fresh]
            if rain:
                climate.evaluate(db, rain)
    return fresh


def monitor(db: Session, now: datetime | None = None) -> None:
    """Open and close offline, missing-data and calibration events."""
    now = now or datetime.now(UTC)
    for st in db.scalars(select(Station).where(Station.status != "maintenance")):
        grace = timedelta(seconds=st.interval_seconds * OFFLINE_AFTER)
        # A pending station (new, or just out of maintenance) is measured from its last change, not an old reading.
        reference = max(t for t in (st.last_seen_at, st.updated_at) if t) if st.status == "pending" else (st.last_seen_at or st.updated_at)
        if now - reference > grace:
            if st.status != "offline":
                st.status = "offline"
                log.warning("station %s offline (last seen %s)", st.code, st.last_seen_at)
            _open_event(db, st, "offline", None, st.last_seen_at.isoformat() if st.last_seen_at else None)
        for s in st.sensors:
            if not s.active:
                continue
            if s.calibration_due_at and s.calibration_due_at <= now:
                _open_event(db, st, "calibration_due", s)
            else:
                _close_events(db, st, "calibration_due", now, s)
            if st.status == "online":
                last = db.scalar(select(func.max(SensorReading.measured_at)).where(SensorReading.sensor_id == s.id, SensorReading.quality != "missing"))
                if last is None or now - last > grace:
                    _open_event(db, st, "missing_data", s)
    db.flush()


# ---- development simulator -------------------------------------------------------------------------------------------

def _simulated_value(kind: str, now: datetime, rng: random.Random) -> float:
    """Plausible Haor-region values with a daily cycle. Stays inside default thresholds so it does not raise alerts by itself."""
    hour = (now.hour + 6) % 24  # Bangladesh local time
    day = math.sin((hour - 9) / 24 * 2 * math.pi)  # peaks mid-afternoon
    return {
        "soil_moisture": 32 - 4 * day + rng.gauss(0, 1),
        "rainfall": max(0.0, rng.gauss(0, 1.5)),
        "water_level": 4.2 + rng.gauss(0, 0.05),
        "temperature": 27 + 5 * day + rng.gauss(0, 0.4),
        "humidity": 78 - 12 * day + rng.gauss(0, 2),
        "ec": 0.9 + rng.gauss(0, 0.05),
    }[kind]


def simulate(db: Session, now: datetime | None = None) -> int:
    """Send a reading from every simulated station that is due. Never runs in production (see Settings.iot_simulator)."""
    now = now or datetime.now(UTC)
    rng = random.Random()
    sent = 0
    for st in db.scalars(select(Station).where(Station.is_simulated.is_(True), Station.sim_paused.is_(False), Station.status != "maintenance")):
        if st.last_seen_at and (now - st.last_seen_at).total_seconds() < st.interval_seconds:
            continue
        readings = [{"kind": s.kind, "value": round(_simulated_value(s.kind, now, rng), 2), "measured_at": now} for s in st.sensors if s.active]
        if readings:
            ingest(db, st, readings, "simulator", now)
            sent += 1
    return sent

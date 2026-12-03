# Krishi Surokkha (কৃষি সুরক্ষা)

Unified, role-based web platform for the Agricultural Primary Care Management
System. Design: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

**Status:** Phases 1–8 done: auth, roles and permissions, area scoping, audit log,
admin overview, user and area management, account settings, bilingual shell, farmer registry
(registration, search, consent, Farm Health Record, fields and crops, farmer portal PIN), climate alerts,
decision rules R01–R07 with versioning and approval, and officer review of draft advisories, and the krishi clinic (cases with status history and photos, lab tests marked
preliminary or confirmed, diagnoses, printable prescriptions, farmer problem reports and case tracking), and IVR (campaigns from approved advisories, prescriptions or village/crop/stage
filters, scheduling, retries, consent, delivery reports, keypad responses, callbacks, voice library, inbound helpline menu), and IoT (stations and sensors, device ingest, live reading charts, offline,
missing-data, calibration and implausible-reading warnings, threshold crossings raised as climate alerts that feed
rules such as R03 and R06), follow-ups (automatic IVR follow-up calls from the prescription's follow-up days, keypad
outcomes 1–5, R08 reopen and escalate, field-visit outcomes), referrals (levels 1–3 and supporting services, specialist
inbox, recommendation back to the officer), a resource directory, reports (cases by category, monthly registered vs
resolved, IVR, follow-up and referral figures, impact, disease surveillance) and a village risk and coverage map.
Phase 9 (hardening and deployment) follows the roadmap. The Lokkhi acceptance cycle runs as an API test
(`tests/test_care.py::test_lokkhi_full_cycle`); the Playwright UI version arrives with Phase 9.
BMD/FFWC/BAMIS adapters wait for data access, so alerts are entered by officers, raised by sensors or marked as
simulation.

## Local development

Requires Python 3.12+, Node 22+, PostgreSQL 14+.

```bash
createdb krishi_dev && createdb krishi_test
cd apps/api
python3 -m venv .venv && .venv/bin/pip install -e '.[dev]'
.venv/bin/alembic upgrade head
.venv/bin/python -m scripts.seed           # development accounts: see scripts/seed.py
.venv/bin/uvicorn app.main:app --reload    # http://localhost:8000/api/docs
.venv/bin/pytest                           # uses krishi_test

cd ../web
npm install
npm run dev                                # http://localhost:3000 (proxies /api)
```

## Production

```bash
cd infra
POSTGRES_PASSWORD=… KS_JWT_SECRET=… KS_DOMAIN=example.org docker compose up -d --build
docker compose exec api python -m scripts.create_superadmin
```

Case photos are stored on local disk under `apps/api/var/media` (`KS_MEDIA_DIR`) until object storage is set up.

IVR telephony is chosen with `KS_IVR_PROVIDER`: `simulator` (default outside production; calls are answered on the
Call simulator page and every record is marked as simulation), `asterisk` (an ARI gateway places the calls and reports
progress to `POST /api/ivr/events` with `KS_IVR_GATEWAY_SECRET`), or `disabled` (default in production; campaigns
cannot launch). The Asterisk gateway sidecar itself is not built yet: it needs a licensed SIP trunk (risk R1).

Sensor stations post readings to `POST /api/iot/ingest` with their device key in `X-Device-Key` (the key is shown once
when a station is created or its key is rotated). Devices that speak MQTT go through `scripts/mqtt_bridge.py`, which
subscribes to `ks/<station code>/readings` on the broker in `KS_MQTT_URL` and forwards to the same endpoint; it needs
`paho-mqtt` and a broker such as Mosquitto, neither of which the API depends on. `KS_IOT_SIMULATOR` turns the sensor
simulator on or off (on outside production by default): it feeds stations marked simulated, and their alerts and
advisories are marked as simulation. A station is marked offline after three missed reporting intervals.
`sensor_readings` is a plain indexed table for now; monthly partitioning is planned once volume calls for it.

The risk map uses OpenStreetMap tiles loaded by the browser, and village centres stored as latitude/longitude (PostGIS
is not required yet). Village risk is high with a severe alert over the village or three or more open cases, medium with
any active alert or open case. A disease cluster is at least three cases of one category in a village in 14 days, at
least twice that village's usual rate over the previous eight weeks. These thresholds are placeholders for specialists
to tune.

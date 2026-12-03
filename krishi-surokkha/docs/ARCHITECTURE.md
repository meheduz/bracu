# Krishi Surokkha (কৃষি সুরক্ষা): Unified Web Platform Architecture

Status: proposal for Phase 1. Source: *Agriculture project.pdf* (all 24 pages) plus the decision to replace the separate Flutter officer app and React admin portal with one role-based web application.

---

## 1. What the PDF asks for

**Product:** an IVR-first, climate-smart Agricultural Primary Care Management System (APCMS). Local agricultural officers (SAAOs) are the main users. Farmers benefit without needing a smartphone or internet. Service is delivered at existing agricultural offices.

**Five connected components (PDF §1):** Climate Monitoring (based on ISIP), Officer Application (STB), IVR Communication (Kisan Call Centre), Krishi Clinic (Plantwise), Referral and Follow-up (NPDN).

### 1.1 Functional requirements

| ID | Requirement | PDF priority | Where it lives in the web app |
|---|---|---|---|
| FR-01 | Officer login | Essential | Central auth, all roles |
| FR-02 | Farmer registration | Essential | Officer → Farmers |
| FR-03 | Crop and field profiles | Essential | Officer → Farmers → Fields |
| FR-04 | Weather and flood monitoring | Essential | Officer/Admin → Climate; IoT dashboard |
| FR-05 | Climate-to-action decision engine | Essential | Backend `decision` module; Admin → Rules |
| FR-06 | Officer-controlled IVR campaigns | Essential | IVR management interface |
| FR-07 | Farmer problem reporting | Essential | IVR keypad, farmer portal, officer intake |
| FR-08 | Crop diagnosis and case management | Essential | Officer → Clinic |
| FR-09 | Digital prescription | Essential | Clinic → Prescription (print, record, voice) |
| FR-10 | Automated follow-up calls | Essential | Follow-up scheduler + IVR |
| FR-11 | Soil and water testing records | Essential | Clinic → Lab tests |
| FR-12 | IoT sensor integration | Phase 2 | IoT dashboard + MQTT ingest |
| FR-13 | Specialist referral network | Phase 2 | Referrals (Level 1–3 + supporting) |
| FR-14 | Agricultural equipment directory | Phase 2 | Resources module |
| FR-15 | AI-assisted crop diagnosis | Phase 3 | Extension point only (see §9) |
| FR-16 | Financial and livelihood support | Phase 3 | Extension point only (see §9) |

### 1.2 Module details carried over from the PDF

- **M01 Farmer registration:** name, mobile number, district, upazila, union, village, phone type (feature or smart), preferred language, primary crop, assigned officer, consent for advisory calls. Produces a unique Farmer ID (`KS-00001`), assigned officer, service area, IVR recipient profile and a Farm Health Record. One farmer can have many fields and crops.
- **M02 Field profile:** Field ID (`FL-00001`), crop, variety, season, land size (decimals), planting date, expected maturity (worked out from the variety), growth stage, irrigation source, soil type, flood exposure, GPS location (only with consent), and past problems taken from case history.
- **M03 Climate monitoring:** soil moisture, rainfall, water level, salinity, temperature/humidity and forecasts. Data comes from BMD, BAMIS, FFWC, local IoT stations, officer observations, SRDI soil data and BRRI/BARI crop knowledge. The dashboard must show the **timestamp, calibration status and missing-data warnings** for every reading.
- **M04 Decision engine:** climate data, crop stage and field condition go through the rule engine, which produces a draft. The officer approves or revises it, a targeted IVR advisory goes out, and the farmer's response is recorded. Rules R01–R08 are placeholders; thresholds are crop-specific and must be validated by specialists. AI assists and never prescribes on its own.
- **M05 IVR:** officer recording or Bengali TTS, filtering by village, crop and stage, bulk calling, scheduling, retries within limits, DTMF responses, callback requests, delivery reports and consent. The farmer IVR menu has 1 weather alerts, 2 crop problem, 3 officer advice, 4 prescription, 5 follow-up, 6 clinic information and 0 main menu.
- **M06 Krishi Clinic:** an 8-step workflow: register, history, examination, testing, diagnosis, prescription, follow-up, then close or refer. The case form holds the auto ID, farmer, field, complaint time, crop, symptoms (text or voice), photos, affected area, duration, previous treatment, priority (Routine/High/Urgent), assigned officer and status. Statuses are Registered, Under examination, Testing required, Diagnosed, Treatment provided, Under follow-up, then Recovered or Referred.
- **M07 Diagnostic lab:** equipment list, plus test records holding Test ID, case, sample type, test type, result, unit, reference range, interpretation, tested by and whether a referral is needed. Results must be marked as **preliminary screening or confirmed lab diagnosis**.
- **M08 Prescription:** RX ID (`RX-00018`), farmer, crop, problem, preliminary diagnosis, treatment plan items, follow-up interval and approving officer. It is delivered three ways: **printed, digital record and Bengali voice message**.
- **M09 Follow-up:** a farmer IVR survey with 1 solved, 2 improving, 3 unchanged, 4 worse, 5 wants to talk to an officer. Answers 3 or 4 trigger R08 (reopen and escalate) and 5 creates a callback.
- **M10 Referrals:** Level 1 is the SAAO and Upazila office, Level 2 district specialists and labs, Level 3 BRRI/BARI/SRDI and universities, plus supporting services (livestock, health, finance). A referral carries photos, examination history, lab results, previous treatment and the reason. The specialist's recommendation goes back to the local officer, who passes it on to the farmer.
- **Admin portal (§16):** officer management, farmer coverage map, climate risk map, IVR analytics, clinic analytics, disease surveillance (unusual symptom clusters), referral monitoring, sensor management, knowledge management (approving rules) and impact evaluation. The dashboard shows cases by category as a donut chart and registered vs resolved cases per month as a bar chart.
- **Hardware (§15):** ESP32 with a capacitive soil moisture sensor, tipping-bucket rain gauge, JSN-SR04T ultrasonic water-level sensor, SHT31-D temperature/humidity sensor and an EC60 handheld meter. For the prototype, salinity is **entered by hand** from the EC meter.
- **API (§14):** 16 endpoints, from `/auth/login` to `/reports`. All of them check permissions, and only authorised officers and specialists can see farmer data.
- **Demo story (§20):** Lokkhi's 12-step care cycle. This is the acceptance test for the whole platform (see §8).

---

## 2. From three apps to one web application

| Original | New | Notes |
|---|---|---|
| Flutter Android officer app | Officer dashboard in the web app, responsive down to a 360 px phone | The original "Officer App" home grid (12 action tiles) becomes the officer home and the mobile bottom navigation |
| React admin portal | Super Admin and Admin dashboards in the same app | Same codebase, components and auth |
| SQLite offline storage | **PWA with offline drafts in IndexedDB** for registration, field visits and case intake, synced when back online | This is the one place web is weaker than native. See risk R3. |
| Farmer IVR (feature phone) | Unchanged. It is still telephony through Asterisk. | Managed from the IVR interface |
| *(new)* Farmer portal | A simple Bengali-first portal for farmers or family members with a smartphone | Supplements IVR and never replaces it. Every farmer feature must also work through IVR or the office. |
| *(new)* IoT dashboard | Its own section for sensors and stations | Hardware stays physical; the web app manages and monitors it |

**Assumptions, stated explicitly:**

1. **A1: One deployable frontend and one API.** We are not splitting into micro-frontends or microservices. Roles share one Next.js app with a route group per role, and one FastAPI service is split into modules internally. Two small sidecars (IVR gateway, MQTT ingest) run separately because they keep long-lived connections to Asterisk and the MQTT broker.
2. **A2: The frontend is not a second backend.** Next.js renders UI and proxies `/api/*` to FastAPI. All business rules, permissions and validation live in FastAPI and are never duplicated in Next.js.
3. **A3: Farmer login is phone number + PIN issued by the officer** at registration. SMS OTP needs a paid SMS gateway; it plugs in behind the same interface when one is contracted.
4. **A4: Background work uses a PostgreSQL job table** (`SELECT … FOR UPDATE SKIP LOCKED`) with a separate worker process, not Celery and Redis. Our job volume (campaign dispatch, retries, follow-up scheduling, alert evaluation) is small, and this removes one service to run. It can be swapped later if load grows.
5. **A5: PostGIS is used in production.** Local development without PostGIS stores `latitude`/`longitude` as numeric columns. A Phase 4 migration adds a `geography(Point)` column and spatial indexes for the risk and coverage maps. The Docker image is `postgis/postgis:16`.
6. **A6: Bengali is the default language and English the second**, using `next-intl`. Database values that officers type in (names, villages) are stored as entered; controlled vocabularies (crops, stages, statuses) are stored as codes and translated in the UI.

---

## 3. Architecture

```
                     Browser (desktop / tablet / phone, PWA)
                                   │ HTTPS
                     ┌─────────────▼─────────────┐
                     │  Caddy reverse proxy (TLS)│
                     └──────┬──────────────┬─────┘
                            │ /            │ /api
                ┌───────────▼───┐   ┌──────▼──────────────────────┐
                │ Next.js web   │   │ FastAPI (REST, JWT, RBAC)   │
                │ (App Router,  │   │  modules: auth, geo, users, │
                │  Tailwind,    │   │  farmers, fields, climate,  │
                │  next-intl)   │   │  decision, advisories, ivr, │
                └───────────────┘   │  clinic, lab, rx, referrals,│
                                    │  followups, iot, resources, │
                                    │  reports, audit             │
                                    └──┬──────────┬──────────┬────┘
                                       │          │          │
                        ┌──────────────▼┐  ┌──────▼─────┐ ┌──▼─────────────┐
                        │ PostgreSQL +  │  │ MinIO (S3) │ │ Worker (jobs:  │
                        │ PostGIS       │  │ photos,    │ │ dispatch, retry│
                        └──────▲────────┘  │ audio, PDFs│ │ follow-ups,    │
                               │           └────────────┘ │ rule runs)     │
          ┌────────────────────┼─────────────────┐        └──────┬─────────┘
          │                    │                 │               │
 ┌────────┴────────┐  ┌────────┴────────┐  ┌─────┴──────────┐    │
 │ iot-ingest      │  │ ivr-gateway     │  │ weather sync   │◄───┘
 │ (MQTT → API)    │  │ (Asterisk ARI ↔ │  │ (BMD/FFWC/BAMIS│
 └────────▲────────┘  │  API webhooks)  │  │  adapters)     │
          │           └────────▲────────┘  └────────────────┘
   Mosquitto broker            │ SIP / licensed telecom trunk
          ▲                    ▼
   ESP32 stations         Farmer's button phone
```

### 3.1 Backend (FastAPI)

- Python 3.12, FastAPI, **SQLAlchemy 2.0** (typed ORM), **Alembic** migrations, **Pydantic v2** schemas, `pyjwt`, `argon2-cffi` for password hashing, and pytest with httpx for tests.
- Layout is organised by module (`app/modules/<name>/{models,schemas,service,router}.py`). Routers stay thin: services hold the logic and take an explicit `actor` so permission checks and audit logging happen in one place.
- **Auth:** a 15-minute access JWT plus a 7-day rotating refresh token stored hashed in `refresh_tokens`, and both are httpOnly, `SameSite=Lax` cookies. Logout and password change revoke refresh tokens. Logins are rate-limited.
- **RBAC + area scoping:** roles carry permissions (`farmers:read`, `cases:write`, `rules:approve`, …). Each user is attached to an area node; a user sees data in their area and everything beneath it. Farmers see only their own records. Every query goes through `scope(query, actor)`.
- **Errors:** one JSON error envelope `{error: {code, message, fields?}}` with field-level validation messages in both languages (`message_bn`, `message_en`).
- **Audit:** an `audit_logs` row on every write (actor, action, entity, entity_id, before/after diff, IP).
- **Adapters for external systems**, each with a real implementation and a clearly named simulator, chosen by environment variables:

  | Concern | Env | Real | Simulation (labelled in the UI) |
  |---|---|---|---|
  | Telephony | `IVR_PROVIDER` | `asterisk` (ARI) | `simulator`: a web keypad replays the farmer IVR menu and produces the same webhook events |
  | Weather | `WEATHER_PROVIDERS` | `bmd`, `ffwc`, `bamis` once access is granted | `manual` (officer entry, which is permanently valid) |
  | Sensors | `MQTT_URL` | Mosquitto + ESP32 | `iot-simulator` publishes realistic readings to the same broker topics |
  | TTS | `TTS_PROVIDER` | Bengali TTS service | `none`: an officer recording is required |
  | SMS OTP | `SMS_PROVIDER` | gateway | `none`: PIN login only |

  When any simulator is active, the UI shows one small "Simulation" status label in the header and on the affected records. Simulated data is stored with `source = 'simulator'` and kept out of impact reports by default.

### 3.2 Frontend (Next.js)

- Next.js 16 App Router, TypeScript (strict), **Tailwind CSS v4**, **TanStack Query** for server state, **Recharts** (Phase 8) and **react-leaflet** (Phase 4). Translations use a small built-in provider (`lib/i18n.tsx`, `messages/bn.json` + `en.json`) instead of next-intl: every screen is client-rendered behind login, so locale-prefixed routing would add complexity without benefit. Form libraries (React Hook Form + Zod) arrive with the larger forms in Phase 3.
- Route groups per role, with middleware redirecting each role to its home page:
  - `/(auth)/login`: one login page. Staff sign in with username + password; farmers with phone + PIN.
  - `/admin/*`: Super Admin and Admin (users, roles, areas, rules, analytics, maps)
  - `/officer/*`: SAAO workspace (farmers, fields, climate, advisories, clinic, lab, prescriptions, referrals, follow-ups, resources)
  - `/ivr/*`: IVR management (campaigns, recordings, call logs, keypad responses, callbacks). Officers and admins can open it.
  - `/iot/*`: stations, sensors, live and historical readings, offline alerts
  - `/specialist/*`: referral inbox (Level 2/3)
  - `/farmer/*`: Bengali-first portal with large tap targets, one task per screen and an icon + text for every action
- Typed API client generated from FastAPI's OpenAPI schema (`openapi-typescript`), so frontend and backend can't silently drift.
- Accessibility: WCAG 2.1 AA contrast, keyboard navigation, visible focus states, labels on every input, 44 px minimum touch targets in the farmer portal.

### 3.3 Roles

| Role | Scope | Main capabilities |
|---|---|---|
| `super_admin` | National | Everything; manage roles, permissions and the area tree |
| `admin` | District or upazila | Officers in their area, rule approval, analytics, maps |
| `officer` (SAAO) | Union / service area | Full care cycle, campaigns, lab records |
| `lab_technician` | Clinic | Diagnostic tests |
| `specialist` | District / national | Referral inbox, recommendations |
| `farmer` | Self | Own fields, alerts, cases, prescriptions, problem reports |

---

## 4. Database schema

PostgreSQL. Surrogate `bigint` primary keys; readable codes (`KS-00001`, `FL-00001`, `KC-0001`, `RX-00001`) come from per-type sequences and carry a unique index. Every table has `created_at`, `updated_at` and `created_by`. Deletes are soft (`deleted_at`) for farmers, fields and cases, because these are permanent health records.

**Identity and geography**
- `areas` (id, parent_id → areas, level ∈ division|district|upazila|union|service_area, code, name_bn, name_en)
- `villages` (id, area_id → areas[union], name_bn, name_en)
- `roles` (id, code, name_bn, name_en) · `permissions` (id, code) · `role_permissions` (role_id, permission_id)
- `users` (id, role_id, area_id, username unique, phone, full_name, password_hash, is_active, last_login_at)
- `refresh_tokens` (id, user_id, token_hash, expires_at, revoked_at)
- `audit_logs` (id, actor_id, action, entity, entity_id, diff jsonb, ip, at)

**Registry (M01, M02)**
- `farmers` (id, code `KS-`, user_id → users nullable, full_name, phone unique, village_id, area_id, phone_type, language, primary_crop_id, officer_id → users, ivr_consent, ivr_consent_at, gps_consent)
- `crops` (id, code, name_bn, name_en, sensitive_to_salinity bool) · `crop_varieties` (id, crop_id, name, maturity_days)
- `growth_stages` (id, crop_id nullable, code, order, name_bn, name_en)
- `fields` (id, code `FL-`, farmer_id, village_id, crop_id, variety_id, season, land_decimals, planting_date, expected_maturity (computed), stage_id, irrigation_source, soil_type, flood_exposure ∈ low|medium|high, latitude, longitude, [geom geography(Point) Phase 4])

**Climate, IoT and decisions (M03, M04, FR-12)**
- `stations` (id, code, area_id, name, latitude, longitude, status, last_seen_at, is_simulated)
- `sensors` (id, station_id, kind ∈ soil_moisture|rainfall|water_level|temperature|humidity|ec, unit, calibrated_at, calibration_due_at)
- `sensor_readings` (id, sensor_id, value, measured_at, received_at, quality ∈ ok|suspect|missing, source). This table is partitioned by month.
- `weather_alerts` (id, type, severity, area_id, source ∈ bmd|ffwc|bamis|iot|officer|simulator, valid_from, valid_to, detail, raw jsonb)
- `crop_rules` (id, code `R01`…, version, crop_id nullable, stage_ids int[], trigger jsonb, action_bn, action_en, status ∈ draft|approved|retired, approved_by, approved_at). Triggers are data, not code, so admins can manage them.
- `advisories` (id, rule_id, alert_id, status ∈ draft|approved|revised|dismissed, message_bn, approved_by, approved_at) · `advisory_fields` (advisory_id, field_id)

**IVR (M05, M09)**
- `voice_messages` (id, title, language, audio_key (S3), tts bool, duration_s, uploaded_by)
- `ivr_campaigns` (id, code, kind ∈ advisory|prescription|followup|general, advisory_id, case_id, voice_message_id, script_bn, filter jsonb, scheduled_at, max_retries, retry_interval_min, status ∈ draft|scheduled|running|completed|cancelled)
- `ivr_campaign_recipients` (campaign_id, farmer_id, status)
- `ivr_call_logs` (id, campaign_id nullable, farmer_id, direction ∈ out|in, attempt, result ∈ answered|no_answer|busy|failed|skipped_no_consent, started_at, duration_s, provider_call_id)
- `ivr_responses` (id, call_log_id, menu, digit, interpreted_as)
- `callback_requests` (id, farmer_id, call_log_id, reason, status ∈ open|done, assigned_to, resolved_at)

**Clinic (M06–M10)**
- `cases` (id, code `KC-`, farmer_id, field_id, crop_id, source ∈ clinic|ivr|portal, complaint_at, symptoms, symptom_audio_key, affected_decimals, duration_days, previous_treatment, category ∈ pest_disease|nutrient|water_stress|salinity|other, priority ∈ routine|high|urgent, status, assigned_officer_id, reopened_count)
- `case_events` (id, case_id, from_status, to_status, note, actor_id, at). This is the status history.
- `case_photos` (id, case_id, object_key, caption)
- `diagnostic_tests` (id, code `DT-`, case_id, sample_type, test_type, result_value, unit, reference_range, interpretation, tested_by, is_confirmed, referral_required, equipment_id)
- `diagnoses` (id, case_id, summary, category, is_preliminary, officer_id)
- `prescriptions` (id, code `RX-`, case_id, diagnosis_id, items jsonb [{action, dose, timing}], follow_up_days, approved_by, approved_at, pdf_key, campaign_id)
- `followups` (id, case_id, prescription_id, due_at, method ∈ ivr|field_visit, outcome ∈ solved|improving|unchanged|worse|talk_to_officer, recorded_via, recorded_at)
- `referrals` (id, case_id, level ∈ l2|l3|supporting, institution, reason, status ∈ sent|accepted|answered|closed, specialist_id, recommendation, answered_at)

**Resources (FR-14 and "agricultural resource management")**
- `resources` (id, area_id, kind ∈ equipment|lab_kit|input_supplier|machinery, name, contact, availability, notes)

**Key relationships:** area 1–N users/farmers/villages · farmer 1–N fields · field 1–N cases · case 1–N tests/diagnoses/prescriptions/follow-ups/referrals/events/photos · alert 1–N advisories N–N fields · campaign 1–N recipients/call logs · call log 1–N responses · station 1–N sensors 1–N readings.

---

## 5. Folder structure

```
krishi-surokkha/
├── apps/
│   ├── api/                    FastAPI
│   │   ├── app/
│   │   │   ├── core/           config, db, security, rbac, errors, audit, jobs
│   │   │   ├── modules/        auth, geo, users, farmers, fields, climate, decision,
│   │   │   │                   advisories, ivr, clinic, lab, prescriptions, referrals,
│   │   │   │                   followups, iot, resources, reports
│   │   │   ├── adapters/       ivr (asterisk|simulator), weather, tts, sms, storage
│   │   │   └── main.py
│   │   ├── migrations/         Alembic
│   │   ├── scripts/            seed, create_superadmin
│   │   └── tests/
│   ├── web/                    Next.js
│   │   ├── app/[locale]/(auth|admin|officer|ivr|iot|specialist|farmer)/
│   │   ├── components/         ui primitives, charts, maps, forms
│   │   ├── lib/                api client (generated), auth, i18n
│   │   └── messages/           bn.json, en.json
│   └── worker/                 job runner (uses apps/api code)
├── services/
│   ├── ivr-gateway/            Asterisk ARI client, dialplan, call flows, bangla-audio/
│   ├── iot-ingest/             MQTT subscriber → API
│   └── iot-simulator/          publishes readings for development
├── firmware/esp32/             soil-moisture, rainfall, water-level, temp-humidity
├── infra/                      docker-compose.yml, Caddyfile, mosquitto.conf, asterisk/
├── docs/                       this file, API notes, runbooks
└── .github/workflows/          CI: lint, type-check, tests, build
```

The existing `krishi-web/` (localStorage prototype) and the Flutter project remain as references only. New work goes in `krishi-surokkha/`.

---

## 6. Roadmap

Each phase ends with migrations applied, API tests passing, the UI checked at phone and desktop widths, and a short demo.

| Phase | Scope | Done when |
|---|---|---|
| **1. Foundation** | Monorepo, Docker Compose, Postgres schema for identity and geography, JWT + refresh, RBAC + area scoping, audit log, error envelope, seed data (Sunamganj sample tree), Next.js shell with Tailwind, bn/en, login, role-based redirect and layout | Each of the 6 roles logs in and lands on its own shell; scope tests pass |
| **2. Admin and officer dashboards** | Users/roles/permissions CRUD, area tree management, officer assignment, officer home (12 action tiles from the PDF), admin overview | Super admin creates an upazila admin, who creates an SAAO |
| **3. Registry** | Farmers (M01) and fields (M02), search, consent, farmer portal account (phone + PIN), Farm Health Record view | The PDF registration form works end to end, and a farmer can see their own fields |
| **4. Climate + decision engine** | Alerts (manual + adapters), rule model and editor, rule evaluation, draft → approve/revise → dismiss, risk map (PostGIS + Leaflet) | A flood alert creates R01/R02 drafts for the right fields only |
| **5. Clinic** | Cases (M06) with status history and photos, lab tests (M07), diagnoses, prescriptions (M08) with PDF, farmer portal case tracking and problem submission | A case runs from registration to prescription and can be printed |
| **6. IVR** | Voice message library (upload/record), campaigns with filters, scheduling, retries, simulator + Asterisk ARI gateway, DTMF handling, callbacks, delivery reports | An approved advisory reaches recipients; keypad 2 opens a case and 5 creates a callback |
| **7. IoT** | Stations/sensors, MQTT ingest, readings history and charts, calibration and missing-data warnings, offline alerts, sensor readings feeding rules (R03, R06) | Simulator readings show up live; a silent station raises an offline alert |
| **8. Follow-up, referrals, analytics** | Automatic follow-up calls (M09), R08 reopen, referrals (M10) with specialist inbox, resources directory, reports (donut, monthly bars, IVR, surveillance, impact) | The full Lokkhi demo (§8) passes |
| **9. Hardening and deployment** | Security review (OWASP ASVS L2 checklist), rate limits, backups, PWA offline drafts, load test, accessibility audit, Docker production deploy, runbooks | Deployed on a Linux server over TLS, and backup restore has been tested |

Phase 5 comes before IVR because the IVR keypad needs somewhere to send cases. That said, the PDF calls IVR "one of the first features", so if the competition demo is close, phases 5 and 6 can run in parallel.

---

## 7. Risks and dependencies

| # | Risk / dependency | Impact | Mitigation |
|---|---|---|---|
| R1 | **Licensed telecom access for Asterisk** (SIP trunk / BTRC rules for automated calls) | Without it there are no real calls | Simulator with the same event contract; talk to an IVR aggregator early; consent records kept from day one |
| R2 | **BMD / FFWC / BAMIS have no guaranteed public APIs** | No automatic alerts | Officer manual entry is always available; one adapter per source; store the raw payload |
| R3 | **Officers in the field have poor connectivity** (the reason the original design had SQLite) | Lost entries | PWA offline drafts with an explicit "not yet synced" state; server-side idempotency keys |
| R4 | **Rule thresholds are unvalidated** | Wrong advice reaches farmers | Rules carry versions, need admin approval, and every advisory needs officer approval. The PDF requires exactly this. |
| R5 | **Farmer data privacy** (phone numbers, GPS, land) | Legal and trust harm | Area scoping on every query, GPS only with consent, audit log, encrypted backups, least-privilege roles |
| R6 | **Bengali TTS quality** | Hard-to-understand voice messages | Officer recordings by default; TTS optional |
| R7 | **Sensor reliability** (power, calibration drift, theft) | Bad readings | Quality flags, calibration due dates, offline detection, readings never act alone (an officer approves) |
| R8 | **Feature phones can't use the portal** | Farmer portal reaches few farmers | The portal stays supplementary; IVR and the office remain the primary channel |
| R9 | **Scope** (16 FRs, 6 roles, hardware) | Slipping deadlines | Phase gates; the Lokkhi cycle is the priority path |
| R10 | Local development lacks PostGIS and Docker isn't running | Map features blocked locally | Plain lat/lng columns until Phase 4; compose file uses the PostGIS image |

---

## 8. Acceptance test: Lokkhi's cycle (PDF §20)

1. The officer registers Lokkhi and her paddy field.
2. A flood or heavy-rain alert arrives (FFWC adapter, IoT or manual entry).
3. The engine creates the R01 draft for her mature paddy.
4. The officer edits it, records a Bengali message and approves.
5. Lokkhi's button phone rings (simulator or Asterisk).
6. She presses 2, which opens an IVR-sourced case.
7. She visits the clinic and the officer opens the case.
8. The officer examines the crop and records an EC/pH screening test.
9. The officer writes a prescription (print + record).
10. The prescription is delivered as a voice call.
11. The follow-up call asks for an outcome; pressing 1 closes the case, 3 or 4 reopens it (R08).
12. The admin sees the outcome on the impact dashboard.

This becomes an automated end-to-end test (pytest for the API path, Playwright for the UI path).

## 9. Deliberately not built yet

- **FR-15 AI-assisted diagnosis (PDF Phase 3):** only a `diagnosis_suggestions` interface is reserved. Any future model must draw on verified agricultural knowledge and give the officer suggestions only, never prescriptions.
- **FR-16 Financial/livelihood support (PDF Phase 3):** covered for now by the "supporting services" referral level.
- Native mobile apps: not needed, because the responsive PWA replaces them.

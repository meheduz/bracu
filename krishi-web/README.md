# Krishi Surokkha — web MVP (Next.js)

Officer web app covering the spec's MVP care cycle (§17, §20 "Lokkhi" demo):
login → farmer + field registration → climate alert → rule engine (R01–R08)
draft advisories → officer approval → IVR campaign (simulated calls, keypad
1/2/3) → IVR problem report opens a clinic case → diagnostic tests → diagnosis
→ prescription (printable + voice IVR) → follow-up (not recovered reopens,
R08) → impact report and audit log.

```bash
npm install
npm run dev     # http://localhost:3100
npm test        # engine tests, full care cycle
```

Demo logins: `SAAO-01` / `1234` (officer), `ADMIN-01` / `0000` (admin).
Data lives in the browser's localStorage; "ডেমো রিসেট" restores sample data.

Layout: `lib/engine.ts` holds all domain logic (pure, no React, ready to port
to the FastAPI backend), `lib/store.ts` holds browser state, `components/`
holds the pages.

Not in this MVP: real backend, JWT auth, Asterisk/telecom calls, BMD/FFWC
feeds, photo upload, IoT (Phase 2).

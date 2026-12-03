# Krishi Surokkha

Web-first Agricultural Primary Care Management System for local agricultural
officers. Farmers are reached through Bengali IVR, so they do not need a
smartphone or internet connection.

## Initial MVP

- Officer web dashboard for farmer registration, crop profiles, climate risk,
  clinic cases, prescriptions, and follow-ups.
- Admin-ready navigation and reporting surface.
- IVR campaign workflow represented in the officer dashboard.
- Responsive Flutter web UI; the mobile officer app is intentionally deferred.

## Web MVP (Next.js)

The current web MVP is in `krishi-web/` — see its README.

## Run locally (Flutter prototype)

```bash
flutter pub get
flutter run -d chrome
```

The current prototype uses in-memory sample data. Backend persistence,
authentication, and live IVR/provider integrations are the next implementation
phase.

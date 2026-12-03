"""Permission catalogue and default role grants. Seeded into the database;
super admins can change role grants later (Phase 2)."""

PERMISSIONS: dict[str, str] = {
    "areas:read": "View service areas",
    "areas:write": "Manage districts, upazilas, unions and service areas",
    "users:read": "View user accounts",
    "users:write": "Create and edit user accounts",
    "roles:write": "Change role permissions",
    "farmers:read": "View farmer records",
    "farmers:write": "Register and edit farmers and fields",
    "climate:read": "View climate alerts and readings",
    "climate:write": "Record climate alerts and observations",
    "rules:read": "View crop decision rules",
    "rules:approve": "Create and approve crop decision rules",
    "advisories:approve": "Approve or revise advisories",
    "ivr:read": "View IVR campaigns and call logs",
    "ivr:write": "Create and run IVR campaigns",
    "cases:read": "View clinic cases",
    "cases:write": "Register and manage clinic cases",
    "lab:write": "Record diagnostic test results",
    "prescriptions:write": "Issue prescriptions",
    "referrals:read": "View referrals",
    "referrals:answer": "Answer referrals as a specialist",
    "iot:read": "View sensor stations and readings",
    "iot:write": "Manage sensor stations",
    "resources:write": "Manage the resource directory",
    "reports:read": "View analytics and reports",
    "audit:read": "View the audit log",
    "self:read": "Farmer: view own records",
    "self:report": "Farmer: submit a problem",
}

_ALL = set(PERMISSIONS)
_OFFICER = {
    "areas:read", "farmers:read", "farmers:write", "climate:read", "climate:write", "rules:read",
    "advisories:approve", "ivr:read", "ivr:write", "cases:read", "cases:write", "lab:write",
    "prescriptions:write", "referrals:read", "iot:read", "resources:write", "reports:read",
}

# Order matters: a user may only create users whose role rank is below their own.
ROLES: dict[str, dict] = {
    "super_admin": {"rank": 100, "bn": "সুপার অ্যাডমিন", "en": "Super admin", "perms": _ALL},
    "admin": {"rank": 80, "bn": "প্রশাসক", "en": "Administrator", "perms": _ALL - {"roles:write"}},
    "specialist": {"rank": 60, "bn": "বিশেষজ্ঞ", "en": "Specialist", "perms": {"areas:read", "farmers:read", "cases:read", "referrals:read", "referrals:answer", "climate:read", "rules:read", "reports:read"}},
    "officer": {"rank": 50, "bn": "উপসহকারী কৃষি কর্মকর্তা", "en": "Agricultural officer", "perms": _OFFICER},
    "lab_technician": {"rank": 40, "bn": "ল্যাব টেকনিশিয়ান", "en": "Lab technician", "perms": {"areas:read", "cases:read", "lab:write"}},
    "farmer": {"rank": 10, "bn": "কৃষক", "en": "Farmer", "perms": {"self:read", "self:report"}},
}

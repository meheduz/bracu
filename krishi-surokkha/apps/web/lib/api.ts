// Thin fetch wrapper for the FastAPI backend. Cookies carry auth; on 401 it
// tries one silent refresh, then gives up so the app can send the user to login.

export type ApiErrorBody = { code: string; message_bn: string; message_en: string; fields?: Record<string, string>; fields_bn?: Record<string, string> };

export class ApiError extends Error {
  constructor(public status: number, public body: ApiErrorBody) {
    super(body.message_en);
  }
  message_for(locale: 'bn' | 'en') {
    return locale === 'bn' ? this.body.message_bn : this.body.message_en;
  }
  /** Field-level message in the current language, if the API flagged that field. */
  field(name: string, locale: 'bn' | 'en') {
    return (locale === 'bn' ? this.body.fields_bn : this.body.fields)?.[name];
  }
}

let refreshing: Promise<boolean> | null = null;
const refresh = () =>
  (refreshing ??= fetch('/api/auth/refresh', { method: 'POST', credentials: 'same-origin' })
    .then((r) => r.ok)
    .finally(() => { refreshing = null; }));

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}, retry = true): Promise<T> {
  const { json, ...rest } = init;
  const res = await fetch(`/api${path}`, {
    credentials: 'same-origin',
    ...rest,
    headers: { ...(json !== undefined ? { 'content-type': 'application/json' } : {}), ...rest.headers },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  if (res.status === 401 && retry && !path.startsWith('/auth/')) {
    if (await refresh()) return api<T>(path, init, false);
  }
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new ApiError(res.status, data?.error ?? { code: 'network', message_bn: 'সার্ভারে সংযোগ করা যায়নি।', message_en: 'Could not reach the server.' });
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export type Me = {
  id: number; username: string; full_name: string; role: Role; role_name_bn: string; role_name_en: string;
  language: 'bn' | 'en'; area: { id: number; level: string; name_bn: string; name_en: string } | null; permissions: string[]; must_change_password: boolean;
};
export type Role = 'super_admin' | 'admin' | 'specialist' | 'officer' | 'lab_technician' | 'farmer';
export type Area = { id: number; parent_id: number | null; level: AreaLevel; code: string; name_bn: string; name_en: string };
export type AreaLevel = 'division' | 'district' | 'upazila' | 'union' | 'service_area';
export type UserRow = {
  id: number; username: string; full_name: string; phone: string | null; email: string | null; role: Role; area_id: number | null;
  is_active: boolean; language: 'bn' | 'en'; last_login_at: string | null; must_change_password: boolean;
};
export type Village = { id: number; area_id: number; name_bn: string; name_en: string };
export type RoleInfo = { code: Role; rank: number; name_bn: string; name_en: string; permissions: string[] };
export type Permission = { code: string; description: string };
export type AuditRow = { id: number; at: string; actor_id: number | null; actor_name: string | null; action: string; entity: string; entity_id: string | null; diff: Record<string, unknown> | null; ip: string | null };
export type Overview = {
  users_by_role: Partial<Record<Role, number>>; inactive_users: number; never_logged_in: number; active_last_7_days: number;
  areas_by_level: Partial<Record<AreaLevel, number>>; villages: number; officers_without_area: number;
};

export type Named = { id: number; name_bn: string; name_en: string };
export type Crop = Named & { code: string; varieties: { id: number; name: string; maturity_days: number | null }[]; stages: (Named & { code: string; position: number })[] };
export type FieldRow = {
  id: number; code: string; farmer_id: number; village: Named; crop: Named; variety: string | null; variety_id: number | null; season: string;
  land_decimals: number; planting_date: string | null; expected_maturity: string | null; stage: (Named & { code: string }) | null;
  irrigation_source: string | null; soil_type: string | null; flood_exposure: string; latitude: number | null; longitude: number | null;
};
export type Farmer = {
  id: number; code: string; full_name: string; phone: string; village: Named; phone_type: 'feature' | 'smart'; language: 'bn' | 'en';
  primary_crop: Named | null; officer: { id: number; full_name: string }; ivr_consent: boolean; ivr_consent_at: string | null; gps_consent: boolean;
  has_portal: boolean; portal_active: boolean; field_count: number; created_at: string;
};
export type FarmerDetail = Farmer & { location: Named[]; fields: FieldRow[] };
export type FarmerPage = { items: Farmer[]; total: number };

export const ALERT_TYPES = ['flood', 'heavy_rain', 'heat', 'cold', 'drought', 'low_soil_moisture', 'saturated_soil', 'salinity', 'cyclone', 'disease_risk'] as const;
export const SEVERITIES = ['watch', 'warning', 'severe'] as const;
export type AlertType = (typeof ALERT_TYPES)[number];
export type Severity = (typeof SEVERITIES)[number];
export type WeatherAlert = {
  id: number; code: string; type: AlertType; severity: Severity; area: Named; source: string; valid_from: string; valid_to: string | null;
  detail: string | null; value: number | null; unit: string | null; cancelled_at: string | null; active: boolean; created_at: string; advisories: number;
};
export type Trigger = { alert_types: AlertType[]; min_severity: Severity; flood_exposure?: string[]; salinity_sensitive?: boolean; also_active?: AlertType[] };
export type Rule = {
  id: number; code: string; version: number; title_bn: string; title_en: string; crop: Named | null; stage_codes: string[]; trigger: Trigger;
  action_bn: string; action_en: string; status: 'draft' | 'approved' | 'retired'; approved_at: string | null; approved_by: string | null; created_at: string;
};
export type AdvisoryStatus = 'draft' | 'approved' | 'revised' | 'dismissed';
export type Advisory = {
  id: number; code: string; status: AdvisoryStatus; message_bn: string; original_bn: string; note: string | null; simulated: boolean; rule: Rule;
  alert: WeatherAlert; officer: string; field_count: number; farmer_count: number; reachable: number; decided_by: string | null; decided_at: string | null; created_at: string;
};
export type AdvisoryDetail = Advisory & {
  fields: { id: number; code: string; crop: Named; stage: Named | null; land_decimals: number; village: Named; farmer_id: number; farmer_code: string; farmer_name: string; phone: string; ivr_consent: boolean }[];
};

export const CASE_STATUSES = ['registered', 'examination', 'testing', 'diagnosed', 'treated', 'follow_up', 'recovered', 'referred'] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];
export const PRIORITIES = ['urgent', 'high', 'routine'] as const;
export const CATEGORIES = ['pest_disease', 'nutrient', 'water_stress', 'salinity', 'other'] as const;
export const SAMPLES = ['soil', 'water', 'plant', 'seed', 'insect', 'other'] as const;
export type CaseRow = {
  id: number; code: string; farmer: { id: number; code: string; full_name: string; phone: string }; village: Named; field: { id: number; code: string } | null;
  crop: Named | null; source: 'clinic' | 'ivr' | 'portal'; complaint_at: string; symptoms: string; priority: (typeof PRIORITIES)[number];
  category: (typeof CATEGORIES)[number] | null; status: CaseStatus; officer: string; reopened_count: number; created_at: string; updated_at: string;
};
export type LabTest = { id: number; code: string; sample_type: string; test_type: string; result_value: string | null; unit: string | null; reference_range: string | null; interpretation: string | null; confirmed: boolean; referral_required: boolean; tested_by: string | null; created_at: string };
export type Diagnosis = { id: number; summary: string; category: string; preliminary: boolean; officer: string | null; created_at: string };
export type RxItem = { action: string; dose?: string | null; timing?: string | null };
export type Prescription = { id: number; code: string; diagnosis: Diagnosis; items: RxItem[]; follow_up_days: number | null; follow_up_due: string | null; voice_bn: string | null; approved_by: string; approved_at: string };
export type CaseDetail = CaseRow & {
  affected_decimals: number | null; duration_days: number | null; previous_treatment: string | null; history: string | null; examination: string | null;
  allowed_next: CaseStatus[]; events: { from_status: string | null; to_status: CaseStatus; note: string | null; actor: string | null; at: string }[];
  recordings: { id: number; url: string; caption: string | null; at: string }[]; photos: { id: number; url: string; caption: string | null; at: string }[]; tests: LabTest[]; diagnoses: Diagnosis[]; prescriptions: Prescription[];
};
export type CasePage = { items: CaseRow[]; total: number };

/** Multipart upload through the same auth/refresh path as api(). */
export const upload = <T,>(path: string, form: FormData) => api<T>(path, { method: 'POST', body: form });

export type Voice = { id: number; title: string; language: string; duration_s: number | null; url: string; uploaded_by: string | null; created_at: string };
export type CampaignCounts = { total: number; no_consent: number; pending: number; calling: number; answered: number; unreached: number; cancelled: number };
export type Campaign = {
  id: number; code: string; title: string; kind: 'advisory' | 'prescription' | 'followup' | 'general'; status: 'draft' | 'scheduled' | 'running' | 'completed' | 'cancelled';
  script_bn: string; voice: Voice | null; advisory_id: number | null; prescription_id: number | null; filter: { village_ids: number[]; crop_ids: number[]; stage_codes: string[] } | null;
  scheduled_at: string | null; max_retries: number; retry_interval_min: number; provider: string | null; created_by: string | null;
  launched_at: string | null; completed_at: string | null; created_at: string; counts: CampaignCounts;
};
export type CampaignDetail = Campaign & {
  recipients: { farmer_id: number; farmer_code: string; farmer_name: string; phone: string; status: string; attempts: number; last_result: string | null; next_attempt_at: string | null; responses: string[] }[];
};
export type CallLog = {
  id: number; campaign_id: number | null; campaign_code: string | null; farmer_id: number; farmer_name: string; phone: string; direction: 'out' | 'in'; attempt: number;
  result: string; provider: string; started_at: string; answered_at: string | null; ended_at: string | null; script_bn: string | null; voice_url: string | null;
  responses: { digit: string; meaning: string; case_id: number | null; callback_id: number | null; at: string }[];
};
export type Callback = { id: number; farmer_id: number; farmer_code: string; farmer_name: string; phone: string; reason: string; status: 'open' | 'done'; assigned_to: string; note: string | null; simulated: boolean; created_at: string; resolved_at: string | null };

export type SensorKind = 'soil_moisture' | 'rainfall' | 'water_level' | 'temperature' | 'humidity' | 'ec';
export type StationEvent = { id: number; station_id: number; station_code: string; station_name: string; sensor_id: number | null; sensor_kind: SensorKind | null; kind: 'offline' | 'missing_data' | 'calibration_due' | 'out_of_range'; detail: string | null; opened_at: string; closed_at: string | null };
export type Sensor = { id: number; kind: SensorKind; unit: string; valid_min: number | null; valid_max: number | null; low_threshold: number | null; high_threshold: number | null; calibrated_at: string | null; calibration_due_at: string | null; active: boolean; latest: { value: number | null; measured_at: string; quality: 'ok' | 'suspect' | 'missing' } | null };
export type Station = { id: number; code: string; name: string; area: { id: number; name_bn: string; name_en: string }; latitude: number | null; longitude: number | null; status: 'pending' | 'online' | 'offline' | 'maintenance'; last_seen_at: string | null; interval_seconds: number; is_simulated: boolean; sim_paused: boolean; sensors: Sensor[]; open_events: StationEvent[] };
export type ReadingPoint = { t: string; v: number | null; q: 'ok' | 'suspect' | 'missing' };

export type Outcome = 'solved' | 'improving' | 'unchanged' | 'worse' | 'talk_to_officer';
export type FollowUp = { id: number; case_id: number; case_code: string; case_status: string; farmer_id: number; farmer_name: string; farmer_phone: string; due_at: string; method: 'ivr' | 'field_visit'; status: 'scheduled' | 'calling' | 'done' | 'missed' | 'cancelled'; outcome: Outcome | null; recorded_via: 'ivr' | 'officer' | null; recorded_at: string | null; recorded_by: string | null; note: string | null; overdue: boolean };
export type ReferralLevel = 'l1' | 'l2' | 'l3' | 'supporting';
export type Referral = { id: number; code: string; case_id: number; case_code: string; case_status: string; farmer_name: string; crop: { id: number; name_bn: string; name_en: string } | null; area: { id: number; name_bn: string; name_en: string }; level: ReferralLevel; institution: string; reason: string; status: 'sent' | 'accepted' | 'answered' | 'closed'; specialist: string | null; recommendation: string | null; created_by: string | null; created_at: string; accepted_at: string | null; answered_at: string | null; closed_at: string | null; close_note: string | null };
export type ResourceKind = 'equipment' | 'lab_kit' | 'input_supplier' | 'machinery';
export type Resource = { id: number; area_id: number; area: { id: number; name_bn: string; name_en: string }; kind: ResourceKind; name: string; contact: string | null; availability: 'available' | 'limited' | 'unavailable'; notes: string | null; updated_at: string };
export type Analytics = {
  cases_by_category: Record<string, number>;
  monthly: { month: string; registered: number; resolved: number }[];
  ivr: { placed: number; answered: number; answer_rate: number | null; no_consent: number; by_kind: Record<string, Record<string, number>>; keypad: Record<string, number>; inbound: number; callbacks_open: number };
  followups: { outcomes: Partial<Record<Outcome, number>>; open: number; overdue: number };
  referrals: { by_status: Record<string, number>; by_level: Record<string, number>; overdue: number; avg_answer_hours: number | null };
  impact: { farmers: number; fields: number; advisories_approved: number; advisories_pending: number; farmers_reached: number; cases: number; ivr_cases: number; recovered: number; recovery_rate: number | null; reopened: number; avg_days_to_recover: number | null };
  surveillance: { village: { id: number; name_bn: string; name_en: string }; category: string; cases: number; usual: number }[];
};
export type RiskMap = {
  villages: { id: number; name_bn: string; name_en: string; lat: number; lon: number; farmers: number; open_cases: number; cases_30d: number; risk: 'low' | 'medium' | 'high'; alerts: { code: string; type: string; severity: string; source: string }[] }[];
  stations: { id: number; code: string; name: string; lat: number; lon: number; status: string }[];
};

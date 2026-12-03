// Mirrors the spec's relational tables (farmers, fields, weather_alerts,
// advisories, ivr_campaigns, ivr_call_logs, cases, diagnostic_tests,
// prescriptions, referrals, followups, audit_logs) so it can move to the
// FastAPI + PostgreSQL backend without reshaping.

export type Officer = { id: string; name: string; role: string; area: string; pin: string; admin?: boolean };

export type Farmer = { id: string; name: string; phone: string; village: string; consent: boolean; officerId: string };

export type FieldPlot = {
  id: string; farmerId: string; crop: string; variety: string; season: string;
  landDecimals: number; stage: string; irrigation: string; soil: string; floodExposure: string;
};

export type AlertType = 'flood' | 'heavy_rain' | 'heat' | 'low_moisture' | 'salinity' | 'disease_weather';
export type ClimateAlert = { id: string; type: AlertType; village: string; source: string; detail: string; at: string };

export type Advisory = {
  id: string; ruleId: string; alertId: string; title: string; action: string;
  fieldIds: string[]; status: 'draft' | 'approved' | 'dismissed'; message: string;
};

export type CallLog = { farmerId: string; result: 'answered' | 'unanswered' | 'failed'; attempts: number; dtmf?: '1' | '2' | '3' };

export type Campaign = {
  id: string; title: string; script: string; kind: 'advisory' | 'prescription' | 'followup' | 'general';
  recipientIds: string[]; schedule: string; status: 'scheduled' | 'completed'; logs: CallLog[]; caseId?: string;
};

export type DiagnosticTest = {
  id: string; sample: string; test: string; result: string; unit: string; range: string;
  interpretation: string; confirmed: boolean; referral: boolean;
};

export type FollowUp = { id: string; due: string; method: string; outcome?: 'recovered' | 'improving' | 'not_recovered' };

export type CaseStatus = 'registered' | 'examined' | 'diagnosed' | 'followup' | 'referred' | 'closed';

export type FarmCase = {
  id: string; farmerId: string; fieldId: string; issue: string; symptoms: string;
  priority: 'সাধারণ' | 'উচ্চ' | 'জরুরি'; date: string; source: 'clinic' | 'ivr'; status: CaseStatus;
  durationDays: number; affectedDecimals: number; previousTreatment: string;
  diagnosis: string; prescription: string; referral: string; reopened: number;
  tests: DiagnosticTest[]; followups: FollowUp[];
};

export type AuditEntry = { at: string; officer: string; action: string };

export type State = {
  farmers: Farmer[]; fields: FieldPlot[]; alerts: ClimateAlert[]; advisories: Advisory[];
  campaigns: Campaign[]; cases: FarmCase[]; audit: AuditEntry[];
};

export const caseStatusLabel: Record<CaseStatus, string> = {
  registered: 'নিবন্ধিত', examined: 'পরীক্ষাধীন', diagnosed: 'রোগ নির্ণীত',
  followup: 'ফলো-আপ বাকি', referred: 'রেফার করা', closed: 'সমাধান হয়েছে',
};

export const alertTypeLabel: Record<AlertType, string> = {
  flood: 'বন্যা সতর্কতা', heavy_rain: 'ভারী বৃষ্টি', heat: 'তাপপ্রবাহ',
  low_moisture: 'মাটির আর্দ্রতা কম', salinity: 'লবণাক্ততা বৃদ্ধি', disease_weather: 'রোগ-অনুকূল আবহাওয়া',
};

export const outcomeLabel = { recovered: 'সেরে উঠেছে', improving: 'উন্নতি হচ্ছে', not_recovered: 'সারেনি' } as const;

export const growthStages = ['বীজতলা', 'কুশি', 'ফুল আসা', 'দানা পুষ্ট', 'পরিপক্বতা'];
export const crops = ['ধান', 'ভুট্টা', 'গম', 'পাট', 'সবজি'];
export const seasons = ['বোরো', 'আমন', 'আউশ', 'রবি', 'খরিফ'];

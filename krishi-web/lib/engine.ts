// Domain logic: every action mutates a State draft. No React here, so it is
// unit-testable with `node --test` and portable to the backend later.
import type {
  AlertType, Advisory, Campaign, CallLog, ClimateAlert, DiagnosticTest, FarmCase, Farmer, FieldPlot, FollowUp, Officer, State,
} from './types.ts';

/** Demo accounts. Prototype only: production uses POST /auth/login with JWT + roles. */
export const demoOfficers: Officer[] = [
  { id: 'SAAO-01', name: 'সালমা আক্তার', role: 'উপসহকারী কৃষি কর্মকর্তা', area: 'চরপাড়া ব্লক', pin: '1234' },
  { id: 'ADMIN-01', name: 'উপজেলা প্রশাসক', role: 'প্রশাসক', area: 'উপজেলা', pin: '0000', admin: true },
];

export function login(id: string, pin: string): Officer | null {
  return demoOfficers.find((o) => o.id.toLowerCase() === id.trim().toLowerCase() && o.pin === pin.trim()) ?? null;
}

const pad = (n: number) => String(n).padStart(2, '0');
export const now = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const inDays = (n: number) => { const d = new Date(Date.now() + n * 864e5); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const nextId = (prefix: string, count: number, width: number) => `${prefix}-${String(count + 1).padStart(width, '0')}`;

export const emptyState = (): State => ({ farmers: [], fields: [], alerts: [], advisories: [], campaigns: [], cases: [], audit: [] });

export function log(s: State, officer: string, action: string) {
  s.audit.unshift({ at: now(), officer, action });
  if (s.audit.length > 300) s.audit.pop();
}

// ---------- registry (FR-02, FR-03) ----------
export function addFarmer(s: State, f: Omit<Farmer, 'id'>): Farmer {
  const farmer = { ...f, id: nextId('KS', s.farmers.length, 5) };
  s.farmers.unshift(farmer);
  log(s, f.officerId, `কৃষক নিবন্ধন ${farmer.id}`);
  return farmer;
}

export function addField(s: State, f: Omit<FieldPlot, 'id'>, officer = '-'): FieldPlot {
  const plot = { ...f, id: nextId('FL', s.fields.length, 5) };
  s.fields.push(plot);
  log(s, officer, `জমি নিবন্ধন ${plot.id} (${f.farmerId})`);
  return plot;
}

// ---------- decision engine (FR-04, FR-05) ----------
export type RuleHit = { ruleId: string; title: string; action: string; fieldIds: string[] };

/** Rules R01–R07 from spec Module 04 (R08 runs in recordFollowUp). Thresholds
 *  are placeholders to be validated by specialists; output is always a draft. */
export function evaluateRules(alert: { type: AlertType; village: string }, fields: FieldPlot[], farmers: Farmer[]): RuleHit[] {
  const village = new Map(farmers.map((f) => [f.id, f.village]));
  const local = fields.filter((f) => village.get(f.farmerId) === alert.village);
  const hits: RuleHit[] = [];
  const add = (ruleId: string, title: string, action: string, test: (f: FieldPlot) => boolean) => {
    const ids = local.filter(test).map((f) => f.id);
    if (ids.length) hits.push({ ruleId, title, action, fieldIds: ids });
  };
  const paddy = (f: FieldPlot) => f.crop === 'ধান';
  switch (alert.type) {
    case 'flood':
      add('R01', 'বন্যা সতর্কতা + পরিপক্ব ধান', 'নিরাপদ আগাম কাটাইয়ের প্রস্তুতি মূল্যায়ন করুন', (f) => paddy(f) && f.stage === 'পরিপক্বতা');
      add('R02', 'বন্যা সতর্কতা + অপরিপক্ব ধান', 'পানি নিষ্কাশন ও বন্যা সুরক্ষার ব্যবস্থা মূল্যায়ন করুন', (f) => paddy(f) && f.stage !== 'পরিপক্বতা');
      break;
    case 'low_moisture':
      add('R03', 'কম আর্দ্রতা + ভুট্টায় ফুল', 'সেচের প্রয়োজনীয়তা অগ্রাধিকার ভিত্তিতে মূল্যায়ন করুন', (f) => f.crop === 'ভুট্টা' && f.stage === 'ফুল আসা');
      break;
    case 'heat':
      add('R04', 'তাপপ্রবাহ + গমের দানা পুষ্ট', 'আর্দ্রতা ও তাপ-চাপ ব্যবস্থাপনা পর্যালোচনা করুন', (f) => f.crop === 'গম' && f.stage === 'দানা পুষ্ট');
      break;
    case 'salinity':
      add('R05', 'লবণাক্ততা + সংবেদনশীল ফসল', 'নিশ্চিতকরণের জন্য মাটি/পানি পরীক্ষা করুন', (f) => paddy(f) || f.crop === 'সবজি');
      break;
    case 'heavy_rain':
      add('R01', 'ভারী বৃষ্টি + পরিপক্ব ধান', 'নিরাপদ আগাম কাটাইয়ের প্রস্তুতি মূল্যায়ন করুন', (f) => paddy(f) && f.stage === 'পরিপক্বতা');
      add('R06', 'ভারী বৃষ্টি + জলাবদ্ধ ঝুঁকির মাটি', 'নিষ্কাশন পর্যালোচনা করুন ও অপ্রয়োজনীয় সেচ বন্ধ রাখুন', (f) => f.floodExposure === 'উচ্চ');
      break;
    case 'disease_weather':
      add('R07', 'রোগ-অনুকূল আবহাওয়া', 'ফসল পরীক্ষা করার পরামর্শ দিন', () => true);
      break;
  }
  return hits;
}

export function addAlert(s: State, a: Omit<ClimateAlert, 'id' | 'at'>, officer: string): { alert: ClimateAlert; advisories: Advisory[] } {
  const alert = { ...a, id: nextId('WA', s.alerts.length, 4), at: now() };
  s.alerts.unshift(alert);
  const created = evaluateRules(alert, s.fields, s.farmers).map((h, i): Advisory => ({
    id: nextId('AD', s.advisories.length + i, 4), alertId: alert.id, status: 'draft', message: '', ...h,
  }));
  s.advisories.unshift(...created.reverse());
  log(s, officer, `জলবায়ু সতর্কতা ${alert.id} · ${created.length}টি খসড়া পরামর্শ`);
  return { alert, advisories: created };
}

export function approveAdvisory(s: State, advisoryId: string, message: string, schedule: string, officer: string): Campaign {
  const a = s.advisories.find((x) => x.id === advisoryId)!;
  a.status = 'approved';
  a.message = message;
  const recipients = [...new Set(a.fieldIds.map((id) => s.fields.find((f) => f.id === id)?.farmerId).filter(Boolean) as string[])];
  log(s, officer, `পরামর্শ অনুমোদন ${a.id} (${a.ruleId})`);
  return createCampaign(s, { title: a.title, script: message, recipientIds: recipients, schedule, kind: 'advisory' }, officer);
}

// ---------- IVR (FR-06, FR-07) ----------
export function filterRecipients(s: State, q: { village?: string; crop?: string; stage?: string }): Farmer[] {
  return s.farmers.filter((f) => {
    if (q.village && f.village !== q.village) return false;
    if (!q.crop && !q.stage) return true;
    return s.fields.some((p) => p.farmerId === f.id && (!q.crop || p.crop === q.crop) && (!q.stage || p.stage === q.stage));
  });
}

export function createCampaign(s: State, c: Pick<Campaign, 'title' | 'script' | 'recipientIds' | 'schedule' | 'kind' | 'caseId'>, officer: string): Campaign {
  const campaign: Campaign = { ...c, id: nextId('IVR', s.campaigns.length, 4), status: 'scheduled', logs: [] };
  s.campaigns.unshift(campaign);
  log(s, officer, `IVR ক্যাম্পেইন ${campaign.id} · ${c.recipientIds.length} জন`);
  return campaign;
}

const hash = (str: string) => [...str].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) | 0, 7);

/** Simulated dialer (real calls need Asterisk + licensed telecom). Same outputs:
 *  answered / unanswered / failed, one retry, consent respected. */
export function runCampaign(s: State, campaignId: string, officer: string) {
  const c = s.campaigns.find((x) => x.id === campaignId)!;
  c.logs = c.recipientIds.map((id): CallLog => {
    const f = s.farmers.find((x) => x.id === id);
    if (!f || !f.consent) return { farmerId: id, result: 'failed', attempts: 0 };
    const roll = Math.abs(hash(id + c.id)) % 10;
    if (roll < 8) return { farmerId: id, result: 'answered', attempts: 1 };
    return { farmerId: id, result: roll === 8 ? 'answered' : 'unanswered', attempts: 2 };
  });
  c.status = 'completed';
  log(s, officer, `IVR কল সম্পন্ন ${c.id} · ${c.logs.filter((l) => l.result === 'answered').length}/${c.logs.length} উত্তর`);
}

/** Farmer keypad: 1 = understood, 2 = report problem (opens IVR case), 3 = callback. */
export function recordDtmf(s: State, campaignId: string, farmerId: string, key: '1' | '2' | '3', officer: string): FarmCase | null {
  const c = s.campaigns.find((x) => x.id === campaignId)!;
  const l = c.logs.find((x) => x.farmerId === farmerId)!;
  l.dtmf = key;
  l.result = 'answered';
  if (key === '3') log(s, officer, `কলব্যাক অনুরোধ ${farmerId}`);
  if (key !== '2') return null;
  const field = s.fields.find((f) => f.farmerId === farmerId);
  return openCase(s, {
    farmerId, fieldId: field?.id ?? '', issue: 'IVR-এ সমস্যা জানিয়েছেন', priority: 'উচ্চ', source: 'ivr',
    symptoms: `কৃষক কিপ্যাডে ২ চেপে সমস্যা জানিয়েছেন (${c.id})। ক্লিনিকে পরীক্ষা প্রয়োজন।`,
  }, officer);
}

// ---------- clinic (FR-08, FR-09, FR-11) ----------
export function openCase(
  s: State,
  c: Pick<FarmCase, 'farmerId' | 'fieldId' | 'issue' | 'symptoms' | 'priority'> & Partial<Pick<FarmCase, 'source' | 'durationDays' | 'affectedDecimals' | 'previousTreatment'>>,
  officer: string,
): FarmCase {
  const kase: FarmCase = {
    source: 'clinic', durationDays: 0, affectedDecimals: 0, previousTreatment: '', ...c,
    id: nextId('KC', s.cases.length, 4), date: now(), status: 'registered',
    diagnosis: '', prescription: '', referral: '', reopened: 0, tests: [], followups: [],
  };
  s.cases.unshift(kase);
  log(s, officer, `কেস খোলা ${kase.id} (${c.farmerId})`);
  return kase;
}

const findCase = (s: State, id: string) => s.cases.find((c) => c.id === id)!;

export function addTest(s: State, caseId: string, t: Omit<DiagnosticTest, 'id'>, officer: string) {
  const c = findCase(s, caseId);
  const id = nextId('DT', s.cases.reduce((n, x) => n + x.tests.length, 0), 4);
  c.tests.push({ ...t, id });
  if (c.status === 'registered') c.status = 'examined';
  log(s, officer, `পরীক্ষা ${id} → ${c.id}`);
}

export function setDiagnosis(s: State, caseId: string, diagnosis: string, officer: string) {
  const c = findCase(s, caseId);
  c.diagnosis = diagnosis;
  c.status = 'diagnosed';
  log(s, officer, `রোগ নির্ণয় ${c.id}`);
}

const addFollowUp = (c: FarmCase, days: number, method: string) =>
  c.followups.push({ id: `${c.id}-F${c.followups.length + 1}`, due: inDays(days), method });

/** Prescription → printable record + Bengali voice IVR to the farmer + follow-up scheduled (FR-09, FR-10). */
export function prescribe(s: State, caseId: string, text: string, followupDays: number, officer: string): Campaign {
  const c = findCase(s, caseId);
  c.prescription = text;
  c.status = 'followup';
  addFollowUp(c, followupDays, 'IVR');
  log(s, officer, `প্রেসক্রিপশন ${c.id}`);
  return createCampaign(s, { title: `প্রেসক্রিপশন · ${c.id}`, script: text, recipientIds: [c.farmerId], schedule: 'আজ, বিকেল ৪:০০', kind: 'prescription', caseId: c.id }, officer);
}

/** R08: persistent symptoms after treatment → reopen and escalate. */
export function recordFollowUp(s: State, caseId: string, followupId: string, outcome: NonNullable<FollowUp['outcome']>, officer: string) {
  const c = findCase(s, caseId);
  c.followups.find((f) => f.id === followupId)!.outcome = outcome;
  if (outcome === 'recovered') c.status = 'closed';
  if (outcome === 'improving') addFollowUp(c, 7, 'IVR');
  if (outcome === 'not_recovered') {
    c.reopened += 1;
    c.status = 'examined';
    if (c.priority === 'সাধারণ') c.priority = 'উচ্চ';
    addFollowUp(c, 3, 'মাঠ পরিদর্শন');
  }
  log(s, officer, `ফলো-আপ ${followupId} → ${outcome}`);
}

export function scheduleFollowUpCall(s: State, caseId: string, officer: string): Campaign {
  const c = findCase(s, caseId);
  return createCampaign(s, {
    title: `ফলো-আপ কল · ${c.id}`, kind: 'followup', caseId: c.id, recipientIds: [c.farmerId], schedule: 'আজ',
    script: 'আপনার ফসলের অবস্থা জানাতে: সেরে উঠলে ১, উন্নতি হলে ২, না সারলে ৩ চাপুন।',
  }, officer);
}

export function refer(s: State, caseId: string, level: string, reason: string, officer: string) {
  const c = findCase(s, caseId);
  c.referral = `${level} · ${reason}`;
  c.status = 'referred';
  log(s, officer, `রেফার ${c.id} → ${level}`);
}

export function closeCase(s: State, caseId: string, officer: string) {
  findCase(s, caseId).status = 'closed';
  log(s, officer, `কেস বন্ধ ${caseId}`);
}

export const pendingFollowUps = (s: State) =>
  s.cases.filter((c) => c.status !== 'closed').flatMap((c) => c.followups.filter((f) => !f.outcome).map((f) => ({ c, f })));

// ---------- reports ----------
export function impact(s: State) {
  const calls = s.campaigns.flatMap((c) => c.logs);
  const answered = calls.filter((l) => l.result === 'answered').length;
  const closed = s.cases.filter((c) => c.status === 'closed').length;
  const assessed = s.cases.filter((c) => c.followups.some((f) => f.outcome)).length;
  return {
    farmers: s.farmers.length, fields: s.fields.length, alerts: s.alerts.length,
    approved: s.advisories.filter((a) => a.status === 'approved').length,
    calls: calls.length, reach: calls.length ? Math.round((answered * 100) / calls.length) : 0,
    cases: s.cases.length, ivrCases: s.cases.filter((c) => c.source === 'ivr').length,
    closed, referred: s.cases.filter((c) => c.status === 'referred').length,
    recovery: assessed ? Math.round((closed * 100) / assessed) : 0,
  };
}

// ---------- seed ----------
export function seed(): State {
  const s = emptyState();
  const o = 'SAAO-01';
  const karim = addFarmer(s, { name: 'আব্দুল করিম', phone: '01819445522', village: 'নয়াবাজার', consent: true, officerId: o });
  addField(s, { farmerId: karim.id, crop: 'ভুট্টা', variety: 'বারি ভুট্টা-৯', season: 'রবি', landDecimals: 120, stage: 'ফুল আসা', irrigation: 'অগভীর নলকূপ', soil: 'বেলে দোআঁশ', floodExposure: 'নিম্ন' });
  const rahima = addFarmer(s, { name: 'রহিমা খাতুন', phone: '01922703344', village: 'চরপাড়া', consent: true, officerId: o });
  addField(s, { farmerId: rahima.id, crop: 'ধান', variety: 'BRRI dhan89', season: 'বোরো', landDecimals: 75, stage: 'কুশি', irrigation: 'কমিউনিটি খাল', soil: 'এঁটেল দোআঁশ', floodExposure: 'উচ্চ' });
  const jamal = addFarmer(s, { name: 'জামাল উদ্দিন', phone: '01711223344', village: 'চরপাড়া', consent: true, officerId: o });
  addField(s, { farmerId: jamal.id, crop: 'ধান', variety: 'BRRI dhan28', season: 'বোরো', landDecimals: 60, stage: 'পরিপক্বতা', irrigation: 'কমিউনিটি খাল', soil: 'এঁটেল দোআঁশ', floodExposure: 'উচ্চ' });
  s.audit = [];
  return s;
}

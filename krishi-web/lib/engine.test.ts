import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from './engine.ts';

const O = 'SAAO-01';

test('login accepts demo officer and rejects wrong pin', () => {
  assert.equal(E.login('saao-01', '1234')?.id, 'SAAO-01');
  assert.equal(E.login('SAAO-01', '9999'), null);
});

test('full Lokkhi care cycle (spec §20)', () => {
  const s = E.seed();
  // 1. register Lokkhi + mature paddy field
  const lokkhi = E.addFarmer(s, { name: 'লক্ষ্মী বেগম', phone: '01712345678', village: 'চরপাড়া', consent: true, officerId: O });
  const field = E.addField(s, { farmerId: lokkhi.id, crop: 'ধান', variety: 'BRRI dhan28', season: 'বোরো', landDecimals: 50, stage: 'পরিপক্বতা', irrigation: 'কমিউনিটি খাল', soil: 'এঁটেল দোআঁশ', floodExposure: 'উচ্চ' }, O);
  assert.equal(lokkhi.id, 'KS-00004');

  // 2–3. flood alert → R01 for mature paddy, R02 for immature paddy, only in that village
  const { advisories } = E.addAlert(s, { type: 'flood', village: 'চরপাড়া', source: 'FFWC', detail: '৪৮ ঘণ্টায় বন্যা' }, O);
  const r01 = advisories.find((a) => a.ruleId === 'R01')!;
  assert.ok(r01.fieldIds.includes(field.id));
  assert.ok(advisories.some((a) => a.ruleId === 'R02'));
  assert.ok(!advisories.flatMap((a) => a.fieldIds).includes('FL-00001')); // maize in another village

  // 4–5. approve → campaign to affected farmers, run calls
  const camp = E.approveAdvisory(s, r01.id, 'পাকা ধান দ্রুত কাটার প্রস্তুতি নিন', 'আজ ৪টা', O);
  assert.ok(camp.recipientIds.includes(lokkhi.id));
  E.runCampaign(s, camp.id, O);
  assert.equal(camp.logs.length, camp.recipientIds.length);

  // 6. Lokkhi presses 2 → IVR case
  const kase = E.recordDtmf(s, camp.id, lokkhi.id, '2', O)!;
  assert.equal(kase.source, 'ivr');
  assert.equal(kase.fieldId, field.id);

  // 7–9. examine, test, diagnose, prescribe
  E.addTest(s, kase.id, { sample: 'পাতা', test: 'হ্যান্ড লেন্স', result: 'বাদামি দাগ', unit: '-', range: '-', interpretation: 'ব্লাস্ট সন্দেহ', confirmed: false, referral: false }, O);
  assert.equal(kase.status, 'examined');
  E.setDiagnosis(s, kase.id, 'ধানের ব্লাস্ট রোগ', O);
  const rx = E.prescribe(s, kase.id, 'অনুমোদিত ছত্রাকনাশক স্প্রে করুন', 7, O);
  assert.equal(rx.kind, 'prescription');
  assert.equal(kase.status, 'followup');
  assert.equal(E.pendingFollowUps(s).length, 1);

  // R08: not recovered → reopened & field visit
  E.recordFollowUp(s, kase.id, kase.followups[0].id, 'not_recovered', O);
  assert.equal(kase.reopened, 1);
  assert.equal(kase.status, 'examined');
  assert.equal(kase.followups[1].method, 'মাঠ পরিদর্শন');

  // 11–12. recovered → closed, shows in impact
  E.recordFollowUp(s, kase.id, kase.followups[1].id, 'recovered', O);
  assert.equal(kase.status, 'closed');
  const imp = E.impact(s);
  assert.equal(imp.closed, 1);
  assert.equal(imp.ivrCases, 1);
  assert.ok(s.audit.length > 5);
});

test('IVR respects consent and filters by crop/stage', () => {
  const s = E.seed();
  s.farmers[0].consent = false;
  const c = E.createCampaign(s, { title: 't', script: 'x', recipientIds: s.farmers.map((f) => f.id), schedule: 'now', kind: 'general' }, O);
  E.runCampaign(s, c.id, O);
  assert.equal(c.logs.find((l) => l.farmerId === s.farmers[0].id)!.result, 'failed');
  assert.deepEqual(E.filterRecipients(s, { crop: 'ভুট্টা', stage: 'ফুল আসা' }).map((f) => f.name), ['আব্দুল করিম']);
});

test('R03 low moisture targets flowering maize', () => {
  const s = E.seed();
  const { advisories } = E.addAlert(s, { type: 'low_moisture', village: 'নয়াবাজার', source: 'IoT', detail: '' }, O);
  assert.deepEqual(advisories.map((a) => a.ruleId), ['R03']);
});

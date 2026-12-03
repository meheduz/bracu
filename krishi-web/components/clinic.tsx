'use client';
import { useState } from 'react';
import * as E from '@/lib/engine';
import { act, useStore } from '@/lib/store';
import { caseStatusLabel } from '@/lib/types';
import type { CaseStatus, FarmCase } from '@/lib/types';
import { Empty, Field, Head, Modal, PriorityTag, Select, StatusTag, useForm } from './ui';
import type { Go } from './nav';

const FILTERS: [string, string][] = [['open', 'খোলা'], ['all', 'সব'], ['followup', 'ফলো-আপ'], ['referred', 'রেফার'], ['closed', 'সমাধান']];

export function ClinicPage({ go, arg }: { go: Go; arg?: string }) {
  const { state } = useStore();
  const [filter, setFilter] = useState('open');
  const [newFor, setNewFor] = useState<string | null>(arg?.startsWith('new:') ? arg.slice(4) : null);
  const selected = arg && !arg.startsWith('new:') ? state.cases.find((c) => c.id === arg) : undefined;
  if (selected) return <CaseDetail c={selected} go={go} />;

  const list = state.cases.filter((c) => filter === 'all' || (filter === 'open' ? c.status !== 'closed' : c.status === filter));
  return (
    <>
      <Head title="কৃষি ক্লিনিক" sub="ফসলের সমস্যা, পরীক্ষা ও প্রেসক্রিপশন">
        <button className="btn" onClick={() => setNewFor(state.farmers[0]?.id ?? '')} disabled={!state.farmers.length}>+ নতুন কেস</button>
      </Head>
      <div className="row" style={{ marginBottom: 12 }}>
        {FILTERS.map(([k, l]) => <button key={k} className={`btn sm ${filter === k ? '' : 'ghost'}`} onClick={() => setFilter(k)}>{l}</button>)}
      </div>
      <div className="stack">
        {list.length === 0 && <Empty text="এই তালিকায় কোনো কেস নেই" />}
        {list.map((c) => <CaseRow key={c.id} c={c} onClick={() => go('clinic', c.id)} />)}
      </div>
      {newFor !== null && <NewCase farmerId={newFor} onClose={(id) => { setNewFor(null); if (id) go('clinic', id); else if (arg) go('clinic'); }} />}
    </>
  );
}

export function CaseRow({ c, onClick }: { c: FarmCase; onClick: () => void }) {
  const { state } = useStore();
  const f = state.farmers.find((x) => x.id === c.farmerId);
  return (
    <div className="card list-item" onClick={onClick}>
      <div className="grow">
        <b>{c.issue}</b>
        <div className="muted small">{f?.name} · {c.id} · {c.date}{c.source === 'ivr' && ' · IVR রিপোর্ট'}{c.reopened > 0 && ` · পুনরায় খোলা ×${c.reopened}`}</div>
      </div>
      <PriorityTag p={c.priority} /><StatusTag s={c.status} />
    </div>
  );
}

function NewCase({ farmerId, onClose }: { farmerId: string; onClose: (id?: string) => void }) {
  const { state } = useStore();
  const [f, set] = useForm({ farmerId, fieldId: '', issue: '', symptoms: '', priority: 'সাধারণ', duration: '', area: '', previous: '' });
  const plots = state.fields.filter((p) => p.farmerId === f.farmerId);
  const fieldId = plots.some((p) => p.id === f.fieldId) ? f.fieldId : plots[0]?.id ?? '';
  const ok = f.issue.trim() && f.symptoms.trim();
  const save = () => {
    const c = act((s, o) => E.openCase(s, {
      farmerId: f.farmerId, fieldId, issue: f.issue.trim(), symptoms: f.symptoms.trim(), priority: f.priority as FarmCase['priority'],
      durationDays: Number(f.duration) || 0, affectedDecimals: Number(f.area) || 0, previousTreatment: f.previous.trim(),
    }, o));
    onClose(c.id);
  };
  return (
    <Modal title="নতুন ক্লিনিক কেস" onClose={() => onClose()}
      footer={<button className="btn" disabled={!ok} onClick={save}>কেস তৈরি</button>}>
      <div className="form">
        <Field label="কৃষক"><Select value={f.farmerId} onChange={set('farmerId')} options={state.farmers.map((x): [string, string] => [x.id, `${x.name} · ${x.id}`])} /></Field>
        <Field label="জমি">{plots.length ? <Select value={fieldId} onChange={set('fieldId')} options={plots.map((p): [string, string] => [p.id, `${p.id} · ${p.crop} · ${p.variety}`])} /> : <input disabled value="জমি নিবন্ধিত নেই" />}</Field>
        <Field label="সমস্যার শিরোনাম" full><input value={f.issue} onChange={(e) => set('issue')(e.target.value)} placeholder="যেমন: ধানের পাতায় বাদামি দাগ" /></Field>
        <Field label="লক্ষণ ও পর্যবেক্ষণ" full><textarea rows={3} value={f.symptoms} onChange={(e) => set('symptoms')(e.target.value)} /></Field>
        <Field label="লক্ষণের সময়কাল (দিন)"><input value={f.duration} onChange={(e) => set('duration')(e.target.value)} inputMode="numeric" /></Field>
        <Field label="আক্রান্ত জমি (শতক)"><input value={f.area} onChange={(e) => set('area')(e.target.value)} inputMode="numeric" /></Field>
        <Field label="পূর্বের চিকিৎসা"><input value={f.previous} onChange={(e) => set('previous')(e.target.value)} /></Field>
        <Field label="অগ্রাধিকার"><Select value={f.priority} onChange={set('priority')} options={['সাধারণ', 'উচ্চ', 'জরুরি']} /></Field>
      </div>
    </Modal>
  );
}

const FLOW: CaseStatus[] = ['registered', 'examined', 'diagnosed', 'followup', 'closed'];

function CaseDetail({ c, go }: { c: FarmCase; go: Go }) {
  const { state } = useStore();
  const farmer = state.farmers.find((f) => f.id === c.farmerId);
  const plot = state.fields.find((p) => p.id === c.fieldId);
  const history = state.cases.filter((x) => x.farmerId === c.farmerId && x.id !== c.id);
  const [modal, setModal] = useState<'test' | 'dx' | 'rx' | 'print' | 'refer' | null>(null);
  const idx = FLOW.indexOf(c.status);
  const closed = c.status === 'closed';

  return (
    <>
      <div className="row no-print" style={{ marginBottom: 12 }}><button className="btn ghost sm" onClick={() => go('clinic')}>← সব কেস</button></div>
      <Head title={c.issue} sub={`${c.id} · ${farmer?.name} (${c.farmerId}) · ${c.date} · ${c.source === 'ivr' ? 'IVR রিপোর্ট' : 'ক্লিনিকে এসেছেন'}`}>
        <PriorityTag p={c.priority} /><StatusTag s={c.status} />
      </Head>
      <div className="steps" style={{ marginBottom: 16 }}>
        {FLOW.map((s, i) => <div key={s} className={`step ${c.status === 'referred' ? (i <= 2 ? 'done' : '') : i < idx ? 'done' : i === idx ? 'now' : ''}`}>{caseStatusLabel[s]}</div>)}
        {c.status === 'referred' && <div className="step now">রেফার করা</div>}
      </div>
      <div className="grid g2">
        <div className="stack">
          <div className="card">
            <h3>লক্ষণ ও কৃষি ইতিহাস</h3>
            <p style={{ marginTop: 0 }}>{c.symptoms}</p>
            <div className="muted small">সময়কাল: {c.durationDays || '—'} দিন · আক্রান্ত: {c.affectedDecimals || '—'} শতক · পূর্বের চিকিৎসা: {c.previousTreatment || 'নেই'}</div>
            {plot && <div className="note" style={{ marginTop: 10 }}>জমি {plot.id}: {plot.crop} · {plot.variety} · {plot.season} · {plot.landDecimals} শতক · {plot.stage} · সেচ: {plot.irrigation} · মাটি: {plot.soil}</div>}
            {history.length > 0 && <div className="muted small" style={{ marginTop: 8 }}>পূর্বের কেস: {history.map((h) => `${h.id} (${h.issue})`).join(', ')}</div>}
          </div>
          <div className="card">
            <div className="row"><h3 className="grow" style={{ margin: 0 }}>পরীক্ষার ফলাফল ({c.tests.length})</h3>{!closed && <button className="btn ghost sm" onClick={() => setModal('test')}>+ পরীক্ষা</button>}</div>
            {c.tests.length === 0 && <div className="muted" style={{ marginTop: 8 }}>মাটি, পানি বা গাছের প্রাথমিক পরীক্ষা নথিভুক্ত করুন।</div>}
            {c.tests.length > 0 && <table style={{ marginTop: 8 }}><thead><tr><th>নমুনা/পরীক্ষা</th><th>ফল</th><th>ব্যাখ্যা</th></tr></thead><tbody>
              {c.tests.map((t) => <tr key={t.id}><td>{t.sample} · {t.test}<div className="muted small">{t.id}</div></td><td><b>{t.result} {t.unit}</b><div className="muted small">সীমা: {t.range}</div></td>
                <td>{t.interpretation}<div><span className={`tag ${t.confirmed ? '' : 'warn'}`}>{t.confirmed ? 'ল্যাব-নিশ্চিত' : 'প্রাথমিক স্ক্রিনিং'}</span>{t.referral && <span className="tag red"> ল্যাব রেফার</span>}</div></td></tr>)}
            </tbody></table>}
          </div>
        </div>
        <div className="stack">
          <div className="card">
            <h3>রোগ নির্ণয় ও প্রেসক্রিপশন</h3>
            <div className="muted small">রোগ নির্ণয়</div><p style={{ marginTop: 2 }}>{c.diagnosis || '—'}</p>
            <div className="muted small">প্রেসক্রিপশন</div><p style={{ marginTop: 2, whiteSpace: 'pre-wrap' }}>{c.prescription || '—'}</p>
            {c.referral && <div className="note">রেফারাল: {c.referral}</div>}
            {!closed && <div className="row" style={{ marginTop: 10 }}>
              <button className="btn ghost sm" onClick={() => setModal('dx')}>{c.diagnosis ? 'নির্ণয় সম্পাদনা' : 'রোগ নির্ণয়'}</button>
              <button className="btn sm" disabled={!c.diagnosis} onClick={() => setModal('rx')}>প্রেসক্রিপশন দিন</button>
              <button className="btn warn sm" onClick={() => setModal('refer')}>রেফার</button>
            </div>}
            {c.prescription && <button className="btn ghost sm" style={{ marginTop: 8 }} onClick={() => setModal('print')}>প্রেসক্রিপশন প্রিন্ট</button>}
          </div>
          <div className="card">
            <h3>ফলো-আপ</h3>
            {c.followups.length === 0 && <div className="muted">প্রেসক্রিপশন দিলে স্বয়ংক্রিয়ভাবে ফলো-আপ নির্ধারিত হয়।</div>}
            {c.followups.map((f) => <FollowUpRow key={f.id} caseId={c.id} f={f} />)}
            {!closed && c.status !== 'followup' && <button className="btn ghost sm" style={{ marginTop: 8 }} onClick={() => act((s, o) => E.closeCase(s, c.id, o))}>কেস বন্ধ করুন</button>}
          </div>
        </div>
      </div>
      {modal === 'test' && <AddTest c={c} onClose={() => setModal(null)} />}
      {modal === 'dx' && <Diagnose c={c} onClose={() => setModal(null)} />}
      {modal === 'rx' && <Prescribe c={c} onClose={(ok) => setModal(ok ? 'print' : null)} />}
      {modal === 'print' && <PrintRx c={c} onClose={() => setModal(null)} />}
      {modal === 'refer' && <Refer c={c} onClose={() => setModal(null)} />}
    </>
  );
}

export function FollowUpRow({ caseId, f }: { caseId: string; f: FarmCase['followups'][number] }) {
  const rec = (o: 'recovered' | 'improving' | 'not_recovered') => act((s, by) => E.recordFollowUp(s, caseId, f.id, o, by));
  return (
    <div className="row" style={{ padding: '8px 0', borderTop: '1px solid var(--line)' }}>
      <div className="grow"><b className="small">{f.due}</b> <span className="muted small">· {f.method} · {f.id}</span></div>
      {f.outcome ? <span className={`tag ${f.outcome === 'not_recovered' ? 'red' : f.outcome === 'improving' ? 'blue' : ''}`}>{{ recovered: 'সেরে উঠেছে', improving: 'উন্নতি হচ্ছে', not_recovered: 'সারেনি · কেস আবার খোলা' }[f.outcome]}</span>
        : <><button className="btn sm" onClick={() => rec('recovered')}>সেরে উঠেছে</button><button className="btn ghost sm" onClick={() => rec('improving')}>উন্নতি</button><button className="btn warn sm" onClick={() => rec('not_recovered')}>সারেনি</button></>}
    </div>
  );
}

function AddTest({ c, onClose }: { c: FarmCase; onClose: () => void }) {
  const [f, set] = useForm({ sample: 'মাটি', test: 'pH', result: '', unit: '', range: '', interpretation: '', confirmed: 'no', referral: 'no' });
  const presets: Record<string, [string, string]> = { pH: ['', '5.5–7.0'], EC: ['dS/m', '< 4'], 'মাটির আর্দ্রতা': ['%', '20–40'], 'হ্যান্ড লেন্স': ['', '—'], মাইক্রোস্কোপ: ['', '—'], 'পুষ্টি কিট': ['', 'ফসলভিত্তিক'] };
  const pick = (t: string) => { set('test')(t); set('unit')(presets[t][0]); set('range')(presets[t][1]); };
  return (
    <Modal title="পরীক্ষার ফলাফল" sub={c.id} onClose={onClose}
      footer={<button className="btn" disabled={!f.result.trim() || !f.interpretation.trim()} onClick={() => { act((s, o) => E.addTest(s, c.id, { ...f, confirmed: f.confirmed === 'yes', referral: f.referral === 'yes' }, o)); onClose(); }}>সংরক্ষণ</button>}>
      <div className="form">
        <Field label="নমুনা"><Select value={f.sample} onChange={set('sample')} options={['মাটি', 'পানি', 'পাতা', 'শিকড়', 'কাণ্ড']} /></Field>
        <Field label="পরীক্ষা"><Select value={f.test} onChange={pick} options={Object.keys(presets)} /></Field>
        <Field label="ফলাফল"><input value={f.result} onChange={(e) => set('result')(e.target.value)} /></Field>
        <Field label="একক"><input value={f.unit} onChange={(e) => set('unit')(e.target.value)} /></Field>
        <Field label="রেফারেন্স সীমা"><input value={f.range} onChange={(e) => set('range')(e.target.value)} /></Field>
        <Field label="ধরন"><Select value={f.confirmed} onChange={set('confirmed')} options={[['no', 'প্রাথমিক স্ক্রিনিং'], ['yes', 'ল্যাব-নিশ্চিত']]} /></Field>
        <Field label="কর্মকর্তার ব্যাখ্যা" full><input value={f.interpretation} onChange={(e) => set('interpretation')(e.target.value)} /></Field>
        <Field label="ল্যাবে রেফার প্রয়োজন?" full><Select value={f.referral} onChange={set('referral')} options={[['no', 'না'], ['yes', 'হ্যাঁ']]} /></Field>
      </div>
    </Modal>
  );
}

function Diagnose({ c, onClose }: { c: FarmCase; onClose: () => void }) {
  const [d, setD] = useState(c.diagnosis);
  return (
    <Modal title="রোগ নির্ণয়" sub="জলবায়ু চাপ, রোগ, পোকা বা পুষ্টির সমস্যা" onClose={onClose}
      footer={<button className="btn" disabled={!d.trim()} onClick={() => { act((s, o) => E.setDiagnosis(s, c.id, d.trim(), o)); onClose(); }}>সংরক্ষণ</button>}>
      <Field label="নির্ণয়"><textarea rows={3} value={d} onChange={(e) => setD(e.target.value)} placeholder="যেমন: ধানের ব্লাস্ট রোগ (প্রাথমিক)" autoFocus /></Field>
    </Modal>
  );
}

function Prescribe({ c, onClose }: { c: FarmCase; onClose: (ok?: boolean) => void }) {
  const [t, setT] = useState(c.prescription);
  const [days, setDays] = useState('7');
  return (
    <Modal title="কৃষি প্রেসক্রিপশন" sub={`${c.id} · ${c.diagnosis}`} onClose={() => onClose()}
      footer={<button className="btn" disabled={!t.trim()} onClick={() => { act((s, o) => E.prescribe(s, c.id, t.trim(), Number(days), o)); onClose(true); }}>প্রেসক্রিপশন দিন ও ভয়েস কল নির্ধারণ</button>}>
      <div className="stack">
        <Field label="পরামর্শ ও করণীয়"><textarea rows={6} value={t} onChange={(e) => setT(e.target.value)} placeholder="বিশেষজ্ঞ অনুমোদিত, সাশ্রয়ী ও বাস্তবসম্মত চিকিৎসা লিখুন" autoFocus /></Field>
        <Field label="ফলো-আপ"><Select value={days} onChange={setDays} options={[['3', '৩ দিন পর'], ['7', '৭ দিন পর'], ['14', '১৪ দিন পর']]} /></Field>
      </div>
    </Modal>
  );
}

function PrintRx({ c, onClose }: { c: FarmCase; onClose: () => void }) {
  const { state, officer } = useStore();
  const farmer = state.farmers.find((f) => f.id === c.farmerId);
  const plot = state.fields.find((p) => p.id === c.fieldId);
  return (
    <Modal title="প্রেসক্রিপশন" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>বন্ধ</button><button className="btn" onClick={() => window.print()}>প্রিন্ট</button></>}>
      <div className="rx">
        <h2>কৃষি সুরক্ষা · কৃষি প্রেসক্রিপশন</h2>
        <div className="muted small">{officer?.area} · কেস {c.id} · {c.date}</div>
        <hr />
        <p><b>কৃষক:</b> {farmer?.name} ({farmer?.id}) · {farmer?.phone} · {farmer?.village}</p>
        {plot && <p><b>জমি:</b> {plot.id} · {plot.crop} · {plot.variety} · {plot.landDecimals} শতক · {plot.stage}</p>}
        <p><b>সমস্যা:</b> {c.issue}</p>
        <p><b>রোগ নির্ণয়:</b> {c.diagnosis}</p>
        <p style={{ whiteSpace: 'pre-wrap' }}><b>করণীয়:</b><br />{c.prescription}</p>
        <p><b>ফলো-আপ:</b> {c.followups.at(-1)?.due} ({c.followups.at(-1)?.method})</p>
        <hr />
        <div className="row small"><span className="grow">কর্মকর্তা: {officer?.name} · {officer?.role}</span><span>স্বাক্ষর: ____________</span></div>
      </div>
    </Modal>
  );
}

function Refer({ c, onClose }: { c: FarmCase; onClose: () => void }) {
  const [level, setLevel] = useState('Level 2 · জেলা কৃষি বিশেষজ্ঞ');
  const [reason, setReason] = useState('');
  return (
    <Modal title="বিশেষজ্ঞের কাছে রেফার" onClose={onClose}
      footer={<button className="btn warn" disabled={!reason.trim()} onClick={() => { act((s, o) => E.refer(s, c.id, level, reason.trim(), o)); onClose(); }}>রেফার করুন</button>}>
      <div className="stack">
        <Field label="রেফারাল স্তর"><Select value={level} onChange={setLevel} options={['Level 2 · জেলা কৃষি বিশেষজ্ঞ', 'Level 3 · BRRI / BARI / SRDI', 'সহায়ক সেবা · প্রাণিসম্পদ/আর্থিক']} /></Field>
        <Field label="এসকেলেশনের কারণ"><textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

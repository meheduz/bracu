'use client';
import { useState } from 'react';
import * as E from '@/lib/engine';
import { act, useStore } from '@/lib/store';
import { alertTypeLabel } from '@/lib/types';
import type { Advisory, AlertType } from '@/lib/types';
import { Empty, Field, Head, Modal, Select, useForm } from './ui';
import type { Go } from './nav';

export function ClimatePage({ go }: { go: Go }) {
  const { state } = useStore();
  const [adding, setAdding] = useState(false);
  const [approving, setApproving] = useState<Advisory | null>(null);
  const villages = [...new Set(state.farmers.map((f) => f.village))];
  const drafts = state.advisories.filter((a) => a.status === 'draft');

  return (
    <>
      <Head title="জলবায়ু ও ঝুঁকি" sub="আবহাওয়া সতর্কতা ও ঝুঁকিতে থাকা জমির জন্য পরামর্শ">
        <button className="btn" onClick={() => setAdding(true)} disabled={!villages.length}>+ সতর্কতা যোগ</button>
      </Head>
      <div className="grid g2">
        <div className="stack">
          <h3 style={{ margin: 0, fontSize: 14 }}>খসড়া পরামর্শ · অনুমোদন প্রয়োজন ({drafts.length})</h3>
          {drafts.length === 0 && <Empty text="অনুমোদনের জন্য কোনো পরামর্শ নেই" />}
          {drafts.map((a) => <AdvisoryCard key={a.id} a={a} onApprove={() => setApproving(a)} />)}
          {state.advisories.filter((a) => a.status !== 'draft').slice(0, 6).map((a) => <AdvisoryCard key={a.id} a={a} />)}
        </div>
        <div className="stack">
          <div className="card">
            <h3>সক্রিয় সতর্কতা</h3>
            {state.alerts.length === 0 && <div className="muted">এখনও কোনো সতর্কতা নেই।</div>}
            <table><tbody>{state.alerts.map((a) => (
              <tr key={a.id}><td><span className="tag warn">{alertTypeLabel[a.type]}</span></td><td><b>{a.village}</b><div className="muted small">{a.detail}</div></td><td className="muted small">{a.source}<br />{a.at}</td></tr>
            ))}</tbody></table>
          </div>
          <div className="card">
            <h3>নিয়মাবলি</h3>
            <table><tbody>{RULES.map(([id, t, a]) => <tr key={id}><td><span className="tag">{id}</span></td><td><b>{t}</b><div className="muted small">{a}</div></td></tr>)}</tbody></table>
          </div>
        </div>
      </div>
      {adding && <AddAlert villages={villages} onClose={() => setAdding(false)} />}
      {approving && <Approve a={approving} onClose={(done) => { setApproving(null); if (done) go('ivr'); }} />}
    </>
  );
}

const RULES = [
  ['R01', 'বন্যা/ভারী বৃষ্টি + পরিপক্ব ধান', 'নিরাপদ আগাম কাটাই'], ['R02', 'বন্যা + অপরিপক্ব ধান', 'নিষ্কাশন ও বন্যা সুরক্ষা'],
  ['R03', 'কম আর্দ্রতা + ভুট্টায় ফুল', 'সেচ অগ্রাধিকার'], ['R04', 'তাপপ্রবাহ + গমের দানা পুষ্ট', 'তাপ-চাপ ব্যবস্থাপনা'],
  ['R05', 'লবণাক্ততা + সংবেদনশীল ফসল', 'মাটি/পানি পরীক্ষা'], ['R06', 'ভারী বৃষ্টি + উচ্চ বন্যা ঝুঁকির জমি', 'নিষ্কাশন, সেচ বন্ধ'],
  ['R07', 'রোগ-অনুকূল আবহাওয়া', 'ফসল পরীক্ষা'], ['R08', 'চিকিৎসার পরও লক্ষণ', 'কেস পুনরায় খোলা ও এসকেলেট'],
];

function AdvisoryCard({ a, onApprove }: { a: Advisory; onApprove?: () => void }) {
  const { state } = useStore();
  const names = [...new Set(a.fieldIds.map((id) => state.fields.find((f) => f.id === id)?.farmerId))].map((fid) => state.farmers.find((f) => f.id === fid)?.name).filter(Boolean);
  return (
    <div className="card" style={{ opacity: a.status === 'dismissed' ? 0.55 : 1 }}>
      <div className="row"><span className="tag">{a.ruleId}</span><b className="grow">{a.title}</b>
        <span className={`tag ${a.status === 'draft' ? 'warn' : a.status === 'approved' ? '' : 'grey'}`}>{a.status === 'draft' ? 'খসড়া' : a.status === 'approved' ? 'অনুমোদিত' : 'বাতিল'}</span></div>
      <div style={{ margin: '8px 0' }}>{a.action}</div>
      <div className="muted small">{a.fieldIds.length}টি জমি · {names.join(', ')}</div>
      {a.message && <div className="muted small" style={{ marginTop: 8 }}>বার্তা: {a.message}</div>}
      {onApprove && <div className="row" style={{ marginTop: 10, justifyContent: 'flex-end' }}>
        <button className="btn ghost sm" onClick={() => act((s, o) => { s.advisories.find((x) => x.id === a.id)!.status = 'dismissed'; E.log(s, o, `পরামর্শ বাতিল ${a.id}`); })}>বাতিল</button>
        <button className="btn sm" onClick={onApprove}>পর্যালোচনা ও অনুমোদন</button></div>}
    </div>
  );
}

function AddAlert({ villages, onClose }: { villages: string[]; onClose: () => void }) {
  const [f, set] = useForm({ type: 'flood', village: villages[0], source: 'FFWC', detail: '' });
  const [result, setResult] = useState<number | null>(null);
  const save = () => {
    const r = act((s, o) => E.addAlert(s, { type: f.type as AlertType, village: f.village, source: f.source, detail: f.detail.trim() || 'আগামী ৪৮ ঘণ্টা' }, o));
    setResult(r.advisories.length);
  };
  return (
    <Modal title="জলবায়ু সতর্কতা যোগ" sub="BMD / FFWC / মাঠ পর্যবেক্ষণ থেকে" onClose={onClose}
      footer={result === null ? <button className="btn" onClick={save}>সতর্কতা যোগ ও নিয়ম চালান</button> : <button className="btn" onClick={onClose}>ঠিক আছে</button>}>
      {result === null ? (
        <div className="form">
          <Field label="ধরন"><Select value={f.type} onChange={set('type')} options={Object.entries(alertTypeLabel)} /></Field>
          <Field label="এলাকা (গ্রাম)"><Select value={f.village} onChange={set('village')} options={villages} /></Field>
          <Field label="উৎস"><Select value={f.source} onChange={set('source')} options={['FFWC', 'BMD', 'BAMIS', 'IoT সেন্সর', 'মাঠ পর্যবেক্ষণ']} /></Field>
          <Field label="বিবরণ"><input value={f.detail} onChange={(e) => set('detail')(e.target.value)} placeholder="যেমন: ৪৮ ঘণ্টায় নদীর পানি বিপদসীমার উপরে" /></Field>
        </div>
      ) : <div className="note">{result}টি পরামর্শ অনুমোদনের অপেক্ষায়।{result === 0 && ' এই এলাকায় এই সতর্কতার সাথে মেলে এমন কোনো জমি নেই।'}</div>}
    </Modal>
  );
}

function Approve({ a, onClose }: { a: Advisory; onClose: (done?: boolean) => void }) {
  const [msg, setMsg] = useState(`প্রিয় কৃষক, কৃষি অফিস থেকে বলছি। ${a.title}। ${a.action}। প্রশ্ন থাকলে ২ চাপুন, কর্মকর্তার কল চাইলে ৩ চাপুন।`);
  const [when, setWhen] = useState('আজ, বিকেল ৪:০০');
  return (
    <Modal title="পরামর্শ অনুমোদন ও বাংলা বার্তা" sub={`${a.ruleId} · ${a.fieldIds.length}টি জমি`} onClose={() => onClose()}
      footer={<button className="btn" disabled={!msg.trim()} onClick={() => { act((s, o) => E.approveAdvisory(s, a.id, msg.trim(), when, o)); onClose(true); }}>অনুমোদন ও IVR ক্যাম্পেইন তৈরি</button>}>
      <div className="stack">
        <Field label="ভয়েস বার্তা (বাংলা)"><textarea rows={5} value={msg} onChange={(e) => setMsg(e.target.value)} /></Field>
        <Field label="কলের সময়"><Select value={when} onChange={setWhen} options={['এখনই', 'আজ, বিকেল ৪:০০', 'আগামীকাল, সকাল ৮:০০']} /></Field>
      </div>
    </Modal>
  );
}

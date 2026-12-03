'use client';
import { useState } from 'react';
import * as E from '@/lib/engine';
import { act, useStore } from '@/lib/store';
import { crops, growthStages } from '@/lib/types';
import type { Campaign } from '@/lib/types';
import { Empty, Field, Head, Modal, Select, useForm } from './ui';
import type { Go } from './nav';

const kindLabel = { advisory: 'জলবায়ু পরামর্শ', prescription: 'প্রেসক্রিপশন', followup: 'ফলো-আপ', general: 'সাধারণ' };
const resultLabel = { answered: ['উত্তর দিয়েছেন', ''], unanswered: ['ধরেননি', 'warn'], failed: ['সম্মতি নেই / ব্যর্থ', 'red'] } as const;
const dtmfLabel = { '1': '১ · বুঝেছি', '2': '২ · সমস্যা জানাতে চাই', '3': '৩ · কর্মকর্তার কল চাই' };

export function IvrPage({ go }: { go: Go }) {
  const { state } = useStore();
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      <Head title="IVR ক্যাম্পেইন" sub="কৃষকের ফোনে বাংলা ভয়েস বার্তা">
        <button className="btn" onClick={() => setCreating(true)}>+ ক্যাম্পেইন তৈরি</button>
      </Head>
      <div className="stack">
        {state.campaigns.length === 0 && <Empty text="এখনও কোনো ক্যাম্পেইন নেই" />}
        {state.campaigns.map((c) => <CampaignRow key={c.id} c={c} onOpen={() => setOpen(c.id)} />)}
      </div>
      {creating && <CreateCampaign onClose={() => setCreating(false)} />}
      {open && <CallLogs id={open} onClose={() => setOpen(null)} go={go} />}
    </>
  );
}

function CampaignRow({ c, onOpen }: { c: Campaign; onOpen: () => void }) {
  const answered = c.logs.filter((l) => l.result === 'answered').length;
  return (
    <div className="card list-item" onClick={onOpen}>
      <div className="grow">
        <div className="row"><b>{c.title}</b><span className="tag grey">{c.id}</span><span className="tag blue">{kindLabel[c.kind]}</span></div>
        <div className="muted small" style={{ margin: '4px 0' }}>{c.recipientIds.length} জন · {c.schedule} · “{c.script.slice(0, 70)}{c.script.length > 70 ? '…' : ''}”</div>
        {c.status === 'completed' && <div className="row small"><div className="bar grow" style={{ maxWidth: 220 }}><i style={{ width: `${(answered * 100) / Math.max(1, c.logs.length)}%` }} /></div>{answered}/{c.logs.length} উত্তর</div>}
      </div>
      {c.status === 'scheduled'
        ? <button className="btn sm" onClick={(e) => { e.stopPropagation(); act((s, o) => E.runCampaign(s, c.id, o)); }}>কল শুরু করুন</button>
        : <span className="tag">সম্পন্ন</span>}
    </div>
  );
}

function CreateCampaign({ onClose }: { onClose: () => void }) {
  const { state } = useStore();
  const villages = [...new Set(state.farmers.map((f) => f.village))];
  const [f, set] = useForm({ title: '', script: '', village: '', crop: '', stage: '', schedule: 'এখনই' });
  const recipients = E.filterRecipients(state, { village: f.village || undefined, crop: f.crop || undefined, stage: f.stage || undefined });
  const consenting = recipients.filter((r) => r.consent).length;
  const ok = f.title.trim() && f.script.trim() && recipients.length;
  return (
    <Modal title="নতুন IVR ক্যাম্পেইন" sub="গ্রাম, ফসল ও পর্যায় দিয়ে প্রাপক বাছুন" onClose={onClose}
      footer={<button className="btn" disabled={!ok} onClick={() => { act((s, o) => E.createCampaign(s, { title: f.title.trim(), script: f.script.trim(), recipientIds: recipients.map((r) => r.id), schedule: f.schedule, kind: 'general' }, o)); onClose(); }}>ক্যাম্পেইন তৈরি</button>}>
      <div className="form">
        <Field label="ক্যাম্পেইনের নাম" full><input value={f.title} onChange={(e) => set('title')(e.target.value)} placeholder="যেমন: আগাম বন্যা সতর্কতা" /></Field>
        <Field label="ভয়েস বার্তার খসড়া (বাংলা)" full><textarea rows={4} value={f.script} onChange={(e) => set('script')(e.target.value)} /></Field>
        <Field label="গ্রাম"><Select value={f.village} onChange={set('village')} options={[['', 'সব গ্রাম'], ...villages.map((v): [string, string] => [v, v])]} /></Field>
        <Field label="ফসল"><Select value={f.crop} onChange={set('crop')} options={[['', 'সব ফসল'], ...crops.map((v): [string, string] => [v, v])]} /></Field>
        <Field label="পর্যায়"><Select value={f.stage} onChange={set('stage')} options={[['', 'সব পর্যায়'], ...growthStages.map((v): [string, string] => [v, v])]} /></Field>
        <Field label="কলের সময়"><Select value={f.schedule} onChange={set('schedule')} options={['এখনই', 'আজ, বিকেল ৪:০০', 'আগামীকাল, সকাল ৮:০০']} /></Field>
        <div className="note full">প্রাপক: {recipients.length} জন ({consenting} জন সম্মতি দিয়েছেন){recipients.length ? ' — ' + recipients.map((r) => r.name).join(', ') : ''}</div>
      </div>
    </Modal>
  );
}

function CallLogs({ id, onClose, go }: { id: string; onClose: () => void; go: Go }) {
  const { state } = useStore();
  const c = state.campaigns.find((x) => x.id === id)!;
  const [made, setMade] = useState<string | null>(null);
  const press = (farmerId: string, key: '1' | '2' | '3') => {
    const kase = act((s, o) => E.recordDtmf(s, c.id, farmerId, key, o));
    if (kase) setMade(kase.id);
  };
  return (
    <Modal title={c.title} sub={`${c.id} · ${kindLabel[c.kind]} · ${c.schedule}`} onClose={onClose}>
      <div className="stack">
        <p style={{ margin: 0 }}>{c.script}</p>
        {made && <div className="note row"><span className="grow">কৃষকের রিপোর্ট থেকে ক্লিনিক কেস {made} খোলা হয়েছে।</span><button className="btn sm" onClick={() => { onClose(); go('clinic', made); }}>কেস দেখুন</button></div>}
        {c.status === 'scheduled' && <div className="row"><span className="muted grow">ক্যাম্পেইন এখনও চালু হয়নি।</span><button className="btn sm" onClick={() => act((s, o) => E.runCampaign(s, c.id, o))}>কল শুরু করুন</button></div>}
        {c.status === 'completed' && (
          <table>
            <thead><tr><th>কৃষক</th><th>ফলাফল</th><th>চেষ্টা</th><th>কিপ্যাড (DTMF)</th></tr></thead>
            <tbody>{c.logs.map((l) => {
              const f = state.farmers.find((x) => x.id === l.farmerId);
              const [label, tone] = resultLabel[l.result];
              return (
                <tr key={l.farmerId}>
                  <td><b>{f?.name}</b><div className="muted small">{f?.phone}</div></td>
                  <td><span className={`tag ${tone}`}>{label}</span></td>
                  <td>{l.attempts}</td>
                  <td>{l.dtmf ? <span className="tag blue">{dtmfLabel[l.dtmf]}</span> : l.result !== 'failed' && (
                    <div className="row">{(['1', '2', '3'] as const).map((k) => <button key={k} className="btn ghost sm" title={dtmfLabel[k]} onClick={() => press(l.farmerId, k)}>{k}</button>)}</div>
                  )}</td>
                </tr>
              );
            })}</tbody>
          </table>
        )}
      </div>
    </Modal>
  );
}

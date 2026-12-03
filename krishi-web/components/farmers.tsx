'use client';
import { useState } from 'react';
import * as E from '@/lib/engine';
import { act, useStore } from '@/lib/store';
import { crops, growthStages, seasons } from '@/lib/types';
import type { Farmer } from '@/lib/types';
import { Empty, Field, Head, Modal, Select, StatusTag, useForm } from './ui';
import type { Go } from './nav';

export function FarmersPage({ go }: { go: Go }) {
  const { state } = useStore();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const list = state.farmers.filter((f) => !q || [f.name, f.id, f.village, f.phone].some((x) => x.toLowerCase().includes(q.toLowerCase())));

  return (
    <>
      <Head title="কৃষক ও খামার" sub="নিবন্ধিত কৃষক, তাদের জমি ও ফসল">
        <button className="btn" onClick={() => setAdding(true)}>+ কৃষক নিবন্ধন</button>
      </Head>
      <input placeholder="নাম, কৃষক ID, গ্রাম বা ফোন দিয়ে খুঁজুন" value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 12 }} />
      <div className="stack">
        {list.length === 0 && <Empty text="কোনো কৃষক পাওয়া যায়নি" />}
        {list.map((f) => {
          const plots = state.fields.filter((p) => p.farmerId === f.id);
          return (
            <div key={f.id} className="card list-item" onClick={() => setOpen(f.id)}>
              <div className="avatar">{f.name[0]}</div>
              <div className="grow">
                <div className="row"><span className="title">{f.name}</span><span className="tag">{f.id}</span>{!f.consent && <span className="tag red">IVR সম্মতি নেই</span>}</div>
                <div className="muted">{f.phone} · {f.village}</div>
                <div className="row" style={{ marginTop: 6 }}>
                  {plots.map((p) => <span key={p.id} className="tag warn">{p.crop} · {p.variety} · {p.stage}</span>)}
                  {plots.length === 0 && <span className="tag grey">জমি যোগ হয়নি</span>}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {adding && <AddFarmer onClose={(id) => { setAdding(false); if (id) setOpen(id); }} />}
      {open && <FarmerDetail id={open} onClose={() => setOpen(null)} go={go} />}
    </>
  );
}

function AddFarmer({ onClose }: { onClose: (id?: string) => void }) {
  const [f, set] = useForm({ name: '', phone: '', village: '', consent: 'yes' });
  const [err, setErr] = useState('');
  const save = () => {
    if (!f.name.trim() || !/^01\d{9}$/.test(f.phone.replace(/\D/g, ''))) return setErr('নাম ও সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।');
    if (!f.village.trim()) return setErr('গ্রামের নাম দিন।');
    const farmer = act((s, o) => E.addFarmer(s, { name: f.name.trim(), phone: f.phone.replace(/\D/g, ''), village: f.village.trim(), consent: f.consent === 'yes', officerId: o }));
    onClose(farmer.id);
  };
  return (
    <Modal title="নতুন কৃষক নিবন্ধন" sub="নিবন্ধনের পর জমি ও ফসল যোগ করুন" onClose={() => onClose()}
      footer={<><span className="err grow">{err}</span><button className="btn" onClick={save}>কৃষক সংরক্ষণ</button></>}>
      <div className="form">
        <Field label="কৃষকের নাম" full><input value={f.name} onChange={(e) => set('name')(e.target.value)} autoFocus /></Field>
        <Field label="মোবাইল নম্বর (বাটন ফোন)"><input value={f.phone} onChange={(e) => set('phone')(e.target.value)} placeholder="01XXXXXXXXX" inputMode="tel" /></Field>
        <Field label="গ্রাম"><input value={f.village} onChange={(e) => set('village')(e.target.value)} placeholder="যেমন: চরপাড়া" /></Field>
        <Field label="IVR কল পাওয়ার সম্মতি" full><Select value={f.consent} onChange={set('consent')} options={[['yes', 'হ্যাঁ, সম্মতি দিয়েছেন'], ['no', 'না']]} /></Field>
      </div>
    </Modal>
  );
}

function FarmerDetail({ id, onClose, go }: { id: string; onClose: () => void; go: Go }) {
  const { state } = useStore();
  const farmer = state.farmers.find((f) => f.id === id) as Farmer;
  const [addField, setAddField] = useState(false);
  const plots = state.fields.filter((p) => p.farmerId === id);
  const cases = state.cases.filter((c) => c.farmerId === id);
  const toggle = () => act((s, o) => { const f = s.farmers.find((x) => x.id === id)!; f.consent = !f.consent; E.log(s, o, `${id} IVR সম্মতি ${f.consent ? 'চালু' : 'বন্ধ'}`); });
  const setStage = (fid: string, stage: string) => act((s, o) => { s.fields.find((x) => x.id === fid)!.stage = stage; E.log(s, o, `${fid} পর্যায় → ${stage}`); });

  return (
    <Modal title={farmer.name} sub={`${farmer.id} · ${farmer.phone} · ${farmer.village}`} onClose={onClose}>
      <div className="stack">
        <div className="row"><span className={`tag ${farmer.consent ? '' : 'red'}`}>IVR সম্মতি: {farmer.consent ? 'আছে' : 'নেই'}</span><button className="btn ghost sm" onClick={toggle}>পরিবর্তন</button>
          <span className="grow" /><button className="btn sm" onClick={() => { onClose(); go('clinic', `new:${id}`); }}>+ ক্লিনিক কেস</button></div>
        <div className="row"><b className="grow">জমি ও ফসল ({plots.length})</b><button className="btn ghost sm" onClick={() => setAddField(true)}>+ জমি যোগ</button></div>
        {plots.length === 0 && <div className="muted">কোনো জমি যোগ হয়নি।</div>}
        {plots.map((p) => (
          <div key={p.id} className="card" style={{ padding: 12 }}>
            <div className="row"><b>{p.crop} · {p.variety}</b><span className="tag">{p.id}</span><span className="grow" />
              <div style={{ width: 130 }}><Select value={p.stage} onChange={(v) => setStage(p.id, v)} options={growthStages} /></div></div>
            <div className="muted small" style={{ marginTop: 6 }}>{p.season} · {p.landDecimals} শতক · সেচ: {p.irrigation} · মাটি: {p.soil} · বন্যা ঝুঁকি: {p.floodExposure}</div>
          </div>
        ))}
        <b>কেস ইতিহাস ({cases.length})</b>
        {cases.map((c) => (
          <div key={c.id} className="row card list-item" style={{ padding: 10 }} onClick={() => { onClose(); go('clinic', c.id); }}>
            <span className="grow">{c.issue} <span className="muted">· {c.id}</span></span><StatusTag s={c.status} />
          </div>
        ))}
      </div>
      {addField && <AddField farmerId={id} onClose={() => setAddField(false)} />}
    </Modal>
  );
}

function AddField({ farmerId, onClose }: { farmerId: string; onClose: () => void }) {
  const [f, set] = useForm({ crop: 'ধান', variety: '', season: 'বোরো', land: '', stage: 'কুশি', irrigation: '', soil: '', flood: 'মধ্যম' });
  const [err, setErr] = useState('');
  const save = () => {
    const land = Number(f.land);
    if (!f.variety.trim() || !(land > 0)) return setErr('জাত ও জমির পরিমাণ দিন।');
    act((s, o) => E.addField(s, { farmerId, crop: f.crop, variety: f.variety.trim(), season: f.season, landDecimals: land, stage: f.stage, irrigation: f.irrigation || 'তথ্য নেই', soil: f.soil || 'তথ্য নেই', floodExposure: f.flood }, o));
    onClose();
  };
  return (
    <Modal title="জমি ও ফসল যোগ" sub={farmerId} onClose={onClose} footer={<><span className="err grow">{err}</span><button className="btn" onClick={save}>জমি সংরক্ষণ</button></>}>
      <div className="form">
        <Field label="ফসল"><Select value={f.crop} onChange={set('crop')} options={crops} /></Field>
        <Field label="জাত"><input value={f.variety} onChange={(e) => set('variety')(e.target.value)} placeholder="যেমন: BRRI dhan28" /></Field>
        <Field label="মৌসুম"><Select value={f.season} onChange={set('season')} options={seasons} /></Field>
        <Field label="জমি (শতক)"><input value={f.land} onChange={(e) => set('land')(e.target.value)} inputMode="numeric" /></Field>
        <Field label="বর্তমান পর্যায়"><Select value={f.stage} onChange={set('stage')} options={growthStages} /></Field>
        <Field label="বন্যা ঝুঁকি"><Select value={f.flood} onChange={set('flood')} options={['নিম্ন', 'মধ্যম', 'উচ্চ']} /></Field>
        <Field label="সেচের উৎস"><input value={f.irrigation} onChange={(e) => set('irrigation')(e.target.value)} placeholder="যেমন: কমিউনিটি খাল" /></Field>
        <Field label="মাটির ধরন"><input value={f.soil} onChange={(e) => set('soil')(e.target.value)} placeholder="যেমন: এঁটেল দোআঁশ" /></Field>
      </div>
    </Modal>
  );
}

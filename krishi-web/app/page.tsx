'use client';
import { useEffect, useState } from 'react';
import { login } from '@/lib/engine';
import { resetDemo, setOfficer, useStore } from '@/lib/store';
import { pendingFollowUps } from '@/lib/engine';
import { FarmersPage } from '@/components/farmers';
import { ClimatePage } from '@/components/climate';
import { IvrPage } from '@/components/ivr';
import { ClinicPage } from '@/components/clinic';
import { FollowupsPage, OverviewPage, ReportsPage } from '@/components/misc';
import type { View } from '@/components/nav';

const NAV: [View, string][] = [
  ['overview', 'ড্যাশবোর্ড'], ['farmers', 'কৃষক ও জমি'], ['climate', 'জলবায়ু ও পরামর্শ'],
  ['ivr', 'IVR ক্যাম্পেইন'], ['clinic', 'কৃষি ক্লিনিক'], ['followups', 'ফলো-আপ'], ['reports', 'প্রতিবেদন'],
];

function parseHash(): [View, string | undefined] {
  const [v, arg] = (typeof window === 'undefined' ? '' : decodeURIComponent(window.location.hash.slice(1))).split('/');
  return [NAV.some((n) => n[0] === v) ? (v as View) : 'overview', arg || undefined];
}

export default function Home() {
  const { state, officer } = useStore();
  const [[view, arg], setRoute] = useState<[View, string | undefined]>(['overview', undefined]);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    setRoute(parseHash());
    const on = () => setRoute(parseHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  if (!mounted) return null;
  if (!officer) return <Login />;

  const go = (v: View, a?: string) => { window.location.hash = a ? `${v}/${encodeURIComponent(a)}` : v; window.scrollTo(0, 0); };
  const badges: Partial<Record<View, number>> = {
    climate: state.advisories.filter((a) => a.status === 'draft').length,
    followups: pendingFollowUps(state).length,
  };

  return (
    <div className="shell">
      <aside className="side">
        <div className="brand"><b>কৃষি সুরক্ষা</b></div>
        {NAV.map(([v, l]) => (
          <button key={v} className={`nav ${view === v ? 'on' : ''}`} onClick={() => go(v)}>
            {l}{!!badges[v] && <span className="badge">{badges[v]}</span>}
          </button>
        ))}
        <div className="me">
          <b>{officer.name}</b><small>{officer.role} · {officer.id}</small>
          <div className="row" style={{ marginTop: 8 }}>
            <button className="btn ghost sm" onClick={() => setOfficer(null)}>লগআউট</button>
            <button className="btn ghost sm" onClick={() => { if (confirm('সব ডেমো ডেটা মুছে নমুনা ডেটা ফিরিয়ে আনবেন?')) { resetDemo(); go('overview'); } }}>ডেমো রিসেট</button>
          </div>
        </div>
      </aside>
      <main className="main">
        <div className="top"><h1>{NAV.find((n) => n[0] === view)![1]}</h1></div>
        <div className="page">
          {view === 'overview' && <OverviewPage go={go} />}
          {view === 'farmers' && <FarmersPage go={go} />}
          {view === 'climate' && <ClimatePage go={go} />}
          {view === 'ivr' && <IvrPage go={go} />}
          {view === 'clinic' && <ClinicPage key={arg ?? ''} go={go} arg={arg} />}
          {view === 'followups' && <FollowupsPage go={go} />}
          {view === 'reports' && <ReportsPage />}
        </div>
      </main>
    </div>
  );
}

function Login() {
  const [id, setId] = useState('SAAO-01');
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const o = login(id, pin);
    if (!o) return setErr('ভুল কর্মকর্তা ID বা পিন');
    setOfficer(o);
  };
  return (
    <div className="login">
      <form className="card stack" onSubmit={submit}>
        <div><b style={{ fontSize: 20 }}>কৃষি সুরক্ষা</b><div className="muted small">কর্মকর্তা লগইন</div></div>
        <label className="f">কর্মকর্তা ID<input value={id} onChange={(e) => setId(e.target.value)} autoComplete="username" /></label>
        <label className="f">পিন<input type="password" value={pin} onChange={(e) => setPin(e.target.value)} autoComplete="current-password" autoFocus /></label>
        {err && <div className="err">{err}</div>}
        <button className="btn" type="submit">লগইন</button>
        <div className="muted small">ডেমো: SAAO-01 / 1234 · ADMIN-01 / 0000</div>
      </form>
    </div>
  );
}

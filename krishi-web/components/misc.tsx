'use client';
import * as E from '@/lib/engine';
import { act, useStore } from '@/lib/store';
import { alertTypeLabel, caseStatusLabel } from '@/lib/types';
import type { CaseStatus } from '@/lib/types';
import { CaseRow, FollowUpRow } from './clinic';
import { Empty, Head } from './ui';
import type { Go } from './nav';

export function OverviewPage({ go }: { go: Go }) {
  const { state, officer } = useStore();
  const imp = E.impact(state);
  const drafts = state.advisories.filter((a) => a.status === 'draft').length;
  const due = E.pendingFollowUps(state).length;
  const alert = state.alerts[0];
  const open = state.cases.filter((c) => c.status !== 'closed');

  return (
    <>
      <Head title={officer?.area ?? ''} sub={new Date().toLocaleDateString('bn-BD', { weekday: 'long', day: 'numeric', month: 'long' })}>
        <button className="btn" onClick={() => go('farmers')}>+ নতুন কৃষক</button>
      </Head>
      {alert ? (
        <div className="banner" style={{ marginBottom: 14, cursor: 'pointer' }} onClick={() => go('climate')}>
          <div className="grow"><b>{alertTypeLabel[alert.type]} · {alert.village}</b><small>{alert.detail} · {alert.source}</small></div>
          {drafts > 0 && <span className="tag warn">{drafts}টি পরামর্শ অনুমোদন বাকি</span>}
        </div>
      ) : <div className="note" style={{ marginBottom: 14 }}>কোনো সক্রিয় জলবায়ু সতর্কতা নেই। <a href="#" onClick={(e) => { e.preventDefault(); go('climate'); }}>সতর্কতা যোগ করুন</a></div>}
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Metric label="নিবন্ধিত কৃষক" value={imp.farmers} note={`${imp.fields}টি জমি`} onClick={() => go('farmers')} />
        <Metric label="খোলা কেস" value={open.length} note={`${open.filter((c) => c.priority !== 'সাধারণ').length}টি উচ্চ অগ্রাধিকার`} onClick={() => go('clinic')} />
        <Metric label="IVR পৌঁছেছে" value={`${imp.reach}%`} note={`${imp.calls}টি কল`} onClick={() => go('ivr')} />
        <Metric label="ফলো-আপ বাকি" value={due} note="IVR বা মাঠ পরিদর্শন" onClick={() => go('followups')} />
      </div>
      <div className="grid">
        <div className="stack">
          <h3 style={{ margin: 0, fontSize: 14 }}>সাম্প্রতিক কেস</h3>
          {open.length === 0 && <Empty text="কোনো খোলা কেস নেই" />}
          {open.slice(0, 4).map((c) => <CaseRow key={c.id} c={c} onClick={() => go('clinic', c.id)} />)}
        </div>
      </div>
    </>
  );
}

function Metric({ label, value, note, onClick }: { label: string; value: number | string; note: string; onClick: () => void }) {
  return <div className="card metric list-item" onClick={onClick} style={{ display: 'block' }}><span>{label}</span><b>{value}</b><span>{note}</span></div>;
}

export function FollowupsPage({ go }: { go: Go }) {
  const { state } = useStore();
  const pending = E.pendingFollowUps(state).sort((a, b) => a.f.due.localeCompare(b.f.due));
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <Head title="ফলো-আপ ও সুস্থতা" sub="চিকিৎসার পর ফসলের অবস্থা" />
      <div className="stack">
        {pending.length === 0 && <Empty text="এখন কোনো ফলো-আপ বাকি নেই" />}
        {pending.map(({ c, f }) => {
          const farmer = state.farmers.find((x) => x.id === c.farmerId);
          const called = state.campaigns.some((k) => k.kind === 'followup' && k.caseId === c.id && k.status === 'scheduled');
          return (
            <div key={f.id} className="card">
              <div className="row">
                <div className="grow"><b>{farmer?.name}</b> <span className="muted small">· {c.issue} · {c.id}</span>
                  <div className="muted small">নির্ধারিত: {f.due} {f.due <= today && <span className="tag red">আজ/বিলম্বিত</span>}</div></div>
                <button className="btn ghost sm" onClick={() => go('clinic', c.id)}>কেস</button>
                {f.method === 'IVR' && <button className="btn ghost sm" disabled={called} onClick={() => { act((s, o) => E.scheduleFollowUpCall(s, c.id, o)); go('ivr'); }}>{called ? 'কল নির্ধারিত' : 'ফলো-আপ কল'}</button>}
              </div>
              <FollowUpRow caseId={c.id} f={f} />
            </div>
          );
        })}
      </div>
    </>
  );
}

export function ReportsPage() {
  const { state } = useStore();
  const imp = E.impact(state);
  const byStatus = Object.keys(caseStatusLabel).map((k) => [caseStatusLabel[k as CaseStatus], state.cases.filter((c) => c.status === k).length] as const);
  const villages = [...new Set(state.farmers.map((f) => f.village))].map((v) => {
    const ids = new Set(state.farmers.filter((f) => f.village === v).map((f) => f.id));
    return { v, farmers: ids.size, cases: state.cases.filter((c) => ids.has(c.farmerId)).length, alerts: state.alerts.filter((a) => a.village === v).length };
  });
  const issues = Object.entries(state.cases.reduce<Record<string, number>>((m, c) => ({ ...m, [c.diagnosis || c.issue]: (m[c.diagnosis || c.issue] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const max = Math.max(1, ...byStatus.map((x) => x[1]));
  return (
    <>
      <Head title="প্রভাব ও প্রতিবেদন" sub="সেবার ফলাফল">
        <button className="btn ghost no-print" onClick={() => window.print()}>প্রিন্ট</button>
      </Head>
      <div className="grid g4" style={{ marginBottom: 16 }}>
        {([['কৃষক', imp.farmers], ['জমি', imp.fields], ['সতর্কতা', imp.alerts], ['অনুমোদিত পরামর্শ', imp.approved], ['IVR কল', imp.calls], ['IVR পৌঁছানো', `${imp.reach}%`], ['মোট কেস', imp.cases], ['IVR থেকে কেস', imp.ivrCases], ['সমাধান', imp.closed], ['রেফার', imp.referred], ['সুস্থতার হার', `${imp.recovery}%`]] as const).map(([l, v]) =>
          <div key={l} className="card metric"><span>{l}</span><b>{v}</b></div>)}
      </div>
      <div className="grid g2">
        <div className="card"><h3>কেসের অবস্থা</h3>
          {byStatus.map(([l, n]) => <div key={l} className="row small" style={{ marginBottom: 8 }}><span style={{ width: 120 }}>{l}</span><div className="bar grow"><i style={{ width: `${(n * 100) / max}%` }} /></div><b style={{ width: 24, textAlign: 'right' }}>{n}</b></div>)}
        </div>
        <div className="card"><h3>গ্রামভিত্তিক কভারেজ</h3>
          <table><thead><tr><th>গ্রাম</th><th>কৃষক</th><th>কেস</th><th>সতর্কতা</th></tr></thead><tbody>{villages.map((r) => <tr key={r.v}><td>{r.v}</td><td>{r.farmers}</td><td>{r.cases}</td><td>{r.alerts}</td></tr>)}</tbody></table>
        </div>
        <div className="card"><h3>সমস্যা নজরদারি</h3>
          {issues.length === 0 ? <div className="muted">এখনও কোনো কেস নেই</div> : <table><tbody>{issues.map(([k, n]) => <tr key={k}><td>{k}</td><td><b>{n}</b></td></tr>)}</tbody></table>}
        </div>
        <div className="card"><h3>অডিট লগ</h3>
          <div style={{ maxHeight: 320, overflow: 'auto' }}><table><tbody>{state.audit.slice(0, 60).map((a, i) => <tr key={i}><td className="muted small" style={{ whiteSpace: 'nowrap' }}>{a.at}</td><td className="small">{a.officer}</td><td className="small">{a.action}</td></tr>)}</tbody></table></div>
        </div>
      </div>
    </>
  );
}

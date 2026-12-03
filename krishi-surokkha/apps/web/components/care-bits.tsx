'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { Alert, Badge, Button, Field, Input, Select, Sheet, Textarea } from '@/components/ui';
import { api, ApiError, type FollowUp, type Outcome, type Referral, type ReferralLevel } from '@/lib/api';
import { date, dateTime, digits } from '@/lib/format';
import { useI18n } from '@/lib/i18n';

export const OUTCOMES: Outcome[] = ['solved', 'improving', 'unchanged', 'worse', 'talk_to_officer'];
const FU_TONE = { scheduled: 'blue', calling: 'blue', done: 'green', missed: 'amber', cancelled: 'grey' } as const;
const OUTCOME_TONE = { solved: 'green', improving: 'green', unchanged: 'amber', worse: 'red', talk_to_officer: 'blue' } as const;
const REF_TONE = { sent: 'amber', accepted: 'blue', answered: 'green', closed: 'grey' } as const;
export const LEVELS: ReferralLevel[] = ['l1', 'l2', 'l3', 'supporting'];

export function OutcomeBadge({ o }: { o: Outcome }) {
  const { t } = useI18n();
  return <Badge tone={OUTCOME_TONE[o]}>{t(`dtmf.${o}`)}</Badge>;
}

export function RefStatus({ s }: { s: Referral['status'] }) {
  const { t } = useI18n();
  return <Badge tone={REF_TONE[s]}>{t(`ref.status.${s}`)}</Badge>;
}

function useErr(e: unknown) {
  const { locale } = useI18n();
  return e instanceof ApiError ? e.message_for(locale) : null;
}

/** One follow-up with its actions. Used on the follow-up list and inside a case. */
export function FollowUpRow({ f, showCase, canWrite, canCall }: { f: FollowUp; showCase?: boolean; canWrite: boolean; canCall: boolean }) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const [recording, setRecording] = useState(false);
  const refresh = () => { qc.invalidateQueries({ queryKey: ['followups'] }); qc.invalidateQueries({ queryKey: ['case'] }); qc.invalidateQueries({ queryKey: ['cases'] }); };
  const call = useMutation({ mutationFn: () => api(`/followups/${f.id}/call-now`, { method: 'POST' }), onSuccess: refresh });
  const cancel = useMutation({ mutationFn: () => api(`/followups/${f.id}/cancel`, { method: 'POST' }), onSuccess: refresh });
  const open = ['scheduled', 'calling', 'missed'].includes(f.status);
  const err = useErr(call.error ?? cancel.error);
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-sm">
      <div className="min-w-0 flex-1">
        {showCase && (
          <p><Link href={`/clinic/${f.case_id}`} className="font-semibold hover:underline">{f.farmer_name}</Link> <span className="text-muted">{f.case_code}</span>
            {' '}<a href={`tel:${f.farmer_phone}`} className="text-brand-700 hover:underline">{digits(f.farmer_phone, locale)}</a></p>
        )}
        <p className="flex flex-wrap items-center gap-2">
          <span>{t(`fu.method.${f.method}`)} · {f.status === 'done' && f.recorded_at ? dateTime(f.recorded_at, locale) : `${t('fu.due')} ${date(f.due_at, locale)}`}</span>
          {f.outcome ? <OutcomeBadge o={f.outcome} /> : <Badge tone={FU_TONE[f.status]}>{t(`fu.status.${f.status}`)}</Badge>}
          {f.overdue && f.status === 'scheduled' && <Badge tone="amber">{t('fu.overdue')}</Badge>}
        </p>
        {f.status === 'missed' && <p className="text-xs text-amber-800">{t('fu.missedHint')}</p>}
        {f.recorded_via && <p className="text-xs text-muted">{t(`fu.via.${f.recorded_via}`)}{f.recorded_by ? ` · ${f.recorded_by}` : ''}{f.note ? ` · ${f.note}` : ''}</p>}
        {err && <p className="text-xs text-red-700">{err}</p>}
      </div>
      {open && (
        <div className="flex flex-wrap gap-2">
          {canCall && f.method === 'ivr' && f.status !== 'calling' && <Button variant="secondary" disabled={call.isPending} onClick={() => call.mutate()}>{t('fu.callNow')}</Button>}
          {canWrite && <Button variant="secondary" onClick={() => setRecording(true)}>{t('fu.record')}</Button>}
          {canWrite && f.status !== 'calling' && <Button variant="ghost" disabled={cancel.isPending} onClick={() => cancel.mutate()}>{t('fu.cancel')}</Button>}
        </div>
      )}
      {recording && <OutcomeSheet f={f} onClose={() => setRecording(false)} onDone={() => { setRecording(false); refresh(); }} />}
    </li>
  );
}

function OutcomeSheet({ f, onClose, onDone }: { f: FollowUp; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const [outcome, setOutcome] = useState<Outcome | ''>('');
  const [note, setNote] = useState('');
  const m = useMutation({ mutationFn: () => api(`/followups/${f.id}/outcome`, { method: 'POST', json: { outcome, note: note || null } }), onSuccess: onDone });
  const err = useErr(m.error);
  return (
    <Sheet title={`${f.case_code} · ${t('fu.record')}`} onClose={onClose}>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        {err && <Alert>{err}</Alert>}
        <fieldset className="flex flex-col gap-2 text-sm">
          <legend className="mb-1 font-medium">{t('fu.outcome')}</legend>
          {OUTCOMES.map((o, i) => (
            <label key={o} className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 has-[:checked]:border-brand-600 has-[:checked]:bg-brand-50">
              <input type="radio" name="outcome" value={o} checked={outcome === o} onChange={() => setOutcome(o)} />
              <span className="w-4 text-muted">{i + 1}</span>{t(`dtmf.${o}`)}
            </label>
          ))}
        </fieldset>
        <p className="text-xs text-muted">{t('fu.rules')}</p>
        <Field label={t('fu.note')}><Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} /></Field>
        <Button type="submit" disabled={!outcome || m.isPending}>{t('common.save')}</Button>
      </form>
    </Sheet>
  );
}

export function AddFollowUpSheet({ caseId, consent, onClose, onDone }: { caseId: number; consent: boolean; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const [day, setDay] = useState(() => new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10));
  const [method, setMethod] = useState<'ivr' | 'field_visit'>(consent ? 'ivr' : 'field_visit');
  const m = useMutation({ mutationFn: () => api(`/cases/${caseId}/followups`, { method: 'POST', json: { due_at: new Date(`${day}T09:00:00`).toISOString(), method } }), onSuccess: onDone });
  const err = useErr(m.error);
  return (
    <Sheet title={t('fu.add')} onClose={onClose}>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        {err && <Alert>{err}</Alert>}
        <Field label={t('fu.date')}><Input type="date" value={day} onChange={(e) => setDay(e.target.value)} required /></Field>
        <Field label={t('fu.method')}>
          <Select value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>
            {consent && <option value="ivr">{t('fu.method.ivr')}</option>}
            <option value="field_visit">{t('fu.method.field_visit')}</option>
          </Select>
        </Field>
        <Button type="submit" disabled={m.isPending}>{t('common.save')}</Button>
      </form>
    </Sheet>
  );
}

export function ReferSheet({ caseId, onClose, onDone }: { caseId: number; onClose: () => void; onDone: (r: Referral) => void }) {
  const { t, locale } = useI18n();
  const [f, setF] = useState({ level: 'l2' as ReferralLevel, institution: '', reason: '' });
  const m = useMutation({ mutationFn: () => api<Referral>(`/cases/${caseId}/referrals`, { method: 'POST', json: f }), onSuccess: onDone });
  const e = m.error instanceof ApiError ? m.error : null;
  return (
    <Sheet title={t('ref.refer')} onClose={onClose}>
      <form className="flex flex-col gap-4" onSubmit={(ev) => { ev.preventDefault(); m.mutate(); }}>
        {e && <Alert>{e.message_for(locale)}</Alert>}
        <Field label={t('ref.level')}>
          <Select value={f.level} onChange={(ev) => setF({ ...f, level: ev.target.value as ReferralLevel })}>
            {LEVELS.map((l) => <option key={l} value={l}>{t(`ref.level.${l}`)}</option>)}
          </Select>
        </Field>
        <Field label={t('ref.institution')} error={e?.field('institution', locale)}><Input value={f.institution} onChange={(ev) => setF({ ...f, institution: ev.target.value })} required minLength={2} /></Field>
        <Field label={t('ref.reason')} error={e?.field('reason', locale)}><Textarea rows={4} value={f.reason} onChange={(ev) => setF({ ...f, reason: ev.target.value })} required minLength={5} /></Field>
        <p className="text-xs text-muted">{t('ref.reasonHint')}</p>
        <Button type="submit" disabled={m.isPending}>{t('ref.refer')}</Button>
      </form>
    </Sheet>
  );
}

/** Follow-up and referral sections of the case workspace (steps 7 and 8). */
export function CaseCare({ caseId, canWrite, canCall, canRefer }: { caseId: number; canWrite: boolean; canCall: boolean; canRefer: boolean }) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const [sheet, setSheet] = useState<null | 'fu' | 'ref'>(null);
  const fus = useQuery({ queryKey: ['followups', 'case', caseId], queryFn: () => api<FollowUp[]>(`/cases/${caseId}/followups`) });
  const refs = useQuery({ queryKey: ['referrals', 'case', caseId], queryFn: () => api<Referral[]>(`/referrals?case_id=${caseId}`), enabled: canRefer });
  const refresh = () => { setSheet(null); qc.invalidateQueries({ queryKey: ['followups'] }); qc.invalidateQueries({ queryKey: ['referrals'] }); qc.invalidateQueries({ queryKey: ['case'] }); };
  const openRef = refs.data?.some((r) => r.status === 'sent' || r.status === 'accepted');
  return (
    <>
      <section className="rounded-xl border border-line bg-white p-5">
        <div className="mb-2 flex items-center justify-between"><h2 className="font-semibold">{t('fu.caseSection')}</h2>
          {canWrite && <Button variant="ghost" onClick={() => setSheet('fu')}>{t('fu.add')}</Button>}</div>
        {fus.data?.length === 0 && <p className="text-sm text-muted">{t('fu.noneCase')}</p>}
        <ul className="divide-y divide-line">{fus.data?.map((f) => <FollowUpRow key={f.id} f={f} canWrite={canWrite} canCall={canCall} />)}</ul>
      </section>
      {canRefer && (
        <section className="rounded-xl border border-line bg-white p-5">
          <div className="mb-2 flex items-center justify-between"><h2 className="font-semibold">{t('ref.caseSection')}</h2>
            {canWrite && !openRef && <Button variant="ghost" onClick={() => setSheet('ref')}>{t('ref.refer')}</Button>}</div>
          {refs.data?.length === 0 && <p className="text-sm text-muted">{t('ref.noneCase')}</p>}
          <ul className="divide-y divide-line text-sm">
            {refs.data?.map((r) => (
              <li key={r.id} className="py-2">
                <p className="flex flex-wrap items-center gap-2"><Link href={`/referrals/${r.id}`} className="font-semibold hover:underline">{r.code}</Link><RefStatus s={r.status} /><span className="text-muted">{r.institution} · {dateTime(r.created_at, locale)}</span></p>
                {r.recommendation && <p className="mt-1 whitespace-pre-line">{r.recommendation}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {sheet === 'fu' && <AddFollowUpSheet caseId={caseId} consent onClose={() => setSheet(null)} onDone={refresh} />}
      {sheet === 'ref' && <ReferSheet caseId={caseId} onClose={() => setSheet(null)} onDone={refresh} />}
    </>
  );
}

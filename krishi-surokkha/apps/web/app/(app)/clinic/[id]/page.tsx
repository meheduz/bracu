'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { CaseCare } from '@/components/care-bits';
import { CaseStatusBadge, PriorityBadge } from '@/components/clinic-bits';
import { Alert, Badge, Button, Card, Field, Input, PageHeader, Select, Sheet, Textarea } from '@/components/ui';
import { CATEGORIES, PRIORITIES, SAMPLES, api, ApiError, upload, type CaseDetail, type CaseStatus, type RxItem } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { dateTime, digits } from '@/lib/format';
import { useI18n, useName } from '@/lib/i18n';

type SheetKind = null | 'notes' | 'test' | 'dx' | 'rx' | { to: CaseStatus };

export default function CasePage() {
  const { id } = useParams<{ id: string }>();
  const { t, locale } = useI18n();
  const name = useName();
  const { data: me } = useMe();
  const qc = useQueryClient();
  const key = ['case', +id];
  const q = useQuery({ queryKey: key, queryFn: () => api<CaseDetail>(`/cases/${id}`) });
  const [sheet, setSheet] = useState<SheetKind>(null);
  const done = (c: CaseDetail) => { qc.setQueryData(key, c); qc.invalidateQueries({ queryKey: ['cases'] }); setSheet(null); };
  const c = q.data;
  if (q.error instanceof ApiError) return <Alert>{q.error.message_for(locale)}</Alert>;
  if (!c || !me) return <p className="text-sm text-muted">{t('common.loading')}</p>;
  const write = can(me, 'cases:write');
  const lab = can(me, 'lab:write');
  const rx = can(me, 'prescriptions:write');

  return (
    <>
      <PageHeader title={`${c.farmer.full_name} · ${c.code}`}
        sub={`${c.crop ? name(c.crop) + ' · ' : ''}${name(c.village)}${c.field ? ' · ' + c.field.code : ''} · ${t(`caseSource.${c.source}`)} · ${c.officer}`}
        action={<div className="flex items-center gap-2"><PriorityBadge p={c.priority} /><CaseStatusBadge s={c.status} /></div>} />

      {write && c.allowed_next.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted">{t('case.moveTo')}:</span>
          {c.allowed_next.map((s) => <Button key={s} variant="secondary" onClick={() => setSheet({ to: s })}>{t(`caseStatus.${s}`)}</Button>)}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="flex flex-col gap-4 lg:col-span-2">
          <Section title={t('case.complaint')} action={write && <Button variant="ghost" onClick={() => setSheet('notes')}>{t('common.edit')}</Button>}>
            <p className="whitespace-pre-line">{c.symptoms}</p>
            <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
              <Item k={t('clinic.complaintAt')} v={dateTime(c.complaint_at, locale)} />
              <Item k={t('clinic.duration')} v={c.duration_days != null ? `${digits(c.duration_days, locale)} ${t('rx.days')}` : '—'} />
              <Item k={t('clinic.affected')} v={c.affected_decimals != null ? `${digits(c.affected_decimals, locale)} ${t('fields.decimals')}` : '—'} />
              <Item k={t('clinic.previous')} v={c.previous_treatment || '—'} />
              <Item k={t('case.category')} v={c.category ? t(`category.${c.category}`) : '—'} />
            </dl>
            {(c.history || c.examination) && (
              <dl className="mt-4 grid gap-3 border-t border-line pt-3 text-sm">
                {c.history && <Item k={t('case.history')} v={c.history} />}
                {c.examination && <Item k={t('case.examination')} v={c.examination} />}
              </dl>
            )}
          </Section>

          <Photos c={c} canUpload={write || lab} onAdded={() => qc.invalidateQueries({ queryKey: key })} />

          <Section title={t('case.tests')} action={lab && <Button variant="ghost" onClick={() => setSheet('test')}>{t('case.addTest')}</Button>}>
            {c.tests.length === 0 && <p className="text-sm text-muted">{t('case.noTests')}</p>}
            <ul className="divide-y divide-line">
              {c.tests.map((x) => (
                <li key={x.id} className="py-2 text-sm">
                  <p className="flex flex-wrap items-center gap-2 font-medium">{x.test_type} <span className="text-muted">· {t(`sample.${x.sample_type}`)} · {x.code}</span>
                    {x.confirmed ? <Badge>{t('case.confirmed')}</Badge> : <Badge tone="amber">{t('case.preliminary')}</Badge>}
                    {x.referral_required && <Badge tone="red">{t('case.needsReferral')}</Badge>}</p>
                  <p>{x.result_value ?? '—'} {x.unit}{x.reference_range && <span className="text-muted"> ({t('case.reference')}: {x.reference_range})</span>}</p>
                  {x.interpretation && <p className="text-muted">{x.interpretation}</p>}
                  <p className="text-xs text-muted">{x.tested_by} · {dateTime(x.created_at, locale)}</p>
                </li>
              ))}
            </ul>
          </Section>

          <Section title={t('case.diagnosis')} action={write && <Button variant="ghost" onClick={() => setSheet('dx')}>{t('case.addDx')}</Button>}>
            {c.diagnoses.length === 0 && <p className="text-sm text-muted">{t('case.noDx')}</p>}
            {c.diagnoses.map((d) => (
              <div key={d.id} className="py-1 text-sm">
                <p className="flex flex-wrap items-center gap-2 font-medium">{d.summary} {d.preliminary && <Badge tone="amber">{t('rx.prelim')}</Badge>}</p>
                <p className="text-xs text-muted">{t(`category.${d.category}`)} · {d.officer} · {dateTime(d.created_at, locale)}</p>
              </div>
            ))}
          </Section>

          <Section title={t('case.prescriptions')} action={rx && c.diagnoses.length > 0 && <Button variant="ghost" onClick={() => setSheet('rx')}>{t('case.addRx')}</Button>}>
            {c.prescriptions.length === 0 && <p className="text-sm text-muted">{c.diagnoses.length ? t('case.noRx') : t('case.rxNeedsDx')}</p>}
            {c.prescriptions.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-1 text-sm">
                <span><b>{r.code}</b> · {digits(r.items.length, locale)} {t('case.steps')} · {dateTime(r.approved_at, locale)}</span>
                <span className="flex gap-3">{can(me, 'ivr:write') && <Link className="font-semibold text-brand-700 hover:underline" href={`/ivr/new?rx=${r.id}`}>{t('case.sendVoice')}</Link>}<Link className="font-semibold text-brand-700 hover:underline" href={`/clinic/${c.id}/rx/${r.id}`}>{t('case.viewPrint')}</Link></span>
              </div>
            ))}
          </Section>

          <CaseCare caseId={c.id} canWrite={write} canCall={can(me, 'ivr:write')} canRefer={can(me, 'referrals:read')} />
        </div>

        <Card>
          <h2 className="mb-3 font-semibold">{t('case.timeline')}</h2>
          <ol className="relative border-l border-line pl-4 text-sm">
            {c.events.map((e, i) => (
              <li key={i} className="mb-4">
                <span className="absolute -left-1.5 mt-1.5 size-3 rounded-full bg-brand-600" />
                <p className="font-medium">{t(`caseStatus.${e.to_status}`)}</p>
                <p className="text-xs text-muted">{e.actor} · {dateTime(e.at, locale)}</p>
                {e.note && <p className="mt-1">{e.note}</p>}
              </li>
            ))}
          </ol>
          <Link href={`/farmers/${c.farmer.id}`} className="text-sm font-semibold text-brand-700 hover:underline">{t('case.farmerRecord')}</Link>
        </Card>
      </div>

      {sheet === 'notes' && <Sheet title={t('case.complaint')} onClose={() => setSheet(null)}><NotesForm c={c} onDone={done} /></Sheet>}
      {sheet === 'test' && <Sheet title={t('case.addTest')} onClose={() => setSheet(null)}><TestForm c={c} onDone={done} /></Sheet>}
      {sheet === 'dx' && <Sheet title={t('case.addDx')} onClose={() => setSheet(null)}><DxForm c={c} onDone={done} /></Sheet>}
      {sheet === 'rx' && <Sheet title={t('case.addRx')} onClose={() => setSheet(null)}><RxForm c={c} onDone={done} /></Sheet>}
      {sheet && typeof sheet === 'object' && <Sheet title={t(`caseStatus.${sheet.to}`)} onClose={() => setSheet(null)}><StatusForm c={c} to={sheet.to} onDone={done} /></Sheet>}
    </>
  );
}

const Item = ({ k, v }: { k: string; v: string }) => <div><dt className="text-xs text-muted">{k}</dt><dd className="whitespace-pre-line">{v}</dd></div>;

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return <Card><div className="mb-2 flex items-center justify-between gap-2"><h2 className="font-semibold">{title}</h2>{action}</div>{children}</Card>;
}

function useCaseMutation(c: CaseDetail, path: string, method: 'POST' | 'PATCH', onDone: (c: CaseDetail) => void) {
  return useMutation({ mutationFn: (json: unknown) => api<CaseDetail>(`/cases/${c.id}${path}`, { method, json }), onSuccess: onDone });
}

function Err({ m }: { m: { error: unknown } }) {
  const { locale } = useI18n();
  return m.error instanceof ApiError && !m.error.body.fields ? <Alert>{m.error.message_for(locale)}</Alert> : null;
}
const fieldErr = (m: { error: unknown }, k: string, locale: 'bn' | 'en') => (m.error instanceof ApiError ? m.error.field(k, locale) : undefined);

function NotesForm({ c, onDone }: { c: CaseDetail; onDone: (c: CaseDetail) => void }) {
  const { t, locale } = useI18n();
  const [f, setF] = useState({ symptoms: c.symptoms, history: c.history ?? '', examination: c.examination ?? '', priority: c.priority, previous_treatment: c.previous_treatment ?? '' });
  const m = useCaseMutation(c, '', 'PATCH', onDone);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  return (
    <form className="flex flex-col gap-4" onSubmit={(e: FormEvent) => { e.preventDefault(); m.mutate({ ...f, history: f.history || null, examination: f.examination || null, previous_treatment: f.previous_treatment || null }); }}>
      <Err m={m} />
      <Field label={t('clinic.symptoms')} error={fieldErr(m, 'symptoms', locale)}><Textarea rows={3} value={f.symptoms} onChange={set('symptoms')} /></Field>
      <Field label={t('case.history')}><Textarea rows={3} value={f.history} onChange={set('history')} placeholder={t('case.historyHint')} /></Field>
      <Field label={t('case.examination')}><Textarea rows={3} value={f.examination} onChange={set('examination')} placeholder={t('case.examHint')} /></Field>
      <Field label={t('clinic.previous')}><Input value={f.previous_treatment} onChange={set('previous_treatment')} /></Field>
      <Field label={t('clinic.priority')}><Select value={f.priority} onChange={set('priority')}>{PRIORITIES.map((p) => <option key={p} value={p}>{t(`priority.${p}`)}</option>)}</Select></Field>
      <Button type="submit" disabled={m.isPending}>{t('common.save')}</Button>
    </form>
  );
}

function TestForm({ c, onDone }: { c: CaseDetail; onDone: (c: CaseDetail) => void }) {
  const { t, locale } = useI18n();
  const [f, setF] = useState({ sample_type: 'soil', test_type: '', result_value: '', unit: '', reference_range: '', interpretation: '', confirmed: false, referral_required: false });
  const m = useCaseMutation(c, '/tests', 'POST', onDone);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  const nul = (v: string) => v || null;
  return (
    <form className="flex flex-col gap-4" onSubmit={(e: FormEvent) => { e.preventDefault(); m.mutate({ ...f, result_value: nul(f.result_value), unit: nul(f.unit), reference_range: nul(f.reference_range), interpretation: nul(f.interpretation) }); }}>
      <Err m={m} />
      <div className="grid grid-cols-2 gap-4">
        <Field label={t('case.sample')}><Select value={f.sample_type} onChange={set('sample_type')}>{SAMPLES.map((s) => <option key={s} value={s}>{t(`sample.${s}`)}</option>)}</Select></Field>
        <Field label={t('case.testType')} error={fieldErr(m, 'test_type', locale)}><Input value={f.test_type} onChange={set('test_type')} placeholder="pH, EC…" /></Field>
        <Field label={t('case.result')}><Input value={f.result_value} onChange={set('result_value')} /></Field>
        <Field label={t('climate.unit')}><Input value={f.unit} onChange={set('unit')} /></Field>
      </div>
      <Field label={t('case.reference')}><Input value={f.reference_range} onChange={set('reference_range')} /></Field>
      <Field label={t('case.interpretation')}><Textarea rows={3} value={f.interpretation} onChange={set('interpretation')} /></Field>
      <fieldset className="flex flex-col gap-2 rounded-lg border border-line p-3 text-sm">
        <legend className="px-1 font-medium">{t('case.resultKind')}</legend>
        <label className="flex items-center gap-2"><input type="radio" className="accent-brand-600" checked={!f.confirmed} onChange={() => setF((s) => ({ ...s, confirmed: false }))} />{t('case.preliminaryLong')}</label>
        <label className="flex items-center gap-2"><input type="radio" className="accent-brand-600" checked={f.confirmed} onChange={() => setF((s) => ({ ...s, confirmed: true }))} />{t('case.confirmedLong')}</label>
      </fieldset>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand-600" checked={f.referral_required} onChange={(e) => setF((s) => ({ ...s, referral_required: e.target.checked }))} />{t('case.needsReferral')}</label>
      <Button type="submit" disabled={m.isPending || f.test_type.trim().length < 2}>{t('common.save')}</Button>
    </form>
  );
}

function DxForm({ c, onDone }: { c: CaseDetail; onDone: (c: CaseDetail) => void }) {
  const { t, locale } = useI18n();
  const [f, setF] = useState({ summary: '', category: c.category ?? 'pest_disease', preliminary: true });
  const m = useCaseMutation(c, '/diagnoses', 'POST', onDone);
  return (
    <form className="flex flex-col gap-4" onSubmit={(e: FormEvent) => { e.preventDefault(); m.mutate(f); }}>
      <Err m={m} />
      <Field label={t('case.dxSummary')} error={fieldErr(m, 'summary', locale)}><Textarea rows={3} value={f.summary} onChange={(e) => setF((s) => ({ ...s, summary: e.target.value }))} /></Field>
      <Field label={t('case.category')}><Select value={f.category} onChange={(e) => setF((s) => ({ ...s, category: e.target.value as typeof f.category }))}>{CATEGORIES.map((x) => <option key={x} value={x}>{t(`category.${x}`)}</option>)}</Select></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand-600" checked={f.preliminary} onChange={(e) => setF((s) => ({ ...s, preliminary: e.target.checked }))} />{t('case.dxPreliminary')}</label>
      <Button type="submit" disabled={m.isPending || f.summary.trim().length < 3}>{t('common.save')}</Button>
    </form>
  );
}

function RxForm({ c, onDone }: { c: CaseDetail; onDone: (c: CaseDetail) => void }) {
  const { t, locale } = useI18n();
  const [dx, setDx] = useState(c.diagnoses.at(-1)!.id);
  const [items, setItems] = useState<RxItem[]>([{ action: '', dose: '', timing: '' }]);
  const [days, setDays] = useState('7');
  const [voice, setVoice] = useState('');
  const m = useCaseMutation(c, '/prescriptions', 'POST', onDone);
  const edit = (i: number, k: keyof RxItem, v: string) => setItems((xs) => xs.map((x, n) => (n === i ? { ...x, [k]: v } : x)));
  const clean = items.filter((x) => x.action.trim()).map((x) => ({ action: x.action.trim(), dose: x.dose || null, timing: x.timing || null }));
  return (
    <form className="flex flex-col gap-4" onSubmit={(e: FormEvent) => { e.preventDefault(); m.mutate({ diagnosis_id: dx, items: clean, follow_up_days: days ? +days : null, voice_bn: voice || null }); }}>
      <Err m={m} />
      <Field label={t('case.diagnosis')}><Select value={dx} onChange={(e) => setDx(+e.target.value)}>{c.diagnoses.map((d) => <option key={d.id} value={d.id}>{d.summary}</option>)}</Select></Field>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm font-medium">{t('rx.plan')}</legend>
        {items.map((x, i) => (
          <div key={i} className="grid gap-2 rounded-lg border border-line p-3">
            <Input value={x.action} onChange={(e) => edit(i, 'action', e.target.value)} placeholder={t('rx.action')} aria-label={t('rx.action')} />
            <div className="grid grid-cols-2 gap-2">
              <Input value={x.dose ?? ''} onChange={(e) => edit(i, 'dose', e.target.value)} placeholder={t('rx.dose')} aria-label={t('rx.dose')} />
              <Input value={x.timing ?? ''} onChange={(e) => edit(i, 'timing', e.target.value)} placeholder={t('rx.timing')} aria-label={t('rx.timing')} />
            </div>
          </div>
        ))}
        <Button type="button" variant="secondary" onClick={() => setItems((xs) => [...xs, { action: '', dose: '', timing: '' }])}>{t('rx.addStep')}</Button>
      </fieldset>
      <Field label={t('rx.followUpDays')} error={fieldErr(m, 'follow_up_days', locale)}><Input value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ''))} inputMode="numeric" /></Field>
      <Field label={t('rx.voice')}><Textarea rows={3} value={voice} onChange={(e) => setVoice(e.target.value)} placeholder={t('rx.voiceHint')} /></Field>
      <Button type="submit" disabled={m.isPending || clean.length === 0}>{t('rx.issue')}</Button>
    </form>
  );
}

function StatusForm({ c, to, onDone }: { c: CaseDetail; to: CaseStatus; onDone: (c: CaseDetail) => void }) {
  const { t } = useI18n();
  const [note, setNote] = useState('');
  const m = useCaseMutation(c, '/status', 'POST', onDone);
  return (
    <form className="flex flex-col gap-4" onSubmit={(e: FormEvent) => { e.preventDefault(); m.mutate({ to, note: note || null }); }}>
      <Err m={m} />
      <p className="text-sm">{t(`caseStatus.${c.status}`)} → <b>{t(`caseStatus.${to}`)}</b></p>
      <Field label={t('adv.note')}><Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <Button type="submit" disabled={m.isPending}>{t('common.save')}</Button>
    </form>
  );
}

function Photos({ c, canUpload, onAdded }: { c: CaseDetail; canUpload: boolean; onAdded: () => void }) {
  const { t, locale } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: (file: File) => { const fd = new FormData(); fd.append('file', file); return upload(`/cases/${c.id}/photos`, fd); },
    onSuccess: onAdded,
  });
  return (
    <Section title={`${t('case.photos')} (${digits(c.photos.length, locale)})`} action={canUpload && c.photos.length < 10 && (
      <>
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) m.mutate(f); e.target.value = ''; }} />
        <Button variant="ghost" disabled={m.isPending} onClick={() => input.current?.click()}>{t('case.addPhoto')}</Button>
      </>
    )}>
      {m.error instanceof ApiError && <div className="mb-2"><Alert>{m.error.field('file', locale) ?? m.error.message_for(locale)}</Alert></div>}
      {c.recordings?.map((r) => (
        <div key={r.id} className="mb-3">
          <p className="mb-1 text-xs text-muted">{t('case.voiceNote')}</p>
          <audio controls preload="none" src={r.url} className="w-full" />
        </div>
      ))}
      {c.photos.length === 0 && <p className="text-sm text-muted">{t('case.noPhotos')}</p>}
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {c.photos.map((p) => (
          <button key={p.id} onClick={() => setOpen(p.url)} className="aspect-square overflow-hidden rounded-lg border border-line bg-canvas">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.url} alt={p.caption ?? ''} className="size-full object-cover" />
          </button>
        ))}
      </div>
      {open && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-ink/80 p-4" onClick={() => setOpen(null)} role="dialog" aria-modal="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={open} alt="" className="max-h-full max-w-full rounded-lg" />
        </div>
      )}
    </Section>
  );
}

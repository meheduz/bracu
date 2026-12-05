'use client';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState, type FormEvent } from 'react';
import { Alert, Button, Card, Field, Input, Notice, PageHeader, Select, Textarea } from '@/components/ui';
import { VoiceRecorder, uploadRecording } from '@/components/voice-recorder';
import { PRIORITIES, api, ApiError, type CaseDetail, type FarmerDetail, type FarmerPage } from '@/lib/api';
import { digits } from '@/lib/format';
import { useI18n, useName } from '@/lib/i18n';
import { enqueue, isNetworkError, useDraft } from '@/lib/offline';

/** Clinic step 1: register the complaint. */
function NewCase() {
  const { t, locale } = useI18n();
  const name = useName();
  const router = useRouter();
  const preset = useSearchParams().get('farmer');
  const [q, setQ] = useState('');
  const [farmerId, setFarmerId] = useState<number | null>(preset ? +preset : null);
  const [f, setF, clearDraft] = useDraft(`case-new:${preset ?? ''}`, { field_id: '', symptoms: '', priority: 'routine', duration_days: '', affected_decimals: '', previous_treatment: '', source: 'clinic' });
  const [queued, setQueued] = useState(false);
  const [voice, setVoice] = useState<Blob | null>(null);
  const [voiceDropped, setVoiceDropped] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  const search = useQuery({ queryKey: ['farmers', 'pick', q], enabled: q.trim().length >= 2 && !farmerId, queryFn: () => api<FarmerPage>(`/farmers?limit=8&q=${encodeURIComponent(q.trim())}`) });
  const farmer = useQuery({ queryKey: ['farmer', farmerId], enabled: !!farmerId, queryFn: () => api<FarmerDetail>(`/farmers/${farmerId}`) });
  useEffect(() => { if (farmer.data?.fields.length === 1) setF((s) => ({ ...s, field_id: String(farmer.data!.fields[0].id) })); }, [farmer.data]);
  const body = () => ({
    farmer_id: farmerId, field_id: f.field_id ? +f.field_id : null, symptoms: f.symptoms.trim() || (voice ? t('case.spokenOnly') : ''), priority: f.priority, source: f.source,
    duration_days: f.duration_days ? +f.duration_days : null, affected_decimals: f.affected_decimals || null, previous_treatment: f.previous_treatment || null,
  });
  const save = useMutation({
    mutationFn: async () => {
      const c = await api<CaseDetail>('/cases', { method: 'POST', json: body() });
      if (voice) await uploadRecording(c.id, voice).catch(() => {}); // the case is saved even if the recording fails
      return c;
    },
    onSuccess: (c) => { clearDraft(); router.push(`/clinic/${c.id}`); },
    onError: async (e) => {
      if (!isNetworkError(e) || !farmerId) return;
      setVoiceDropped(!!voice);
      await enqueue({ kind: 'case', label: `${farmer.data?.full_name ?? ''} · ${f.symptoms.slice(0, 40)}`, path: '/cases', json: body() });
      clearDraft();
      setQueued(true);
    },
  });
  const err = save.error instanceof ApiError ? save.error : null;
  const fe = (k: string) => err?.field(k, locale);

  return (
    <>
      <PageHeader title={t('clinic.new')} />
      <Card className="max-w-3xl">
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }}>
          {err && !err.body.fields && <div className="sm:col-span-2"><Alert>{err.message_for(locale)}</Alert></div>}
          {queued && <div className="sm:col-span-2"><Notice>{t('offline.queued')}{voiceDropped && ` ${t('offline.voiceNotKept')}`}</Notice></div>}
          <div className="sm:col-span-2">
            {farmer.data ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-line p-3 text-sm">
                <span><b>{farmer.data.full_name}</b> · {farmer.data.code} · {digits(farmer.data.phone, locale)} · {name(farmer.data.village)}</span>
                <Button type="button" variant="ghost" onClick={() => { setFarmerId(null); setF((s) => ({ ...s, field_id: '' })); }}>{t('clinic.change')}</Button>
              </div>
            ) : (
              <Field label={t('clinic.farmer')}>
                <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('farmers.search')} autoFocus />
                {search.data && (
                  <ul className="mt-1 divide-y divide-line rounded-lg border border-line font-normal">
                    {search.data.items.length === 0 && <li className="p-2 text-muted">{t('farmers.none')}</li>}
                    {search.data.items.map((x) => (
                      <li key={x.id}><button type="button" className="w-full p-2 text-left hover:bg-canvas" onClick={() => setFarmerId(x.id)}>
                        <b>{x.full_name}</b> <span className="text-muted">· {x.code} · {digits(x.phone, locale)} · {name(x.village)}</span>
                      </button></li>
                    ))}
                  </ul>
                )}
              </Field>
            )}
          </div>
          <Field label={t('clinic.field')} error={fe('field_id')}>
            <Select value={f.field_id} onChange={set('field_id')} disabled={!farmer.data}>
              <option value="">{t('clinic.noField')}</option>
              {farmer.data?.fields.map((x) => <option key={x.id} value={x.id}>{name(x.crop)}{x.variety && ` · ${x.variety}`} · {x.code}</option>)}
            </Select>
          </Field>
          <Field label={t('clinic.priority')}>
            <Select value={f.priority} onChange={set('priority')}>{PRIORITIES.map((p) => <option key={p} value={p}>{t(`priority.${p}`)}</option>)}</Select>
          </Field>
          <Field label={t('clinic.symptoms')} error={fe('symptoms')} className="sm:col-span-2">
            <Textarea rows={4} value={f.symptoms} onChange={set('symptoms')} required={!voice} />
          </Field>
          <div className="sm:col-span-2"><VoiceRecorder value={voice} onChange={setVoice} /></div>
          <Field label={t('clinic.duration')} error={fe('duration_days')}><Input value={f.duration_days} onChange={set('duration_days')} inputMode="numeric" /></Field>
          <Field label={t('clinic.affected')} error={fe('affected_decimals')}><Input value={f.affected_decimals} onChange={set('affected_decimals')} inputMode="decimal" /></Field>
          <Field label={t('clinic.previous')} className="sm:col-span-2"><Input value={f.previous_treatment} onChange={set('previous_treatment')} /></Field>
          <Field label={t('clinic.source')}>
            <Select value={f.source} onChange={set('source')}>
              <option value="clinic">{t('caseSource.clinic')}</option>
              <option value="ivr">{t('caseSource.ivr')}</option>
            </Select>
          </Field>
          <div className="sm:col-span-2"><Button type="submit" disabled={!farmerId || (f.symptoms.trim().length < 3 && !voice) || save.isPending}>{t('clinic.register')}</Button></div>
        </form>
      </Card>
    </>
  );
}

export default function NewCasePage() {
  return <Suspense><NewCase /></Suspense>;
}

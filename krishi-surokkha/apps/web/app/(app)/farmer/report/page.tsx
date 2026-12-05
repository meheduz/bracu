'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Alert, Button, Field, Notice, Select, Textarea } from '@/components/ui';
import { VoiceRecorder, uploadRecording } from '@/components/voice-recorder';
import { api, ApiError, upload, type CaseDetail, type FarmerDetail } from '@/lib/api';
import { enqueue, isNetworkError, useDraft } from '@/lib/offline';
import { useI18n, useName } from '@/lib/i18n';

/** Farmer reports a crop problem. One task, large controls, photo optional. */
export default function ReportProblem() {
  const { t, locale } = useI18n();
  const name = useName();
  const router = useRouter();
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ['me', 'farmer'], queryFn: () => api<FarmerDetail>('/me/farmer') });
  const [draft, setDraft, clearDraft] = useDraft('farmer-report', { field: '', text: '' });
  const { field, text } = draft;
  const setField = (v: string) => setDraft((d) => ({ ...d, field: v }));
  const setText = (v: string) => setDraft((d) => ({ ...d, text: v }));
  const [photo, setPhoto] = useState<File | null>(null);
  const [voice, setVoice] = useState<Blob | null>(null);
  const [voiceDropped, setVoiceDropped] = useState(false);
  const [queued, setQueued] = useState<null | 'ok' | 'no_photo'>(null);
  const body = () => ({ field_id: field ? +field : (me.data?.fields.length === 1 ? me.data.fields[0].id : null), symptoms: text.trim() || (voice ? t('case.spokenOnly') : '') });
  const send = useMutation({
    mutationFn: async () => {
      const c = await api<CaseDetail>('/me/cases', { method: 'POST', json: body() });
      if (photo) { const fd = new FormData(); fd.append('file', photo); await upload(`/cases/${c.id}/photos`, fd); }
      if (voice) await uploadRecording(c.id, voice);
      return c;
    },
    onSuccess: (c) => { clearDraft(); qc.invalidateQueries({ queryKey: ['me', 'cases'] }); router.push(`/farmer/cases/${c.id}`); },
    onError: async (e) => {
      if (!isNetworkError(e)) return;
      // No signal: keep the report on the phone and send it automatically when the connection returns.
      setVoiceDropped(!!voice); // recordings are too large to keep on the phone
      const keptPhoto = await enqueue({ kind: 'self_report', label: body().symptoms.slice(0, 60), path: '/me/cases', json: body() }, photo);
      clearDraft();
      setDraft({ field: '', text: '' });
      setPhoto(null);
      setVoice(null);
      setQueued(keptPhoto ? 'ok' : 'no_photo');
    },
  });
  const err = send.error instanceof ApiError ? send.error : null;
  return (
    <form className="mx-auto flex max-w-2xl flex-col gap-5 text-base" onSubmit={(e: FormEvent) => { e.preventDefault(); send.mutate(); }}>
      <h1 className="text-2xl font-bold">{t('portal.report')}</h1>
      {err && <Alert>{err.field('file', locale) ?? err.message_for(locale)}</Alert>}
      {queued && <Notice>{t('offline.queued')}{queued === 'no_photo' && ` ${t('offline.photoTooBig')}`}{voiceDropped && ` ${t('offline.voiceNotKept')}`}</Notice>}
      {me.data && me.data.fields.length > 1 && (
        <Field label={t('portal.whichField')}>
          <Select className="min-h-12 text-base" value={field} onChange={(e) => setField(e.target.value)}>
            <option value="">{t('common.select')}</option>
            {me.data.fields.map((x) => <option key={x.id} value={x.id}>{name(x.crop)} · {name(x.village)}</option>)}
          </Select>
        </Field>
      )}
      <Field label={t('portal.whatHappened')}>
        <Textarea rows={5} className="text-base" value={text} onChange={(e) => setText(e.target.value)} placeholder={t('portal.whatHint')} />
      </Field>
      <VoiceRecorder value={voice} onChange={setVoice} />
      <label className="flex min-h-12 cursor-pointer items-center justify-center rounded-xl border-2 border-dashed border-line px-4 text-base font-medium text-brand-700">
        <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="hidden" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
        {photo ? `${t('portal.photoAdded')}: ${photo.name}` : t('portal.addPhoto')}
      </label>
      <Button type="submit" className="min-h-14 text-lg" disabled={(text.trim().length < 3 && !voice) || send.isPending}>{t('portal.send')}</Button>
    </form>
  );
}

'use client';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState, type FormEvent } from 'react';
import { Alert, Button, Card, Field, Input, PageHeader, Select, Textarea } from '@/components/ui';
import { api, ApiError, type Advisory, type CampaignDetail, type Crop, type Village, type Voice } from '@/lib/api';
import { digits } from '@/lib/format';
import { useI18n, useName } from '@/lib/i18n';

type Kind = 'advisory' | 'prescription' | 'general';

function NewCampaign() {
  const { t, locale } = useI18n();
  const name = useName();
  const router = useRouter();
  const sp = useSearchParams();
  const [kind, setKind] = useState<Kind>(sp.get('rx') ? 'prescription' : sp.get('advisory') ? 'advisory' : 'advisory');
  const [advisory, setAdvisory] = useState(sp.get('advisory') ?? '');
  const rx = sp.get('rx');
  const [title, setTitle] = useState('');
  const [script, setScript] = useState('');
  const [voice, setVoice] = useState('');
  const [when, setWhen] = useState('');
  const [retries, setRetries] = useState('2');
  const [interval, setIntervalMin] = useState('30');
  const [villages, setVillages] = useState<number[]>([]);
  const [crops, setCrops] = useState<number[]>([]);
  const [stages, setStages] = useState<string[]>([]);

  const advs = useQuery({ queryKey: ['advisories', 'approved'], queryFn: async () => (await api<Advisory[]>('/advisories')).filter((a) => a.status === 'approved' || a.status === 'revised') });
  const voices = useQuery({ queryKey: ['voices'], queryFn: () => api<Voice[]>('/ivr/voices') });
  const vill = useQuery({ queryKey: ['villages', 'all'], queryFn: () => api<Village[]>('/villages') });
  const cropList = useQuery({ queryKey: ['crops'], queryFn: () => api<Crop[]>('/crops') });
  const chosenAdv = advs.data?.find((a) => a.id === +advisory);
  useEffect(() => { if (chosenAdv && !title) setTitle(locale === 'bn' ? chosenAdv.rule.title_bn : chosenAdv.rule.title_en); }, [chosenAdv]); // eslint-disable-line react-hooks/exhaustive-deps

  const body = {
    title: title || '—', kind, advisory_id: kind === 'advisory' && advisory ? +advisory : null, prescription_id: kind === 'prescription' && rx ? +rx : null,
    voice_message_id: voice ? +voice : null, script_bn: script.trim() || null, scheduled_at: when ? new Date(when).toISOString() : null,
    max_retries: +retries, retry_interval_min: +interval, filter: kind === 'general' ? { village_ids: villages, crop_ids: crops, stage_codes: stages } : null,
  };
  const ready = kind === 'general' ? villages.length + crops.length + stages.length > 0 && script.trim().length >= 5 : kind === 'advisory' ? !!advisory : !!rx;
  const preview = useQuery({
    queryKey: ['ivr-preview', JSON.stringify({ ...body, title: '' })], enabled: ready,
    queryFn: () => api<{ total: number; consenting: number; names: string[] }>('/ivr/campaigns/preview', { method: 'POST', json: { ...body, title: 'preview' } }),
    retry: false,
  });
  const save = useMutation({ mutationFn: () => api<CampaignDetail>('/ivr/campaigns', { method: 'POST', json: body }), onSuccess: (c) => router.push(`/ivr/${c.id}`) });
  const err = save.error instanceof ApiError ? save.error : null;
  const fe = (k: string) => err?.field(k, locale);
  const toggle = <T,>(xs: T[], set: (v: T[]) => void, x: T) => set(xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);
  const stageCodes = [...new Map((cropList.data ?? []).filter((c) => !crops.length || crops.includes(c.id)).flatMap((c) => c.stages).map((s) => [s.code, s])).values()];

  return (
    <>
      <PageHeader title={t('ivr.new')} />
      <Card className="max-w-3xl">
        <form className="flex flex-col gap-4" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }}>
          {err && !err.body.fields && <Alert>{err.message_for(locale)}</Alert>}
          {!rx && (
            <Field label={t('ivr.kind')}>
              <Select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
                <option value="advisory">{t('campKind.advisory')}</option>
                <option value="general">{t('campKind.general')}</option>
              </Select>
            </Field>
          )}
          {kind === 'advisory' && (
            <Field label={t('ivr.advisory')} error={fe('advisory_id')}>
              <Select value={advisory} onChange={(e) => setAdvisory(e.target.value)}>
                <option value="">{t('common.select')}</option>
                {advs.data?.map((a) => <option key={a.id} value={a.id}>{a.code} · {locale === 'bn' ? a.rule.title_bn : a.rule.title_en} · {digits(a.farmer_count, locale)} {t('adv.farmers')}</option>)}
              </Select>
              {advs.data?.length === 0 && <span className="text-xs font-normal text-muted">{t('ivr.noApproved')}</span>}
            </Field>
          )}
          {kind === 'prescription' && <p className="text-sm text-muted">{t('ivr.forRx')}</p>}
          {kind === 'general' && (
            <fieldset className="flex flex-col gap-3 rounded-lg border border-line p-4 text-sm">
              <legend className="px-1 font-medium">{t('ivr.recipients')}</legend>
              <Checks label={t('farmers.village')} items={(vill.data ?? []).map((v) => [v.id, name(v)])} value={villages} onToggle={(x) => toggle(villages, setVillages, x)} />
              <Checks label={t('fields.crop')} items={(cropList.data ?? []).map((c) => [c.id, name(c)])} value={crops} onToggle={(x) => toggle(crops, setCrops, x)} />
              <Checks label={t('fields.stage')} items={stageCodes.map((s) => [s.code, name(s)])} value={stages} onToggle={(x) => toggle(stages, setStages, x)} />
              {fe('filter') && <span className="text-xs text-red-700">{fe('filter')}</span>}
            </fieldset>
          )}
          <Field label={t('ivr.titleLabel')} error={fe('title')}><Input value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
          <Field label={t('ivr.script')} error={fe('script_bn')}>
            <Textarea rows={4} value={script} onChange={(e) => setScript(e.target.value)} placeholder={kind === 'general' ? '' : t('ivr.scriptDefault')} />
          </Field>
          <Field label={t('ivr.voice')}>
            <Select value={voice} onChange={(e) => setVoice(e.target.value)}>
              <option value="">{t('ivr.noVoice')}</option>
              {voices.data?.map((v) => <option key={v.id} value={v.id}>{v.title}</option>)}
            </Select>
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={t('ivr.when')}><Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></Field>
            <Field label={t('ivr.retries')}><Select value={retries} onChange={(e) => setRetries(e.target.value)}>{[0, 1, 2, 3].map((n) => <option key={n} value={n}>{digits(n, locale)}</option>)}</Select></Field>
            <Field label={t('ivr.interval')}><Select value={interval} onChange={(e) => setIntervalMin(e.target.value)}>{[15, 30, 60, 120].map((n) => <option key={n} value={n}>{digits(n, locale)} {t('ivr.minutes')}</option>)}</Select></Field>
          </div>
          {preview.data && (
            <p className="rounded-lg bg-canvas p-3 text-sm">
              {digits(preview.data.total, locale)} {t('adv.farmers')} · <b>{digits(preview.data.consenting, locale)} {t('ivr.willBeCalled')}</b>
              {preview.data.total > preview.data.consenting && ` · ${digits(preview.data.total - preview.data.consenting, locale)} ${t('ivr.noConsentSkip')}`}
              {!!preview.data.names.length && <span className="block text-muted">{preview.data.names.join(', ')}</span>}
            </p>
          )}
          <Button type="submit" disabled={!ready || title.trim().length < 3 || save.isPending}>{t('ivr.saveDraft')}</Button>
        </form>
      </Card>
    </>
  );
}

function Checks<T extends string | number>({ label, items, value, onToggle }: { label: string; items: [T, string][]; value: T[]; onToggle: (x: T) => void }) {
  if (!items.length) return null;
  return (
    <div>
      <p className="mb-1.5 font-medium">{label}</p>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {items.map(([id, l]) => <label key={String(id)} className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-brand-600" checked={value.includes(id)} onChange={() => onToggle(id)} />{l}</label>)}
      </div>
    </div>
  );
}

export default function NewCampaignPage() {
  return <Suspense><NewCampaign /></Suspense>;
}

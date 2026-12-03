'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { SeverityBadge, SourceBadge } from '@/components/climate-bits';
import { Alert, Button, Card, Field, Input, Notice, PageHeader, Select, Sheet, Textarea } from '@/components/ui';
import { ALERT_TYPES, SEVERITIES, api, ApiError, type Area, type WeatherAlert } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { dateTime, digits } from '@/lib/format';
import { useI18n, useName } from '@/lib/i18n';

export default function ClimatePage() {
  const { t, locale } = useI18n();
  const name = useName();
  const { data: me } = useMe();
  const qc = useQueryClient();
  const [tab, setTab] = useState<'active' | 'past'>('active');
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<number | null>(null);
  const alerts = useQuery({ queryKey: ['alerts', tab], queryFn: () => api<WeatherAlert[]>(`/climate/alerts?active=${tab === 'active'}`) });
  const writable = !!me && can(me, 'climate:write');
  const cancel = useMutation({
    mutationFn: (id: number) => api(`/climate/alerts/${id}/cancel`, { method: 'POST' }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['alerts'] }); qc.invalidateQueries({ queryKey: ['advisories'] }); },
  });

  return (
    <>
      <PageHeader title={t('climate.title')} action={writable && <Button onClick={() => setCreating(true)}>{t('climate.new')}</Button>} />
      {created !== null && <div className="mb-4"><Notice>{created ? `${digits(created, locale)} ${t('climate.draftsMade')}` : t('climate.noDrafts')} {created > 0 && <Link className="font-semibold underline" href="/advisories">{t('climate.review')}</Link>}</Notice></div>}
      <div className="mb-4 flex gap-1 border-b border-line" role="tablist">
        {(['active', 'past'] as const).map((k) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm ${tab === k ? 'border-brand-600 font-semibold text-brand-700' : 'border-transparent text-muted'}`}>{t(`climate.${k}`)}</button>
        ))}
      </div>
      {alerts.data?.length === 0 && <p className="text-sm text-muted">{tab === 'active' ? t('climate.noneActive') : t('climate.nonePast')}</p>}
      <div className="flex flex-col gap-3">
        {alerts.data?.map((a) => (
          <Card key={a.id} className="p-4">
            <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-semibold">{t(`alert.${a.type}`)} <SeverityBadge s={a.severity} /> <SourceBadge a={a} /></p>
                <p className="mt-1 text-sm text-muted">
                  {name(a.area)} · {dateTime(a.valid_from, locale)}{a.valid_to && ` – ${dateTime(a.valid_to, locale)}`}
                  {a.value != null && ` · ${digits(a.value, locale)} ${a.unit ?? ''}`} · {a.code}
                </p>
                {a.detail && <p className="mt-2 text-sm">{a.detail}</p>}
                {a.cancelled_at && <p className="mt-1 text-xs text-muted">{t('climate.cancelledAt')} {dateTime(a.cancelled_at, locale)}</p>}
              </div>
              <div className="flex items-center gap-2">
                {a.advisories > 0 && <Link href={`/advisories?alert=${a.id}`} className="text-sm font-semibold text-brand-700 hover:underline">{digits(a.advisories, locale)} {t('climate.advisories')}</Link>}
                {writable && a.active && <Button variant="ghost" disabled={cancel.isPending} onClick={() => confirm(t('climate.cancelConfirm')) && cancel.mutate(a.id)}>{t('climate.cancel')}</Button>}
              </div>
            </div>
          </Card>
        ))}
      </div>
      {creating && <Sheet title={t('climate.new')} onClose={() => setCreating(false)}>
        <AlertForm onDone={(n) => { setCreating(false); setCreated(n); setTab('active'); }} />
      </Sheet>}
    </>
  );
}

function AlertForm({ onDone }: { onDone: (drafts: number) => void }) {
  const { t, locale } = useI18n();
  const name = useName();
  const qc = useQueryClient();
  const areas = useQuery({ queryKey: ['areas'], queryFn: () => api<Area[]>('/areas') });
  const [f, setF] = useState({ type: 'flood', severity: 'warning', area_id: '', source: 'officer', valid_to: '', detail: '', value: '', unit: '' });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  const save = useMutation({
    mutationFn: () => api<{ drafts_created: number }>('/climate/alerts', { method: 'POST', json: {
      ...f, area_id: +f.area_id, valid_to: f.valid_to ? new Date(f.valid_to).toISOString() : null, detail: f.detail || null, value: f.value || null, unit: f.unit || null,
    } }),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['alerts'] }); qc.invalidateQueries({ queryKey: ['advisories'] }); onDone(r.drafts_created); },
  });
  const err = save.error instanceof ApiError ? save.error : null;
  const fe = (k: string) => err?.field(k, locale);
  const levels = ['division', 'district', 'upazila', 'union', 'service_area'];
  const sorted = [...(areas.data ?? [])].sort((a, b) => levels.indexOf(a.level) - levels.indexOf(b.level));
  return (
    <form className="flex flex-col gap-4" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }}>
      {err && !err.body.fields && <Alert>{err.message_for(locale)}</Alert>}
      <div className="grid grid-cols-2 gap-4">
        <Field label={t('climate.type')}><Select value={f.type} onChange={set('type')}>{ALERT_TYPES.map((x) => <option key={x} value={x}>{t(`alert.${x}`)}</option>)}</Select></Field>
        <Field label={t('climate.severity')}><Select value={f.severity} onChange={set('severity')}>{SEVERITIES.map((x) => <option key={x} value={x}>{t(`severity.${x}`)}</option>)}</Select></Field>
      </div>
      <Field label={t('climate.area')} error={fe('area_id')}>
        <Select value={f.area_id} onChange={set('area_id')} required>
          <option value="">{t('common.select')}</option>
          {sorted.map((a) => <option key={a.id} value={a.id}>{name(a)} ({t(`level.${a.level}`)})</option>)}
        </Select>
      </Field>
      <Field label={t('climate.source')}>
        <Select value={f.source} onChange={set('source')}>
          <option value="officer">{t('source.officer')}</option>
          <option value="simulator">{t('source.simulator')}</option>
        </Select>
        {f.source === 'simulator' && <span className="text-xs font-normal text-muted">{t('climate.simHelp')}</span>}
      </Field>
      <Field label={t('climate.validTo')} error={fe('valid_to') ?? fe('__root__')}><Input type="datetime-local" value={f.valid_to} onChange={set('valid_to')} /></Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label={t('climate.value')} error={fe('value')}><Input value={f.value} onChange={set('value')} inputMode="decimal" /></Field>
        <Field label={t('climate.unit')}><Input value={f.unit} onChange={set('unit')} placeholder="mm, m, °C, dS/m" /></Field>
      </div>
      <Field label={t('climate.detail')}><Textarea rows={3} value={f.detail} onChange={set('detail')} /></Field>
      <Button type="submit" disabled={!f.area_id || save.isPending}>{t('climate.save')}</Button>
    </form>
  );
}

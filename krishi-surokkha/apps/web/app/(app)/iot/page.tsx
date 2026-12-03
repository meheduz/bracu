'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { Ago, EventBadge, StationStatus, useValue } from '@/components/iot-bits';
import { Alert, Badge, Button, Card, Field, Input, Notice, PageHeader, Select, Sheet } from '@/components/ui';
import { api, ApiError, type Area, type SensorKind, type Station, type StationEvent } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { useI18n, useName } from '@/lib/i18n';

const KINDS: SensorKind[] = ['soil_moisture', 'rainfall', 'water_level', 'temperature', 'humidity', 'ec'];

export default function Stations() {
  const { t } = useI18n();
  const { data: me } = useMe();
  const [adding, setAdding] = useState(false);
  const [key, setKey] = useState<{ code: string; key: string } | null>(null);
  const status = useQuery({ queryKey: ['iot', 'status'], queryFn: () => api<{ simulator: boolean }>('/iot/status') });
  const stations = useQuery({ queryKey: ['iot', 'stations'], queryFn: () => api<Station[]>('/iot/stations'), refetchInterval: 15000 });
  const events = useQuery({ queryKey: ['iot', 'events'], queryFn: () => api<StationEvent[]>('/iot/events'), refetchInterval: 15000 });
  return (
    <>
      <PageHeader title={t('iot.title')} sub={t('iot.sub')} action={can(me, 'iot:write') && <Button onClick={() => setAdding(true)}>{t('iot.add')}</Button>} />
      {status.data?.simulator && <div className="mb-4"><Notice>{t('iot.simOn')}</Notice></div>}
      {key && (
        <div className="mb-4"><Card className="border-amber-300">
          <p className="text-sm font-semibold">{t('iot.keyTitle')} · {key.code}</p>
          <p className="mt-1 text-sm text-muted">{t('iot.keyOnce')}</p>
          <code className="mt-2 block break-all rounded bg-canvas px-3 py-2 text-sm">{key.key}</code>
          <Button variant="ghost" className="mt-2" onClick={() => setKey(null)}>{t('common.close')}</Button>
        </Card></div>
      )}
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="grid gap-4 md:grid-cols-2">
          {stations.data?.length === 0 && <p className="text-sm text-muted">{t('iot.none')}</p>}
          {stations.data?.map((s) => <StationCard key={s.id} s={s} />)}
        </div>
        <Card className="h-fit p-0">
          <h2 className="border-b border-line px-5 py-3 text-sm font-semibold">{t('iot.issues')}</h2>
          {events.data?.length === 0 && <p className="px-5 py-4 text-sm text-muted">{t('iot.noIssues')}</p>}
          <ul className="divide-y divide-line">
            {events.data?.map((e) => (
              <li key={e.id} className="px-5 py-3 text-sm">
                <div className="flex items-center gap-2"><EventBadge e={e} />{e.sensor_kind && <span className="text-muted">{t(`iot.kind.${e.sensor_kind}`)}</span>}</div>
                <Link href={`/iot/${e.station_id}`} className="mt-1 block font-medium hover:underline">{e.station_name}</Link>
                <p className="text-xs text-muted"><Ago iso={e.opened_at} /></p>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      {adding && <AddStation simulator={!!status.data?.simulator} onClose={() => setAdding(false)} onCreated={(code, k) => { setAdding(false); setKey({ code, key: k }); }} />}
    </>
  );
}

function StationCard({ s }: { s: Station }) {
  const { t } = useI18n();
  const name = useName();
  const fmt = useValue();
  return (
    <Link href={`/iot/${s.id}`} className="block rounded-xl border border-line bg-white p-5 hover:border-brand-600">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">{s.name}</h2>
        <StationStatus s={s.status} />
        {s.is_simulated && <Badge tone="grey">{t('iot.simulated')}</Badge>}
      </div>
      <p className="mt-0.5 text-xs text-muted">{s.code} · {name(s.area)} · {t('iot.lastSeen')}: <Ago iso={s.last_seen_at} /></p>
      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        {s.sensors.map((x) => (
          <div key={x.id}>
            <dt className="text-xs text-muted">{t(`iot.kind.${x.kind}`)}</dt>
            <dd className="font-semibold">{fmt(x.latest?.value, x.unit)}{x.latest && x.latest.quality !== 'ok' && <span className="ml-1 text-xs font-normal text-amber-800">{t(`iot.q.${x.latest.quality}`)}</span>}</dd>
          </div>
        ))}
      </dl>
      {s.open_events.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{s.open_events.map((e) => <EventBadge key={e.id} e={e} />)}</div>}
    </Link>
  );
}

function AddStation({ simulator, onClose, onCreated }: { simulator: boolean; onClose: () => void; onCreated: (code: string, key: string) => void }) {
  const { t, locale } = useI18n();
  const name = useName();
  const qc = useQueryClient();
  const areas = useQuery({ queryKey: ['areas'], queryFn: () => api<Area[]>('/areas') });
  const [f, setF] = useState({ name: '', area_id: '', latitude: '', longitude: '', interval_seconds: '300', is_simulated: false });
  const [kinds, setKinds] = useState<SensorKind[]>(['soil_moisture', 'rainfall']);
  const create = useMutation({
    mutationFn: () => api<Station & { device_key: string }>('/iot/stations', { method: 'POST', json: {
      name: f.name, area_id: Number(f.area_id), latitude: f.latitude ? Number(f.latitude) : null, longitude: f.longitude ? Number(f.longitude) : null,
      interval_seconds: Number(f.interval_seconds), is_simulated: f.is_simulated, sensors: kinds.map((kind) => ({ kind })) } }),
    onSuccess: (s) => { qc.invalidateQueries({ queryKey: ['iot'] }); onCreated(s.code, s.device_key); },
  });
  const err = create.error instanceof ApiError ? create.error : null;
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Sheet title={t('iot.add')} onClose={onClose}>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
        {err && <Alert>{err.message_for(locale)}</Alert>}
        <Field label={t('iot.name')} error={err?.field('name', locale)}><Input value={f.name} onChange={set('name')} required minLength={2} /></Field>
        <Field label={t('iot.area')}>
          <Select value={f.area_id} onChange={set('area_id')} required>
            <option value="">{t('common.select')}</option>
            {areas.data?.filter((a) => a.level !== 'division').map((a) => <option key={a.id} value={a.id}>{name(a)}</option>)}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('iot.lat')} error={err?.field('latitude', locale)}><Input inputMode="decimal" value={f.latitude} onChange={set('latitude')} placeholder="25.07" /></Field>
          <Field label={t('iot.lon')} error={err?.field('longitude', locale)}><Input inputMode="decimal" value={f.longitude} onChange={set('longitude')} placeholder="91.40" /></Field>
        </div>
        <Field label={t('iot.interval')} error={err?.field('interval_seconds', locale)}><Input type="number" min={10} value={f.interval_seconds} onChange={set('interval_seconds')} /></Field>
        <fieldset className="text-sm">
          <legend className="mb-1.5 font-medium">{t('iot.sensors')}</legend>
          <div className="grid grid-cols-2 gap-2">
            {KINDS.map((k) => (
              <label key={k} className="flex items-center gap-2">
                <input type="checkbox" checked={kinds.includes(k)} onChange={(e) => setKinds(e.target.checked ? [...kinds, k] : kinds.filter((x) => x !== k))} />
                {t(`iot.kind.${k}`)}
              </label>
            ))}
          </div>
        </fieldset>
        {simulator && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={f.is_simulated} onChange={(e) => setF({ ...f, is_simulated: e.target.checked })} />{t('iot.simStation')}
          </label>
        )}
        <Button type="submit" disabled={create.isPending || !kinds.length}>{t('common.save')}</Button>
      </form>
    </Sheet>
  );
}

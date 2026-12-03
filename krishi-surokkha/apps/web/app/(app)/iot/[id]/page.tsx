'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { use, useState } from 'react';
import { Ago, EventBadge, SensorChart, StationStatus, useValue } from '@/components/iot-bits';
import { Alert, Badge, Button, Card, Field, Input, Notice, PageHeader, Select, Sheet } from '@/components/ui';
import { api, ApiError, type ReadingPoint, type Sensor, type Station } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { date, dateTime, digits } from '@/lib/format';
import { useI18n, useName } from '@/lib/i18n';

const RANGES = [6, 24, 168] as const;

export default function StationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { t, locale } = useI18n();
  const name = useName();
  const { data: me } = useMe();
  const qc = useQueryClient();
  const [hours, setHours] = useState<number>(24);
  const [inject, setInject] = useState(false);
  const [editing, setEditing] = useState<Sensor | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const write = can(me, 'iot:write');
  const status = useQuery({ queryKey: ['iot', 'status'], queryFn: () => api<{ simulator: boolean }>('/iot/status') });
  const st = useQuery({ queryKey: ['iot', 'station', id], queryFn: () => api<Station>(`/iot/stations/${id}`), refetchInterval: 15000 });
  const done = (s: Station) => { qc.setQueryData(['iot', 'station', id], s); qc.invalidateQueries({ queryKey: ['iot'] }); };
  const pause = useMutation({ mutationFn: (paused: boolean) => api<Station>(`/iot/stations/${id}/sim/pause`, { method: 'POST', json: { paused } }), onSuccess: done });
  const maint = useMutation({ mutationFn: (maintenance: boolean) => api<Station>(`/iot/stations/${id}`, { method: 'PATCH', json: { maintenance } }), onSuccess: done });
  const rotate = useMutation({ mutationFn: () => api<{ device_key: string }>(`/iot/stations/${id}/key`, { method: 'POST' }), onSuccess: (r) => setKey(r.device_key) });
  const s = st.data;
  if (!s) return <p className="text-sm text-muted">{t('common.loading')}</p>;
  const sim = s.is_simulated && !!status.data?.simulator;
  return (
    <>
      <p className="mb-2 text-sm"><Link href="/iot" className="text-brand-700 hover:underline">{t('iot.title')}</Link></p>
      <PageHeader
        title={s.name}
        sub={`${s.code} · ${name(s.area)} · ${t('iot.every').replace('{n}', digits(s.interval_seconds, locale))}${s.latitude != null ? ` · ${digits(s.latitude, locale)}, ${digits(s.longitude ?? '', locale)}` : ''}`}
        action={write && (
          <div className="flex flex-wrap gap-2">
            {sim && <Button onClick={() => setInject(true)}>{t('iot.inject')}</Button>}
            {sim && <Button variant="secondary" onClick={() => pause.mutate(!s.sim_paused)}>{s.sim_paused ? t('iot.resume') : t('iot.pause')}</Button>}
            <Button variant="secondary" onClick={() => maint.mutate(s.status !== 'maintenance')}>{s.status === 'maintenance' ? t('iot.maintOff') : t('iot.maintOn')}</Button>
            <Button variant="ghost" onClick={() => confirm(t('iot.rotateConfirm')) && rotate.mutate()}>{t('iot.rotate')}</Button>
          </div>
        )}
      />
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <StationStatus s={s.status} />
        {s.is_simulated && <Badge tone="grey">{t('iot.simulated')}</Badge>}
        <span className="text-muted">{t('iot.lastSeen')}: <Ago iso={s.last_seen_at} /></span>
      </div>
      {s.sim_paused && <div className="mb-4"><Notice>{t('iot.paused')}</Notice></div>}
      {key && (
        <div className="mb-4"><Card className="border-amber-300">
          <p className="text-sm text-muted">{t('iot.keyOnce')}</p>
          <code className="mt-2 block break-all rounded bg-canvas px-3 py-2 text-sm">{key}</code>
          <p className="mt-3 text-xs text-muted">{t('iot.ingestHelp')} <code>POST /api/iot/ingest</code></p>
          <Button variant="ghost" className="mt-2" onClick={() => setKey(null)}>{t('common.close')}</Button>
        </Card></div>
      )}
      {s.open_events.length > 0 && (
        <Card className="mb-6 p-0">
          <h2 className="border-b border-line px-5 py-3 text-sm font-semibold">{t('iot.issues')}</h2>
          <ul className="divide-y divide-line">
            {s.open_events.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5 text-sm">
                <EventBadge e={e} />
                {e.sensor_kind && <span>{t(`iot.kind.${e.sensor_kind}`)}</span>}
                <span className="text-muted">{dateTime(e.opened_at, locale)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <div className="mb-4 flex gap-2" role="group">
        {RANGES.map((h) => <Button key={h} variant={hours === h ? 'primary' : 'secondary'} aria-pressed={hours === h} onClick={() => setHours(h)}>{t(`iot.range.${h}`)}</Button>)}
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        {s.sensors.map((x) => <SensorPanel key={x.id} sensor={x} hours={hours} canEdit={write} onEdit={() => setEditing(x)} />)}
      </div>
      {inject && <InjectSheet station={s} onClose={() => setInject(false)} onDone={(n) => { done(n); setInject(false); }} />}
      {editing && <SensorSheet sensor={editing} onClose={() => setEditing(null)} onDone={(n) => { done(n); setEditing(null); }} />}
    </>
  );
}

function SensorPanel({ sensor, hours, canEdit, onEdit }: { sensor: Sensor; hours: number; canEdit: boolean; onEdit: () => void }) {
  const { t, locale } = useI18n();
  const fmt = useValue();
  const [table, setTable] = useState(false);
  const pts = useQuery({ queryKey: ['iot', 'readings', sensor.id, hours], queryFn: () => api<ReadingPoint[]>(`/iot/sensors/${sensor.id}/readings?hours=${hours}`), refetchInterval: 15000 });
  const overdue = sensor.calibration_due_at && new Date(sensor.calibration_due_at) <= new Date();
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold">{t(`iot.kind.${sensor.kind}`)}</h2>
          <p className="text-2xl font-bold">{fmt(sensor.latest?.value, sensor.unit)}
            {sensor.latest && sensor.latest.quality !== 'ok' && <span className="ml-2 align-middle"><Badge tone="amber">{t(`iot.q.${sensor.latest.quality}`)}</Badge></span>}
          </p>
          <p className="text-xs text-muted">{sensor.latest ? <Ago iso={sensor.latest.measured_at} /> : t('iot.never')}</p>
        </div>
        <div className="flex gap-1">
          <Button variant="ghost" onClick={() => setTable(!table)}>{table ? t('iot.chart') : t('iot.table')}</Button>
          {canEdit && <Button variant="ghost" onClick={onEdit}>{t('common.edit')}</Button>}
        </div>
      </div>
      <div className="mt-3">
        {pts.data?.length === 0 ? <p className="py-16 text-center text-sm text-muted">{t('iot.noData')}</p>
          : pts.data && (table ? (
            <div className="max-h-56 overflow-y-auto text-sm">
              <table className="w-full"><thead className="sticky top-0 bg-white text-left text-xs text-muted"><tr><th className="py-1">{t('iot.time')}</th><th>{t('iot.value')}</th></tr></thead>
                <tbody>{[...pts.data].reverse().map((p) => <tr key={p.t} className="border-t border-line"><td className="py-1">{dateTime(p.t, locale)}</td><td>{fmt(p.v, sensor.unit)}{p.q !== 'ok' && <span className="ml-2 text-xs text-amber-800">{t(`iot.q.${p.q}`)}</span>}</td></tr>)}</tbody>
              </table>
            </div>
          ) : <SensorChart sensor={sensor} points={pts.data} hours={hours} />)}
      </div>
      <p className={`mt-3 text-xs ${overdue ? 'font-semibold text-amber-800' : 'text-muted'}`}>
        {t('iot.calDue')}: {sensor.calibration_due_at ? date(sensor.calibration_due_at, locale) : '–'}
        {sensor.low_threshold != null && ` · ${t('iot.low')} ${fmt(sensor.low_threshold, sensor.unit)}`}
        {sensor.high_threshold != null && ` · ${t('iot.high')} ${fmt(sensor.high_threshold, sensor.unit)}`}
      </p>
    </Card>
  );
}

function InjectSheet({ station, onClose, onDone }: { station: Station; onClose: () => void; onDone: (s: Station) => void }) {
  const { t, locale } = useI18n();
  const [kind, setKind] = useState(station.sensors[0]?.kind ?? 'soil_moisture');
  const [value, setValue] = useState('');
  const unit = station.sensors.find((x) => x.kind === kind)?.unit;
  const m = useMutation({ mutationFn: () => api<Station>(`/iot/stations/${station.id}/sim/reading`, { method: 'POST', json: { kind, value: Number(value) } }), onSuccess: onDone });
  return (
    <Sheet title={t('iot.inject')} onClose={onClose}>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        <p className="text-sm text-muted">{t('iot.injectHint')}</p>
        {m.error instanceof ApiError && <Alert>{m.error.message_for(locale)}</Alert>}
        <Field label={t('iot.sensors')}>
          <Select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
            {station.sensors.filter((x) => x.active).map((x) => <option key={x.id} value={x.kind}>{t(`iot.kind.${x.kind}`)}</option>)}
          </Select>
        </Field>
        <Field label={`${t('iot.value')}${unit ? ` (${unit})` : ''}`}><Input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} required /></Field>
        <Button type="submit" disabled={m.isPending || value === '' || isNaN(Number(value))}>{t('iot.inject')}</Button>
      </form>
    </Sheet>
  );
}

function SensorSheet({ sensor, onClose, onDone }: { sensor: Sensor; onClose: () => void; onDone: (s: Station) => void }) {
  const { t, locale } = useI18n();
  const str = (v: number | null) => (v == null ? '' : String(v));
  const [f, setF] = useState({ low_threshold: str(sensor.low_threshold), high_threshold: str(sensor.high_threshold), valid_min: str(sensor.valid_min), valid_max: str(sensor.valid_max), calibration_due_at: sensor.calibration_due_at?.slice(0, 10) ?? '' });
  const [recal, setRecal] = useState(false);
  const num = (v: string) => (v.trim() === '' ? null : Number(v));
  const m = useMutation({
    mutationFn: () => api<Station>(`/iot/sensors/${sensor.id}`, { method: 'PATCH', json: {
      low_threshold: num(f.low_threshold), high_threshold: num(f.high_threshold), valid_min: num(f.valid_min), valid_max: num(f.valid_max),
      calibration_due_at: f.calibration_due_at ? new Date(f.calibration_due_at).toISOString() : null,
      ...(recal ? { calibrated_at: new Date().toISOString() } : {}) } }),
    onSuccess: onDone,
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Sheet title={`${t(`iot.kind.${sensor.kind}`)} · ${t('iot.settings')}`} onClose={onClose}>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        {m.error instanceof ApiError && <Alert>{m.error.message_for(locale)}</Alert>}
        <div className="grid grid-cols-2 gap-3">
          <Field label={`${t('iot.low')} (${sensor.unit})`}><Input inputMode="decimal" value={f.low_threshold} onChange={set('low_threshold')} /></Field>
          <Field label={`${t('iot.high')} (${sensor.unit})`}><Input inputMode="decimal" value={f.high_threshold} onChange={set('high_threshold')} /></Field>
          <Field label={t('iot.validMin')}><Input inputMode="decimal" value={f.valid_min} onChange={set('valid_min')} /></Field>
          <Field label={t('iot.validMax')}><Input inputMode="decimal" value={f.valid_max} onChange={set('valid_max')} /></Field>
        </div>
        <p className="text-sm text-muted">{t('iot.calibrated')}: {sensor.calibrated_at ? date(sensor.calibrated_at, locale) : '–'}</p>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={recal} onChange={(e) => setRecal(e.target.checked)} />{t('iot.markCalibrated')}</label>
        <Field label={t('iot.calDue')}><Input type="date" value={f.calibration_due_at} onChange={set('calibration_due_at')} /></Field>
        <Button type="submit" disabled={m.isPending}>{t('common.save')}</Button>
      </form>
    </Sheet>
  );
}

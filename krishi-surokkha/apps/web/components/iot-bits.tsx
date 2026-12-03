'use client';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Badge } from '@/components/ui';
import type { ReadingPoint, Sensor, Station, StationEvent } from '@/lib/api';
import { dateTime, digits } from '@/lib/format';
import { useI18n } from '@/lib/i18n';

const STATUS_TONE = { pending: 'grey', online: 'green', offline: 'red', maintenance: 'amber' } as const;
const EVENT_TONE = { offline: 'red', missing_data: 'amber', calibration_due: 'amber', out_of_range: 'amber' } as const;

export function StationStatus({ s }: { s: Station['status'] }) {
  const { t } = useI18n();
  return <Badge tone={STATUS_TONE[s]}>{t(`iot.status.${s}`)}</Badge>;
}

export function EventBadge({ e }: { e: StationEvent }) {
  const { t } = useI18n();
  return <Badge tone={EVENT_TONE[e.kind]}>{t(`iot.event.${e.kind}`)}</Badge>;
}

export function useValue() {
  const { locale } = useI18n();
  return (v: number | null | undefined, unit?: string) =>
    v == null ? '–' : `${digits(new Intl.NumberFormat('en', { maximumFractionDigits: 1 }).format(v), locale)}${unit ? ` ${unit}` : ''}`;
}

/** "3 min ago" style label; the exact time is in the title attribute. */
export function Ago({ iso }: { iso: string | null }) {
  const { t, locale } = useI18n();
  if (!iso) return <span className="text-muted">{t('iot.never')}</span>;
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  const rtf = new Intl.RelativeTimeFormat(locale === 'bn' ? 'bn-BD' : 'en-GB', { numeric: 'auto' });
  const label = s < 60 ? rtf.format(-Math.round(s), 'second') : s < 3600 ? rtf.format(-Math.round(s / 60), 'minute') : s < 86400 ? rtf.format(-Math.round(s / 3600), 'hour') : rtf.format(-Math.round(s / 86400), 'day');
  return <time dateTime={iso} title={dateTime(iso, locale)}>{label}</time>;
}

const tick = { fontSize: 11, fill: '#6b7280' };

export function SensorChart({ sensor, points, hours }: { sensor: Sensor; points: ReadingPoint[]; hours: number }) {
  const { t, locale } = useI18n();
  const fmt = useValue();
  const data = points.map((p) => ({ t: new Date(p.t).getTime(), v: p.q === 'ok' ? p.v : null, raw: p.v, q: p.q }));
  const axisTime = new Intl.DateTimeFormat(locale === 'bn' ? 'bn-BD' : 'en-GB', hours > 24 ? { day: 'numeric', month: 'short' } : { hour: '2-digit', minute: '2-digit' });
  const ys = data.flatMap((d) => (d.v == null ? [] : [d.v]));
  const refs = [sensor.low_threshold, sensor.high_threshold].filter((x): x is number => x != null);
  const lo = Math.min(...ys, ...refs), hi = Math.max(...ys, ...refs);
  const pad = (hi - lo) * 0.1 || 1;
  return (
    <div className="h-56 w-full" role="img" aria-label={`${t(`iot.kind.${sensor.kind}`)}: ${points.length}`}>
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="#eef0ee" vertical={false} />
          <XAxis dataKey="t" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={(v) => axisTime.format(v)} tick={tick} tickLine={false} axisLine={{ stroke: '#d6dbd6' }} minTickGap={40} />
          <YAxis domain={[Math.floor(lo - pad), Math.ceil(hi + pad)]} tick={tick} tickLine={false} axisLine={false} width={40} tickFormatter={(v) => digits(v, locale)} />
          {sensor.low_threshold != null && <ReferenceLine y={sensor.low_threshold} stroke="#b45309" strokeDasharray="4 4" label={{ value: t('iot.low'), position: 'insideBottomRight', fontSize: 11, fill: '#92400e' }} />}
          {sensor.high_threshold != null && <ReferenceLine y={sensor.high_threshold} stroke="#b45309" strokeDasharray="4 4" label={{ value: t('iot.high'), position: 'insideTopRight', fontSize: 11, fill: '#92400e' }} />}
          <Tooltip
            cursor={{ stroke: '#9ca3af', strokeWidth: 1 }}
            content={({ active, payload }) => {
              const d = active && payload?.[0]?.payload;
              if (!d) return null;
              return (
                <div className="rounded-lg border border-line bg-white px-3 py-2 text-xs shadow-sm">
                  <p className="text-muted">{dateTime(new Date(d.t).toISOString(), locale)}</p>
                  <p className="mt-0.5 font-semibold">{fmt(d.raw, sensor.unit)}{d.q !== 'ok' && <span className="ml-2 font-normal text-amber-800">{t(`iot.q.${d.q}`)}</span>}</p>
                </div>
              );
            }}
          />
          <Line type="monotone" dataKey="v" stroke="#1f6b45" strokeWidth={2} dot={false} activeDot={{ r: 4, stroke: '#fff', strokeWidth: 2 }} connectNulls={false} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

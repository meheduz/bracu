'use client';
import type { ReactNode } from 'react';
import type { FieldRow } from '@/lib/api';
import { date, digits } from '@/lib/format';
import { useI18n, useName } from '@/lib/i18n';

/** One field as shown on the Farm Health Record and in the farmer portal. */
export function FieldCard({ field, action, large }: { field: FieldRow; action?: ReactNode; large?: boolean }) {
  const { t, locale } = useI18n();
  const name = useName();
  const rows: [string, ReactNode][] = [
    [t('fields.season'), t(`season.${field.season}`)],
    [t('fields.land'), `${digits(field.land_decimals, locale)} ${t('fields.decimals')}`],
    [t('fields.stage'), field.stage ? name(field.stage) : '—'],
    [t('fields.planted'), date(field.planting_date, locale) || '—'],
    [t('fields.maturity'), date(field.expected_maturity, locale) || '—'],
    [t('fields.flood'), t(`flood.${field.flood_exposure}`)],
  ];
  if (!large) rows.push(
    [t('fields.irrigation'), field.irrigation_source ? t(`irrigation.${field.irrigation_source}`) : '—'],
    [t('fields.soil'), field.soil_type ? t(`soil.${field.soil_type}`) : '—'],
  );
  return (
    <div className="rounded-xl border border-line bg-white p-4">
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <p className={large ? 'text-lg font-bold' : 'font-semibold'}>{name(field.crop)}{field.variety && ` · ${field.variety}`}</p>
          <p className="text-xs text-muted">{name(field.village)} · {field.code}</p>
        </div>
        {action}
      </div>
      <dl className={`grid grid-cols-2 gap-x-4 gap-y-2 ${large ? 'text-base' : 'text-sm'}`}>
        {rows.map(([k, v]) => <div key={k}><dt className="text-xs text-muted">{k}</dt><dd>{v}</dd></div>)}
      </dl>
      {!large && field.latitude != null && <p className="mt-2 text-xs text-muted">GPS {field.latitude.toFixed(5)}, {field.longitude?.toFixed(5)}</p>}
    </div>
  );
}

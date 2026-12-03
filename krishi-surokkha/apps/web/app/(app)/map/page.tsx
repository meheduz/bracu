'use client';
import { useQuery } from '@tanstack/react-query';
import dynamic from 'next/dynamic';
import { RISK_COLOR } from '@/components/risk-map';
import { PageHeader } from '@/components/ui';
import { api, type RiskMap } from '@/lib/api';
import { digits } from '@/lib/format';
import { useI18n, useName } from '@/lib/i18n';

const MapView = dynamic(() => import('@/components/risk-map'), { ssr: false });

export default function MapPage() {
  const { t, locale } = useI18n();
  const name = useName();
  const { data } = useQuery({ queryKey: ['risk-map'], queryFn: () => api<RiskMap>('/reports/map'), refetchInterval: 60000 });
  return (
    <>
      <PageHeader title={t('map.title')} sub={t('map.sub')} />
      <div className="mb-3 flex flex-wrap items-center gap-4 text-sm">
        {(['low', 'medium', 'high'] as const).map((r) => <span key={r} className="flex items-center gap-1.5"><span className="size-3 rounded-full" style={{ background: RISK_COLOR[r] }} aria-hidden />{t(`map.risk.${r}`)}</span>)}
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-[#257de0]" aria-hidden />{t('map.station')}</span>
        <span className="text-xs text-muted">{t('map.rule')}</span>
      </div>
      {data && (data.villages.length === 0 && data.stations.length === 0 ? <p className="text-sm text-muted">{t('map.noCoords')}</p> : <MapView data={data} />)}
      {data && data.villages.length > 0 && (
        <table className="mt-4 w-full text-sm">
          <thead className="text-left text-xs text-muted"><tr><th className="py-1">{t('map.village')}</th><th>{t('map.riskCol')}</th><th>{t('map.farmers')}</th><th>{t('map.openCases')}</th><th>{t('map.alerts')}</th></tr></thead>
          <tbody>
            {data.villages.map((v) => (
              <tr key={v.id} className="border-t border-line">
                <td className="py-1.5 font-medium">{name(v)}</td><td>{t(`map.risk.${v.risk}`)}</td><td>{digits(v.farmers, locale)}</td><td>{digits(v.open_cases, locale)}</td>
                <td>{v.alerts.map((a) => t(`alert.${a.type}`)).join(', ') || '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

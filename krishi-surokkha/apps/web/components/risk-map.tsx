'use client';
import 'leaflet/dist/leaflet.css';
import Link from 'next/link';
import { CircleMarker, MapContainer, Popup, TileLayer, Tooltip } from 'react-leaflet';
import type { RiskMap } from '@/lib/api';
import { digits } from '@/lib/format';
import { useI18n, useName } from '@/lib/i18n';

// Status colours (good / warning / critical), always shown with a text label in the legend and popups.
export const RISK_COLOR = { low: '#1f6b45', medium: '#c27c00', high: '#c0392b' } as const;
const STATION = { online: '#257de0', offline: '#6b7280', pending: '#6b7280', maintenance: '#6b7280' } as Record<string, string>;

export default function RiskMapView({ data }: { data: RiskMap }) {
  const { t, locale } = useI18n();
  const name = useName();
  const pts = [...data.villages, ...data.stations];
  const bounds: [number, number][] = pts.map((p) => [p.lat, p.lon]);
  const view = bounds.length > 1 ? { bounds, boundsOptions: { padding: [40, 40] as [number, number] } } : { center: (bounds[0] ?? [24.9, 91.4]) as [number, number], zoom: 12 };
  const n = (v: number) => digits(v, locale);
  return (
    <MapContainer {...view} scrollWheelZoom className="h-[60vh] min-h-80 w-full rounded-xl border border-line" attributionControl>
      <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution="&copy; OpenStreetMap" />
      {data.villages.map((v) => (
        <CircleMarker key={v.id} center={[v.lat, v.lon]} radius={10 + Math.min(v.farmers, 20)} pathOptions={{ color: '#fff', weight: 2, fillColor: RISK_COLOR[v.risk], fillOpacity: 0.85 }}>
          <Tooltip>{name(v)} · {t(`map.risk.${v.risk}`)}</Tooltip>
          <Popup>
            <p className="font-semibold">{name(v)}</p>
            <p>{t(`map.risk.${v.risk}`)}</p>
            <p>{t('map.farmers')}: {n(v.farmers)} · {t('map.openCases')}: {n(v.open_cases)} · {t('map.cases30')}: {n(v.cases_30d)}</p>
            {v.alerts.length > 0 && <p>{t('map.alerts')}: {v.alerts.map((a) => `${t(`alert.${a.type}`)} (${t(`severity.${a.severity}`)})`).join(', ')}</p>}
          </Popup>
        </CircleMarker>
      ))}
      {data.stations.map((s) => (
        <CircleMarker key={`s${s.id}`} center={[s.lat, s.lon]} radius={6} pathOptions={{ color: '#fff', weight: 2, fillColor: STATION[s.status] ?? '#6b7280', fillOpacity: 1 }}>
          <Tooltip>{t('map.station')}: {s.name}</Tooltip>
          <Popup><p className="font-semibold">{s.name}</p><p>{s.code} · {t(`iot.status.${s.status}`)}</p><Link href={`/iot/${s.id}`}>{t('nav.iot')}</Link></Popup>
        </CircleMarker>
      ))}
    </MapContainer>
  );
}

'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Card, PageHeader, Stat } from '@/components/ui';
import { AuditTable } from '@/components/audit-table';
import { api, type AuditRow, type Overview, type Role } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { digits } from '@/lib/format';
import { useI18n, useName } from '@/lib/i18n';

const ROLE_ORDER: Role[] = ['admin', 'officer', 'specialist', 'lab_technician', 'farmer', 'super_admin'];
const LEVELS = ['district', 'upazila', 'union', 'service_area'] as const;

export default function AdminOverview() {
  const { t, locale } = useI18n();
  const name = useName();
  const { data: me } = useMe();
  const { data: ov } = useQuery({ queryKey: ['overview'], queryFn: () => api<Overview>('/reports/overview') });
  const { data: audit } = useQuery({
    queryKey: ['audit', 'recent'], enabled: can(me, 'audit:read'),
    queryFn: () => api<{ items: AuditRow[] }>('/audit?limit=8'),
  });
  const n = (v: number | undefined) => digits(v ?? 0, locale);
  const active = ov ? Object.values(ov.users_by_role).reduce((a, b) => a + (b ?? 0), 0) : 0;

  return (
    <>
      <PageHeader title={t('overview.title')} sub={me?.area ? name(me.area) : t('home.noArea')} />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={t('overview.activeUsers')} value={n(active)} />
        <Stat label={t('overview.last7')} value={n(ov?.active_last_7_days)} />
        <Stat label={t('overview.never')} value={n(ov?.never_logged_in)} />
        <Stat label={t('overview.inactive')} value={n(ov?.inactive_users)} />
      </div>
      <div className="mb-6 grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 font-semibold">{t('overview.byRole')}</h2>
          <ul className="divide-y divide-line text-sm">
            {ROLE_ORDER.filter((r) => ov?.users_by_role[r]).map((r) => (
              <li key={r} className="flex justify-between py-2"><span>{t(`role.${r}`)}</span><span className="font-semibold">{n(ov?.users_by_role[r])}</span></li>
            ))}
          </ul>
        </Card>
        <Card>
          <h2 className="mb-3 font-semibold">{t('overview.areas')}</h2>
          <ul className="divide-y divide-line text-sm">
            {LEVELS.filter((l) => ov?.areas_by_level[l]).map((l) => (
              <li key={l} className="flex justify-between py-2"><span>{t(`level.${l}`)}</span><span className="font-semibold">{n(ov?.areas_by_level[l])}</span></li>
            ))}
            <li className="flex justify-between py-2"><span>{t('overview.villages')}</span><span className="font-semibold">{n(ov?.villages)}</span></li>
          </ul>
        </Card>
      </div>
      {audit && (
        <Card className="p-0">
          <div className="flex items-center justify-between px-5 py-4">
            <h2 className="font-semibold">{t('overview.recent')}</h2>
            <Link href="/admin/audit" className="text-sm font-medium text-brand-700 hover:underline">{t('overview.seeAll')}</Link>
          </div>
          <AuditTable rows={audit.items} />
        </Card>
      )}
    </>
  );
}

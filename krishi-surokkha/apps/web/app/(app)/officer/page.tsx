'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { RoleHome } from '@/components/home';
import { Card } from '@/components/ui';
import { api, type Village } from '@/lib/api';
import { useI18n, useName, type Key } from '@/lib/i18n';

/** The officer's everyday tasks, one tap each. */
const ACTIONS: { href: string; key: Key }[] = [
  { href: '/farmers/new', key: 'home.act.register' },
  { href: '/farmers', key: 'nav.farmers' },
  { href: '/clinic/new', key: 'home.act.newCase' },
  { href: '/clinic', key: 'nav.clinic' },
  { href: '/climate', key: 'nav.climate' },
  { href: '/advisories', key: 'nav.advisories' },
  { href: '/ivr', key: 'nav.ivr' },
  { href: '/ivr/callbacks', key: 'home.act.callbacks' },
  { href: '/followups', key: 'nav.followups' },
  { href: '/referrals', key: 'nav.referrals' },
  { href: '/iot', key: 'nav.iot' },
  { href: '/resources', key: 'nav.resources' },
];

export default function OfficerHome() {
  const { t } = useI18n();
  const name = useName();
  const { data: villages } = useQuery({ queryKey: ['villages', 'mine'], queryFn: () => api<Village[]>('/villages') });
  return (
    <>
      <RoleHome />
      <nav aria-label={t('home.actions')} className="mt-4">
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {ACTIONS.map((a) => (
            <li key={a.href}>
              <Link href={a.href} className="flex h-full min-h-20 items-center justify-center rounded-xl border border-line bg-white p-3 text-center text-sm font-semibold text-brand-700 hover:bg-brand-50">
                {t(a.key)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <Card className="mt-4">
        <h2 className="mb-3 font-semibold">{t('officer.villages')}</h2>
        {villages?.length === 0 && <p className="text-sm text-muted">{t('officer.noVillages')}</p>}
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {villages?.map((v) => <li key={v.id} className="rounded-lg border border-line px-3 py-2 text-sm">{name(v)}</li>)}
        </ul>
      </Card>
    </>
  );
}

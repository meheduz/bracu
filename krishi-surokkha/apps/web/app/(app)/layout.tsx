'use client';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { Shell } from '@/components/shell';
import { ROLE_HOME, useMe } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';

// Which role may open which section. The API enforces permissions on every
// request; this only keeps people out of screens they cannot use.
const SECTION_ROLES: Record<string, string[]> = {
  '/admin': ['super_admin', 'admin'],
  '/officer': ['officer'],
  '/specialist': ['specialist'],
  '/lab': ['lab_technician'],
  '/farmers': ['super_admin', 'admin', 'officer', 'specialist'],
  '/climate': ['super_admin', 'admin', 'officer', 'specialist'],
  '/advisories': ['super_admin', 'admin', 'officer', 'specialist'],
  '/rules': ['super_admin', 'admin', 'officer', 'specialist'],
  '/clinic': ['super_admin', 'admin', 'officer', 'specialist', 'lab_technician'],
  '/ivr': ['super_admin', 'admin', 'officer'],
  '/iot': ['super_admin', 'admin', 'officer'],
  '/followups': ['super_admin', 'admin', 'officer'],
  '/referrals': ['super_admin', 'admin', 'officer', 'specialist'],
  '/resources': ['super_admin', 'admin', 'officer', 'specialist', 'lab_technician'],
  '/analytics': ['super_admin', 'admin', 'officer', 'specialist'],
  '/map': ['super_admin', 'admin', 'officer', 'specialist'],
  '/farmer': ['farmer'],
};

export default function AppLayout({ children }: { children: ReactNode }) {
  const { data: me, isLoading, isError, refetch } = useMe();
  const { t } = useI18n();
  const path = usePathname();
  const router = useRouter();
  const section = Object.keys(SECTION_ROLES).find((s) => path === s || path.startsWith(`${s}/`));
  const allowed = !!me && (!section || SECTION_ROLES[section].includes(me.role));

  useEffect(() => {
    if (isLoading || isError) return;
    if (!me) router.replace('/login');
    else if (me.must_change_password && path !== '/account') router.replace('/account');
    else if (!allowed) router.replace(ROLE_HOME[me.role]);
  }, [me, isLoading, isError, allowed, router]);

  if (isError) return <div className="p-8 text-sm">{t('common.loading')} <button className="underline" onClick={() => refetch()}>{t('common.retry')}</button></div>;
  if (!me || !allowed || (me.must_change_password && path !== '/account')) return <div className="p-8 text-sm text-muted">{t('common.loading')}</div>;
  return <Shell me={me}>{children}</Shell>;
}

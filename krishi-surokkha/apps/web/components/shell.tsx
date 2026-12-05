'use client';
import { OfflineBar } from '@/components/offline-bar';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import type { Me, Role } from '@/lib/api';
import { ROLE_HOME, can, useLogout } from '@/lib/auth';
import { useI18n, useName, type Key } from '@/lib/i18n';

type NavItem = { href: string; key: Key; perm?: string };

// Only pages that exist are listed. Each phase adds its own entries here.
const ADMIN: NavItem[] = [
  { href: '/admin', key: 'nav.overview' },
  { href: '/farmers', key: 'nav.farmers', perm: 'farmers:read' },
  { href: '/clinic', key: 'nav.clinic', perm: 'cases:read' },
  { href: '/followups', key: 'nav.followups', perm: 'cases:read' },
  { href: '/referrals', key: 'nav.referrals', perm: 'referrals:read' },
  { href: '/climate', key: 'nav.climate', perm: 'climate:read' },
  { href: '/advisories', key: 'nav.advisories', perm: 'climate:read' },
  { href: '/rules', key: 'nav.rules', perm: 'rules:read' },
  { href: '/ivr', key: 'nav.ivr', perm: 'ivr:read' },
  { href: '/iot', key: 'nav.iot', perm: 'iot:read' },
  { href: '/map', key: 'nav.map', perm: 'reports:read' },
  { href: '/analytics', key: 'nav.analytics', perm: 'reports:read' },
  { href: '/resources', key: 'nav.resources' },
  { href: '/admin/users', key: 'nav.users', perm: 'users:read' },
  { href: '/admin/roles', key: 'nav.roles', perm: 'users:read' },
  { href: '/admin/areas', key: 'nav.areas', perm: 'areas:read' },
  { href: '/admin/audit', key: 'nav.audit', perm: 'audit:read' },
];
const NAV: Record<Role, NavItem[]> = {
  super_admin: ADMIN,
  admin: ADMIN,
  officer: [{ href: '/officer', key: 'nav.home' }, { href: '/farmers', key: 'nav.farmers' }, { href: '/clinic', key: 'nav.clinic' }, { href: '/followups', key: 'nav.followups' }, { href: '/referrals', key: 'nav.referrals' },
    { href: '/climate', key: 'nav.climate' }, { href: '/advisories', key: 'nav.advisories' }, { href: '/ivr', key: 'nav.ivr' }, { href: '/iot', key: 'nav.iot' }, { href: '/map', key: 'nav.map' },
    { href: '/analytics', key: 'nav.analytics' }, { href: '/resources', key: 'nav.resources' }, { href: '/rules', key: 'nav.rules' }],
  specialist: [{ href: '/specialist', key: 'nav.referrals' }, { href: '/farmers', key: 'nav.farmers' }, { href: '/clinic', key: 'nav.clinic' }, { href: '/climate', key: 'nav.climate' }, { href: '/advisories', key: 'nav.advisories' }, { href: '/rules', key: 'nav.rules' }, { href: '/map', key: 'nav.map' }, { href: '/analytics', key: 'nav.analytics' }, { href: '/resources', key: 'nav.resources' }],
  lab_technician: [{ href: '/lab', key: 'nav.home' }, { href: '/clinic', key: 'nav.clinic' }, { href: '/resources', key: 'nav.resources' }],
  farmer: [{ href: '/farmer', key: 'nav.home' }, { href: '/farmer/report', key: 'nav.report' }],
};

export function Shell({ me, children }: { me: Me; children: ReactNode }) {
  const { t, locale, setLocale } = useI18n();
  const name = useName();
  const path = usePathname();
  const logout = useLogout();
  const [open, setOpen] = useState(false);
  const items = [...NAV[me.role].filter((i) => !i.perm || can(me, i.perm)), { href: '/account', key: 'nav.account' as Key }];
  const active = (href: string) => (href === ROLE_HOME[me.role] ? path === href : path === href || path.startsWith(`${href}/`));

  const nav = (
    <nav className="flex flex-col gap-1" aria-label="Main">
      {items.map((i) => (
        <Link key={i.href} href={i.href} onClick={() => setOpen(false)} aria-current={active(i.href) ? 'page' : undefined}
          className={`rounded-lg px-3 py-2 text-sm ${active(i.href) ? 'bg-brand-700 font-semibold text-white' : 'text-brand-100 hover:bg-brand-700/60'}`}>
          {t(i.key)}
        </Link>
      ))}
    </nav>
  );

  return (
    <div className="min-h-screen lg:flex">
      <aside className="print:hidden hidden w-60 shrink-0 flex-col bg-brand-900 p-4 lg:flex lg:sticky lg:top-0 lg:h-screen lg:overflow-y-auto">
        <p className="mb-8 px-3 text-lg font-bold text-white">{t('app.name')}</p>
        {nav}
        <div className="mt-auto px-3 pt-6 text-xs text-brand-100">
          <p className="font-semibold text-white">{me.full_name}</p>
          <p>{locale === 'bn' ? me.role_name_bn : me.role_name_en}{me.area && ` · ${name(me.area)}`}</p>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="print:hidden sticky top-0 z-10 flex h-14 items-center gap-3 border-b border-line bg-white px-4 lg:px-8">
          <button className="rounded-md p-2 lg:hidden" aria-label="Menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden><path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" strokeWidth="1.8" /></svg>
          </button>
          <p className="font-bold text-brand-700 lg:hidden">{t('app.name')}</p>
          <div className="ml-auto flex items-center gap-2 text-sm">
            <button className="rounded-md px-2 py-1 text-muted hover:bg-canvas" onClick={() => setLocale(locale === 'bn' ? 'en' : 'bn')}>{t('lang.switch')}</button>
            <button className="rounded-md px-2 py-1 text-muted hover:bg-canvas" onClick={logout}>{t('nav.logout')}</button>
          </div>
        </header>
        {open && <div className="border-b border-line bg-brand-900 p-3 lg:hidden">{nav}</div>}
        <main className="mx-auto max-w-6xl p-4 lg:p-8"><OfflineBar />{children}</main>
      </div>
    </div>
  );
}

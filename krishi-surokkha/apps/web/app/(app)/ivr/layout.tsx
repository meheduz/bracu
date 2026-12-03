'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { Badge } from '@/components/ui';
import { api } from '@/lib/api';
import { digits } from '@/lib/format';
import { useI18n, type Key } from '@/lib/i18n';

const TABS: [string, Key][] = [['/ivr', 'ivr.tab.campaigns'], ['/ivr/simulator', 'ivr.tab.simulator'], ['/ivr/callbacks', 'ivr.tab.callbacks'], ['/ivr/voices', 'ivr.tab.voices'], ['/ivr/calls', 'ivr.tab.calls']];

export default function IvrLayout({ children }: { children: ReactNode }) {
  const { t, locale } = useI18n();
  const path = usePathname();
  const status = useQuery({ queryKey: ['ivr', 'status'], queryFn: () => api<{ provider: string }>('/ivr/status') });
  const open = useQuery({ queryKey: ['ivr', 'callbacks', 'count'], queryFn: () => api<{ open: number }>('/ivr/callbacks/count'), refetchInterval: 30000 });
  const provider = status.data?.provider;
  const tabs = TABS.filter(([href]) => href !== '/ivr/simulator' || provider === 'simulator');
  const active = (href: string) => (href === '/ivr' ? path === '/ivr' || /^\/ivr\/(new|\d+)/.test(path) : path.startsWith(href));
  return (
    <>
      <div className="mb-5 flex flex-wrap items-center gap-x-1 gap-y-2 border-b border-line">
        {tabs.map(([href, key]) => (
          <Link key={href} href={href} aria-current={active(href) ? 'page' : undefined}
            className={`-mb-px border-b-2 px-3 py-2 text-sm ${active(href) ? 'border-brand-600 font-semibold text-brand-700' : 'border-transparent text-muted hover:text-ink'}`}>
            {t(key)}{href === '/ivr/callbacks' && !!open.data?.open && <span className="ml-1.5 rounded-full bg-red-600 px-1.5 text-xs text-white">{digits(open.data.open, locale)}</span>}
          </Link>
        ))}
        {provider && <span className="ml-auto pb-1"><Badge tone={provider === 'simulator' ? 'grey' : provider === 'disabled' ? 'red' : 'green'}>{t(`ivr.provider.${provider}`)}</Badge></span>}
      </div>
      {children}
    </>
  );
}

'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { AdvisoryBadge, SeverityBadge, SourceBadge } from '@/components/climate-bits';
import { Card, PageHeader } from '@/components/ui';
import { api, type Advisory, type AdvisoryStatus } from '@/lib/api';
import { dateTime, digits } from '@/lib/format';
import { useI18n, useName } from '@/lib/i18n';

const TABS: ('draft' | 'decided' | 'all')[] = ['draft', 'decided', 'all'];

function Advisories() {
  const { t, locale } = useI18n();
  const name = useName();
  const alert = useSearchParams().get('alert');
  const [tab, setTab] = useState<(typeof TABS)[number]>(alert ? 'all' : 'draft');
  const qs = new URLSearchParams();
  if (tab === 'draft') qs.set('status', 'draft');
  if (alert) qs.set('alert_id', alert);
  const list = useQuery({ queryKey: ['advisories', qs.toString()], queryFn: () => api<Advisory[]>(`/advisories?${qs}`) });
  const rows = (list.data ?? []).filter((a) => tab !== 'decided' || a.status !== ('draft' as AdvisoryStatus));
  const lang = (r: { title_bn: string; title_en: string }) => (locale === 'bn' ? r.title_bn : r.title_en);

  return (
    <>
      <PageHeader title={t('adv.title')} sub={alert ? `${t('adv.forAlert')} · ${rows[0]?.alert.code ?? ''}` : undefined} />
      <div className="mb-4 flex gap-1 border-b border-line" role="tablist">
        {TABS.map((k) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm ${tab === k ? 'border-brand-600 font-semibold text-brand-700' : 'border-transparent text-muted'}`}>{t(`adv.tab.${k}`)}</button>
        ))}
      </div>
      {list.data && rows.length === 0 && <p className="text-sm text-muted">{tab === 'draft' ? t('adv.noDrafts') : t('adv.none')}</p>}
      <div className="flex flex-col gap-3">
        {rows.map((a) => (
          <Link key={a.id} href={`/advisories/${a.id}`}>
            <Card className="p-4 hover:border-brand-600">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{lang(a.rule)}</span>
                <AdvisoryBadge s={a.status} />
                <SeverityBadge s={a.alert.severity} />
                {a.simulated && <SourceBadge a={a.alert} />}
              </div>
              <p className="mt-1 text-sm text-muted">
                {t(`alert.${a.alert.type}`)} · {name(a.alert.area)} · {digits(a.farmer_count, locale)} {t('adv.farmers')}, {digits(a.field_count, locale)} {t('adv.fields')} · {dateTime(a.created_at, locale)}
              </p>
              <p className="mt-2 line-clamp-2 text-sm">{a.message_bn}</p>
            </Card>
          </Link>
        ))}
      </div>
    </>
  );
}

export default function AdvisoriesPage() {
  return <Suspense><Advisories /></Suspense>;
}

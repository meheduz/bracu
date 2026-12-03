'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { CampaignBadge, DeliveryBar } from '@/components/ivr-bits';
import { Button, Card, PageHeader } from '@/components/ui';
import { api, type Campaign } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { dateTime, digits } from '@/lib/format';
import { useI18n } from '@/lib/i18n';

export default function Campaigns() {
  const { t, locale } = useI18n();
  const { data: me } = useMe();
  const list = useQuery({ queryKey: ['campaigns'], queryFn: () => api<Campaign[]>('/ivr/campaigns'), refetchInterval: 10000 });
  return (
    <>
      <PageHeader title={t('ivr.title')} action={me && can(me, 'ivr:write') && <Link href="/ivr/new"><Button>{t('ivr.new')}</Button></Link>} />
      {list.data?.length === 0 && <p className="text-sm text-muted">{t('ivr.none')}</p>}
      <div className="flex flex-col gap-3">
        {list.data?.map((c) => (
          <Link key={c.id} href={`/ivr/${c.id}`}>
            <Card className="p-4 hover:border-brand-600">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{c.title}</span><CampaignBadge s={c.status} />
                <span className="text-xs text-muted">{c.code} · {t(`campKind.${c.kind}`)} · {digits(c.counts.total, locale)} {t('adv.farmers')}{c.launched_at && ` · ${dateTime(c.launched_at, locale)}`}</span>
              </div>
              <p className="mt-1 line-clamp-1 text-sm text-muted">{c.script_bn}</p>
              {c.counts.total > 0 && <div className="mt-3"><DeliveryBar n={c.counts} /></div>}
            </Card>
          </Link>
        ))}
      </div>
    </>
  );
}

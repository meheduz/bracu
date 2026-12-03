'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { RefStatus } from '@/components/care-bits';
import { Button, Card, PageHeader } from '@/components/ui';
import { api, type Referral } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { dateTime } from '@/lib/format';
import { useI18n, useName } from '@/lib/i18n';

/** Officer view: referrals they sent. Specialist view: the inbox. Same list, different wording. */
export function ReferralList() {
  const { t, locale } = useI18n();
  const name = useName();
  const { data: me } = useMe();
  const specialist = can(me, 'referrals:answer') && !can(me, 'cases:write');
  const [status, setStatus] = useState<'open' | 'answered' | 'closed'>(specialist ? 'open' : 'answered');
  const list = useQuery({ queryKey: ['referrals', status], queryFn: () => api<Referral[]>(`/referrals?status=${status}`), refetchInterval: 30000 });
  return (
    <>
      <PageHeader title={specialist ? t('ref.inbox') : t('ref.title')} sub={specialist ? t('ref.inboxSub') : t('ref.sub')} />
      <div className="mb-4 flex gap-2">
        {(['open', 'answered', 'closed'] as const).map((s) => <Button key={s} variant={status === s ? 'primary' : 'secondary'} aria-pressed={status === s} onClick={() => setStatus(s)}>{t(`ref.filter.${s}`)}</Button>)}
      </div>
      {list.data?.length === 0 ? <p className="text-sm text-muted">{t('ref.none')}</p> : (
        <Card className="p-0">
          <ul className="divide-y divide-line">
            {list.data?.map((r) => (
              <li key={r.id}>
                <Link href={`/referrals/${r.id}`} className="block px-5 py-3 text-sm hover:bg-brand-50">
                  <p className="flex flex-wrap items-center gap-2"><span className="font-semibold">{r.farmer_name}</span><span className="text-muted">{r.code} · {r.case_code}</span><RefStatus s={r.status} /></p>
                  <p className="mt-0.5 text-muted">{t(`ref.level.${r.level}`)} · {r.institution}{r.crop ? ` · ${name(r.crop)}` : ''} · {name(r.area)} · {dateTime(r.created_at, locale)}</p>
                  <p className="mt-1 line-clamp-2">{r.reason}</p>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

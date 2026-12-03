'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { FollowUpRow } from '@/components/care-bits';
import { Button, Card, PageHeader } from '@/components/ui';
import { api, type FollowUp } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';

export default function FollowUps() {
  const { t } = useI18n();
  const { data: me } = useMe();
  const [status, setStatus] = useState<'open' | 'done'>('open');
  const list = useQuery({ queryKey: ['followups', status], queryFn: () => api<FollowUp[]>(`/followups?status=${status}`), refetchInterval: 15000 });
  return (
    <>
      <PageHeader title={t('fu.title')} sub={t('fu.sub')} />
      <div className="mb-4 flex gap-2">
        {(['open', 'done'] as const).map((s) => <Button key={s} variant={status === s ? 'primary' : 'secondary'} aria-pressed={status === s} onClick={() => setStatus(s)}>{t(`fu.${s}`)}</Button>)}
      </div>
      {list.data?.length === 0 ? <p className="text-sm text-muted">{status === 'open' ? t('fu.none') : t('fu.noneDone')}</p> : (
        <Card className="py-0">
          <ul className="divide-y divide-line">
            {list.data?.map((f) => <FollowUpRow key={f.id} f={f} showCase canWrite={can(me, 'cases:write')} canCall={can(me, 'ivr:write')} />)}
          </ul>
        </Card>
      )}
    </>
  );
}

'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { CampaignBadge, DeliveryBar } from '@/components/ivr-bits';
import { Alert, Badge, Button, Card, PageHeader } from '@/components/ui';
import { api, ApiError, type CampaignDetail } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { dateTime, digits } from '@/lib/format';
import { useI18n } from '@/lib/i18n';

const R_TONE: Record<string, 'green' | 'amber' | 'red' | 'grey' | 'blue'> = { answered: 'green', pending: 'blue', calling: 'amber', unreached: 'red', no_consent: 'grey', cancelled: 'grey' };

export default function CampaignPage() {
  const { id } = useParams<{ id: string }>();
  const { t, locale } = useI18n();
  const { data: me } = useMe();
  const qc = useQueryClient();
  const key = ['campaign', +id];
  const q = useQuery({ queryKey: key, queryFn: () => api<CampaignDetail>(`/ivr/campaigns/${id}`), refetchInterval: (s) => (s.state.data && ['running', 'scheduled'].includes(s.state.data.status) ? 4000 : false) });
  const act = useMutation({
    mutationFn: (op: 'launch' | 'cancel') => api<CampaignDetail>(`/ivr/campaigns/${id}/${op}`, { method: 'POST' }),
    onSuccess: (c) => { qc.setQueryData(key, c); qc.invalidateQueries({ queryKey: ['campaigns'] }); },
  });
  const c = q.data;
  if (!c) return <p className="text-sm text-muted">{t('common.loading')}</p>;
  const write = !!me && can(me, 'ivr:write');
  return (
    <>
      <PageHeader title={c.title} sub={`${c.code} · ${t(`campKind.${c.kind}`)}${c.created_by ? ` · ${c.created_by}` : ''}`}
        action={<div className="flex items-center gap-2"><CampaignBadge s={c.status} />
          {write && c.status === 'draft' && <Button disabled={act.isPending} onClick={() => confirm(t('ivr.launchConfirm')) && act.mutate('launch')}>{c.scheduled_at && new Date(c.scheduled_at) > new Date() ? t('ivr.schedule') : t('ivr.launch')}</Button>}
          {write && ['draft', 'scheduled', 'running'].includes(c.status) && <Button variant="ghost" disabled={act.isPending} onClick={() => act.mutate('cancel')}>{t('common.cancel')}</Button>}
        </div>} />
      {act.error instanceof ApiError && <div className="mb-4"><Alert>{act.error.message_for(locale)}</Alert></div>}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <h2 className="mb-2 font-semibold">{t('ivr.message')}</h2>
          <p className="whitespace-pre-line leading-relaxed">{c.script_bn}</p>
          {c.voice && <audio controls src={c.voice.url} className="mt-3 w-full" />}
          {c.advisory_id && <Link href={`/advisories/${c.advisory_id}`} className="mt-3 inline-block text-sm font-semibold text-brand-700 hover:underline">{t('ivr.openAdvisory')}</Link>}
        </Card>
        <Card>
          <h2 className="mb-3 font-semibold">{t('ivr.delivery')}</h2>
          {c.counts.total ? <DeliveryBar n={c.counts} /> : <p className="text-sm text-muted">{t('ivr.notLaunched')}</p>}
          <dl className="mt-4 grid gap-1.5 text-sm">
            <div className="flex justify-between"><dt className="text-muted">{t('ivr.when')}</dt><dd>{c.scheduled_at ? dateTime(c.scheduled_at, locale) : t('ivr.now')}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">{t('ivr.retries')}</dt><dd>{digits(c.max_retries, locale)} × {digits(c.retry_interval_min, locale)} {t('ivr.minutes')}</dd></div>
            {c.provider && <div className="flex justify-between"><dt className="text-muted">{t('ivr.via')}</dt><dd>{t(`ivr.provider.${c.provider}`)}</dd></div>}
          </dl>
        </Card>
      </div>
      {c.recipients.length > 0 && (
        <Card className="mt-4 p-0">
          <h2 className="px-5 pt-4 font-semibold">{t('ivr.recipients')}</h2>
          <ul className="divide-y divide-line">
            {c.recipients.map((r) => (
              <li key={r.farmer_id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-sm">
                <Link href={`/farmers/${r.farmer_id}`} className="min-w-0 flex-1 hover:underline"><b>{r.farmer_name}</b> <span className="text-muted">{r.farmer_code} · {digits(r.phone, locale)}</span></Link>
                {r.responses.map((x, i) => <Badge key={i} tone="blue">{t(`dtmf.${x}`)}</Badge>)}
                <span className="text-xs text-muted">{digits(r.attempts, locale)} {t('ivr.attempts')}{r.next_attempt_at && ` · ${t('ivr.nextTry')} ${dateTime(r.next_attempt_at, locale)}`}</span>
                <Badge tone={R_TONE[r.status]}>{t(`recip.${r.status}`)}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

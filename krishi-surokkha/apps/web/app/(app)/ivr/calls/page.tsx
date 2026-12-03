'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Badge, Card, PageHeader, Select } from '@/components/ui';
import { api, type CallLog } from '@/lib/api';
import { dateTime, digits } from '@/lib/format';
import { useI18n } from '@/lib/i18n';

const TONE: Record<string, 'green' | 'amber' | 'red' | 'grey'> = { answered: 'green', ringing: 'amber', no_answer: 'red', busy: 'red', failed: 'red', skipped_no_consent: 'grey' };

export default function Calls() {
  const { t, locale } = useI18n();
  const [result, setResult] = useState('');
  const list = useQuery({ queryKey: ['calls', result], queryFn: () => api<CallLog[]>(`/ivr/calls?limit=200${result ? `&result=${result}` : ''}`) });
  return (
    <>
      <PageHeader title={t('calls.title')} action={
        <Select value={result} onChange={(e) => setResult(e.target.value)} aria-label={t('calls.result')} className="w-48">
          <option value="">{t('calls.all')}</option>
          {Object.keys(TONE).map((r) => <option key={r} value={r}>{t(`callResult.${r}`)}</option>)}
        </Select>} />
      {list.data?.length === 0 && <p className="text-sm text-muted">{t('calls.none')}</p>}
      <Card className="p-0">
        <ul className="divide-y divide-line">
          {list.data?.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <p><b>{c.farmer_name}</b> <span className="text-muted">{digits(c.phone, locale)}</span></p>
                <p className="text-xs text-muted">{c.direction === 'in' ? t('sim.incoming') : `${c.campaign_code ?? ''} · ${t('sim.attempt')} ${digits(c.attempt, locale)}`} · {dateTime(c.started_at, locale)}{c.provider === 'simulator' && ` · ${t('source.simulator')}`}</p>
              </div>
              {c.responses.map((r, i) => <Badge key={i} tone="blue">{digits(r.digit, locale)} · {t(`dtmf.${r.meaning}`)}</Badge>)}
              <Badge tone={TONE[c.result] ?? 'grey'}>{t(`callResult.${c.result}`)}</Badge>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}

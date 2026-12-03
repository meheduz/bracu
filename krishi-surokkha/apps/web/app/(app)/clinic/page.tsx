'use client';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CaseListItem } from '@/components/clinic-bits';
import { Button, Card, Input, PageHeader, Select } from '@/components/ui';
import { CASE_STATUSES, PRIORITIES, api, type CasePage } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { digits } from '@/lib/format';
import { useI18n } from '@/lib/i18n';

export default function ClinicQueue() {
  const { t, locale } = useI18n();
  const { data: me } = useMe();
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [view, setView] = useState('open');
  const [priority, setPriority] = useState('');
  useEffect(() => { const id = setTimeout(() => setTerm(q.trim()), 300); return () => clearTimeout(id); }, [q]);
  const params = new URLSearchParams({ limit: '100' });
  if (view === 'open') params.set('open', 'true');
  else if (view === 'closed') params.set('open', 'false');
  else if (view) params.set('status', view);
  if (priority) params.set('priority', priority);
  if (term) params.set('q', term);
  const list = useQuery({ queryKey: ['cases', params.toString()], queryFn: () => api<CasePage>(`/cases?${params}`), placeholderData: keepPreviousData });

  return (
    <>
      <PageHeader title={t('clinic.title')} sub={list.data ? `${digits(list.data.total, locale)} ${t('clinic.count')}` : undefined}
        action={me && can(me, 'cases:write') && <Link href="/clinic/new"><Button>{t('clinic.new')}</Button></Link>} />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('clinic.search')} aria-label={t('clinic.search')} />
        <Select value={view} onChange={(e) => setView(e.target.value)} aria-label={t('clinic.status')}>
          <option value="open">{t('clinic.open')}</option>
          <option value="closed">{t('clinic.closed')}</option>
          <option value="">{t('clinic.all')}</option>
          {CASE_STATUSES.map((s) => <option key={s} value={s}>{t(`caseStatus.${s}`)}</option>)}
        </Select>
        <Select value={priority} onChange={(e) => setPriority(e.target.value)} aria-label={t('clinic.priority')}>
          <option value="">{t('clinic.anyPriority')}</option>
          {PRIORITIES.map((p) => <option key={p} value={p}>{t(`priority.${p}`)}</option>)}
        </Select>
      </div>
      <Card className="p-0">
        {list.data?.items.length === 0 && <p className="p-5 text-sm text-muted">{t('clinic.none')}</p>}
        <ul className="divide-y divide-line">{list.data?.items.map((c) => <CaseListItem key={c.id} c={c} href={`/clinic/${c.id}`} />)}</ul>
      </Card>
    </>
  );
}

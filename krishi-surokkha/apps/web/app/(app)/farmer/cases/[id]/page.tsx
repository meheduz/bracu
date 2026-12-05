'use client';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { CaseStatusBadge, RxSheet } from '@/components/clinic-bits';
import { SpeakButton } from '@/components/speak-button';
import { Button, Notice } from '@/components/ui';
import { api, type CaseDetail } from '@/lib/api';
import { date, dateTime } from '@/lib/format';
import { useI18n } from '@/lib/i18n';

export default function FarmerCase() {
  const { id } = useParams<{ id: string }>();
  const { t, locale } = useI18n();
  const q = useQuery({ queryKey: ['me', 'case', +id], queryFn: () => api<CaseDetail>(`/me/cases/${id}`) });
  const c = q.data;
  if (!c) return <p className="text-sm text-muted">{t('common.loading')}</p>;
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-5 text-base">
      <div className="print:hidden">
        <div className="flex items-center justify-between gap-2"><h1 className="text-2xl font-bold">{c.code}</h1><CaseStatusBadge s={c.status} /></div>
        <p className="mt-1 text-muted">{date(c.complaint_at, locale)} · {c.officer}</p>
        <p className="mt-3 rounded-xl border border-line bg-white p-4">{c.symptoms}</p>
        {c.recordings?.map((r) => <audio key={r.id} controls preload="none" src={r.url} aria-label={t('case.voiceNote')} className="mt-3 w-full" />)}
        {c.status === 'registered' && <div className="mt-3"><Notice>{t('portal.received')}</Notice></div>}
      </div>
      {c.prescriptions.map((rx) => (
        <div key={rx.id}>
          <RxSheet rx={rx} c={c} />
          <SpeakButton className="mt-2 w-full print:hidden" text={rx.voice_bn || rx.items.map((i) => [i.action, i.dose, i.timing].filter(Boolean).join(', ')).join('। ')} />
          <Button variant="secondary" className="mt-2 w-full print:hidden" onClick={() => window.print()}>{t('rx.print')}</Button>
        </div>
      ))}
      <ol className="flex flex-col gap-2 print:hidden">
        {c.events.map((e, i) => <li key={i} className="flex justify-between gap-2 border-b border-line pb-2"><span>{t(`caseStatus.${e.to_status}`)}</span><span className="text-sm text-muted">{dateTime(e.at, locale)}</span></li>)}
      </ol>
    </div>
  );
}

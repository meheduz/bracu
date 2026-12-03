'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { RxSheet } from '@/components/clinic-bits';
import { Button } from '@/components/ui';
import { api, type CaseDetail } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

export default function PrescriptionPrint() {
  const { id, rx } = useParams<{ id: string; rx: string }>();
  const { t } = useI18n();
  const c = useQuery({ queryKey: ['case', +id], queryFn: () => api<CaseDetail>(`/cases/${id}`) });
  const p = c.data?.prescriptions.find((x) => x.id === +rx);
  if (!c.data || !p) return <p className="text-sm text-muted">{t('common.loading')}</p>;
  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-4 flex justify-between gap-2 print:hidden">
        <Link href={`/clinic/${id}`}><Button variant="ghost">{t('rx.back')}</Button></Link>
        <Button onClick={() => window.print()}>{t('rx.print')}</Button>
      </div>
      <RxSheet rx={p} c={c.data} />
    </div>
  );
}

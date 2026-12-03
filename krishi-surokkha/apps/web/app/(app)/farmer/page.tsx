'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { CaseStatusBadge } from '@/components/clinic-bits';
import { FieldCard } from '@/components/field-card';
import { api, type CaseRow, type FarmerDetail } from '@/lib/api';
import { date, digits } from '@/lib/format';
import { useI18n, useName } from '@/lib/i18n';

/** Farmer portal home: large type, plain Bengali, only the farmer's own land. */
export default function FarmerHome() {
  const { t, locale } = useI18n();
  const name = useName();
  const me = useQuery({ queryKey: ['me', 'farmer'], queryFn: () => api<FarmerDetail>('/me/farmer') });
  const cases = useQuery({ queryKey: ['me', 'cases'], queryFn: () => api<CaseRow[]>('/me/cases') });
  const f = me.data;
  if (me.isError) return <p className="text-base">{t('portal.notLinked')}</p>;
  if (!f) return <p className="text-sm text-muted">{t('common.loading')}</p>;
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-2xl font-bold">{f.full_name}</h1>
      <p className="mt-1 text-base text-muted">{name(f.village)} · {f.code}</p>

      <div className="mt-5 rounded-xl border border-line bg-white p-4 text-base">
        <p className="text-sm text-muted">{t('portal.officer')}</p>
        <p className="font-semibold">{f.officer.full_name}</p>
      </div>

      <Link href="/farmer/report" className="mt-5 flex min-h-14 items-center justify-center rounded-xl bg-brand-600 px-4 text-lg font-semibold text-white hover:bg-brand-700">{t('portal.report')}</Link>

      {!!cases.data?.length && <>
        <h2 className="mb-3 mt-8 text-xl font-bold">{t('portal.myProblems')}</h2>
        <ul className="flex flex-col gap-3">
          {cases.data.map((c) => (
            <li key={c.id}><Link href={`/farmer/cases/${c.id}`} className="block rounded-xl border border-line bg-white p-4 hover:border-brand-600">
              <div className="flex items-center justify-between gap-2"><span className="font-semibold">{c.code}</span><CaseStatusBadge s={c.status} /></div>
              <p className="mt-1 line-clamp-2 text-base">{c.symptoms}</p>
              <p className="mt-1 text-sm text-muted">{date(c.complaint_at, locale)}</p>
            </Link></li>
          ))}
        </ul>
      </>}

      <h2 className="mb-3 mt-8 text-xl font-bold">{t('portal.myFields')} ({digits(f.fields.length, locale)})</h2>
      {f.fields.length === 0 && <p className="text-base text-muted">{t('portal.noFields')}</p>}
      <div className="flex flex-col gap-4">
        {f.fields.map((x) => <FieldCard key={x.id} field={x} large />)}
      </div>
    </div>
  );
}

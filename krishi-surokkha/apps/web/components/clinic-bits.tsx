'use client';
import Link from 'next/link';
import { Badge } from '@/components/ui';
import type { CaseRow, CaseStatus, Prescription } from '@/lib/api';
import { date, dateTime, digits } from '@/lib/format';
import { useI18n, useName } from '@/lib/i18n';

const STATUS_TONE: Record<CaseStatus, 'amber' | 'blue' | 'green' | 'grey' | 'red'> = {
  registered: 'amber', examination: 'blue', testing: 'blue', diagnosed: 'blue', treated: 'green', follow_up: 'green', recovered: 'grey', referred: 'grey',
};
export function CaseStatusBadge({ s }: { s: CaseStatus }) {
  const { t } = useI18n();
  return <Badge tone={STATUS_TONE[s]}>{t(`caseStatus.${s}`)}</Badge>;
}

export function PriorityBadge({ p }: { p: CaseRow['priority'] }) {
  const { t } = useI18n();
  if (p === 'routine') return <span className="text-xs text-muted">{t('priority.routine')}</span>;
  return <Badge tone={p === 'urgent' ? 'red' : 'amber'}>{t(`priority.${p}`)}</Badge>;
}

export function CaseListItem({ c, href }: { c: CaseRow; href: string }) {
  const { t, locale } = useI18n();
  const name = useName();
  return (
    <li>
      <Link href={href} className="flex flex-wrap items-start gap-x-4 gap-y-1 px-5 py-3 hover:bg-canvas">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 font-semibold">
            {c.farmer.full_name} <span className="text-xs font-normal text-muted">{c.code}</span>
            {c.source !== 'clinic' && <Badge tone="grey">{t(`caseSource.${c.source}`)}</Badge>}
          </p>
          <p className="text-sm text-muted">{c.crop ? `${name(c.crop)} · ` : ''}{name(c.village)} · {dateTime(c.complaint_at, locale)}</p>
          <p className="mt-1 line-clamp-1 text-sm">{c.symptoms}</p>
        </div>
        <div className="flex items-center gap-2"><PriorityBadge p={c.priority} /><CaseStatusBadge s={c.status} />{c.reopened_count > 0 && <span className="text-xs text-muted">{t('case.reopened')} {digits(c.reopened_count, locale)}</span>}</div>
      </Link>
    </li>
  );
}

/** The prescription as farmers and printers see it. */
export function RxSheet({ rx, c }: { rx: Prescription; c: Pick<CaseRow, 'code' | 'farmer' | 'crop' | 'village'> }) {
  const { t, locale } = useI18n();
  const name = useName();
  return (
    <article className="rounded-xl border border-line bg-white p-6 print:border-0 print:p-0">
      <header className="mb-4 flex flex-wrap items-start justify-between gap-2 border-b border-line pb-3">
        <div>
          <p className="text-lg font-bold">{t('app.name')} · {t('rx.title')}</p>
          <p className="text-sm text-muted">{rx.code} · {c.code} · {date(rx.approved_at, locale)}</p>
        </div>
      </header>
      <dl className="mb-4 grid gap-2 text-sm sm:grid-cols-2">
        <div><dt className="text-xs text-muted">{t('rx.farmer')}</dt><dd className="font-medium">{c.farmer.full_name} ({c.farmer.code}) · {digits(c.farmer.phone, locale)}</dd></div>
        <div><dt className="text-xs text-muted">{t('rx.cropPlace')}</dt><dd className="font-medium">{c.crop ? name(c.crop) : '—'} · {name(c.village)}</dd></div>
        <div className="sm:col-span-2"><dt className="text-xs text-muted">{rx.diagnosis.preliminary ? t('rx.prelim') : t('rx.confirmed')}</dt><dd className="font-medium">{rx.diagnosis.summary}</dd></div>
      </dl>
      <h3 className="mb-2 font-semibold">{t('rx.plan')}</h3>
      <ol className="mb-4 list-decimal space-y-2 pl-5">
        {rx.items.map((i, n) => <li key={n}><span className="font-medium">{i.action}</span>{(i.dose || i.timing) && <span className="text-muted"> — {[i.dose, i.timing].filter(Boolean).join(', ')}</span>}</li>)}
      </ol>
      {rx.follow_up_due && <p className="text-sm">{t('rx.followUp')}: <b>{date(rx.follow_up_due, locale)}</b> ({digits(rx.follow_up_days ?? 0, locale)} {t('rx.days')})</p>}
      <p className="mt-6 text-sm text-muted">{t('rx.approvedBy')}: {rx.approved_by}</p>
    </article>
  );
}

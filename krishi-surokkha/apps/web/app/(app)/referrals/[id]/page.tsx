'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { RefStatus } from '@/components/care-bits';
import { CaseStatusBadge } from '@/components/clinic-bits';
import { Alert, Button, Card, Field, PageHeader, Textarea } from '@/components/ui';
import { api, ApiError, type CaseDetail, type Referral } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { dateTime } from '@/lib/format';
import { useI18n, useName } from '@/lib/i18n';

export default function ReferralPage() {
  const { id } = useParams<{ id: string }>();
  const { t, locale } = useI18n();
  const name = useName();
  const { data: me } = useMe();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['referral', +id], queryFn: () => api<Referral>(`/referrals/${id}`) });
  const r = q.data;
  const kase = useQuery({ queryKey: ['case', r?.case_id], queryFn: () => api<CaseDetail>(`/cases/${r!.case_id}`), enabled: !!r });
  const [text, setText] = useState('');
  const done = (x: Referral) => { qc.setQueryData(['referral', +id], x); qc.invalidateQueries({ queryKey: ['referrals'] }); setText(''); };
  const accept = useMutation({ mutationFn: () => api<Referral>(`/referrals/${id}/accept`, { method: 'POST' }), onSuccess: done });
  const answer = useMutation({ mutationFn: () => api<Referral>(`/referrals/${id}/answer`, { method: 'POST', json: { recommendation: text } }), onSuccess: done });
  const close = useMutation({ mutationFn: () => api<Referral>(`/referrals/${id}/close`, { method: 'POST', json: { note: text } }), onSuccess: done });
  const err = [accept.error, answer.error, close.error].find((e) => e instanceof ApiError) as ApiError | undefined;
  if (!r) return <p className="text-sm text-muted">{t('common.loading')}</p>;
  const c = kase.data;
  const specialist = can(me, 'referrals:answer');
  return (
    <>
      <p className="mb-2 text-sm"><Link href="/referrals" className="text-brand-700 hover:underline">{t('ref.title')}</Link></p>
      <PageHeader title={`${r.farmer_name} · ${r.code}`} sub={`${t(`ref.level.${r.level}`)} · ${r.institution} · ${name(r.area)}`} action={<RefStatus s={r.status} />} />
      {err && <div className="mb-4"><Alert>{err.message_for(locale)}</Alert></div>}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="flex flex-col gap-4 lg:col-span-2">
          <Card>
            <h2 className="mb-1 font-semibold">{t('ref.reason')}</h2>
            <p className="whitespace-pre-line text-sm">{r.reason}</p>
            <p className="mt-2 text-xs text-muted">{t('ref.from')}: {r.created_by} · {dateTime(r.created_at, locale)}</p>
          </Card>
          {c && (
            <Card>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold">{c.code} {c.crop ? `· ${name(c.crop)}` : ''}</h2>
                <span className="flex items-center gap-3"><CaseStatusBadge s={c.status} /><Link href={`/clinic/${c.id}`} className="text-sm font-semibold text-brand-700 hover:underline">{t('ref.openCase')}</Link></span>
              </div>
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <Item k={t('clinic.symptoms')} v={c.symptoms} />
                {c.examination && <Item k={t('case.examination')} v={c.examination} />}
                {c.previous_treatment && <Item k={t('clinic.previous')} v={c.previous_treatment} />}
                {c.tests.length > 0 && <Item k={t('case.tests')} v={c.tests.map((x) => `${x.test_type}: ${x.result_value ?? '–'} ${x.unit ?? ''} (${x.confirmed ? t('case.confirmed') : t('case.preliminary')})`).join('\n')} />}
                {c.diagnoses.length > 0 && <Item k={t('case.diagnosis')} v={c.diagnoses.map((d) => d.summary).join('\n')} />}
                {c.prescriptions.length > 0 && <Item k={t('case.prescriptions')} v={c.prescriptions.flatMap((p) => p.items.map((i) => i.action)).join('\n')} />}
              </dl>
              {c.recordings?.map((r) => <audio key={r.id} controls preload="none" src={r.url} aria-label={t('case.voiceNote')} className="w-full" />)}
              {c.photos.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {c.photos.map((p) => <a key={p.id} href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt={p.caption ?? ''} className="size-24 rounded-lg border border-line object-cover" /></a>)}
                </div>
              )}
            </Card>
          )}
        </div>
        <Card className="h-fit">
          <h2 className="mb-2 font-semibold">{t('ref.recommendation')}</h2>
          {r.recommendation ? (
            <>
              <p className="whitespace-pre-line text-sm">{r.recommendation}</p>
              <p className="mt-2 text-xs text-muted">{r.specialist} · {dateTime(r.answered_at, locale)}</p>
            </>
          ) : <p className="text-sm text-muted">{t('ref.waiting')}{r.specialist ? ` · ${r.specialist}` : ''}</p>}
          {r.close_note && <p className="mt-3 border-t border-line pt-3 text-sm">{r.close_note}<span className="block text-xs text-muted">{dateTime(r.closed_at, locale)}</span></p>}
          {specialist && r.status === 'sent' && <Button variant="secondary" className="mt-4 w-full" disabled={accept.isPending} onClick={() => accept.mutate()}>{t('ref.accept')}</Button>}
          {specialist && (r.status === 'sent' || r.status === 'accepted') && (
            <form className="mt-4 flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); answer.mutate(); }}>
              <Field label={t('ref.recommendation')}><Textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} required minLength={5} /></Field>
              <Button type="submit" disabled={answer.isPending}>{t('ref.answer')}</Button>
            </form>
          )}
          {can(me, 'cases:write') && r.status === 'answered' && (
            <form className="mt-4 flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); close.mutate(); }}>
              <Field label={t('ref.closeNote')}><Textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} required minLength={3} /></Field>
              <Button type="submit" disabled={close.isPending}>{t('ref.close')}</Button>
            </form>
          )}
        </Card>
      </div>
    </>
  );
}

const Item = ({ k, v }: { k: string; v: string }) => <div><dt className="text-xs text-muted">{k}</dt><dd className="whitespace-pre-line">{v}</dd></div>;

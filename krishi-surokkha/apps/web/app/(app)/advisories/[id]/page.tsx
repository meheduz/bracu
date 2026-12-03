'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { AdvisoryBadge, SeverityBadge, SourceBadge } from '@/components/climate-bits';
import { Alert, Badge, Button, Card, Field, Input, PageHeader, Textarea } from '@/components/ui';
import { api, ApiError, type AdvisoryDetail } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { dateTime, digits } from '@/lib/format';
import { useI18n, useName } from '@/lib/i18n';

/** Officer review: the engine's draft, the fields it matched, and approve / revise / dismiss. */
export default function AdvisoryPage() {
  const { id } = useParams<{ id: string }>();
  const { t, locale } = useI18n();
  const name = useName();
  const { data: me } = useMe();
  const qc = useQueryClient();
  const adv = useQuery({ queryKey: ['advisory', +id], queryFn: () => api<AdvisoryDetail>(`/advisories/${id}`) });
  const [message, setMessage] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const done = (r: AdvisoryDetail) => { qc.setQueryData(['advisory', +id], r); qc.invalidateQueries({ queryKey: ['advisories'] }); };
  const approve = useMutation({ mutationFn: () => api<AdvisoryDetail>(`/advisories/${id}/approve`, { method: 'POST', json: { message_bn: message, note: note || null } }), onSuccess: done });
  const dismiss = useMutation({ mutationFn: () => api<AdvisoryDetail>(`/advisories/${id}/dismiss`, { method: 'POST', json: { note } }), onSuccess: done });
  const err = [approve.error, dismiss.error, adv.error].find((e) => e instanceof ApiError) as ApiError | undefined;

  const a = adv.data;
  if (!a) return err ? <Alert>{err.message_for(locale)}</Alert> : <p className="text-sm text-muted">{t('common.loading')}</p>;
  const open = a.status === 'draft' && !!me && can(me, 'advisories:approve');
  const text = message ?? a.message_bn;
  const ruleTitle = locale === 'bn' ? a.rule.title_bn : a.rule.title_en;

  return (
    <>
      <PageHeader title={ruleTitle} sub={`${a.code} · ${a.rule.code} v${digits(a.rule.version, locale)} · ${a.officer}`} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="mb-3 flex items-center gap-2"><h2 className="font-semibold">{t('adv.message')}</h2><AdvisoryBadge s={a.status} /></div>
          {err && <div className="mb-3"><Alert>{err.message_for(locale)}</Alert></div>}
          {open ? (
            <div className="flex flex-col gap-4">
              <Field label={t('adv.messageBn')} error={err?.field('message_bn', locale)}>
                <Textarea rows={5} value={text} onChange={(e) => setMessage(e.target.value)} />
              </Field>
              {text.trim() !== a.original_bn.trim() && <p className="text-xs text-muted">{t('adv.willRevise')}</p>}
              <Field label={t('adv.note')} error={err?.field('note', locale)}><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
              <div className="flex flex-wrap gap-2">
                <Button disabled={approve.isPending || text.trim().length < 5} onClick={() => approve.mutate()}>{text.trim() !== a.original_bn.trim() ? t('adv.approveRevised') : t('adv.approve')}</Button>
                <Button variant="secondary" disabled={dismiss.isPending || note.trim().length < 3} onClick={() => dismiss.mutate()}>{t('adv.dismiss')}</Button>
              </div>
              {note.trim().length < 3 && <p className="text-xs text-muted">{t('adv.dismissNeedsNote')}</p>}
            </div>
          ) : (
            <>
              <p className="whitespace-pre-line leading-relaxed">{a.message_bn}</p>
              {a.status === 'revised' && <details className="mt-3 text-sm text-muted"><summary className="cursor-pointer">{t('adv.original')}</summary><p className="mt-1">{a.original_bn}</p></details>}
              {a.decided_by && <p className="mt-4 text-xs text-muted">{a.decided_by} · {dateTime(a.decided_at, locale)}{a.note && ` · ${a.note}`}</p>}
              {(a.status === 'approved' || a.status === 'revised') && me && can(me, 'ivr:write') && <Link href={`/ivr/new?advisory=${a.id}`} className="mt-4 inline-flex min-h-10 items-center rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700">{t('adv.sendIvr')}</Link>}
            </>
          )}
        </Card>
        <Card>
          <h2 className="mb-3 font-semibold">{t('adv.trigger')}</h2>
          <p className="flex flex-wrap items-center gap-2 text-sm font-medium">{t(`alert.${a.alert.type}`)} <SeverityBadge s={a.alert.severity} /> <SourceBadge a={a.alert} /></p>
          <p className="mt-1 text-sm text-muted">{name(a.alert.area)} · {dateTime(a.alert.valid_from, locale)}</p>
          {a.alert.detail && <p className="mt-2 text-sm">{a.alert.detail}</p>}
          <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-canvas p-2"><dt className="text-xs text-muted">{t('adv.farmers')}</dt><dd className="text-lg font-bold">{digits(a.farmer_count, locale)}</dd></div>
            <div className="rounded-lg bg-canvas p-2"><dt className="text-xs text-muted">{t('adv.fields')}</dt><dd className="text-lg font-bold">{digits(a.field_count, locale)}</dd></div>
            <div className="rounded-lg bg-canvas p-2"><dt className="text-xs text-muted">{t('adv.reachable')}</dt><dd className="text-lg font-bold">{digits(a.reachable, locale)}</dd></div>
          </dl>
        </Card>
      </div>

      <h2 className="mb-3 mt-8 text-lg font-semibold">{t('adv.matched')}</h2>
      <Card className="p-0">
        <ul className="divide-y divide-line">
          {a.fields.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-sm">
              <Link href={`/farmers/${f.farmer_id}`} className="min-w-0 flex-1 hover:underline">
                <span className="font-semibold">{f.farmer_name}</span> <span className="text-xs text-muted">{f.farmer_code}</span>
                <span className="block text-muted">{name(f.crop)}{f.stage && ` · ${name(f.stage)}`} · {digits(f.land_decimals, locale)} {t('fields.decimals')} · {name(f.village)}</span>
              </Link>
              {f.ivr_consent ? <Badge>{t('farmers.ivrBadge')}</Badge> : <Badge tone="grey">{t('farmers.noIvrBadge')}</Badge>}
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}

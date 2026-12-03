'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { Alert, Button, Card, Field, PageHeader, Select } from '@/components/ui';
import { api, ApiError, type CallLog, type FarmerPage } from '@/lib/api';
import { digits } from '@/lib/format';
import { useI18n } from '@/lib/i18n';

type Reply = { call: CallLog; spoken: string };
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];

/** Stands in for the phone network: shows calls the system is placing and lets you answer and press keys as the farmer. */
export default function Simulator() {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const calls = useQuery({ queryKey: ['sim', 'calls'], queryFn: () => api<CallLog[]>('/ivr/sim/calls'), refetchInterval: 3000 });
  const farmers = useQuery({ queryKey: ['farmers', 'sim'], queryFn: () => api<FarmerPage>('/farmers?limit=200') });
  const [heard, setHeard] = useState<Record<number, string[]>>({});
  const [caller, setCaller] = useState('');
  const say = (r: Reply) => { if (r.spoken) setHeard((h) => ({ ...h, [r.call.id]: [...(h[r.call.id] ?? []), r.spoken] })); qc.invalidateQueries({ queryKey: ['sim', 'calls'] }); qc.invalidateQueries({ queryKey: ['ivr', 'callbacks', 'count'] }); };
  const post = useMutation({ mutationFn: ({ path, json }: { path: string; json?: unknown }) => api<Reply>(path, { method: 'POST', json: json ?? {} }), onSuccess: say });
  const advance = useMutation({ mutationFn: () => api('/ivr/sim/advance', { method: 'POST' }), onSuccess: () => qc.invalidateQueries({ queryKey: ['sim', 'calls'] }) });

  return (
    <>
      <PageHeader title={t('sim.title')} sub={t('sim.sub')} action={<Button variant="secondary" onClick={() => advance.mutate()}>{t('sim.advance')}</Button>} />
      {post.error instanceof ApiError && <div className="mb-4"><Alert>{post.error.message_for(locale)}</Alert></div>}
      <Card className="mb-4 flex flex-wrap items-end gap-3">
        <Field label={t('sim.inbound')} className="min-w-60 flex-1">
          <Select value={caller} onChange={(e) => setCaller(e.target.value)}>
            <option value="">{t('common.select')}</option>
            {farmers.data?.items.map((f) => <option key={f.id} value={f.id}>{f.full_name} · {digits(f.phone, locale)}</option>)}
          </Select>
        </Field>
        <Button disabled={!caller || post.isPending} onClick={() => post.mutate({ path: '/ivr/sim/inbound', json: { farmer_id: +caller } })}>{t('sim.call')}</Button>
      </Card>
      {calls.data?.length === 0 && <p className="text-sm text-muted">{t('sim.idle')}</p>}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {calls.data?.map((c) => (
          <Card key={c.id} className="flex flex-col gap-3">
            <div>
              <p className="font-semibold">{c.farmer_name}</p>
              <p className="text-xs text-muted">{digits(c.phone, locale)} · {c.direction === 'in' ? t('sim.incoming') : `${c.campaign_code} · ${t('sim.attempt')} ${digits(c.attempt, locale)}`}</p>
            </div>
            {c.result === 'ringing' ? (
              <>
                <p className="text-sm font-medium text-amber-700">{t('sim.ringing')}</p>
                <div className="grid grid-cols-2 gap-2">
                  <Button onClick={() => post.mutate({ path: `/ivr/sim/calls/${c.id}/result`, json: { result: 'answered' } })}>{t('sim.answer')}</Button>
                  <Button variant="secondary" onClick={() => post.mutate({ path: `/ivr/sim/calls/${c.id}/result`, json: { result: 'no_answer' } })}>{t('sim.noAnswer')}</Button>
                  <Button variant="secondary" onClick={() => post.mutate({ path: `/ivr/sim/calls/${c.id}/result`, json: { result: 'busy' } })}>{t('sim.busy')}</Button>
                  <Button variant="secondary" onClick={() => post.mutate({ path: `/ivr/sim/calls/${c.id}/result`, json: { result: 'failed' } })}>{t('sim.failed')}</Button>
                </div>
              </>
            ) : (
              <>
                {c.voice_url && c.direction === 'out' && <audio controls src={c.voice_url} className="w-full" />}
                <div className="max-h-48 overflow-y-auto rounded-lg bg-canvas p-3 text-sm leading-relaxed" aria-live="polite">
                  <p className="mb-1 text-xs text-muted">{t('sim.systemSays')}</p>
                  {(heard[c.id] ?? (c.script_bn ? [c.script_bn] : [])).map((s, i) => <p key={i} className="mb-2">{s}</p>)}
                </div>
                <div className="grid grid-cols-3 gap-2" role="group" aria-label={t('sim.keypad')}>
                  {KEYS.map((k) => <Button key={k} variant="secondary" className="text-lg" disabled={!/\d/.test(k)} onClick={() => post.mutate({ path: `/ivr/sim/calls/${c.id}/digit`, json: { digit: k } })}>{digits(k, locale)}</Button>)}
                </div>
                {c.responses.length > 0 && (
                  <ul className="text-xs text-muted">
                    {c.responses.map((r, i) => (
                      <li key={i}>{digits(r.digit, locale)} → {t(`dtmf.${r.meaning}`)}
                        {r.case_id && <> · <Link className="text-brand-700 underline" href={`/clinic/${r.case_id}`}>{t('sim.caseOpened')}</Link></>}
                        {r.callback_id && <> · <Link className="text-brand-700 underline" href="/ivr/callbacks">{t('sim.callbackMade')}</Link></>}</li>
                    ))}
                  </ul>
                )}
                <Button variant="ghost" className="text-red-700" onClick={() => post.mutate({ path: `/ivr/sim/calls/${c.id}/hangup` })}>{t('sim.hangup')}</Button>
              </>
            )}
          </Card>
        ))}
      </div>
    </>
  );
}

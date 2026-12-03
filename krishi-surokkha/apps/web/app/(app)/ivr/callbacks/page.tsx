'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Button, Card, Field, Input, PageHeader, Sheet } from '@/components/ui';
import { api, type Callback } from '@/lib/api';
import { dateTime, digits } from '@/lib/format';
import { useI18n } from '@/lib/i18n';

export default function Callbacks() {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const [status, setStatus] = useState<'open' | 'done'>('open');
  const [resolving, setResolving] = useState<Callback | null>(null);
  const [note, setNote] = useState('');
  const list = useQuery({ queryKey: ['ivr', 'callbacks', status], queryFn: () => api<Callback[]>(`/ivr/callbacks?status=${status}`) });
  const resolve = useMutation({
    mutationFn: () => api(`/ivr/callbacks/${resolving!.id}/resolve`, { method: 'POST', json: { note } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['ivr', 'callbacks'] }); setResolving(null); setNote(''); },
  });
  return (
    <>
      <PageHeader title={t('cb.title')} sub={t('cb.sub')} />
      <div className="mb-4 flex gap-2">
        {(['open', 'done'] as const).map((s) => <Button key={s} variant={status === s ? 'primary' : 'secondary'} onClick={() => setStatus(s)}>{t(`cb.${s}`)}</Button>)}
      </div>
      {list.data?.length === 0 && <p className="text-sm text-muted">{status === 'open' ? t('cb.noneOpen') : t('cb.noneDone')}</p>}
      <Card className="p-0">
        <ul className="divide-y divide-line">
          {list.data?.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <Link href={`/farmers/${c.farmer_id}`} className="font-semibold hover:underline">{c.farmer_name}</Link> <span className="text-muted">{c.farmer_code}</span>
                {c.simulated && <span className="ml-2"><Badge tone="grey">{t('source.simulator')}</Badge></span>}
                <p className="text-muted">{dateTime(c.created_at, locale)} · {c.assigned_to}{c.note && ` · ${c.note}`}</p>
              </div>
              <a href={`tel:${c.phone}`} className="font-semibold text-brand-700 hover:underline">{digits(c.phone, locale)}</a>
              {c.status === 'open' && <Button variant="secondary" onClick={() => setResolving(c)}>{t('cb.done')}</Button>}
            </li>
          ))}
        </ul>
      </Card>
      {resolving && (
        <Sheet title={`${resolving.farmer_name} · ${t('cb.done')}`} onClose={() => setResolving(null)}>
          <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); resolve.mutate(); }}>
            <Field label={t('cb.note')}><Input value={note} onChange={(e) => setNote(e.target.value)} autoFocus /></Field>
            <Button type="submit" disabled={note.trim().length < 3 || resolve.isPending}>{t('common.save')}</Button>
          </form>
        </Sheet>
      )}
    </>
  );
}

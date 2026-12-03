'use client';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui';
import { dateTime, digits } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { discard, flush, useOnline, useOutbox } from '@/lib/offline';

/** Connection status and reports waiting to be sent. Sends the queue automatically when the phone comes back online. */
export function OfflineBar() {
  const { t, locale } = useI18n();
  const online = useOnline();
  const items = useOutbox();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = async () => { setBusy(true); const n = await flush(); setBusy(false); if (n) qc.invalidateQueries(); };
  useEffect(() => { if (online && items.some((i) => !i.error)) run(); }, [online]); // eslint-disable-line react-hooks/exhaustive-deps
  if (online && items.length === 0) return null;
  return (
    <div role="status" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 print:hidden">
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex-1">
          {!online && <b>{t('offline.off')} </b>}
          {items.length > 0 ? t('offline.waiting').replace('{n}', digits(items.length, locale)) : t('offline.drafts')}
        </span>
        {items.length > 0 && <Button variant="ghost" onClick={() => setOpen(!open)}>{open ? t('common.close') : t('offline.show')}</Button>}
        {online && items.length > 0 && <Button variant="secondary" disabled={busy} onClick={run}>{t('offline.sendNow')}</Button>}
      </div>
      {open && (
        <ul className="mt-2 divide-y divide-amber-200">
          {items.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-2 py-2">
              <span className="flex-1">{i.label || t('offline.report')} <span className="text-xs">· {dateTime(i.queuedAt, locale)}</span>
                {i.error && <span className="block text-xs text-red-800">{t('offline.refused')}: {i.error}</span>}</span>
              <Button variant="ghost" onClick={() => discard(i.id)}>{t('offline.discard')}</Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

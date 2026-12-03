'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { AuditTable } from '@/components/audit-table';
import { Button, Card, PageHeader, Select } from '@/components/ui';
import { api, type AuditRow } from '@/lib/api';
import { digits } from '@/lib/format';
import { useI18n } from '@/lib/i18n';

const PAGE = 50;
const ENTITIES = ['user', 'area', 'village', 'role'];

export default function AuditPage() {
  const { t, locale } = useI18n();
  const [entity, setEntity] = useState('');
  const [offset, setOffset] = useState(0);
  const { data } = useQuery({
    queryKey: ['audit', entity, offset],
    queryFn: () => api<{ items: AuditRow[]; total: number }>(`/audit?${new URLSearchParams({ limit: String(PAGE), offset: String(offset), ...(entity && { entity }) })}`),
    placeholderData: (prev) => prev,
  });
  const total = data?.total ?? 0;
  return (
    <>
      <PageHeader title={t('audit.title')} sub={t('audit.sub')} />
      <Card className="p-0">
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
          <Select className="max-w-xs" value={entity} onChange={(e) => { setEntity(e.target.value); setOffset(0); }} aria-label={t('audit.record')}>
            <option value="">{t('audit.allEntities')}</option>
            {ENTITIES.map((e) => <option key={e} value={e}>{t(`entity.${e}`)}</option>)}
          </Select>
          <span className="ml-auto text-sm text-muted">
            {digits(total ? offset + 1 : 0, locale)}–{digits(Math.min(offset + PAGE, total), locale)} / {digits(total, locale)}
          </span>
          <Button variant="secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>{t('audit.prev')}</Button>
          <Button variant="secondary" disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)}>{t('audit.next')}</Button>
        </div>
        {data && <div className="pt-2"><AuditTable rows={data.items} /></div>}
      </Card>
    </>
  );
}

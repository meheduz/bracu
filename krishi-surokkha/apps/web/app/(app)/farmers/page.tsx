'use client';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Badge, Button, Card, Input, PageHeader, Select } from '@/components/ui';
import { api, type Crop, type FarmerPage, type Village } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { digits } from '@/lib/format';
import { useI18n, useName } from '@/lib/i18n';

const PAGE = 25;

export default function FarmersPage() {
  const { t, locale } = useI18n();
  const name = useName();
  const { data: me } = useMe();
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [village, setVillage] = useState('');
  const [crop, setCrop] = useState('');
  const [consent, setConsent] = useState('');
  const [page, setPage] = useState(0);
  useEffect(() => { const id = setTimeout(() => { setTerm(q.trim()); setPage(0); }, 300); return () => clearTimeout(id); }, [q]);

  const params = new URLSearchParams({ limit: String(PAGE), offset: String(page * PAGE) });
  if (term) params.set('q', term);
  if (village) params.set('village_id', village);
  if (crop) params.set('crop_id', crop);
  if (consent) params.set('consent', consent);
  const list = useQuery({ queryKey: ['farmers', params.toString()], queryFn: () => api<FarmerPage>(`/farmers?${params}`), placeholderData: keepPreviousData });
  const villages = useQuery({ queryKey: ['villages', 'all'], queryFn: () => api<Village[]>('/villages') });
  const crops = useQuery({ queryKey: ['crops'], queryFn: () => api<Crop[]>('/crops') });
  const total = list.data?.total ?? 0;
  const filter = (set: (v: string) => void) => (e: { target: { value: string } }) => { set(e.target.value); setPage(0); };

  return (
    <>
      <PageHeader title={t('farmers.title')} sub={list.data ? `${digits(total, locale)} ${t('farmers.count')}` : undefined}
        action={me && can(me, 'farmers:write') && <Link href="/farmers/new"><Button>{t('farmers.new')}</Button></Link>} />
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('farmers.search')} aria-label={t('farmers.search')} />
        <Select value={village} onChange={filter(setVillage)} aria-label={t('farmers.village')}>
          <option value="">{t('farmers.allVillages')}</option>
          {villages.data?.map((v) => <option key={v.id} value={v.id}>{name(v)}</option>)}
        </Select>
        <Select value={crop} onChange={filter(setCrop)} aria-label={t('fields.crop')}>
          <option value="">{t('farmers.allCrops')}</option>
          {crops.data?.map((c) => <option key={c.id} value={c.id}>{name(c)}</option>)}
        </Select>
        <Select value={consent} onChange={filter(setConsent)} aria-label={t('farmers.consent')}>
          <option value="">{t('farmers.anyConsent')}</option>
          <option value="true">{t('farmers.ivrYes')}</option>
          <option value="false">{t('farmers.ivrNo')}</option>
        </Select>
      </div>

      <Card className="p-0">
        {list.data?.items.length === 0 && <p className="p-5 text-sm text-muted">{t('farmers.none')}</p>}
        <ul className="divide-y divide-line">
          {list.data?.items.map((f) => (
            <li key={f.id}>
              <Link href={`/farmers/${f.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 hover:bg-canvas">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{f.full_name} <span className="text-xs font-normal text-muted">{f.code}</span></p>
                  <p className="text-sm text-muted">{digits(f.phone, locale)} · {name(f.village)}{f.primary_crop && ` · ${name(f.primary_crop)}`}</p>
                </div>
                <div className="flex items-center gap-2 text-xs text-muted">
                  <span>{digits(f.field_count, locale)} {t('farmers.fieldsShort')}</span>
                  {f.ivr_consent ? <Badge>{t('farmers.ivrBadge')}</Badge> : <Badge tone="grey">{t('farmers.noIvrBadge')}</Badge>}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </Card>
      {total > PAGE && (
        <div className="mt-4 flex items-center justify-end gap-2 text-sm">
          <Button variant="secondary" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>{t('common.prev')}</Button>
          <span className="text-muted">{digits(page + 1, locale)} / {digits(Math.ceil(total / PAGE), locale)}</span>
          <Button variant="secondary" disabled={(page + 1) * PAGE >= total} onClick={() => setPage((p) => p + 1)}>{t('common.next')}</Button>
        </div>
      )}
    </>
  );
}

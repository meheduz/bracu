'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { CaseListItem } from '@/components/clinic-bits';
import { FarmerForm } from '@/components/farmer-form';
import { FieldCard } from '@/components/field-card';
import { FieldForm } from '@/components/field-form';
import { Alert, Badge, Button, Card, Field, Input, Notice, PageHeader, Sheet } from '@/components/ui';
import { api, ApiError, type CasePage, type FarmerDetail, type FieldRow } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { date, dateTime, digits } from '@/lib/format';
import { useI18n, useName } from '@/lib/i18n';

/** Farm Health Record: the farmer's profile, consent, portal access and fields. */
export default function FarmerRecord() {
  const { id } = useParams<{ id: string }>();
  const { t, locale } = useI18n();
  const name = useName();
  const { data: me } = useMe();
  const router = useRouter();
  const qc = useQueryClient();
  const farmer = useQuery({ queryKey: ['farmer', +id], queryFn: () => api<FarmerDetail>(`/farmers/${id}`) });
  const cases = useQuery({ queryKey: ['cases', 'farmer', +id], enabled: !!me && can(me, 'cases:read'), queryFn: () => api<CasePage>(`/cases?farmer_id=${id}&limit=50`) });
  const [sheet, setSheet] = useState<null | 'edit' | 'pin' | 'field' | FieldRow>(null);
  const writable = !!me && can(me, 'farmers:write');
  const done = () => setSheet(null);

  const remove = useMutation({
    mutationFn: () => api(`/farmers/${id}`, { method: 'DELETE' }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['farmers'] }); router.push('/farmers'); },
  });
  const removeField = useMutation({
    mutationFn: (fid: number) => api(`/fields/${fid}`, { method: 'DELETE' }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['farmer', +id] }); done(); },
  });
  const disablePortal = useMutation({
    mutationFn: () => api<FarmerDetail>(`/farmers/${id}/portal`, { method: 'DELETE' }),
    onSuccess: (r) => qc.setQueryData(['farmer', +id], r),
  });

  if (farmer.error instanceof ApiError) return <Alert>{farmer.error.message_for(locale)}</Alert>;
  const f = farmer.data;
  if (!f) return <p className="text-sm text-muted">{t('common.loading')}</p>;
  const totalLand = f.fields.reduce((s, x) => s + x.land_decimals, 0);

  return (
    <>
      <PageHeader title={f.full_name} sub={`${f.code} · ${f.location.map(name).join(' › ')}`}
        action={writable && <Button variant="secondary" onClick={() => setSheet('edit')}>{t('farmers.edit')}</Button>} />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <h2 className="mb-3 font-semibold">{t('farmers.profile')}</h2>
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            <Row k={t('farmers.phone')} v={`${digits(f.phone, locale)} · ${t(`farmers.phone.${f.phone_type}`)}`} />
            <Row k={t('farmers.language')} v={f.language === 'bn' ? 'বাংলা' : 'English'} />
            <Row k={t('farmers.primaryCrop')} v={f.primary_crop ? name(f.primary_crop) : '—'} />
            <Row k={t('farmers.officer')} v={f.officer.full_name} />
            <Row k={t('farmers.totalLand')} v={`${digits(totalLand, locale)} ${t('fields.decimals')}`} />
            <Row k={t('farmers.registered')} v={date(f.created_at, locale)} />
          </dl>
        </Card>
        <Card>
          <h2 className="mb-3 font-semibold">{t('farmers.consent')}</h2>
          <ul className="flex flex-col gap-2 text-sm">
            <li className="flex justify-between gap-2"><span>{t('farmers.ivr')}</span>{f.ivr_consent ? <Badge>{t('common.yes')}</Badge> : <Badge tone="grey">{t('common.no')}</Badge>}</li>
            {f.ivr_consent_at && <li className="text-xs text-muted">{t('farmers.consentAt')} {dateTime(f.ivr_consent_at, locale)}</li>}
            <li className="flex justify-between gap-2"><span>{t('farmers.gps')}</span>{f.gps_consent ? <Badge>{t('common.yes')}</Badge> : <Badge tone="grey">{t('common.no')}</Badge>}</li>
          </ul>
          <h2 className="mb-2 mt-5 font-semibold">{t('farmers.portal')}</h2>
          <p className="mb-3 text-sm text-muted">
            {!f.has_portal ? t('farmers.portalNone') : f.portal_active ? `${t('farmers.portalActive')} ${digits(f.phone, locale)}` : t('farmers.portalOff')}
          </p>
          {writable && (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => setSheet('pin')}>{f.has_portal ? t('farmers.resetPin') : t('farmers.givePin')}</Button>
              {f.portal_active && <Button variant="ghost" disabled={disablePortal.isPending} onClick={() => disablePortal.mutate()}>{t('farmers.portalDisable')}</Button>}
            </div>
          )}
        </Card>
      </div>

      <div className="mb-3 mt-8 flex items-center justify-between">
        <h2 className="text-lg font-semibold">{t('fields.title')} <span className="text-sm font-normal text-muted">({digits(f.fields.length, locale)})</span></h2>
        {writable && <Button onClick={() => setSheet('field')}>{t('fields.add')}</Button>}
      </div>
      {f.fields.length === 0 && <p className="text-sm text-muted">{t('fields.none')}</p>}
      <div className="grid gap-4 md:grid-cols-2">
        {f.fields.map((x) => <FieldCard key={x.id} field={x} action={writable && <Button variant="ghost" onClick={() => setSheet(x)}>{t('common.edit')}</Button>} />)}
      </div>

      {cases.data && <>
        <div className="mb-3 mt-8 flex items-center justify-between">
          <h2 className="text-lg font-semibold">{t('case.history.title')} <span className="text-sm font-normal text-muted">({digits(cases.data.total, locale)})</span></h2>
          {me && can(me, 'cases:write') && <Link href={`/clinic/new?farmer=${f.id}`}><Button variant="secondary">{t('clinic.new')}</Button></Link>}
        </div>
        {cases.data.items.length === 0 ? <p className="text-sm text-muted">{t('clinic.none')}</p> : <Card className="p-0"><ul className="divide-y divide-line">{cases.data.items.map((c) => <CaseListItem key={c.id} c={c} href={`/clinic/${c.id}`} />)}</ul></Card>}
      </>}

      {writable && (
        <div className="mt-10 border-t border-line pt-4">
          <Button variant="ghost" className="text-red-700 hover:bg-red-50" disabled={remove.isPending}
            onClick={() => confirm(t('farmers.removeConfirm')) && remove.mutate()}>{t('farmers.remove')}</Button>
        </div>
      )}

      {sheet === 'edit' && <Sheet title={t('farmers.edit')} onClose={done}><FarmerForm farmer={f} onDone={done} /></Sheet>}
      {sheet === 'pin' && <Sheet title={t('farmers.portal')} onClose={done}><PinForm farmer={f} onDone={done} /></Sheet>}
      {sheet === 'field' && <Sheet title={t('fields.add')} onClose={done}><FieldForm farmer={f} onDone={done} /></Sheet>}
      {sheet && typeof sheet === 'object' && (
        <Sheet title={`${t('common.edit')} · ${sheet.code}`} onClose={done}>
          <FieldForm farmer={f} field={sheet} onDone={done} />
          <Button variant="ghost" className="mt-6 w-full text-red-700 hover:bg-red-50" disabled={removeField.isPending}
            onClick={() => confirm(t('fields.removeConfirm')) && removeField.mutate(sheet.id)}>{t('fields.remove')}</Button>
        </Sheet>
      )}
    </>
  );
}

const Row = ({ k, v }: { k: string; v: string }) => <div><dt className="text-xs text-muted">{k}</dt><dd className="font-medium">{v}</dd></div>;

function PinForm({ farmer, onDone }: { farmer: FarmerDetail; onDone: () => void }) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const [pin, setPin] = useState('');
  const save = useMutation({
    mutationFn: () => api<FarmerDetail>(`/farmers/${farmer.id}/portal`, { method: 'POST', json: { pin } }),
    onSuccess: (r) => qc.setQueryData(['farmer', farmer.id], r),
  });
  const err = save.error instanceof ApiError ? save.error : null;
  if (save.isSuccess) return (
    <div className="flex flex-col gap-4">
      <Notice>{t('farmers.pinSet')}</Notice>
      <Button onClick={onDone}>{t('common.close')}</Button>
    </div>
  );
  return (
    <form className="flex flex-col gap-4" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }}>
      <p className="text-sm text-muted">{t('farmers.pinHelp')} {digits(farmer.phone, locale)}</p>
      <Field label={t('login.pin')} error={err ? (err.field('pin', locale) ?? err.message_for(locale)) : undefined}>
        <Input value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="off" aria-invalid={!!err} />
      </Field>
      <Button type="submit" disabled={pin.length < 4 || save.isPending}>{t('common.save')}</Button>
    </form>
  );
}

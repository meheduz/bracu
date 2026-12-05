'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { LocationPicker } from '@/components/location-picker';
import { Alert, Button, Field, Input, Notice, Select } from '@/components/ui';
import { api, ApiError, type Crop, type FarmerDetail } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { useI18n, useName } from '@/lib/i18n';
import { enqueue, isNetworkError } from '@/lib/offline';

/** The registration form from the field manual, also used to edit a profile. */
export function FarmerForm({ farmer, onDone }: { farmer?: FarmerDetail; onDone: (f: FarmerDetail) => void }) {
  const { t, locale } = useI18n();
  const name = useName();
  const { data: me } = useMe();
  const qc = useQueryClient();
  const [f, setF] = useState({
    full_name: farmer?.full_name ?? '', phone: farmer?.phone ?? '', village_id: (farmer?.village.id ?? '') as number | '',
    phone_type: farmer?.phone_type ?? 'feature', language: farmer?.language ?? 'bn', primary_crop_id: (farmer?.primary_crop?.id ?? '') as number | '',
    officer_id: (farmer?.officer.id ?? '') as number | '', ivr_consent: farmer?.ivr_consent ?? false, gps_consent: farmer?.gps_consent ?? false,
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }));
  const crops = useQuery({ queryKey: ['crops'], queryFn: () => api<Crop[]>('/crops') });
  const isOfficer = me?.role === 'officer';
  const officers = useQuery({
    queryKey: ['village-officers', f.village_id], enabled: !!f.village_id && !isOfficer,
    queryFn: () => api<{ id: number; full_name: string }[]>(`/villages/${f.village_id}/officers`),
  });

  const [queued, setQueued] = useState(false);
  const body = () => ({ ...f, primary_crop_id: f.primary_crop_id || null, officer_id: isOfficer && !farmer ? null : f.officer_id || null });

  const save = useMutation({
    mutationFn: () => {
      return farmer ? api<FarmerDetail>(`/farmers/${farmer.id}`, { method: 'PATCH', json: body() }) : api<FarmerDetail>('/farmers', { method: 'POST', json: body() });
    },
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['farmers'] }); qc.setQueryData(['farmer', r.id], r); onDone(r); },
    onError: async (e) => {
      // New registrations without signal are kept on this device and sent later. Edits are not queued.
      if (farmer || !isNetworkError(e)) return;
      await enqueue({ kind: 'farmer', label: `${f.full_name} · ${f.phone}`, path: '/farmers', json: body() });
      setF((s) => ({ ...s, full_name: '', phone: '', ivr_consent: false, gps_consent: false }));
      setQueued(true);
    },
  });
  const err = save.error instanceof ApiError ? save.error : null;
  const fe = (k: string) => err?.field(k, locale);
  const submit = (e: FormEvent) => { e.preventDefault(); setQueued(false); save.mutate(); };

  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
      {err && !err.body.fields && <div className="sm:col-span-2"><Alert>{err.message_for(locale)}</Alert></div>}
      {queued && <div className="sm:col-span-2"><Notice>{t('offline.farmerQueued')}</Notice></div>}
      <Field label={t('farmers.name')} error={fe('full_name')}>
        <Input value={f.full_name} onChange={(e) => set('full_name', e.target.value)} required autoComplete="off" aria-invalid={!!fe('full_name')} />
      </Field>
      <Field label={t('farmers.phone')} error={fe('phone')}>
        <Input value={f.phone} onChange={(e) => set('phone', e.target.value)} inputMode="tel" placeholder="01XXXXXXXXX" required aria-invalid={!!fe('phone')} />
      </Field>
      <LocationPicker initialPath={farmer?.location.map((l) => l.id)} villageId={f.village_id} onVillage={(v) => setF((s) => ({ ...s, village_id: v, officer_id: farmer && v === farmer.village.id ? farmer.officer.id : '' }))} error={fe('village_id')} />
      <Field label={t('farmers.phoneType')}>
        <Select value={f.phone_type} onChange={(e) => set('phone_type', e.target.value as 'feature' | 'smart')}>
          <option value="feature">{t('farmers.phone.feature')}</option>
          <option value="smart">{t('farmers.phone.smart')}</option>
        </Select>
      </Field>
      <Field label={t('farmers.language')}>
        <Select value={f.language} onChange={(e) => set('language', e.target.value as 'bn' | 'en')}>
          <option value="bn">বাংলা</option>
          <option value="en">English</option>
        </Select>
      </Field>
      <Field label={t('farmers.primaryCrop')} error={fe('primary_crop_id')}>
        <Select value={f.primary_crop_id} onChange={(e) => set('primary_crop_id', e.target.value ? +e.target.value : '')}>
          <option value="">{t('common.select')}</option>
          {crops.data?.map((c) => <option key={c.id} value={c.id}>{name(c)}</option>)}
        </Select>
      </Field>
      {!isOfficer && (
        <Field label={t('farmers.officer')} error={fe('officer_id')}>
          <Select value={f.officer_id} disabled={!f.village_id} onChange={(e) => set('officer_id', e.target.value ? +e.target.value : '')} aria-invalid={!!fe('officer_id')}>
            <option value="">{t('common.select')}</option>
            {officers.data?.map((o) => <option key={o.id} value={o.id}>{o.full_name}</option>)}
          </Select>
          {f.village_id && officers.data?.length === 0 && <span className="text-xs font-normal text-muted">{t('farmers.noOfficer')}</span>}
        </Field>
      )}
      <fieldset className="flex flex-col gap-3 rounded-lg border border-line p-4 sm:col-span-2">
        <legend className="px-1 text-sm font-medium">{t('farmers.consent')}</legend>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 accent-brand-600" checked={f.ivr_consent} onChange={(e) => set('ivr_consent', e.target.checked)} />
          <span>{t('farmers.ivrConsent')}</span>
        </label>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 accent-brand-600" checked={f.gps_consent} onChange={(e) => set('gps_consent', e.target.checked)} />
          <span>{t('farmers.gpsConsent')}</span>
        </label>
        {farmer?.gps_consent && !f.gps_consent && <p className="text-xs text-muted">{t('farmers.gpsWithdraw')}</p>}
      </fieldset>
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" disabled={save.isPending}>{farmer ? t('common.save') : t('farmers.register')}</Button>
      </div>
    </form>
  );
}

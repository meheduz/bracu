'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Alert, Button, Field, Input, Select } from '@/components/ui';
import { api, ApiError, type Crop, type FarmerDetail, type FieldRow } from '@/lib/api';
import { useI18n, useName } from '@/lib/i18n';

export const SEASONS = ['boro', 'aman', 'aus', 'rabi', 'kharif1', 'kharif2'] as const;
export const IRRIGATION = ['canal', 'shallow_tube_well', 'deep_tube_well', 'river', 'pond', 'rainfed', 'other'] as const;
export const SOILS = ['clay', 'clay_loam', 'loam', 'sandy_loam', 'sandy', 'silt_loam', 'peat', 'other'] as const;
export const FLOOD = ['low', 'medium', 'high'] as const;

export function FieldForm({ farmer, field, onDone }: { farmer: FarmerDetail; field?: FieldRow; onDone: () => void }) {
  const { t, locale } = useI18n();
  const name = useName();
  const qc = useQueryClient();
  const crops = useQuery({ queryKey: ['crops'], queryFn: () => api<Crop[]>('/crops') });
  const [f, setF] = useState({
    crop_id: (field?.crop.id ?? farmer.primary_crop?.id ?? '') as number | '', variety_id: (field?.variety_id ?? '') as number | '',
    season: field?.season ?? 'boro', land_decimals: field ? String(field.land_decimals) : '', planting_date: field?.planting_date ?? '',
    stage_id: (field?.stage?.id ?? '') as number | '', irrigation_source: field?.irrigation_source ?? '', soil_type: field?.soil_type ?? '',
    flood_exposure: field?.flood_exposure ?? 'medium', latitude: field?.latitude?.toString() ?? '', longitude: field?.longitude?.toString() ?? '',
  });
  const set = (k: keyof typeof f, v: string | number) => setF((s) => ({ ...s, [k]: v }));
  const crop = crops.data?.find((c) => c.id === f.crop_id);

  const save = useMutation({
    mutationFn: () => {
      const n = (v: string) => (v === '' ? null : v);
      const body = {
        crop_id: f.crop_id, variety_id: f.variety_id || null, season: f.season, land_decimals: f.land_decimals, planting_date: n(f.planting_date),
        stage_id: f.stage_id || null, irrigation_source: n(f.irrigation_source), soil_type: n(f.soil_type), flood_exposure: f.flood_exposure,
        ...(farmer.gps_consent ? { latitude: n(f.latitude), longitude: n(f.longitude) } : {}),
      };
      return field ? api(`/fields/${field.id}`, { method: 'PATCH', json: body }) : api('/fields', { method: 'POST', json: { ...body, farmer_id: farmer.id } });
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['farmer', farmer.id] }); qc.invalidateQueries({ queryKey: ['farmers'] }); onDone(); },
  });
  const err = save.error instanceof ApiError ? save.error : null;
  const fe = (k: string) => err?.field(k, locale);
  const locate = () => navigator.geolocation?.getCurrentPosition((p) => setF((s) => ({ ...s, latitude: p.coords.latitude.toFixed(6), longitude: p.coords.longitude.toFixed(6) })));

  return (
    <form onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }} className="flex flex-col gap-4" noValidate>
      {err && !err.body.fields && <Alert>{err.message_for(locale)}</Alert>}
      <Field label={t('fields.crop')} error={fe('crop_id')}>
        <Select value={f.crop_id} onChange={(e) => setF((s) => ({ ...s, crop_id: e.target.value ? +e.target.value : '', variety_id: '', stage_id: '' }))}>
          <option value="">{t('common.select')}</option>
          {crops.data?.map((c) => <option key={c.id} value={c.id}>{name(c)}</option>)}
        </Select>
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label={t('fields.variety')} error={fe('variety_id')}>
          <Select value={f.variety_id} disabled={!crop} onChange={(e) => set('variety_id', e.target.value ? +e.target.value : '')}>
            <option value="">{t('common.select')}</option>
            {crop?.varieties.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </Select>
        </Field>
        <Field label={t('fields.season')}>
          <Select value={f.season} onChange={(e) => set('season', e.target.value)}>
            {SEASONS.map((s) => <option key={s} value={s}>{t(`season.${s}`)}</option>)}
          </Select>
        </Field>
        <Field label={t('fields.land')} error={fe('land_decimals')}>
          <Input value={f.land_decimals} onChange={(e) => set('land_decimals', e.target.value)} inputMode="decimal" aria-invalid={!!fe('land_decimals')} />
        </Field>
        <Field label={t('fields.planted')} error={fe('planting_date')}>
          <Input type="date" value={f.planting_date} onChange={(e) => set('planting_date', e.target.value)} />
        </Field>
        <Field label={t('fields.stage')} error={fe('stage_id')}>
          <Select value={f.stage_id} disabled={!crop} onChange={(e) => set('stage_id', e.target.value ? +e.target.value : '')}>
            <option value="">{t('common.select')}</option>
            {crop?.stages.map((s) => <option key={s.id} value={s.id}>{name(s)}</option>)}
          </Select>
        </Field>
        <Field label={t('fields.flood')}>
          <Select value={f.flood_exposure} onChange={(e) => set('flood_exposure', e.target.value)}>
            {FLOOD.map((s) => <option key={s} value={s}>{t(`flood.${s}`)}</option>)}
          </Select>
        </Field>
        <Field label={t('fields.irrigation')}>
          <Select value={f.irrigation_source} onChange={(e) => set('irrigation_source', e.target.value)}>
            <option value="">{t('common.select')}</option>
            {IRRIGATION.map((s) => <option key={s} value={s}>{t(`irrigation.${s}`)}</option>)}
          </Select>
        </Field>
        <Field label={t('fields.soil')}>
          <Select value={f.soil_type} onChange={(e) => set('soil_type', e.target.value)}>
            <option value="">{t('common.select')}</option>
            {SOILS.map((s) => <option key={s} value={s}>{t(`soil.${s}`)}</option>)}
          </Select>
        </Field>
      </div>
      {farmer.gps_consent ? (
        <div className="grid grid-cols-2 gap-4">
          <Field label={t('fields.lat')} error={fe('latitude')}><Input value={f.latitude} onChange={(e) => set('latitude', e.target.value)} inputMode="decimal" /></Field>
          <Field label={t('fields.lon')} error={fe('longitude')}><Input value={f.longitude} onChange={(e) => set('longitude', e.target.value)} inputMode="decimal" /></Field>
          <Button type="button" variant="secondary" className="col-span-2" onClick={locate}>{t('fields.useLocation')}</Button>
        </div>
      ) : <p className="text-xs text-muted">{t('fields.noGps')}</p>}
      <Button type="submit" disabled={save.isPending || !f.crop_id || !f.land_decimals}>{t('common.save')}</Button>
    </form>
  );
}

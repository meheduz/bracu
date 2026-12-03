'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Alert, Badge, Button, Card, Field, Input, PageHeader, Select, Sheet } from '@/components/ui';
import { api, ApiError, type Area, type AreaLevel, type Village } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { useI18n, useName } from '@/lib/i18n';

const LEVELS: AreaLevel[] = ['division', 'district', 'upazila', 'union', 'service_area'];

export default function AreasPage() {
  const { t } = useI18n();
  const name = useName();
  const { data: me } = useMe();
  const { data: areas = [], isLoading } = useQuery({ queryKey: ['areas'], queryFn: () => api<Area[]>('/areas') });
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<Area | null>(null);
  const writable = can(me, 'areas:write');

  const children = useMemo(() => {
    const m = new Map<number | null, Area[]>();
    const ids = new Set(areas.map((a) => a.id));
    for (const a of areas) {
      const key = a.parent_id !== null && ids.has(a.parent_id) ? a.parent_id : null; // roots of the caller's scope
      m.set(key, [...(m.get(key) ?? []), a]);
    }
    return m;
  }, [areas]);

  const render = (parent: number | null, depth: number): React.ReactNode =>
    (children.get(parent) ?? []).map((a) => (
      <li key={a.id}>
        <div className="flex items-center gap-3 border-b border-line py-2.5" style={{ paddingLeft: depth * 20 }}>
          {writable && a.id !== me?.area?.id
            ? <button className="font-medium text-brand-700 hover:underline" onClick={() => setOpen(a)}>{name(a)}</button>
            : <span className="font-medium">{name(a)}</span>}
          <Badge tone="grey">{t(`level.${a.level}`)}</Badge>
          <span className="ml-auto font-mono text-xs text-muted">{a.code}</span>
        </div>
        <ul>{render(a.id, depth + 1)}</ul>
      </li>
    ));

  return (
    <>
      <PageHeader title={t('areas.title')} sub={t('areas.sub')}
        action={can(me, 'areas:write') && !adding && <Button onClick={() => setAdding(true)}>{t('areas.add')}</Button>} />
      {adding && <AddArea areas={areas} onDone={() => setAdding(false)} />}
      <Card>{isLoading ? <p className="text-sm text-muted">{t('common.loading')}</p> : <ul className="text-sm">{render(null, 0)}</ul>}</Card>
      {open && <AreaSheet area={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function AddArea({ areas, onDone }: { areas: Area[]; onDone: () => void }) {
  const { t, locale } = useI18n();
  const name = useName();
  const qc = useQueryClient();
  const [f, setF] = useState({ parent_id: '', level: 'upazila' as AreaLevel, code: '', name_bn: '', name_en: '' });
  const parentLevel = LEVELS[LEVELS.indexOf(f.level) - 1];
  const parents = areas.filter((a) => a.level === parentLevel);
  const m = useMutation({
    mutationFn: () => api<Area>('/areas', { method: 'POST', json: { ...f, parent_id: f.parent_id ? Number(f.parent_id) : null } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['areas'] }); onDone(); },
  });
  const err = m.error instanceof ApiError ? m.error : null;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  return (
    <Card className="mb-4">
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        <Field label={t('areas.level')}>
          <Select value={f.level} onChange={(e) => setF({ ...f, level: e.target.value as AreaLevel, parent_id: '' })}>
            {LEVELS.map((l) => <option key={l} value={l}>{t(`level.${l}`)}</option>)}
          </Select>
        </Field>
        <Field label={t('areas.parent')} error={err?.field('parent_id', locale)}>
          <Select value={f.parent_id} onChange={set('parent_id')} disabled={!parentLevel}>
            <option value="">{t('common.select')}</option>
            {parents.map((a) => <option key={a.id} value={a.id}>{name(a)}</option>)}
          </Select>
        </Field>
        <Field label={t('areas.nameBn')} error={err?.field('name_bn', locale)}><Input value={f.name_bn} onChange={set('name_bn')} required /></Field>
        <Field label={t('areas.nameEn')} error={err?.field('name_en', locale)}><Input value={f.name_en} onChange={set('name_en')} required /></Field>
        <Field label={t('areas.code')} error={err?.field('code', locale)}><Input value={f.code} onChange={set('code')} placeholder="SUN-DHARMA" required /></Field>
        {err && <div className="sm:col-span-2"><Alert>{err.message_for(locale)}</Alert></div>}
        <div className="flex gap-2 sm:col-span-2">
          <Button type="submit" disabled={m.isPending}>{t('common.save')}</Button>
          <Button type="button" variant="secondary" onClick={onDone}>{t('common.cancel')}</Button>
        </div>
      </form>
    </Card>
  );
}

function AreaSheet({ area, onClose }: { area: Area; onClose: () => void }) {
  const { t, locale } = useI18n();
  const name = useName();
  const qc = useQueryClient();
  const [f, setF] = useState({ name_bn: area.name_bn, name_en: area.name_en, code: area.code });
  const [v, setV] = useState({ name_bn: '', name_en: '' });
  const hasVillages = area.level === 'union' || area.level === 'service_area';
  const { data: villages = [] } = useQuery({ queryKey: ['villages', area.id], enabled: hasVillages, queryFn: () => api<Village[]>(`/villages?area_id=${area.id}`) });
  const done = () => { qc.invalidateQueries({ queryKey: ['areas'] }); qc.invalidateQueries({ queryKey: ['overview'] }); };
  const save = useMutation({ mutationFn: () => api<Area>(`/areas/${area.id}`, { method: 'PATCH', json: f }), onSuccess: () => { done(); onClose(); } });
  const del = useMutation({ mutationFn: () => api(`/areas/${area.id}`, { method: 'DELETE' }), onSuccess: () => { done(); onClose(); } });
  const addV = useMutation({
    mutationFn: () => api<Village>('/villages', { method: 'POST', json: { ...v, area_id: area.id } }),
    onSuccess: () => { setV({ name_bn: '', name_en: '' }); qc.invalidateQueries({ queryKey: ['villages', area.id] }); qc.invalidateQueries({ queryKey: ['overview'] }); },
  });
  const err = save.error instanceof ApiError ? save.error : null;
  const delErr = del.error instanceof ApiError ? del.error : null;
  const vErr = addV.error instanceof ApiError ? addV.error : null;

  return (
    <Sheet title={name(area)} onClose={onClose}>
      <p className="mb-5 text-sm text-muted">{t(`level.${area.level}`)}</p>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Field label={t('areas.nameBn')} error={err?.field('name_bn', locale)}><Input value={f.name_bn} onChange={(e) => setF({ ...f, name_bn: e.target.value })} required /></Field>
        <Field label={t('areas.nameEn')} error={err?.field('name_en', locale)}><Input value={f.name_en} onChange={(e) => setF({ ...f, name_en: e.target.value })} required /></Field>
        <Field label={t('areas.code')} error={err?.field('code', locale)}><Input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} required /></Field>
        {err && <Alert>{err.message_for(locale)}</Alert>}
        <Button type="submit" disabled={save.isPending}>{t('common.save')}</Button>
      </form>

      {hasVillages && (
        <>
          <hr className="my-6 border-line" />
          <h3 className="mb-2 text-sm font-semibold">{t('areas.villages')}</h3>
          <ul className="mb-4 divide-y divide-line text-sm">{villages.map((x) => <li key={x.id} className="py-2">{name(x)}</li>)}</ul>
          <form className="grid grid-cols-2 gap-3" onSubmit={(e) => { e.preventDefault(); addV.mutate(); }}>
            <Field label={t('areas.nameBn')} error={vErr?.field('name_bn', locale)}><Input value={v.name_bn} onChange={(e) => setV({ ...v, name_bn: e.target.value })} required /></Field>
            <Field label={t('areas.nameEn')} error={vErr?.field('name_en', locale)}><Input value={v.name_en} onChange={(e) => setV({ ...v, name_en: e.target.value })} required /></Field>
            <Button type="submit" variant="secondary" className="col-span-2" disabled={addV.isPending || !v.name_bn || !v.name_en}>{t('areas.addVillage')}</Button>
          </form>
        </>
      )}

      <hr className="my-6 border-line" />
      {delErr && <div className="mb-3"><Alert>{delErr.message_for(locale)}</Alert></div>}
      <Button variant="secondary" className="text-red-700" disabled={del.isPending} onClick={() => confirm(t('areas.deleteConfirm')) && del.mutate()}>{t('areas.delete')}</Button>
    </Sheet>
  );
}

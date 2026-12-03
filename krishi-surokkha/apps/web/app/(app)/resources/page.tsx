'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Badge, Button, Card, Field, Input, PageHeader, Select, Sheet, Textarea } from '@/components/ui';
import { api, ApiError, type Area, type Resource, type ResourceKind } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { useI18n, useName } from '@/lib/i18n';

const KINDS: ResourceKind[] = ['lab_kit', 'equipment', 'machinery', 'input_supplier'];
const AV_TONE = { available: 'green', limited: 'amber', unavailable: 'grey' } as const;
type Draft = Omit<Resource, 'id' | 'area' | 'updated_at'> & { id?: number };

export default function Resources() {
  const { t } = useI18n();
  const name = useName();
  const { data: me } = useMe();
  const [kind, setKind] = useState('');
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Draft | null>(null);
  const list = useQuery({ queryKey: ['resources', kind, q], queryFn: () => api<Resource[]>(`/resources?${new URLSearchParams({ ...(kind && { kind }), ...(q && { q }) })}`) });
  const write = can(me, 'resources:write');
  const blank: Draft = { area_id: me?.area?.id ?? 0, kind: 'equipment', name: '', contact: '', availability: 'available', notes: '' };
  return (
    <>
      <PageHeader title={t('res.title')} sub={t('res.sub')} action={write && <Button onClick={() => setEditing(blank)}>{t('res.add')}</Button>} />
      <div className="mb-4 flex flex-wrap gap-2">
        <Select value={kind} onChange={(e) => setKind(e.target.value)} aria-label={t('res.kind')} className="w-auto">
          <option value="">{t('res.all')}</option>
          {KINDS.map((k) => <option key={k} value={k}>{t(`res.kind.${k}`)}</option>)}
        </Select>
        <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('res.search')} aria-label={t('res.search')} className="max-w-xs" />
      </div>
      {list.data?.length === 0 ? <p className="text-sm text-muted">{t('res.none')}</p> : (
        <Card className="p-0">
          <ul className="divide-y divide-line">
            {list.data?.map((r) => (
              <li key={r.id} className="flex flex-wrap items-start gap-x-4 gap-y-1 px-5 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2"><span className="font-semibold">{r.name}</span><Badge tone={AV_TONE[r.availability]}>{t(`res.av.${r.availability}`)}</Badge></p>
                  <p className="text-muted">{t(`res.kind.${r.kind}`)} · {name(r.area)}{r.contact ? ` · ${r.contact}` : ''}</p>
                  {r.notes && <p className="mt-0.5">{r.notes}</p>}
                </div>
                {write && <Button variant="ghost" onClick={() => setEditing({ ...r })}>{t('res.edit')}</Button>}
              </li>
            ))}
          </ul>
        </Card>
      )}
      {editing && <ResourceSheet draft={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function ResourceSheet({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  const { t, locale } = useI18n();
  const name = useName();
  const qc = useQueryClient();
  const [f, setF] = useState(draft);
  const areas = useQuery({ queryKey: ['areas'], queryFn: () => api<Area[]>('/areas') });
  const body = { area_id: Number(f.area_id), kind: f.kind, name: f.name, contact: f.contact || null, availability: f.availability, notes: f.notes || null };
  const ok = () => { qc.invalidateQueries({ queryKey: ['resources'] }); onClose(); };
  const save = useMutation({ mutationFn: () => api(f.id ? `/resources/${f.id}` : '/resources', { method: f.id ? 'PUT' : 'POST', json: body }), onSuccess: ok });
  const del = useMutation({ mutationFn: () => api(`/resources/${f.id}`, { method: 'DELETE' }), onSuccess: ok });
  const err = (save.error ?? del.error) instanceof ApiError ? (save.error ?? del.error) as ApiError : null;
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Sheet title={f.id ? t('res.edit') : t('res.add')} onClose={onClose}>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        {err && <Alert>{err.message_for(locale)}</Alert>}
        <Field label={t('res.name')} error={err?.field('name', locale)}><Input value={f.name} onChange={set('name')} required minLength={2} /></Field>
        <Field label={t('res.kind')}><Select value={f.kind} onChange={set('kind')}>{KINDS.map((k) => <option key={k} value={k}>{t(`res.kind.${k}`)}</option>)}</Select></Field>
        <Field label={t('res.area')}>
          <Select value={f.area_id || ''} onChange={set('area_id')} required>
            <option value="">{t('common.select')}</option>
            {areas.data?.filter((a) => a.level !== 'division').map((a) => <option key={a.id} value={a.id}>{name(a)}</option>)}
          </Select>
        </Field>
        <Field label={t('res.contact')}><Input value={f.contact ?? ''} onChange={set('contact')} /></Field>
        <Field label={t('res.availability')}>
          <Select value={f.availability} onChange={set('availability')}>{(['available', 'limited', 'unavailable'] as const).map((a) => <option key={a} value={a}>{t(`res.av.${a}`)}</option>)}</Select>
        </Field>
        <Field label={t('res.notes')}><Textarea rows={3} value={f.notes ?? ''} onChange={set('notes')} /></Field>
        <Button type="submit" disabled={save.isPending}>{t('common.save')}</Button>
        {f.id && <Button type="button" variant="ghost" className="text-red-700" disabled={del.isPending} onClick={() => confirm(t('res.deleteConfirm')) && del.mutate()}>{t('res.delete')}</Button>}
      </form>
    </Sheet>
  );
}

'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Alert, Badge, Button, Card, Field, Input, PageHeader, Select, Sheet, Textarea } from '@/components/ui';
import { ALERT_TYPES, SEVERITIES, api, ApiError, type AlertType, type Crop, type Rule, type Trigger } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { date, digits } from '@/lib/format';
import { useI18n, useName } from '@/lib/i18n';

const STATUS_TONE = { draft: 'amber', approved: 'green', retired: 'grey' } as const;

export default function RulesPage() {
  const { t, locale } = useI18n();
  const name = useName();
  const { data: me } = useMe();
  const qc = useQueryClient();
  const rules = useQuery({ queryKey: ['rules'], queryFn: () => api<Rule[]>('/rules') });
  const crops = useQuery({ queryKey: ['crops'], queryFn: () => api<Crop[]>('/crops') });
  const [editing, setEditing] = useState<null | 'new' | Rule>(null);
  const [showRetired, setShowRetired] = useState(false);
  const admin = !!me && can(me, 'rules:approve');
  const act = useMutation({
    mutationFn: ({ id, op }: { id: number; op: 'approve' | 'retire' }) => api(`/rules/${id}/${op}`, { method: 'POST' }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['rules'] }); qc.invalidateQueries({ queryKey: ['advisories'] }); },
  });
  const lang = (bn: string, en: string) => (locale === 'bn' ? bn : en);
  const stageName = (r: Rule, code: string) => {
    const s = crops.data?.find((c) => c.id === r.crop?.id)?.stages.find((x) => x.code === code);
    return s ? name(s) : code;
  };
  const list = (rules.data ?? []).filter((r) => showRetired || r.status !== 'retired');
  const actErr = act.error instanceof ApiError ? act.error : null;

  return (
    <>
      <PageHeader title={t('rules.title')} sub={t('rules.sub')} action={admin && <Button onClick={() => setEditing('new')}>{t('rules.new')}</Button>} />
      {actErr && <div className="mb-4"><Alert>{actErr.message_for(locale)}</Alert></div>}
      <label className="mb-4 flex items-center gap-2 text-sm text-muted">
        <input type="checkbox" className="size-4 accent-brand-600" checked={showRetired} onChange={(e) => setShowRetired(e.target.checked)} />{t('rules.showRetired')}
      </label>
      <div className="grid gap-4 md:grid-cols-2">
        {list.map((r) => (
          <Card key={r.id} className="flex flex-col gap-3 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-canvas px-1.5 py-0.5 font-mono text-xs">{r.code} v{digits(r.version, locale)}</span>
              <span className="font-semibold">{lang(r.title_bn, r.title_en)}</span>
              <Badge tone={STATUS_TONE[r.status]}>{t(`ruleStatus.${r.status}`)}</Badge>
            </div>
            <dl className="grid gap-1.5 text-sm">
              <Line k={t('rules.when')}>{r.trigger.alert_types.map((x) => t(`alert.${x}`)).join(', ')} ({t('rules.atLeast')} {t(`severity.${r.trigger.min_severity}`)})</Line>
              {r.trigger.also_active?.length ? <Line k={t('rules.alsoActive')}>{r.trigger.also_active.map((x) => t(`alert.${x}`)).join(', ')}</Line> : null}
              <Line k={t('fields.crop')}>{r.crop ? name(r.crop) : r.trigger.salinity_sensitive ? t('rules.sensitiveCrops') : t('rules.anyCrop')}</Line>
              <Line k={t('fields.stage')}>{r.stage_codes.length ? r.stage_codes.map((s) => stageName(r, s)).join(', ') : t('rules.anyStage')}</Line>
              {r.trigger.flood_exposure?.length ? <Line k={t('fields.flood')}>{r.trigger.flood_exposure.map((x) => t(`flood.${x}`)).join(', ')}</Line> : null}
            </dl>
            <p className="rounded-lg bg-canvas p-3 text-sm leading-relaxed">{lang(r.action_bn, r.action_en)}</p>
            <div className="mt-auto flex flex-wrap items-center gap-2 text-xs text-muted">
              {r.approved_at && <span className="mr-auto">{t('rules.approvedBy')} {r.approved_by} · {date(r.approved_at, locale)}</span>}
              {admin && r.status === 'draft' && <>
                <Button variant="secondary" onClick={() => setEditing(r)}>{t('common.edit')}</Button>
                <Button onClick={() => act.mutate({ id: r.id, op: 'approve' })} disabled={act.isPending}>{t('rules.approve')}</Button>
              </>}
              {admin && r.status === 'approved' && <>
                <Button variant="secondary" onClick={() => setEditing({ ...r, id: 0 })}>{t('rules.newVersion')}</Button>
                <Button variant="ghost" onClick={() => confirm(t('rules.retireConfirm')) && act.mutate({ id: r.id, op: 'retire' })}>{t('rules.retire')}</Button>
              </>}
            </div>
          </Card>
        ))}
      </div>
      {editing && <Sheet title={editing === 'new' ? t('rules.new') : `${editing.code} · ${editing.id ? t('common.edit') : t('rules.newVersion')}`} onClose={() => setEditing(null)}>
        <RuleForm rule={editing === 'new' ? undefined : editing} crops={crops.data ?? []} onDone={() => setEditing(null)} />
      </Sheet>}
    </>
  );
}

const Line = ({ k, children }: { k: string; children: ReactNode }) => <div className="flex gap-2"><dt className="w-28 shrink-0 text-muted">{k}</dt><dd>{children}</dd></div>;

function Checks<T extends string>({ all, value, onChange, label }: { all: readonly T[]; value: T[]; onChange: (v: T[]) => void; label: (v: T) => string }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-2">
      {all.map((x) => (
        <label key={x} className="flex items-center gap-2 text-sm font-normal">
          <input type="checkbox" className="size-4 accent-brand-600" checked={value.includes(x)} onChange={(e) => onChange(e.target.checked ? [...value, x] : value.filter((v) => v !== x))} />{label(x)}
        </label>
      ))}
    </div>
  );
}

/** Edit a draft (rule.id > 0), start a new version (rule.id === 0) or create a new rule. */
function RuleForm({ rule, crops, onDone }: { rule?: Rule; crops: Crop[]; onDone: () => void }) {
  const { t, locale } = useI18n();
  const name = useName();
  const qc = useQueryClient();
  const [f, setF] = useState({
    code: rule?.code ?? '', title_bn: rule?.title_bn ?? '', title_en: rule?.title_en ?? '', crop_id: (rule?.crop?.id ?? '') as number | '',
    stage_codes: rule?.stage_codes ?? [], action_bn: rule?.action_bn ?? '', action_en: rule?.action_en ?? '',
  });
  const [tr, setTr] = useState<Trigger>(rule?.trigger ?? { alert_types: ['flood'], min_severity: 'warning' });
  const crop = crops.find((c) => c.id === f.crop_id);
  const save = useMutation({
    mutationFn: () => {
      const body = { ...f, crop_id: f.crop_id || null, trigger: { ...tr, flood_exposure: tr.flood_exposure?.length ? tr.flood_exposure : null, also_active: tr.also_active?.length ? tr.also_active : null } };
      return rule?.id ? api(`/rules/${rule.id}`, { method: 'PUT', json: body }) : api('/rules', { method: 'POST', json: body });
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['rules'] }); onDone(); },
  });
  const err = save.error instanceof ApiError ? save.error : null;
  const fe = (k: string) => err?.field(k, locale);
  const text = (k: 'code' | 'title_bn' | 'title_en' | 'action_bn' | 'action_en') => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));

  return (
    <form className="flex flex-col gap-4" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }}>
      {err && !err.body.fields && <Alert>{err.message_for(locale)}</Alert>}
      <p className="text-xs text-muted">{t('rules.draftNote')}</p>
      <Field label={t('rules.code')} error={fe('code')}><Input value={f.code} onChange={text('code')} disabled={!!rule} placeholder="R09" /></Field>
      <Field label={t('rules.titleBn')} error={fe('title_bn')}><Input value={f.title_bn} onChange={text('title_bn')} /></Field>
      <Field label={t('rules.titleEn')} error={fe('title_en')}><Input value={f.title_en} onChange={text('title_en')} /></Field>
      <fieldset className="flex flex-col gap-3 rounded-lg border border-line p-4">
        <legend className="px-1 text-sm font-medium">{t('rules.when')}</legend>
        <Checks all={ALERT_TYPES} value={tr.alert_types} onChange={(v) => setTr({ ...tr, alert_types: v })} label={(x) => t(`alert.${x}`)} />
        {fe('trigger') && <span className="text-xs text-red-700">{fe('trigger')}</span>}
        <Field label={t('rules.minSeverity')}>
          <Select value={tr.min_severity} onChange={(e) => setTr({ ...tr, min_severity: e.target.value as Trigger['min_severity'] })}>
            {SEVERITIES.map((s) => <option key={s} value={s}>{t(`severity.${s}`)}</option>)}
          </Select>
        </Field>
        <p className="text-sm font-medium">{t('rules.alsoActive')}</p>
        <Checks all={ALERT_TYPES} value={tr.also_active ?? []} onChange={(v) => setTr({ ...tr, also_active: v as AlertType[] })} label={(x) => t(`alert.${x}`)} />
      </fieldset>
      <fieldset className="flex flex-col gap-3 rounded-lg border border-line p-4">
        <legend className="px-1 text-sm font-medium">{t('rules.fieldCond')}</legend>
        <Field label={t('fields.crop')} error={fe('crop_id')}>
          <Select value={f.crop_id} onChange={(e) => setF((s) => ({ ...s, crop_id: e.target.value ? +e.target.value : '', stage_codes: [] }))}>
            <option value="">{t('rules.anyCrop')}</option>
            {crops.map((c) => <option key={c.id} value={c.id}>{name(c)}</option>)}
          </Select>
        </Field>
        {crop && <>
          <p className="text-sm font-medium">{t('fields.stage')}</p>
          <Checks all={crop.stages.map((s) => s.code)} value={f.stage_codes} onChange={(v) => setF((s) => ({ ...s, stage_codes: v }))} label={(c) => name(crop.stages.find((s) => s.code === c)!)} />
          {fe('stage_codes') && <span className="text-xs text-red-700">{fe('stage_codes')}</span>}
        </>}
        <p className="text-sm font-medium">{t('fields.flood')}</p>
        <Checks all={['low', 'medium', 'high'] as const} value={(tr.flood_exposure ?? []) as ('low' | 'medium' | 'high')[]} onChange={(v) => setTr({ ...tr, flood_exposure: v })} label={(x) => t(`flood.${x}`)} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-brand-600" checked={!!tr.salinity_sensitive} onChange={(e) => setTr({ ...tr, salinity_sensitive: e.target.checked || undefined })} />{t('rules.onlySensitive')}
        </label>
      </fieldset>
      <Field label={t('rules.actionBn')} error={fe('action_bn')}><Textarea rows={3} value={f.action_bn} onChange={text('action_bn')} /></Field>
      <Field label={t('rules.actionEn')} error={fe('action_en')}><Textarea rows={3} value={f.action_en} onChange={text('action_en')} /></Field>
      <Button type="submit" disabled={save.isPending}>{t('rules.saveDraft')}</Button>
    </form>
  );
}

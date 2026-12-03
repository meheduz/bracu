'use client';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Field, Select } from '@/components/ui';
import { api, type Area, type AreaLevel, type Village } from '@/lib/api';
import { useI18n, useName } from '@/lib/i18n';

const LEVELS: AreaLevel[] = ['division', 'district', 'upazila', 'union', 'service_area'];

/**
 * Cascading area → village picker. Works from whatever part of the tree the
 * user can see: an officer only gets their own subtree, so levels above it are
 * skipped and single-choice levels are filled in automatically.
 */
export function LocationPicker({ initialPath = [], villageId, onVillage, error }: {
  initialPath?: number[]; villageId: number | ''; onVillage: (id: number | '') => void; error?: string;
}) {
  const { t } = useI18n();
  const name = useName();
  const areas = useQuery({ queryKey: ['areas'], queryFn: () => api<Area[]>('/areas') });
  const villages = useQuery({ queryKey: ['villages', 'all'], queryFn: () => api<Village[]>('/villages') });
  const [picked, setPicked] = useState<Partial<Record<AreaLevel, number>>>(() => {
    const byId = new Map((areas.data ?? []).map((a) => [a.id, a]));
    return Object.fromEntries(initialPath.flatMap((id) => (byId.get(id) ? [[byId.get(id)!.level, id]] : [])));
  });

  const all = areas.data ?? [];
  const ids = new Set(all.map((a) => a.id));
  const children = useMemo(() => {
    const m = new Map<number, number[]>();
    for (const a of all) if (a.parent_id) m.set(a.parent_id, [...(m.get(a.parent_id) ?? []), a.id]);
    return m;
  }, [all]);

  // Resolve each level: options under the previous choice, auto-picking a lone option.
  const rows: { level: AreaLevel; options: Area[]; value: number | undefined }[] = [];
  let parent: number | undefined;
  for (const level of LEVELS) {
    const options = all.filter((a) => a.level === level && (parent === undefined ? !a.parent_id || !ids.has(a.parent_id) : a.parent_id === parent));
    if (!options.length) { if (parent === undefined) continue; break; }
    const initial = picked[level] ?? initialPath.find((id) => options.some((o) => o.id === id));
    const value = options.length === 1 ? options[0].id : options.some((o) => o.id === initial) ? initial : undefined;
    rows.push({ level, options, value });
    if (value === undefined) break;
    parent = value;
  }
  const deepest = rows.at(-1)?.value;
  const under = new Set<number>();
  const walk = (id: number) => { under.add(id); (children.get(id) ?? []).forEach(walk); };
  if (deepest !== undefined) walk(deepest);
  const villageOptions = deepest === undefined ? [] : (villages.data ?? []).filter((v) => under.has(v.area_id));

  const choose = (level: AreaLevel, id: number | undefined) => {
    const idx = LEVELS.indexOf(level);
    setPicked((p) => Object.fromEntries([...Object.entries(p).filter(([l]) => LEVELS.indexOf(l as AreaLevel) < idx), [level, id]]));
    onVillage('');
  };

  return (
    <>
      {rows.filter((r) => r.options.length > 1).map((r) => (
        <Field key={r.level} label={t(`level.${r.level}`)}>
          <Select value={r.value ?? ''} onChange={(e) => choose(r.level, e.target.value ? +e.target.value : undefined)}>
            <option value="">{t('common.select')}</option>
            {r.options.map((o) => <option key={o.id} value={o.id}>{name(o)}</option>)}
          </Select>
        </Field>
      ))}
      <Field label={t('farmers.village')} error={error}>
        <Select value={villageId} aria-invalid={!!error} disabled={!villageOptions.length} required onChange={(e) => onVillage(e.target.value ? +e.target.value : '')}>
          <option value="">{t('common.select')}</option>
          {villageOptions.map((v) => <option key={v.id} value={v.id}>{name(v)}</option>)}
        </Select>
      </Field>
    </>
  );
}

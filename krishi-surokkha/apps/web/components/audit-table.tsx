'use client';
import type { AuditRow } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { useI18n } from '@/lib/i18n';

export function AuditTable({ rows }: { rows: AuditRow[] }) {
  const { t, locale } = useI18n();
  if (!rows.length) return <p className="px-5 pb-5 text-sm text-muted">{t('audit.empty')}</p>;
  return (
    <>
    <ul className="divide-y divide-line sm:hidden">
      {rows.map((r) => (
        <li key={r.id} className="px-5 py-3 text-sm">
          <p><span className="font-medium">{t(`action.${r.action}`)}</span> · {t(`entity.${r.entity}`)}{r.entity_id && <span className="text-muted"> #{r.entity_id}</span>}</p>
          <p className="text-xs text-muted">{r.actor_name ?? t('audit.system')} · {dateTime(r.at, locale)}</p>
          {r.diff && <Diff diff={r.diff} />}
        </li>
      ))}
    </ul>
    <div className="hidden overflow-x-auto sm:block">
      <table className="w-full text-left text-sm">
        <thead className="text-xs text-muted">
          <tr>{(['audit.when', 'audit.who', 'audit.what', 'audit.record'] as const).map((k) => <th key={k} className="px-5 py-2 font-medium">{t(k)}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-line align-top">
              <td className="whitespace-nowrap px-5 py-2.5 text-muted">{dateTime(r.at, locale)}</td>
              <td className="px-5 py-2.5">{r.actor_name ?? t('audit.system')}</td>
              <td className="px-5 py-2.5">{t(`action.${r.action}`)}</td>
              <td className="px-5 py-2.5">
                {t(`entity.${r.entity}`)}{r.entity_id && <span className="text-muted"> #{r.entity_id}</span>}
                {r.diff && <Diff diff={r.diff} />}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
}

function Diff({ diff }: { diff: Record<string, unknown> }) {
  const show = (v: unknown) => (Array.isArray(v) ? v.join(', ') : typeof v === 'object' && v ? JSON.stringify(v) : String(v));
  const after = (diff.after ?? diff) as Record<string, unknown>;
  const before = (diff.before ?? {}) as Record<string, unknown>;
  if (Array.isArray(after) || typeof after !== 'object') return null;
  return (
    <ul className="mt-1 space-y-0.5 text-xs text-muted">
      {Object.entries(after).map(([k, v]) => (
        <li key={k}><span className="font-mono">{k}</span>: {k in before ? <><s>{show(before[k])}</s> → </> : null}{show(v)}</li>
      ))}
    </ul>
  );
}

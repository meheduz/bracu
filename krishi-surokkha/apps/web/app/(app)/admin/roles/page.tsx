'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Fragment, useEffect, useState } from 'react';
import { Alert, Button, Card, Notice, PageHeader } from '@/components/ui';
import { api, ApiError, type Permission, type RoleInfo } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';

export default function RolesPage() {
  const { t, locale } = useI18n();
  const { data: me } = useMe();
  const qc = useQueryClient();
  const editable = can(me, 'roles:write');
  const { data: roles = [] } = useQuery({ queryKey: ['roles'], queryFn: () => api<RoleInfo[]>('/roles') });
  const { data: perms = [] } = useQuery({ queryKey: ['permissions'], queryFn: () => api<Permission[]>('/permissions') });
  const [draft, setDraft] = useState<Record<string, Set<string>>>({});
  const [saved, setSaved] = useState(false);
  useEffect(() => { setDraft(Object.fromEntries(roles.map((r) => [r.code, new Set(r.permissions)]))); }, [roles]);

  const dirty = roles.filter((r) => {
    const d = draft[r.code];
    return d && (d.size !== r.permissions.length || r.permissions.some((p) => !d.has(p)));
  });
  const save = useMutation({
    mutationFn: () => Promise.all(dirty.map((r) => api(`/roles/${r.code}/permissions`, { method: 'PUT', json: { permissions: [...draft[r.code]] } }))),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['roles'] }); setSaved(true); },
  });
  const toggle = (role: string, perm: string) => {
    setSaved(false);
    setDraft((d) => { const s = new Set(d[role]); if (s.has(perm)) s.delete(perm); else s.add(perm); return { ...d, [role]: s }; });
  };
  const groups = [...new Set(perms.map((p) => p.code.split(':')[0]))];
  const cols = roles.filter((r) => r.code !== 'super_admin');

  return (
    <>
      <PageHeader title={t('roles.title')} sub={t('roles.sub')}
        action={editable && <Button disabled={!dirty.length || save.isPending} onClick={() => save.mutate()}>{t('common.save')}</Button>} />
      <div className="mb-4 space-y-2">
        <Notice>{t(editable ? 'roles.locked' : 'roles.readOnly')}</Notice>
        {save.error instanceof ApiError && <Alert>{save.error.message_for(locale)}</Alert>}
        {saved && !dirty.length && <Notice>{t('roles.saved')}</Notice>}
      </div>
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-white text-xs">
            <tr className="border-b border-line">
              <th className="px-4 py-3 text-left font-medium text-muted">{t('roles.permission')}</th>
              {cols.map((r) => <th key={r.code} className="px-3 py-3 font-semibold">{locale === 'bn' ? r.name_bn : r.name_en}</th>)}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <Fragment key={g}>
                <tr><td colSpan={cols.length + 1} className="bg-canvas px-4 py-1.5 font-mono text-xs uppercase text-muted">{g}</td></tr>
                {perms.filter((p) => p.code.startsWith(`${g}:`)).map((p) => (
                  <tr key={p.code} className="border-t border-line">
                    <td className="px-4 py-2"><span className="block">{locale === 'bn' ? t(`perm.${p.code}`) : p.description}</span><span className="font-mono text-xs text-muted">{p.code}</span></td>
                    {cols.map((r) => {
                      const farmerOnly = r.code === 'farmer' && !p.code.startsWith('self:');
                      return (
                        <td key={r.code} className="px-3 py-2 text-center">
                          <input type="checkbox" className="size-4 accent-brand-600" aria-label={`${r.code} ${p.code}`}
                            checked={!!draft[r.code]?.has(p.code)} disabled={!editable || farmerOnly} onChange={() => toggle(r.code, p.code)} />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}

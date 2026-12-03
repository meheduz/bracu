'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useDeferredValue, useState } from 'react';
import { Alert, Badge, Button, Card, Field, Input, Notice, PageHeader, Select, Sheet } from '@/components/ui';
import { dateTime } from '@/lib/format';
import { api, ApiError, type Area, type Role, type UserRow } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { useI18n, useName } from '@/lib/i18n';

const RANK: Record<Role, number> = { super_admin: 100, admin: 80, specialist: 60, officer: 50, lab_technician: 40, farmer: 10 };

export default function UsersPage() {
  const { t } = useI18n();
  const name = useName();
  const { data: me } = useMe();
  const [q, setQ] = useState('');
  const query = useDeferredValue(q);
  const [adding, setAdding] = useState(false);
  const [role, setRole] = useState('');
  const [editing, setEditing] = useState<UserRow | null>(null);
  const { data: areas = [] } = useQuery({ queryKey: ['areas'], queryFn: () => api<Area[]>('/areas') });
  const { data, isLoading } = useQuery({
    queryKey: ['users', query, role],
    queryFn: () => api<{ items: UserRow[]; total: number }>(`/users?${new URLSearchParams({ q: query, limit: '100', ...(role && { role }) })}`),
  });
  const areaName = (id: number | null) => { const a = areas.find((x) => x.id === id); return a ? name(a) : '—'; };

  return (
    <>
      <PageHeader title={t('users.title')} sub={t('users.sub')}
        action={can(me, 'users:write') && !adding && <Button onClick={() => setAdding(true)}>{t('users.add')}</Button>} />
      {adding && me && <AddUser areas={areas} myRank={RANK[me.role]} onDone={() => setAdding(false)} />}
      <Card className="p-0">
        <div className="flex flex-col gap-3 border-b border-line p-4 sm:flex-row">
          <Input type="search" placeholder={t('users.search')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('users.search')} />
          <Select className="sm:max-w-52" value={role} onChange={(e) => setRole(e.target.value)} aria-label={t('users.role')}>
            <option value="">{t('users.filterRole')}</option>
            {(Object.keys(RANK) as Role[]).map((r) => <option key={r} value={r}>{t(`role.${r}`)}</option>)}
          </Select>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-muted">
              <tr>{(['users.name', 'users.role', 'users.area', 'users.phone', 'users.status'] as const).map((k) => <th key={k} className="px-4 py-2 font-medium">{t(k)}</th>)}</tr>
            </thead>
            <tbody>
              {isLoading && <tr><td className="px-4 py-6 text-muted" colSpan={5}>{t('common.loading')}</td></tr>}
              {data?.items.length === 0 && <tr><td className="px-4 py-6 text-muted" colSpan={5}>{t('users.none')}</td></tr>}
              {data?.items.map((u) => (
                <tr key={u.id} className="border-t border-line">
                  <td className="px-4 py-3">
                    {me && canManage(me.role, me.id, u) && can(me, 'users:write')
                      ? <button className="text-left font-medium text-brand-700 hover:underline" onClick={() => setEditing(u)}>{u.full_name}</button>
                      : <p className="font-medium">{u.full_name}</p>}
                    <p className="text-xs text-muted">{u.username}</p>
                  </td>
                  <td className="px-4 py-3">{t(`role.${u.role}`)}</td>
                  <td className="px-4 py-3">{areaName(u.area_id)}</td>
                  <td className="px-4 py-3">{u.phone ?? '—'}</td>
                  <td className="px-4 py-3 space-x-1"><Badge tone={u.is_active ? 'green' : 'grey'}>{t(u.is_active ? 'users.active' : 'users.inactive')}</Badge>{u.must_change_password && u.is_active && <Badge tone="grey">{t('users.mustChange')}</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {editing && me && <EditUser user={editing} areas={areas} myRank={RANK[me.role]} onClose={() => setEditing(null)} />}
    </>
  );
}

const canManage = (myRole: Role, myId: number, u: UserRow) => u.id !== myId && RANK[u.role] < RANK[myRole];

function EditUser({ user, areas, myRank, onClose }: { user: UserRow; areas: Area[]; myRank: number; onClose: () => void }) {
  const { t, locale } = useI18n();
  const name = useName();
  const qc = useQueryClient();
  const [f, setF] = useState({ full_name: user.full_name, phone: user.phone ?? '', email: user.email ?? '', role: user.role, area_id: String(user.area_id ?? ''), language: user.language });
  const [current, setCurrent] = useState(user);
  const [pw, setPw] = useState('');
  const [resetDone, setResetDone] = useState(false);
  const roles = (Object.keys(RANK) as Role[]).filter((r) => RANK[r] < myRank && r !== 'farmer');
  const refresh = (u: UserRow) => { setCurrent(u); qc.invalidateQueries({ queryKey: ['users'] }); qc.invalidateQueries({ queryKey: ['overview'] }); };
  const save = useMutation({
    mutationFn: () => api<UserRow>(`/users/${user.id}`, { method: 'PATCH', json: {
      full_name: f.full_name, phone: f.phone || null, email: f.email || null, area_id: f.area_id ? Number(f.area_id) : null, language: f.language,
      ...(user.role !== 'farmer' && { role: f.role }),
    } }),
    onSuccess: (u) => { refresh(u); onClose(); },
  });
  const toggle = useMutation({
    mutationFn: () => api<UserRow>(`/users/${user.id}`, { method: 'PATCH', json: { is_active: !current.is_active } }),
    onSuccess: refresh,
  });
  const reset = useMutation({
    mutationFn: () => api<UserRow>(`/users/${user.id}/reset-password`, { method: 'POST', json: { new_password: pw } }),
    onSuccess: (u) => { refresh(u); setPw(''); setResetDone(true); },
  });
  const err = save.error instanceof ApiError ? save.error : null;
  const resetErr = reset.error instanceof ApiError ? reset.error : null;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  return (
    <Sheet title={user.full_name} onClose={onClose}>
      <p className="mb-5 text-sm text-muted">{user.username} · {t('users.lastLogin')}: {current.last_login_at ? dateTime(current.last_login_at, locale) : t('users.never')}</p>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Field label={t('users.name')} error={err?.field('full_name', locale)}><Input value={f.full_name} onChange={set('full_name')} required /></Field>
        {user.role !== 'farmer' && (
          <Field label={t('users.role')} error={err?.field('role', locale)}>
            <Select value={f.role} onChange={set('role')}>{roles.map((r) => <option key={r} value={r}>{t(`role.${r}`)}</option>)}</Select>
          </Field>
        )}
        <Field label={t('users.area')} error={err?.field('area_id', locale)}>
          <Select value={f.area_id} onChange={set('area_id')} required>
            {areas.map((a) => <option key={a.id} value={a.id}>{name(a)} · {t(`level.${a.level}`)}</option>)}
          </Select>
        </Field>
        <Field label={t('users.phone')} error={err?.field('phone', locale)}><Input value={f.phone} onChange={set('phone')} inputMode="tel" /></Field>
        <Field label={t('users.email')} error={err?.field('email', locale)}><Input type="email" value={f.email} onChange={set('email')} /></Field>
        <Field label={t('users.language')}>
          <Select value={f.language} onChange={set('language')}><option value="bn">বাংলা</option><option value="en">English</option></Select>
        </Field>
        {err && <Alert>{err.message_for(locale)}</Alert>}
        <Button type="submit" disabled={save.isPending}>{t('common.save')}</Button>
      </form>

      <hr className="my-6 border-line" />
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); setResetDone(false); reset.mutate(); }}>
        <h3 className="text-sm font-semibold">{t('users.resetPassword')}</h3>
        <Field label={t('users.newPassword')} error={resetErr?.field('new_password', locale)}>
          <Input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} required />
        </Field>
        {resetDone && <Notice>{t('users.resetDone')}</Notice>}
        <Button type="submit" variant="secondary" disabled={!pw || reset.isPending}>{t('users.resetPassword')}</Button>
      </form>

      <hr className="my-6 border-line" />
      <Button variant="secondary" className={current.is_active ? 'text-red-700' : ''} disabled={toggle.isPending}
        onClick={() => { if (!current.is_active || confirm(t('users.deactivateConfirm'))) toggle.mutate(); }}>
        {t(current.is_active ? 'users.deactivate' : 'users.activate')}
      </Button>
    </Sheet>
  );
}

function AddUser({ areas, myRank, onDone }: { areas: Area[]; myRank: number; onDone: () => void }) {
  const { t, locale } = useI18n();
  const name = useName();
  const qc = useQueryClient();
  const roles = (Object.keys(RANK) as Role[]).filter((r) => RANK[r] < myRank && r !== 'farmer');
  const [f, setF] = useState({ full_name: '', username: '', phone: '', role: roles.includes('officer') ? 'officer' : roles[0], area_id: '', password: '' });
  const m = useMutation({
    mutationFn: () => api<UserRow>('/users', { method: 'POST', json: { ...f, area_id: f.area_id ? Number(f.area_id) : null, phone: f.phone || null } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['users'] }); onDone(); },
  });
  const err = m.error instanceof ApiError ? m.error : null;
  const fe = (locale === 'bn' ? err?.body.fields_bn : err?.body.fields) ?? {};
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  return (
    <Card className="mb-4">
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        <Field label={t('users.name')} error={fe.full_name}><Input value={f.full_name} onChange={set('full_name')} required /></Field>
        <Field label={t('users.username')} error={fe.username}><Input value={f.username} onChange={set('username')} placeholder="officer.name" autoComplete="off" required /></Field>
        <Field label={t('users.role')} error={fe.role}>
          <Select value={f.role} onChange={set('role')}>{roles.map((r) => <option key={r} value={r}>{t(`role.${r}`)}</option>)}</Select>
        </Field>
        <Field label={t('users.area')} error={fe.area_id}>
          <Select value={f.area_id} onChange={set('area_id')} required>
            <option value="">{t('common.select')}</option>
            {areas.map((a) => <option key={a.id} value={a.id}>{name(a)} · {t(`level.${a.level}`)}</option>)}
          </Select>
        </Field>
        <Field label={t('users.phone')} error={fe.phone}><Input value={f.phone} onChange={set('phone')} inputMode="tel" placeholder="01XXXXXXXXX" /></Field>
        <Field label={t('users.password')} error={fe.password}><Input type="password" value={f.password} onChange={set('password')} autoComplete="new-password" minLength={12} required /></Field>
        {err && <div className="sm:col-span-2"><Alert>{err.message_for(locale)}</Alert></div>}
        <div className="flex gap-2 sm:col-span-2">
          <Button type="submit" disabled={m.isPending}>{t('common.save')}</Button>
          <Button type="button" variant="secondary" onClick={onDone}>{t('common.cancel')}</Button>
        </div>
      </form>
    </Card>
  );
}

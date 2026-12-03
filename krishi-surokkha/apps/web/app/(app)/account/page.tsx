'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Alert, Button, Card, Field, Input, Notice, PageHeader, Select } from '@/components/ui';
import { api, ApiError, type Me } from '@/lib/api';
import { ROLE_HOME, useMe } from '@/lib/auth';
import { useI18n, useName } from '@/lib/i18n';

export default function AccountPage() {
  const { t, locale, setLocale } = useI18n();
  const name = useName();
  const { data: me } = useMe();
  const qc = useQueryClient();
  const router = useRouter();
  const [f, setF] = useState({ current: '', next: '', confirm: '' });
  const [mismatch, setMismatch] = useState(false);
  const [done, setDone] = useState(false);
  const forced = !!me?.must_change_password;
  const isFarmer = me?.role === 'farmer';

  const change = useMutation({
    mutationFn: () => api<Me>('/auth/change-password', { method: 'POST', json: { current_password: f.current, new_password: f.next } }),
    onSuccess: (updated) => {
      qc.setQueryData(['me'], updated);
      setF({ current: '', next: '', confirm: '' });
      setDone(true);
      if (forced) router.replace(ROLE_HOME[updated.role]);
    },
  });
  const lang = useMutation({
    mutationFn: (language: 'bn' | 'en') => api<Me>('/auth/preferences', { method: 'PATCH', json: { language } }),
    onSuccess: (updated) => { qc.setQueryData(['me'], updated); setLocale(updated.language); },
  });
  const err = change.error instanceof ApiError ? change.error : null;
  if (!me) return null;

  return (
    <>
      <PageHeader title={t('account.title')} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="mb-4 font-semibold">{t('account.changePassword')}</h2>
          {forced && <div className="mb-4"><Notice>{t('account.mustChange')}</Notice></div>}
          <form className="space-y-4" onSubmit={(e) => {
            e.preventDefault();
            setDone(false);
            if (f.next !== f.confirm) return setMismatch(true);
            setMismatch(false);
            change.mutate();
          }}>
            <Field label={t('account.current')} error={err?.field('current_password', locale)}>
              <Input type="password" autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} required />
            </Field>
            <Field label={t('account.new')} error={err?.field('new_password', locale)}>
              <Input type="password" autoComplete="new-password" inputMode={isFarmer ? 'numeric' : 'text'} value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} required />
            </Field>
            <Field label={t('account.confirm')} error={mismatch ? t('account.mismatch') : undefined}>
              <Input type="password" autoComplete="new-password" inputMode={isFarmer ? 'numeric' : 'text'} value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} required />
            </Field>
            {err && !err.body.fields && <Alert>{err.message_for(locale)}</Alert>}
            {done && <Notice>{t('account.changed')}</Notice>}
            <Button type="submit" disabled={change.isPending || !f.current || !f.next}>{t('common.save')}</Button>
          </form>
        </Card>
        {!forced && (
          <Card>
            <h2 className="mb-4 font-semibold">{t('account.profile')}</h2>
            <dl className="mb-5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted">{t('users.name')}</dt><dd>{me.full_name}</dd>
              <dt className="text-muted">{t('users.username')}</dt><dd>{me.username}</dd>
              <dt className="text-muted">{t('users.role')}</dt><dd>{locale === 'bn' ? me.role_name_bn : me.role_name_en}</dd>
              <dt className="text-muted">{t('users.area')}</dt><dd>{me.area ? name(me.area) : t('home.noArea')}</dd>
            </dl>
            <Field label={t('account.language')}>
              <Select value={me.language} onChange={(e) => lang.mutate(e.target.value as 'bn' | 'en')}>
                <option value="bn">বাংলা</option>
                <option value="en">English</option>
              </Select>
            </Field>
          </Card>
        )}
      </div>
    </>
  );
}

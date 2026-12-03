'use client';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Alert, Button, Field, Input } from '@/components/ui';
import { api, ApiError, type Me } from '@/lib/api';
import { ROLE_HOME } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';

export default function LoginPage() {
  const { t, locale, setLocale } = useI18n();
  const router = useRouter();
  const qc = useQueryClient();
  const [mode, setMode] = useState<'staff' | 'farmer'>('staff');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const id = mode === 'farmer' ? identifier.replace(/\D/g, '') : identifier.trim().toLowerCase();
      const me = await api<Me>('/auth/login', { method: 'POST', json: { identifier: id, password } });
      qc.setQueryData(['me'], me);
      router.replace(ROLE_HOME[me.role]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message_for(locale) : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center justify-between">
          <p className="text-xl font-bold text-brand-700">{t('app.name')}</p>
          <button className="text-sm text-muted underline-offset-2 hover:underline" onClick={() => setLocale(locale === 'bn' ? 'en' : 'bn')}>{t('lang.switch')}</button>
        </div>
        <form onSubmit={submit} className="space-y-4 rounded-xl border border-line bg-white p-6" noValidate>
          <h1 className="text-lg font-semibold">{t('login.title')}</h1>
          <div role="tablist" className="grid grid-cols-2 rounded-lg bg-canvas p-1 text-sm">
            {(['staff', 'farmer'] as const).map((m) => (
              <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => { setMode(m); setError(''); }}
                className={`rounded-md py-2 font-medium ${mode === m ? 'bg-white text-brand-700 shadow-sm' : 'text-muted'}`}>
                {t(m === 'staff' ? 'login.staff' : 'login.farmer')}
              </button>
            ))}
          </div>
          <Field label={t(mode === 'staff' ? 'login.username' : 'login.phone')}>
            <Input value={identifier} onChange={(e) => setIdentifier(e.target.value)} autoComplete="username" required
              inputMode={mode === 'farmer' ? 'tel' : 'text'} placeholder={mode === 'farmer' ? '01XXXXXXXXX' : ''} />
          </Field>
          <Field label={t(mode === 'staff' ? 'login.password' : 'login.pin')}>
            <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required
              inputMode={mode === 'farmer' ? 'numeric' : 'text'} />
          </Field>
          {error && <Alert>{error}</Alert>}
          <Button type="submit" className="w-full" disabled={busy || !identifier || !password}>{t('login.submit')}</Button>
          {mode === 'farmer' && <p className="text-xs text-muted">{t('login.farmerHint')}</p>}
        </form>
      </div>
    </main>
  );
}

'use client';
import { Card, PageHeader } from '@/components/ui';
import { useMe } from '@/lib/auth';
import { useI18n, useName } from '@/lib/i18n';

/** Phase 1 role home: who you are and what area you are responsible for. */
export function RoleHome() {
  const { data: me } = useMe();
  const { t, locale } = useI18n();
  const name = useName();
  if (!me) return null;
  return (
    <>
      <PageHeader title={`${t('home.welcome')}, ${me.full_name}`} />
      <Card className="grid gap-4 sm:grid-cols-2">
        <div><p className="text-xs text-muted">{t('home.role')}</p><p className="font-semibold">{locale === 'bn' ? me.role_name_bn : me.role_name_en}</p></div>
        <div><p className="text-xs text-muted">{t('home.area')}</p><p className="font-semibold">{me.area ? name(me.area) : t('home.noArea')}</p></div>
      </Card>
    </>
  );
}

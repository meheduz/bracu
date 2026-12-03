'use client';
import { useQuery } from '@tanstack/react-query';
import { RoleHome } from '@/components/home';
import { Card } from '@/components/ui';
import { api, type Village } from '@/lib/api';
import { useI18n, useName } from '@/lib/i18n';

export default function OfficerHome() {
  const { t } = useI18n();
  const name = useName();
  const { data: villages } = useQuery({ queryKey: ['villages', 'mine'], queryFn: () => api<Village[]>('/villages') });
  return (
    <>
      <RoleHome />
      <Card className="mt-4">
        <h2 className="mb-3 font-semibold">{t('officer.villages')}</h2>
        {villages?.length === 0 && <p className="text-sm text-muted">{t('officer.noVillages')}</p>}
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {villages?.map((v) => <li key={v.id} className="rounded-lg border border-line px-3 py-2 text-sm">{name(v)}</li>)}
        </ul>
      </Card>
    </>
  );
}

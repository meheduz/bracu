'use client';
import { useQuery } from '@tanstack/react-query';
import { CaseListItem } from '@/components/clinic-bits';
import { RoleHome } from '@/components/home';
import { Card } from '@/components/ui';
import { api, type CasePage } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

export default function LabHome() {
  const { t } = useI18n();
  const q = useQuery({ queryKey: ['cases', 'testing'], queryFn: () => api<CasePage>('/cases?status=testing&limit=100') });
  return (
    <>
      <RoleHome />
      <Card className="mt-4 p-0">
        <h2 className="px-5 pt-4 font-semibold">{t('lab.waiting')}</h2>
        {q.data?.items.length === 0 && <p className="p-5 text-sm text-muted">{t('lab.none')}</p>}
        <ul className="divide-y divide-line">{q.data?.items.map((c) => <CaseListItem key={c.id} c={c} href={`/clinic/${c.id}`} />)}</ul>
      </Card>
    </>
  );
}

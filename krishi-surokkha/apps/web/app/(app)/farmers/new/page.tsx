'use client';
import { useRouter } from 'next/navigation';
import { FarmerForm } from '@/components/farmer-form';
import { Card, PageHeader } from '@/components/ui';
import { useI18n } from '@/lib/i18n';

export default function NewFarmer() {
  const { t } = useI18n();
  const router = useRouter();
  return (
    <>
      <PageHeader title={t('farmers.new')} />
      <Card className="max-w-3xl"><FarmerForm onDone={(f) => router.push(`/farmers/${f.id}`)} /></Card>
    </>
  );
}

'use client';
import type { AdvisoryStatus, Severity, WeatherAlert } from '@/lib/api';
import { Badge } from '@/components/ui';
import { useI18n } from '@/lib/i18n';

const SEV_TONE = { watch: 'blue', warning: 'amber', severe: 'red' } as const;
export function SeverityBadge({ s }: { s: Severity }) {
  const { t } = useI18n();
  return <Badge tone={SEV_TONE[s]}>{t(`severity.${s}`)}</Badge>;
}

/** Simulated data is always labelled, so nobody mistakes it for a real warning. */
export function SourceBadge({ a }: { a: Pick<WeatherAlert, 'source'> }) {
  const { t } = useI18n();
  return a.source === 'simulator' ? <Badge tone="grey">{t('source.simulator')}</Badge> : <span className="text-xs text-muted">{t(`source.${a.source}`)}</span>;
}

const ADV_TONE = { draft: 'amber', approved: 'green', revised: 'green', dismissed: 'grey' } as const;
export function AdvisoryBadge({ s }: { s: AdvisoryStatus }) {
  const { t } = useI18n();
  return <Badge tone={ADV_TONE[s]}>{t(`advStatus.${s}`)}</Badge>;
}

'use client';
import { Badge } from '@/components/ui';
import type { Campaign, CampaignCounts } from '@/lib/api';
import { digits } from '@/lib/format';
import { useI18n } from '@/lib/i18n';

const TONE = { draft: 'grey', scheduled: 'blue', running: 'amber', completed: 'green', cancelled: 'grey' } as const;
export function CampaignBadge({ s }: { s: Campaign['status'] }) {
  const { t } = useI18n();
  return <Badge tone={TONE[s]}>{t(`campStatus.${s}`)}</Badge>;
}

/** Delivery report bar: answered / unreached / no consent / in progress. */
export function DeliveryBar({ n }: { n: CampaignCounts }) {
  const { t, locale } = useI18n();
  const total = Math.max(1, n.total);
  const parts: [number, string, string][] = [
    [n.answered, 'bg-brand-600', t('delivery.answered')], [n.pending + n.calling, 'bg-amber-400', t('delivery.inProgress')],
    [n.unreached, 'bg-red-500', t('delivery.unreached')], [n.no_consent + n.cancelled, 'bg-gray-300', t('delivery.notCalled')],
  ];
  return (
    <div>
      <div className="flex h-2 overflow-hidden rounded-full bg-canvas" aria-hidden>{parts.map(([v, c], i) => v > 0 && <div key={i} className={c} style={{ width: `${(v / total) * 100}%` }} />)}</div>
      <p className="mt-1.5 flex flex-wrap gap-x-3 text-xs text-muted">
        {parts.map(([v, c, l]) => <span key={l} className="flex items-center gap-1"><span className={`size-2 rounded-full ${c}`} />{l} {digits(v, locale)}</span>)}
      </p>
    </div>
  );
}

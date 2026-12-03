'use client';
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { OUTCOMES } from '@/components/care-bits';
import { Badge, Button, Card, PageHeader, Select, Stat } from '@/components/ui';
import { api, type Analytics } from '@/lib/api';
import { digits } from '@/lib/format';
import { useI18n, useName } from '@/lib/i18n';

// Reference categorical palette, fixed order (validated adjacent-pair CVD and contrast). Colour follows the category, never its rank.
const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17'];
const CATS = ['pest_disease', 'nutrient', 'water_stress', 'salinity', 'other', 'uncategorized'];
const tick = { fontSize: 12, fill: '#6b7280' };

export default function AnalyticsPage() {
  const { t, locale } = useI18n();
  const name = useName();
  const [months, setMonths] = useState(6);
  const { data: a } = useQuery({ queryKey: ['analytics', months], queryFn: () => api<Analytics>(`/reports/analytics?months=${months}`) });
  const n = (v: number | null | undefined, suffix = '') => (v == null ? '–' : `${digits(v, locale)}${suffix}`);
  if (!a) return <p className="text-sm text-muted">{t('common.loading')}</p>;
  const i = a.impact;
  const monthFmt = new Intl.DateTimeFormat(locale === 'bn' ? 'bn-BD' : 'en-GB', { month: 'short', year: '2-digit' });
  const monthly = a.monthly.map((m) => ({ ...m, label: monthFmt.format(new Date(`${m.month}-01T00:00:00`)) }));
  const cats = CATS.map((c, idx) => ({ key: c, label: t(`category.${c}`), value: a.cases_by_category[c] ?? 0, color: SERIES[idx] })).filter((c) => c.value > 0);
  const totalCases = cats.reduce((s, c) => s + c.value, 0);
  const fuTotal = OUTCOMES.reduce((s, o) => s + (a.followups.outcomes[o] ?? 0), 0);
  const refStatus = ['sent', 'accepted', 'answered', 'closed'] as const;
  return (
    <>
      <PageHeader title={t('an.title')} sub={t('an.sub')} action={
        <div className="flex items-center gap-2 print:hidden">
          <Select value={months} onChange={(e) => setMonths(+e.target.value)} aria-label={t('an.months')} className="w-auto">
            {[3, 6, 12].map((m) => <option key={m} value={m}>{digits(m, locale)} {t('an.months')}</option>)}
          </Select>
          <Button variant="secondary" onClick={() => window.print()}>{t('an.print')}</Button>
        </div>} />

      <h2 className="mb-2 text-sm font-semibold text-muted">{t('an.impact')}</h2>
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <Stat label={t('an.farmers')} value={n(i.farmers)} hint={`${n(i.fields)} ${t('an.fields')}`} />
        <Stat label={t('an.reached')} value={n(i.farmers_reached)} />
        <Stat label={t('an.advisories')} value={n(i.advisories_approved)} hint={`${n(i.advisories_pending)} ${t('an.pending')}`} />
        <Stat label={t('an.cases')} value={n(i.cases)} hint={`${n(i.ivr_cases)} ${t('an.ivrCases')}`} />
        <Stat label={t('an.recoveryRate')} value={n(i.recovery_rate, '%')} hint={`${n(i.recovered)} ${t('an.recovered')}`} />
        <Stat label={t('an.daysToRecover')} value={n(i.avg_days_to_recover)} hint={`${n(i.reopened)} ${t('an.reopened')}`} />
      </div>

      <div className="mb-6 grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-2">
          <h2 className="mb-2 font-semibold">{t('an.byCategory')}</h2>
          {totalCases === 0 ? <p className="py-10 text-center text-sm text-muted">{t('an.noData')}</p> : (
            <div className="flex flex-wrap items-center gap-4">
              <div className="relative h-48 w-48 shrink-0" role="img" aria-label={t('an.byCategory')}>
                <ResponsiveContainer>
                  <PieChart>
                    <Pie data={cats} dataKey="value" nameKey="label" innerRadius="62%" outerRadius="100%" stroke="#fff" strokeWidth={2} isAnimationActive={false}>
                      {cats.map((c) => <Cell key={c.key} fill={c.color} />)}
                    </Pie>
                    <Tooltip content={({ active, payload }) => active && payload?.[0] ? <Tip>{payload[0].name}: <b>{n(payload[0].value as number)}</b></Tip> : null} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"><span className="text-2xl font-bold">{n(totalCases)}</span><span className="text-xs text-muted">{t('an.cases')}</span></div>
              </div>
              <ul className="flex-1 space-y-1.5 text-sm">
                {cats.map((c) => (
                  <li key={c.key} className="flex items-center gap-2"><span className="size-3 shrink-0 rounded-sm" style={{ background: c.color }} aria-hidden /><span className="flex-1">{c.label}</span>
                    <b>{n(c.value)}</b><span className="w-10 text-right text-xs text-muted">{n(Math.round((c.value * 100) / totalCases), '%')}</span></li>
                ))}
              </ul>
            </div>
          )}
        </Card>
        <Card className="lg:col-span-3">
          <h2 className="mb-2 font-semibold">{t('an.monthly')}</h2>
          <div className="h-56" role="img" aria-label={t('an.monthly')}>
            <ResponsiveContainer>
              <BarChart data={monthly} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={2}>
                <CartesianGrid stroke="#eef0ee" vertical={false} />
                <XAxis dataKey="label" tick={tick} tickLine={false} axisLine={{ stroke: '#d6dbd6' }} />
                <YAxis allowDecimals={false} tick={tick} tickLine={false} axisLine={false} width={32} tickFormatter={(v) => digits(v, locale)} />
                <Tooltip cursor={{ fill: '#f3f5f3' }} content={({ active, payload, label }) => active && payload?.length ? (
                  <Tip><p className="text-muted">{label}</p>{payload.map((p) => <p key={String(p.dataKey)}>{p.name}: <b>{n(p.value as number)}</b></p>)}</Tip>) : null} />
                <Legend iconType="square" iconSize={10} wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="registered" name={t('an.registered')} fill={SERIES[0]} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
                <Bar dataKey="resolved" name={t('an.resolved')} fill={SERIES[1]} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <details className="mt-2 text-sm print:hidden">
            <summary className="cursor-pointer text-brand-700">{t('an.table')}</summary>
            <table className="mt-2 w-full"><thead className="text-left text-xs text-muted"><tr><th /><th>{t('an.registered')}</th><th>{t('an.resolved')}</th></tr></thead>
              <tbody>{monthly.map((m) => <tr key={m.month} className="border-t border-line"><td className="py-1">{m.label}</td><td>{n(m.registered)}</td><td>{n(m.resolved)}</td></tr>)}</tbody></table>
          </details>
        </Card>
      </div>

      <div className="mb-6 grid gap-4 lg:grid-cols-3">
        <Card>
          <h2 className="mb-3 font-semibold">{t('an.ivr')}</h2>
          <Rows rows={[[t('an.placed'), n(a.ivr.placed)], [t('an.answered'), n(a.ivr.answered)], [t('an.answerRate'), n(a.ivr.answer_rate, '%')],
            [t('an.noConsent'), n(a.ivr.no_consent)], [t('an.inbound'), n(a.ivr.inbound)], [t('an.callbacks'), n(a.ivr.callbacks_open)]]} />
          {Object.keys(a.ivr.keypad).length > 0 && (
            <>
              <h3 className="mb-1 mt-4 text-xs font-semibold text-muted">{t('an.keypad')}</h3>
              <Rows rows={Object.entries(a.ivr.keypad).sort((x, y) => y[1] - x[1]).map(([k, v]) => [t(`dtmf.${k}`), n(v)])} />
            </>
          )}
        </Card>
        <Card>
          <h2 className="mb-3 font-semibold">{t('an.followups')}</h2>
          {fuTotal === 0 ? <p className="text-sm text-muted">{t('an.noData')}</p> : (
            <ul className="space-y-2 text-sm">
              {OUTCOMES.map((o) => {
                const v = a.followups.outcomes[o] ?? 0;
                return (
                  <li key={o}>
                    <div className="flex justify-between"><span>{t(`dtmf.${o}`)}</span><b>{n(v)}</b></div>
                    <div className="mt-1 h-2 rounded-full bg-canvas"><div className="h-2 rounded-full bg-brand-600" style={{ width: `${(v * 100) / fuTotal}%` }} /></div>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="mt-3 text-xs text-muted">{t('an.fuOpen')}: {n(a.followups.open)} · {t('an.fuOverdue')}: {n(a.followups.overdue)}</p>
        </Card>
        <Card>
          <h2 className="mb-3 font-semibold">{t('an.referrals')}</h2>
          <Rows rows={[...refStatus.map((s) => [t(`ref.status.${s}`), n(a.referrals.by_status[s] ?? 0)] as [string, string]),
            [t('an.refOverdue'), n(a.referrals.overdue)], [t('an.avgAnswer'), n(a.referrals.avg_answer_hours)]]} />
        </Card>
      </div>

      <Card>
        <h2 className="font-semibold">{t('an.surveillance')}</h2>
        <p className="mb-3 text-xs text-muted">{t('an.survHint')}</p>
        {a.surveillance.length === 0 ? <p className="text-sm text-muted">{t('an.noClusters')}</p> : (
          <ul className="divide-y divide-line text-sm">
            {a.surveillance.map((s) => (
              <li key={`${s.village.id}-${s.category}`} className="flex flex-wrap items-center gap-3 py-2">
                <Badge tone="red">{n(s.cases)}</Badge><span className="font-semibold">{name(s.village)}</span><span>{t(`category.${s.category}`)}</span>
                <span className="text-muted">{t('an.usual')} {n(s.usual)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

function Rows({ rows }: { rows: [string, string][] }) {
  return <dl className="divide-y divide-line text-sm">{rows.map(([k, v]) => <div key={k} className="flex justify-between py-1.5"><dt>{k}</dt><dd className="font-semibold">{v}</dd></div>)}</dl>;
}

function Tip({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border border-line bg-white px-3 py-2 text-xs shadow-sm">{children}</div>;
}

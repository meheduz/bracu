const BN = '০১২৩৪৫৬৭৮৯';
export const digits = (v: number | string, locale: 'bn' | 'en') => (locale === 'bn' ? String(v).replace(/\d/g, (d) => BN[+d]) : String(v));

export function dateTime(iso: string | null, locale: 'bn' | 'en') {
  if (!iso) return '';
  return new Intl.DateTimeFormat(locale === 'bn' ? 'bn-BD' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
}

export function date(iso: string | null, locale: 'bn' | 'en') {
  if (!iso) return '';
  return new Intl.DateTimeFormat(locale === 'bn' ? 'bn-BD' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso));
}

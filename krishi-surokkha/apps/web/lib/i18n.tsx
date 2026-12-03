'use client';
// Two locales, client-side switching, persisted in a cookie. Kept dependency-free
// because every screen is client-rendered behind auth; see docs/ARCHITECTURE.md.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import bn from '@/messages/bn.json';
import en from '@/messages/en.json';

export type Locale = 'bn' | 'en';
export type Key = keyof typeof bn;
const messages: Record<Locale, Record<Key, string>> = { bn, en };

const Ctx = createContext<{ locale: Locale; setLocale: (l: Locale) => void; t: (k: Key | (string & {})) => string }>({
  locale: 'bn', setLocale: () => {}, t: (k) => (bn as Record<string, string>)[k] ?? k,
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, set] = useState<Locale>('bn');
  useEffect(() => {
    const m = document.cookie.match(/(?:^|; )ks_locale=(bn|en)/);
    if (m) set(m[1] as Locale);
  }, []);
  useEffect(() => { document.documentElement.lang = locale; }, [locale]);
  const setLocale = useCallback((l: Locale) => {
    document.cookie = `ks_locale=${l}; path=/; max-age=31536000; samesite=lax`;
    set(l);
  }, []);
  // Accepts dynamic keys like `role.${code}`; unknown keys fall back to the key itself.
  const t = useCallback((k: Key | (string & {})) => (messages[locale] as Record<string, string>)[k] ?? k, [locale]);
  return <Ctx.Provider value={{ locale, setLocale, t }}>{children}</Ctx.Provider>;
}

export const useI18n = () => useContext(Ctx);
/** Pick the field for the current locale from a {name_bn, name_en} record. */
export const useName = () => {
  const { locale } = useI18n();
  return (r: { name_bn: string; name_en: string }) => (locale === 'bn' ? r.name_bn : r.name_en);
};

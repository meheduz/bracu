'use client';
import { Analytics } from '@vercel/analytics/next';

/** Page-view counts on Vercel. Record numbers and query strings are removed before anything is sent. */
export function SiteAnalytics() {
  return (
    <Analytics
      beforeSend={(event) => {
        const url = new URL(event.url);
        url.search = '';
        url.hash = '';
        url.pathname = url.pathname.replace(/\/\d+(?=\/|$)/g, '/[id]');
        return { ...event, url: url.toString() };
      }}
    />
  );
}

'use client';
// Offline support for field work: form drafts that survive reloads, and an outbox that sends reports once the
// phone is back online. Both live in this browser's localStorage and are wiped at sign-out (shared phones).
import { useEffect, useState, useSyncExternalStore } from 'react';
import { api, ApiError } from './api';

const OUTBOX = 'ks_outbox';
const DRAFT = 'ks_draft:';
const MAX_PHOTO = 3 * 1024 * 1024; // localStorage is small; larger photos are not kept offline

export type OutboxItem = {
  id: string;
  kind: 'self_report' | 'case' | 'farmer';
  label: string;
  path: string;
  json: unknown;
  photo?: { name: string; type: string; data: string };
  queuedAt: string;
  error?: string;
};

const read = <T,>(k: string, fallback: T): T => {
  try { return JSON.parse(localStorage.getItem(k) ?? '') as T; } catch { return fallback; }
};
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function outbox(): OutboxItem[] {
  return typeof window === 'undefined' ? [] : read<OutboxItem[]>(OUTBOX, []);
}
function save(items: OutboxItem[]) {
  localStorage.setItem(OUTBOX, JSON.stringify(items));
  cachedSnapshot = null;
  emit();
}

let cachedSnapshot: OutboxItem[] | null = null;
export function useOutbox(): OutboxItem[] {
  return useSyncExternalStore(
    (l) => { listeners.add(l); window.addEventListener('storage', l); return () => { listeners.delete(l); window.removeEventListener('storage', l); }; },
    () => (cachedSnapshot ??= outbox()),
    () => EMPTY,
  );
}
const EMPTY: OutboxItem[] = [];

export const isNetworkError = (e: unknown) => !(e instanceof ApiError) && (e instanceof TypeError || !navigator.onLine);

async function fileToData(f: File): Promise<OutboxItem['photo'] | undefined> {
  if (f.size > MAX_PHOTO) return undefined;
  const data = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(f); });
  return { name: f.name, type: f.type, data };
}

/** Queue a submission. Returns false when the photo was too large to keep offline. */
export async function enqueue(item: Omit<OutboxItem, 'id' | 'queuedAt' | 'photo'>, photo?: File | null): Promise<boolean> {
  const p = photo ? await fileToData(photo) : undefined;
  save([...outbox(), { ...item, photo: p, id: crypto.randomUUID(), queuedAt: new Date().toISOString() }]);
  return !photo || !!p;
}

let flushing = false;
/** Send everything queued, oldest first. Stops at the first network failure; API refusals stay with their reason. */
export async function flush(): Promise<number> {
  if (flushing || !navigator.onLine) return 0;
  flushing = true;
  let sent = 0;
  try {
    for (const item of outbox()) {
      if (item.error) continue;
      try {
        const created = await api<{ id: number }>(item.path, { method: 'POST', json: item.json });
        if (item.photo) {
          const blob = await (await fetch(item.photo.data)).blob();
          const fd = new FormData();
          fd.append('file', new File([blob], item.photo.name, { type: item.photo.type }));
          await api(`/cases/${created.id}/photos`, { method: 'POST', body: fd }).catch(() => {}); // the report matters more than its photo
        }
        save(outbox().filter((x) => x.id !== item.id));
        sent++;
      } catch (e) {
        if (isNetworkError(e)) break;
        const msg = e instanceof ApiError ? e.body.message_bn : String(e);
        save(outbox().map((x) => (x.id === item.id ? { ...x, error: msg } : x)));
      }
    }
  } finally {
    flushing = false;
  }
  return sent;
}

export function discard(id: string) {
  save(outbox().filter((x) => x.id !== id));
}

/** Wipe drafts and the outbox: called at sign-out so the next person on a shared phone sees nothing. */
export function clearOfflineData() {
  Object.keys(localStorage).filter((k) => k === OUTBOX || k.startsWith(DRAFT)).forEach((k) => localStorage.removeItem(k));
  cachedSnapshot = null;
  emit();
}

/** Form state that is kept in localStorage until submitted, so a dropped connection or reload loses nothing. */
export function useDraft<T extends object>(key: string, initial: T) {
  const [value, setValue] = useState<T>(initial);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const saved = read<T | null>(DRAFT + key, null);
    if (saved) setValue({ ...initial, ...saved });
    setLoaded(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => { if (loaded) localStorage.setItem(DRAFT + key, JSON.stringify(value)); }, [key, value, loaded]);
  const clear = () => localStorage.removeItem(DRAFT + key);
  return [value, setValue, clear] as const;
}

export function useOnline() {
  return useSyncExternalStore(
    (l) => { window.addEventListener('online', l); window.addEventListener('offline', l); return () => { window.removeEventListener('online', l); window.removeEventListener('offline', l); }; },
    () => navigator.onLine,
    () => true,
  );
}

'use client';
// Browser store: State kept in localStorage. Swap `persist`/`load` for the
// FastAPI endpoints (spec §14) when the backend exists.
import { useSyncExternalStore } from 'react';
import { emptyState, seed } from './engine.ts';
import type { Officer, State } from './types.ts';

const KEY = 'krishi-surokkha-v1';
const SESSION = 'krishi-surokkha-officer';

let state: State = emptyState();
let officer: Officer | null = null;
let loaded = false;
const listeners = new Set<() => void>();
let snapshot: { state: State; officer: Officer | null } = { state, officer };

function emit() {
  snapshot = { state, officer };
  listeners.forEach((l) => l());
}

function ensureLoaded() {
  if (loaded || typeof window === 'undefined') return;
  loaded = true;
  try {
    const raw = localStorage.getItem(KEY);
    state = raw ? (JSON.parse(raw) as State) : seed();
    const o = sessionStorage.getItem(SESSION);
    officer = o ? (JSON.parse(o) as Officer) : null;
  } catch {
    state = seed();
  }
  snapshot = { state, officer };
}

/** Run a domain action on a copy of the state, then save and re-render. */
export function act<T>(fn: (s: State, officerId: string) => T): T {
  const draft = structuredClone(state);
  const result = fn(draft, officer?.id ?? '-');
  state = draft;
  localStorage.setItem(KEY, JSON.stringify(state));
  emit();
  return result;
}

export function setOfficer(o: Officer | null) {
  officer = o;
  if (o) sessionStorage.setItem(SESSION, JSON.stringify(o));
  else sessionStorage.removeItem(SESSION);
  emit();
}

export function resetDemo() {
  state = seed();
  localStorage.setItem(KEY, JSON.stringify(state));
  emit();
}

const server = { state: emptyState(), officer: null as Officer | null };

export function useStore() {
  return useSyncExternalStore(
    (l) => { ensureLoaded(); listeners.add(l); return () => listeners.delete(l); },
    () => { ensureLoaded(); return snapshot; },
    () => server,
  );
}

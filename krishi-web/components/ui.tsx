'use client';
import { useState, type ReactNode } from 'react';
import type { CaseStatus } from '@/lib/types';
import { caseStatusLabel } from '@/lib/types';

export function Modal({ title, sub, onClose, children, footer }: { title: string; sub?: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label={title}>
        <header><div className="grow"><h3>{title}</h3>{sub && <p>{sub}</p>}</div><button className="x" onClick={onClose} aria-label="বন্ধ">×</button></header>
        <div className="body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </div>
  );
}

export function Field({ label, full, children }: { label: string; full?: boolean; children: ReactNode }) {
  return <label className={`f${full ? ' full' : ''}`}>{label}{children}</label>;
}

export function Select({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: (string | [string, string])[] }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; return <option key={v} value={v}>{l}</option>; })}
    </select>
  );
}

export function Head({ title, sub, children }: { title: string; sub: string; children?: ReactNode }) {
  return <div className="head"><div><h2>{title}</h2><p>{sub}</p></div>{children}</div>;
}

const statusTone: Record<CaseStatus, string> = { registered: 'warn', examined: 'warn', diagnosed: 'blue', followup: 'blue', referred: 'red', closed: '' };
export const StatusTag = ({ s }: { s: CaseStatus }) => <span className={`tag ${statusTone[s]}`}>{caseStatusLabel[s]}</span>;
export const PriorityTag = ({ p }: { p: string }) => <span className={`tag ${p === 'সাধারণ' ? 'grey' : 'red'}`}>{p}</span>;

export function Empty({ text }: { text: string }) {
  return <div className="card muted" style={{ textAlign: 'center', padding: 28 }}>{text}</div>;
}

/** Small form-state helper: `const [f, set] = useForm({...})` then `set('name')(value)`. */
export function useForm<T extends Record<string, string>>(init: T) {
  const [f, setF] = useState(init);
  const set = (k: keyof T) => (v: string) => setF((p) => ({ ...p, [k]: v }));
  return [f, set, setF] as const;
}

export const bnDigits = (n: number | string) => String(n).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[+d]);

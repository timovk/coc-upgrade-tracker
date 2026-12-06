// Shared UI building blocks.

import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { type Amounts, AMOUNT_KEYS, type AmountKey } from '../../engine/amounts';
import { fmtCompact, fmtDuration, fmtInt, fmtPct, RESOURCE_LABEL } from '../../engine/format';
import type { VerificationStatus } from '../../data/types';
import { Icons, ResIcon } from './icons';

export function Card({ title, actions, children, class: cls }: { title?: ComponentChildren; actions?: ComponentChildren; children?: ComponentChildren; class?: string }) {
  return (
    <section class={`card ${cls ?? ''}`}>
      {title || actions ? (
        <header class="card-head">
          {title ? <h2>{title}</h2> : <span />}
          {actions ? <div class="card-actions">{actions}</div> : null}
        </header>
      ) : null}
      {children}
    </section>
  );
}

export function ProgressBar({ value, color, label, small }: { value: number; color?: string; label?: string; small?: boolean }) {
  const v = Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;
  return (
    <div class={`pbar ${small ? 'small' : ''}`} role="progressbar" aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <div class="pbar-fill" style={{ width: `${v}%`, background: color }} />
    </div>
  );
}

export function Ring({ value, size = 120, label, sub }: { value: number; size?: number; label?: string; sub?: string }) {
  const v = Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0));
  const r = 42, c = 2 * Math.PI * r;
  return (
    <div class="ring" style={{ width: `${size}px`, height: `${size}px` }}>
      <svg viewBox="0 0 100 100" width={size} height={size} role="img" aria-label={`${label ?? 'Progress'} ${fmtPct(v)}`}>
        <circle cx="50" cy="50" r={r} fill="none" stroke="var(--line)" stroke-width="9" />
        <circle cx="50" cy="50" r={r} fill="none" stroke="var(--gold)" stroke-width="9" stroke-linecap="round"
          stroke-dasharray={`${(v / 100) * c} ${c}`} transform="rotate(-90 50 50)" />
      </svg>
      <div class="ring-text">
        <strong>{fmtPct(v)}</strong>
        {sub ? <small>{sub}</small> : null}
      </div>
    </div>
  );
}

/** Resource amounts. With `base`, shows the base value struck through when modifiers changed it. */
export function CostView({ cost, base, compact = true, empty = 'Free' }: { cost: Amounts; base?: Amounts; compact?: boolean; empty?: string }) {
  const keys = AMOUNT_KEYS.filter((k) => (cost[k] ?? 0) > 0 || (base?.[k] ?? 0) > 0);
  if (!keys.length) return <span class="muted">{empty}</span>;
  const f = compact ? fmtCompact : fmtInt;
  return (
    <span class="cost">
      {keys.map((k) => {
        const v = cost[k] ?? 0;
        const b = base?.[k];
        return (
          <span class="cost-item" key={k} title={`${RESOURCE_LABEL[k]}: ${fmtInt(v)}${b !== undefined && b !== v ? ` (base ${fmtInt(b)})` : ''}`}>
            <ResIcon k={k} />
            {b !== undefined && b !== v ? <s class="muted">{f(b)}</s> : null}
            <span>{f(v)}</span>
          </span>
        );
      })}
    </span>
  );
}

export function TimeView({ time, base }: { time: number; base?: number }) {
  return (
    <span class="time" title={base !== undefined && base !== time ? `Base ${fmtDuration(base)}` : undefined}>
      <Icons.clock size={13} />
      {base !== undefined && base !== time ? <s class="muted">{fmtDuration(base)}</s> : null}
      <span>{fmtDuration(time)}</span>
    </span>
  );
}

export function NumberInput({ value, onChange, min = 0, max, label, id, width }: {
  value: number | null; onChange: (v: number) => void; min?: number; max?: number; label?: string; id?: string; width?: string;
}) {
  const [text, setText] = useState(value === null ? '' : String(value));
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setText(value === null ? '' : String(value)); }, [value]);
  const commit = (raw: string) => {
    const cleaned = raw.replace(/[,\s_]/g, '');
    if (cleaned === '') return;
    let n = Number(cleaned);
    if (!Number.isFinite(n)) return;
    if (max !== undefined) n = Math.min(max, n);
    n = Math.max(min, n);
    onChange(n);
  };
  return (
    <input class="num" id={id} type="text" inputMode="numeric" aria-label={label} value={text} style={width ? { width } : undefined}
      onFocus={(e) => { focused.current = true; (e.currentTarget as HTMLInputElement).select(); }}
      onInput={(e) => { const t = (e.currentTarget as HTMLInputElement).value; setText(t); commit(t); }}
      onBlur={() => { focused.current = false; setText(value === null ? '' : String(value)); }} />
  );
}

export function Stepper({ value, onChange, min = 0, max, label }: { value: number; onChange: (v: number) => void; min?: number; max: number; label: string }) {
  return (
    <div class="stepper" role="group" aria-label={label}>
      <button type="button" class="icon-btn" aria-label={`Lower ${label}`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))}><Icons.minus size={16} /></button>
      <NumberInput value={value} onChange={(v) => onChange(Math.round(v))} min={min} max={max} label={label} width="3.2em" />
      <button type="button" class="icon-btn" aria-label={`Raise ${label}`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))}><Icons.plus size={16} /></button>
    </div>
  );
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: ComponentChildren; hint?: string }) {
  return (
    <label class="toggle">
      <input type="checkbox" checked={checked} onChange={(e) => onChange((e.currentTarget as HTMLInputElement).checked)} />
      <span class="toggle-track" aria-hidden="true"><span class="toggle-knob" /></span>
      <span class="toggle-label">{label}{hint ? <small class="muted block">{hint}</small> : null}</span>
    </label>
  );
}

export function Chips<T extends string>({ options, value, onChange, label }: { options: { id: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div class="chips" role="tablist" aria-label={label}>
      {options.map((o) => (
        <button type="button" role="tab" aria-selected={o.id === value} class={`chip ${o.id === value ? 'active' : ''}`} key={o.id} onClick={() => onChange(o.id)}>
          {o.label}{o.count !== undefined ? <span class="chip-count">{o.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

export function Select<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { id: T; label: string }[]; label: string }) {
  return (
    <select class="select" aria-label={label} value={value} onChange={(e) => onChange((e.currentTarget as HTMLSelectElement).value as T)}>
      {options.map((o) => <option value={o.id} key={o.id}>{o.label}</option>)}
    </select>
  );
}

export function SearchBox({ value, onChange, placeholder = 'Search' }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <label class="search">
      <Icons.search size={16} />
      <input type="search" placeholder={placeholder} aria-label={placeholder} value={value} onInput={(e) => onChange((e.currentTarget as HTMLInputElement).value)} />
    </label>
  );
}

export function Sheet({ title, onClose, children, wide }: { title: ComponentChildren; onClose: () => void; children: ComponentChildren; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    ref.current?.focus();
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [onClose]);
  return (
    <div class="sheet-backdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div class={`sheet ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" tabIndex={-1} ref={ref}>
        <header class="sheet-head">
          <h2>{title}</h2>
          <button type="button" class="icon-btn" aria-label="Close" onClick={onClose}><Icons.close /></button>
        </header>
        <div class="sheet-body">{children}</div>
      </div>
    </div>
  );
}

export function Notice({ kind = 'info', children }: { kind?: 'info' | 'warn' | 'error' | 'ok'; children: ComponentChildren }) {
  const I = kind === 'info' || kind === 'ok' ? Icons.info : Icons.warn;
  return <div class={`notice ${kind}`} role={kind === 'error' ? 'alert' : undefined}><I size={18} /><div>{children}</div></div>;
}

const VER_LABEL: Record<VerificationStatus, string> = {
  verified: 'Cross-checked', explained: 'Cross-checked (reviewed difference)', mismatch: 'Mismatch with wiki', unchecked: 'Not cross-checked',
};

export function VerBadge({ status, compact }: { status: VerificationStatus | undefined; compact?: boolean }) {
  const s = status ?? 'unchecked';
  const sym = s === 'verified' || s === 'explained' ? '✓' : s === 'mismatch' ? '!' : '?';
  return <span class={`ver ver-${s}`} title={VER_LABEL[s]}>{sym}{compact ? null : <> {VER_LABEL[s]}</>}</span>;
}

export function Stat({ label, value, sub }: { label: ComponentChildren; value: ComponentChildren; sub?: ComponentChildren }) {
  return (
    <div class="stat">
      <span class="stat-label">{label}</span>
      <strong class="stat-value">{value}</strong>
      {sub ? <span class="stat-sub">{sub}</span> : null}
    </div>
  );
}

export function Empty({ children }: { children: ComponentChildren }) {
  return <p class="empty">{children}</p>;
}

export function Field({ label, children, hint, htmlFor }: { label: ComponentChildren; children: ComponentChildren; hint?: ComponentChildren; htmlFor?: string }) {
  return (
    <div class="field">
      <label for={htmlFor}>{label}</label>
      <div class="field-control">{children}</div>
      {hint ? <small class="muted">{hint}</small> : null}
    </div>
  );
}

export function Btn(props: JSX.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger'; small?: boolean }) {
  const { variant, small, class: cls, ...rest } = props;
  return <button type="button" {...rest} class={`btn ${variant ?? ''} ${small ? 'small' : ''} ${cls ?? ''}`} />;
}

export function ResourceLabel({ k }: { k: AmountKey | 'raidMedals' }) {
  return <span class="res-label"><ResIcon k={k} /> {RESOURCE_LABEL[k]}</span>;
}

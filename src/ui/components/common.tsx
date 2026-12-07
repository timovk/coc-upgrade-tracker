// Shared UI building blocks of the war-room design system: page and section structure, figures,
// meters, costs and times, form controls, tabs, the item drawer and notes.

import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { type Amounts, AMOUNT_KEYS } from '../../engine/amounts';
import { fmtCompact, fmtDuration, fmtInt, fmtPct, RESOURCE_LABEL } from '../../engine/format';
import type { Item, VerificationStatus } from '../../data/types';
import { artSrc } from '../art';
import { Icons, ResIcon, type ResKey } from './icons';

// ---------------------------------------------------------------- structure

export function PageHead({ title, sub, meta }: { title: ComponentChildren; sub?: ComponentChildren; meta?: ComponentChildren }) {
  return (
    <header class="page-head">
      <div>
        <h1 class="page-title">{title}</h1>
        {sub ? <p class="page-sub">{sub}</p> : null}
      </div>
      {meta ? <div class="page-meta">{meta}</div> : null}
    </header>
  );
}

/** A titled section: gold small-caps title, a rule to the right, optional meta and actions. No box. */
export function Section({ title, meta, actions, children, class: cls, id }: {
  title?: ComponentChildren; meta?: ComponentChildren; actions?: ComponentChildren; children?: ComponentChildren; class?: string; id?: string;
}) {
  return (
    <section class={`section ${cls ?? ''}`} id={id}>
      {title || actions ? (
        <header class="sec-head">
          {title ? <h2 class="sec-title">{title}</h2> : null}
          <span class="sec-line" />
          {meta ? <span class="sec-meta">{meta}</span> : null}
          {actions ? <div class="sec-actions">{actions}</div> : null}
        </header>
      ) : null}
      {children}
    </section>
  );
}

export function Kpis({ children, n }: { children: ComponentChildren; n?: number }) {
  return <div class="kpis" style={n ? { '--n': String(n) } : undefined}>{children}</div>;
}

export function Kpi({ label, value, sub, bad }: { label: ComponentChildren; value: ComponentChildren; sub?: ComponentChildren; bad?: boolean }) {
  return (
    <div class="kpi">
      <span class="label">{label}</span>
      <strong class={`kpi-value ${bad ? 'bad' : ''}`}>{value}</strong>
      {sub ? <span class="kpi-sub">{sub}</span> : null}
    </div>
  );
}

// ---------------------------------------------------------------- data display

/** Thin progress meter. Gold while in progress, green when complete. */
export function Meter({ value, label, lg, showPct }: { value: number; label?: string; lg?: boolean; showPct?: boolean }) {
  const v = Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;
  const bar = (
    <div class={`meter ${lg ? 'lg' : ''} ${v >= 100 ? 'done' : ''}`} role="progressbar" aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <i style={{ width: `${v}%` }} />
    </div>
  );
  if (!showPct) return bar;
  return <div class="meter-row">{bar}<span class={`pct ${v >= 100 ? 'ok-text' : ''}`}>{fmtPct(v, v >= 100 || v === 0 ? 0 : 1)}</span></div>;
}

/** Resource amounts with official icons. With `base`, the base value is shown struck through when modifiers changed it. */
export function CostView({ cost, base, compact = true, empty = 'Free', size }: { cost: Amounts; base?: Amounts; compact?: boolean; empty?: string; size?: number }) {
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
            <ResIcon k={k} size={size} />
            {b !== undefined && b !== v ? <s>{f(b)}</s> : null}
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
      {base !== undefined && base !== time ? <s>{fmtDuration(base)}</s> : null}
      <span>{fmtDuration(time)}</span>
    </span>
  );
}

export function ResourceLabel({ k, size }: { k: ResKey; size?: number }) {
  return <span class="res-label"><ResIcon k={k} size={size} /> {RESOURCE_LABEL[k]}</span>;
}

/** Official artwork for an item, a Town Hall level or a resource; a neutral frame when there is none. */
export function Art({ k, size = 40, alt = '', dim, class: cls }: { k: string; size?: number; alt?: string; dim?: boolean; class?: string }) {
  const src = artSrc(k);
  if (!src) return <span class={`art-ph ${cls ?? ''}`} style={{ width: `${size}px`, height: `${size}px` }} aria-hidden="true" />;
  return <img src={src} width={size} height={size} alt={alt} loading="lazy" decoding="async" class={`art ${dim ? 'art-dim' : ''} ${cls ?? ''}`} style={{ width: `${size}px`, height: `${size}px` }} />;
}

export function ItemArt({ item, size = 40, dim, class: cls }: { item: Item; size?: number; dim?: boolean; class?: string }) {
  return <Art k={`item:${item.id}`} size={size} dim={dim} class={cls} />;
}

export function ThArt({ th, size = 40, class: cls }: { th: number; size?: number; class?: string }) {
  return <Art k={`th:${th}`} size={size} alt={`Town Hall ${th}`} class={cls} />;
}

export function Tag({ tone, children, title }: { tone?: 'gold' | 'green' | 'red' | 'plain'; children: ComponentChildren; title?: string }) {
  return <span class={`tag ${tone ? `tag-${tone}` : ''}`} title={title}>{children}</span>;
}

const VER_LABEL: Record<VerificationStatus, string> = {
  verified: 'Cross-checked', explained: 'Cross-checked (reviewed difference)', mismatch: 'Mismatch with wiki', unchecked: 'Not cross-checked',
};

/** Wiki cross-check mark: a coloured symbol, with the words unless compact. */
export function VerBadge({ status, compact }: { status: VerificationStatus | undefined; compact?: boolean }) {
  const s = status ?? 'unchecked';
  const sym = s === 'verified' || s === 'explained' ? <Icons.check size={12} /> : s === 'mismatch' ? <Icons.warn size={12} /> : <span aria-hidden="true">?</span>;
  return <span class={`ver ver-${s}`} title={VER_LABEL[s]} aria-label={compact ? VER_LABEL[s] : undefined}>{sym}{compact ? null : VER_LABEL[s]}</span>;
}

export function Empty({ children }: { children: ComponentChildren }) {
  return <p class="empty">{children}</p>;
}

export function Note({ kind = 'info', children }: { kind?: 'info' | 'warn' | 'error' | 'ok'; children: ComponentChildren }) {
  const I = kind === 'info' ? Icons.info : kind === 'ok' ? Icons.check : Icons.warn;
  return <div class={`note note-${kind}`} role={kind === 'error' ? 'alert' : undefined}><I size={16} /><div>{children}</div></div>;
}

// ---------------------------------------------------------------- controls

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
    <input class="numin" id={id} type="text" inputMode="numeric" aria-label={label} value={text} style={width ? { width } : undefined}
      onFocus={(e) => { focused.current = true; (e.currentTarget as HTMLInputElement).select(); }}
      onInput={(e) => { const t = (e.currentTarget as HTMLInputElement).value; setText(t); commit(t); }}
      onBlur={() => { focused.current = false; setText(value === null ? '' : String(value)); }} />
  );
}

export function Stepper({ value, onChange, min = 0, max, label }: { value: number; onChange: (v: number) => void; min?: number; max: number; label: string }) {
  return (
    <div class="stepper" role="group" aria-label={label}>
      <button type="button" class="iconbtn" aria-label={`Lower ${label}`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))}><Icons.minus size={16} /></button>
      <NumberInput value={value} onChange={(v) => onChange(Math.round(v))} min={min} max={max} label={label} width="3.4em" />
      <button type="button" class="iconbtn" aria-label={`Raise ${label}`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))}><Icons.plus size={16} /></button>
    </div>
  );
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: ComponentChildren; hint?: string }) {
  return (
    <label class="switch">
      <input type="checkbox" checked={checked} onChange={(e) => onChange((e.currentTarget as HTMLInputElement).checked)} />
      <span class="switch-track" aria-hidden="true"><span class="switch-knob" /></span>
      <span class="switch-label">{label}{hint ? <small>{hint}</small> : null}</span>
    </label>
  );
}

/** Underlined tabs (used for filters inside a screen). */
export function Tabs<T extends string>({ options, value, onChange, label }: { options: { id: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div class="tabs" role="tablist" aria-label={label}>
      {options.map((o) => (
        <button type="button" role="tab" aria-selected={o.id === value} class={`tab ${o.id === value ? 'on' : ''}`} key={o.id} onClick={() => onChange(o.id)}>
          {o.label}{o.count !== undefined ? <span class="tab-count">{o.count}</span> : null}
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

export function Field({ label, children, hint, htmlFor }: { label: ComponentChildren; children: ComponentChildren; hint?: ComponentChildren; htmlFor?: string }) {
  return (
    <div class="field">
      <label class="field-label" for={htmlFor}>{label}</label>
      <div>{children}</div>
      {hint ? <small class="field-hint">{hint}</small> : null}
    </div>
  );
}

export function Btn(props: JSX.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger'; small?: boolean }) {
  const { variant, small, class: cls, ...rest } = props;
  return <button type="button" {...rest} class={`btn ${variant ? `btn-${variant}` : ''} ${small ? 'btn-sm' : ''} ${cls ?? ''}`} />;
}

// ---------------------------------------------------------------- drawer

/** Item details: a right-hand drawer on wide screens, a bottom sheet on phones. */
export function Drawer({ title, sub, art, onClose, children, narrow }: {
  title: ComponentChildren; sub?: ComponentChildren; art?: ComponentChildren; onClose: () => void; children: ComponentChildren; narrow?: boolean;
}) {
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
    <div class="drawer-backdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div class={`drawer ${narrow ? 'narrow' : ''}`} role="dialog" aria-modal="true" tabIndex={-1} ref={ref}>
        <header class="drawer-head">
          {art}
          <div class="drawer-title">
            <h2>{title}</h2>
            {sub ? <p>{sub}</p> : null}
          </div>
          <button type="button" class="iconbtn" aria-label="Close" onClick={onClose}><Icons.close size={18} /></button>
        </header>
        <div class="drawer-body">{children}</div>
      </div>
    </div>
  );
}

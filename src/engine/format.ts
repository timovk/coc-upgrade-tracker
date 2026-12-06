// Number, duration and date formatting (pure, locale-independent so tests are stable).

import type { AmountKey } from './amounts';

export const RESOURCE_LABEL: Record<AmountKey | 'raidMedals', string> = {
  gold: 'Gold',
  elixir: 'Elixir',
  goldOrElixir: 'Gold or Elixir',
  darkElixir: 'Dark Elixir',
  shinyOre: 'Shiny Ore',
  glowyOre: 'Glowy Ore',
  starryOre: 'Starry Ore',
  raidMedals: 'Raid Medals',
};

/** 1234 → "1,234". */
export function fmtInt(n: number): string {
  if (!Number.isFinite(n)) return '∞';
  const s = Math.round(n).toString();
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Compact: 950 → "950", 12_500 → "12.5K", 3_400_000 → "3.4M", 1.2e9 → "1.2B". */
export function fmtCompact(n: number): string {
  if (!Number.isFinite(n)) return '∞';
  const a = Math.abs(n);
  const unit = (v: number, suffix: string) => {
    const digits = v >= 100 ? 0 : v >= 10 ? 1 : 2;
    return `${n < 0 ? '-' : ''}${trimZeros(v.toFixed(digits))}${suffix}`;
  };
  if (a >= 1e9) return unit(a / 1e9, 'B');
  if (a >= 1e6) return unit(a / 1e6, 'M');
  if (a >= 1e4) return unit(a / 1e3, 'K');
  return fmtInt(n);
}

function trimZeros(s: string): string {
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}

/** Seconds → "3d 4h", "5h 30m", "45m", "20s", "0s". Shows the two largest units. */
export function fmtDuration(seconds: number): string {
  if (!Number.isFinite(seconds)) return '∞';
  let s = Math.max(0, Math.round(seconds));
  if (s === 0) return '0s';
  const d = Math.floor(s / 86400); s -= d * 86400;
  const h = Math.floor(s / 3600); s -= h * 3600;
  const m = Math.floor(s / 60); s -= m * 60;
  const parts: string[] = [];
  if (d) parts.push(`${d}d`);
  if (h) parts.push(`${h}h`);
  if (m) parts.push(`${m}m`);
  if (s) parts.push(`${s}s`);
  return parts.slice(0, 2).join(' ');
}

/** Days → "12.5 days", "∞". */
export function fmtDays(days: number): string {
  if (!Number.isFinite(days)) return '∞';
  if (days < 1) return days <= 0 ? 'now' : `${Math.max(1, Math.round(days * 24))}h`;
  return `${days < 10 ? days.toFixed(1).replace(/\.0$/, '') : fmtInt(days)} days`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "6 Dec 2026". */
export function fmtDate(d: Date | string | number): string {
  const date = new Date(d);
  if (Number.isNaN(date.getTime())) return '—';
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

/** "6 Dec 2026, 14:05". */
export function fmtDateTime(d: Date | string | number): string {
  const date = new Date(d);
  if (Number.isNaN(date.getTime())) return '—';
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${fmtDate(date)}, ${hh}:${mm}`;
}

/** Date `seconds` after `now`, or null for infinity. */
export function addSeconds(now: Date, seconds: number): Date | null {
  return Number.isFinite(seconds) ? new Date(now.getTime() + seconds * 1000) : null;
}

export function fmtPct(p: number, digits = 1): string {
  if (!Number.isFinite(p)) return '—';
  const v = Math.min(100, Math.max(0, p));
  // Never show 100% unless really complete.
  if (v < 100 && v > 100 - 10 ** -digits) return `${(100 - 10 ** -digits).toFixed(digits)}%`;
  return `${v.toFixed(digits).replace(/\.0+$/, '')}%`;
}

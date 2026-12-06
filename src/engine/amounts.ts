// Resource amounts. Walls from level 9 can be paid with Gold OR Elixir: that flexible part is
// tracked as its own key so it is never double counted or silently assigned to one resource.

import type { Cost, Level, ResourceKey } from '../data/types';

export type AmountKey = ResourceKey | 'goldOrElixir';
export const AMOUNT_KEYS: AmountKey[] = ['gold', 'elixir', 'goldOrElixir', 'darkElixir', 'shinyOre', 'glowyOre', 'starryOre'];
export type Amounts = Partial<Record<AmountKey, number>>;

export function addInto(target: Amounts, src: Amounts, factor = 1): Amounts {
  for (const k of AMOUNT_KEYS) {
    const v = src[k];
    if (v) target[k] = (target[k] ?? 0) + v * factor;
  }
  return target;
}

export function sumAmounts(list: Amounts[]): Amounts {
  const out: Amounts = {};
  for (const a of list) addInto(out, a);
  return out;
}

export function isEmpty(a: Amounts): boolean {
  return AMOUNT_KEYS.every((k) => !a[k]);
}

export function mapAmounts(a: Amounts, fn: (v: number, k: AmountKey) => number): Amounts {
  const out: Amounts = {};
  for (const k of AMOUNT_KEYS) {
    const v = a[k];
    if (v) {
      const r = fn(v, k);
      if (r) out[k] = r;
    }
  }
  return out;
}

/**
 * Base price of reaching a level. When the level has an alternative cost (walls: Gold or Elixir),
 * the amount is reported under `goldOrElixir`.
 */
export function levelAmounts(level: Level): Amounts {
  if (level.altCost) {
    const main = Object.entries(level.cost) as [ResourceKey, number][];
    const alt = Object.entries(level.altCost) as [ResourceKey, number][];
    if (main.length === 1 && alt.length === 1 && main[0][1] === alt[0][1]
        && new Set([main[0][0], alt[0][0]]).size === 2
        && [main[0][0], alt[0][0]].every((k) => k === 'gold' || k === 'elixir')) {
      return { goldOrElixir: main[0][1] };
    }
  }
  return { ...(level.cost as Cost) };
}

/** Total of all Gold, Elixir and flexible Gold-or-Elixir. Used only for display weights, never for planning. */
export function goldElixirTotal(a: Amounts): number {
  return (a.gold ?? 0) + (a.elixir ?? 0) + (a.goldOrElixir ?? 0);
}

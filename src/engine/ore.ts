// Hero Equipment and Ore: spent, remaining, per-hero breakdown and farming estimate.

import type { Item } from '../data/types';
import { absoluteMaxLevel, countAt, type GameIndex, levelInfo, maxLevelAt } from '../data/gameIndex';
import type { UserState } from '../state/schema';
import { type Amounts, addInto } from './amounts';
import { type ResourceLine, resourceForecast } from './scheduler';

export type OreKey = 'shinyOre' | 'glowyOre' | 'starryOre';
export const ORE_KEYS: OreKey[] = ['shinyOre', 'glowyOre', 'starryOre'];

export interface OreRow {
  item: Item;
  hero: Item | undefined;
  owned: boolean;
  level: number;
  target: number;
  /** Highest level the current Blacksmith allows. */
  blacksmithMax: number;
  spent: Amounts;
  remaining: Amounts;
  included: boolean;
}

export interface OreSummary {
  rows: OreRow[];
  perHero: { hero: Item | undefined; heroId: string; spent: Amounts; remaining: Amounts; items: number; maxed: number }[];
  spent: Amounts;
  remaining: Amounts;
  /** Share of all Ore (spent + remaining) already invested, per Ore type (0–100). */
  pctInvested: Record<OreKey, number>;
  forecast: ResourceLine[];
}

export function oreBetween(item: Item, from: number, to: number): Amounts {
  const out: Amounts = {};
  for (let lv = from + 1; lv <= to; lv++) {
    const info = levelInfo(item, lv);
    if (info) addInto(out, info.cost);
  }
  return out;
}

/**
 * @param target 'th' = max level for the current Town Hall, 'absolute' = the game's max level ("MAX ALL EQUIPMENT").
 */
export function oreSummary(index: GameIndex, state: UserState, target: 'th' | 'absolute', includeUnowned: boolean): OreSummary {
  const th = state.profile.townHall;
  const bsLevel = Math.max(0, ...(state.village.instances['building:blacksmith'] ?? [0]));
  const rows: OreRow[] = [];
  for (const item of index.ofKind('equipment')) {
    const e = state.village.equipment[item.id];
    const owned = !!e?.owned;
    const level = owned ? Math.max(1, e!.level) : 0;
    const available = countAt(item, th) > 0;
    const included = owned || (includeUnowned ? true : available && !item.claimable);
    const max = target === 'absolute' ? absoluteMaxLevel(item) : maxLevelAt(item, th);
    const tgt = Math.max(level, max);
    let blacksmithMax = 0;
    for (const lv of item.levels) {
      if (lv.req && lv.req.facility === 'blacksmith' && lv.req.level > bsLevel) break;
      blacksmithMax = lv.level;
    }
    rows.push({
      item, hero: item.hero ? index.get(item.hero) : undefined, owned, level, target: tgt, blacksmithMax,
      spent: oreBetween(item, 0, level), remaining: included ? oreBetween(item, level, tgt) : {}, included,
    });
  }
  const spent: Amounts = {};
  const remaining: Amounts = {};
  const heroes = new Map<string, OreSummary['perHero'][number]>();
  for (const r of rows) {
    addInto(spent, r.spent);
    addInto(remaining, r.remaining);
    const hid = r.item.hero ?? 'unknown';
    const h = heroes.get(hid) ?? { hero: r.hero, heroId: hid, spent: {}, remaining: {}, items: 0, maxed: 0 };
    addInto(h.spent, r.spent);
    addInto(h.remaining, r.remaining);
    if (r.included) {
      h.items += 1;
      if (r.level >= r.target) h.maxed += 1;
    }
    heroes.set(hid, h);
  }
  const pctInvested = Object.fromEntries(ORE_KEYS.map((k) => {
    const s = spent[k] ?? 0, rem = remaining[k] ?? 0;
    return [k, s + rem > 0 ? (s / (s + rem)) * 100 : 100];
  })) as Record<OreKey, number>;
  const forecast = resourceForecast(remaining, state.balances, state.income).filter((l) => (ORE_KEYS as string[]).includes(l.key));
  return { rows, perHero: [...heroes.values()], spent, remaining, pctInvested, forecast };
}

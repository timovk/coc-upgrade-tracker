// Resource planning: next possible upgrades, affordability, most expensive steps and the bottleneck.

import type { Item, Worker } from '../data/types';
import { type GameIndex, levelInfo } from '../data/gameIndex';
import type { UserState } from '../state/schema';
import { type Amounts, goldElixirTotal } from './amounts';
import { priceLevel } from './modifiers';
import { type Analysis, CATEGORY_OF_GROUP, type CategoryId, type PricedStep } from './progress';
import { DAY, type ResourceLine, resourceForecast, type WorkerEstimate } from './scheduler';
import { blockers, consumedCounts, slotsFor, TOWN_HALL, WALL, wallPieces } from './village';

export interface Candidate {
  key: string;
  item: Item;
  index: number;
  from: number;
  to: number;
  /** Walls: number of pieces at `from` that could move to `to`. */
  count: number;
  price: PricedStep;
  blockers: string[];
  category: CategoryId;
  affordableNow: boolean;
  /** Days of income until the balance covers this upgrade (0 if affordable now). */
  daysToAfford: number;
  ongoing: boolean;
}

/** Facilities that unlock other progress: upgrading them early is usually best. */
export const PROGRESSION_ITEMS = new Set([
  'building:laboratory', 'building:pet-house', 'building:blacksmith', 'building:hero-hall', 'building:clan-castle',
  'building:army-camp', 'building:barracks', 'building:dark-barracks', 'building:spell-factory',
  'building:dark-spell-factory', 'building:workshop', 'building:squad-barracks',
]);

function affordDays(cost: Amounts, state: UserState): number {
  const lines = resourceForecast(cost, state.balances, state.income);
  return Math.max(0, ...lines.map((l) => l.days));
}

/** The next level of every slot that is below its target at the current Town Hall. */
export function nextUpgrades(index: GameIndex, state: UserState, now = new Date()): Candidate[] {
  const consumed = consumedCounts(index, state);
  const busy = new Set(state.ongoing.map((o) => `${o.itemId}#${o.instance}`));
  const out: Candidate[] = [];
  for (const item of index.items) {
    if (item.id === TOWN_HALL) continue;
    if (item.kind === 'equipment' && !state.village.equipment[item.id]?.owned) continue;
    const category = CATEGORY_OF_GROUP[item.group];
    if (item.id === WALL) {
      for (const band of wallPieces(item, state)) {
        const to = band.level + 1;
        const info = levelInfo(item, to);
        if (!info || info.th > state.profile.townHall) continue;
        const price = { ...priceLevel(info, item.worker, state.modifiers, now), level: to };
        const bl = blockers(index, state, item, to, consumed);
        out.push({
          key: `${item.id}@${band.level}`, item, index: 0, from: band.level, to, count: band.count, price, blockers: bl,
          category, affordableNow: affordDays(price.cost, state) === 0, daysToAfford: affordDays(price.cost, state), ongoing: false,
        });
      }
      continue;
    }
    for (const slot of slotsFor(item, state, consumed)) {
      if (slot.merged || slot.level >= slot.target) continue;
      const to = slot.level + 1;
      const info = levelInfo(item, to);
      if (!info) continue;
      const price = { ...priceLevel(info, item.worker, state.modifiers, now), level: to };
      const days = affordDays(price.cost, state);
      out.push({
        key: `${item.id}#${slot.index}`, item, index: slot.index, from: slot.level, to, count: 1, price,
        blockers: blockers(index, state, item, to, consumed), category,
        affordableNow: days === 0, daysToAfford: days, ongoing: busy.has(`${item.id}#${slot.index}`),
      });
    }
  }
  return out;
}

export type SortMode = 'progression' | 'affordable' | 'quick' | 'long' | 'cheap';

export const SORT_LABEL: Record<SortMode, string> = {
  progression: 'Progression first',
  affordable: 'Affordable now',
  quick: 'Quickest first',
  long: 'Longest first',
  cheap: 'Cheapest first',
};

function tier(c: Candidate): number {
  if (PROGRESSION_ITEMS.has(c.item.id)) return 0;
  if (c.item.kind === 'hero') return 1;
  if (c.item.worker === 'laboratory' || c.item.worker === 'petHouse') return 2;
  if (c.item.group === 'defense' || c.item.kind === 'guardian') return 3;
  if (c.item.group === 'resource') return 4;
  return 5;
}

function costWeight(c: Candidate): number {
  const a = c.price.cost;
  // Dark Elixir is scarcer: 1 DE counted as 100 Gold/Elixir for sorting only.
  return goldElixirTotal(a) + (a.darkElixir ?? 0) * 100 + (a.shinyOre ?? 0) + (a.glowyOre ?? 0) * 10 + (a.starryOre ?? 0) * 100;
}

export function rankCandidates(list: Candidate[], mode: SortMode): Candidate[] {
  const ready = (c: Candidate) => (c.blockers.length || c.ongoing ? 1 : 0);
  const sorted = [...list];
  sorted.sort((a, b) => {
    const r = ready(a) - ready(b);
    if (r) return r;
    switch (mode) {
      case 'progression': return tier(a) - tier(b) || b.price.time - a.price.time;
      case 'affordable': return a.daysToAfford - b.daysToAfford || b.price.time - a.price.time;
      case 'quick': return a.price.time - b.price.time || costWeight(a) - costWeight(b);
      case 'long': return b.price.time - a.price.time;
      case 'cheap': return costWeight(a) - costWeight(b);
    }
  });
  return sorted;
}

export interface ExpensiveStep { item: Item; index: number; level: number; price: PricedStep; amount: number }

/** The most expensive remaining single steps for one resource. */
export function mostExpensive(analysis: Analysis, key: keyof Amounts, limit = 10): ExpensiveStep[] {
  const out: ExpensiveStep[] = [];
  for (const ch of analysis.chains) {
    for (const s of ch.steps) {
      const amount = s.cost[key] ?? 0;
      if (amount > 0) out.push({ item: ch.item, index: ch.index, level: s.level, price: s, amount });
    }
  }
  return out.sort((a, b) => b.amount - a.amount).slice(0, limit);
}

export interface Bottleneck { label: string; days: number; kind: 'worker' | 'resource'; worker?: Worker; resource?: string }

/** Which constraint finishes last: a worker type or a resource's income. */
export function bottlenecks(est: WorkerEstimate, lines: ResourceLine[]): Bottleneck[] {
  const list: Bottleneck[] = [
    { label: 'Builders', days: est.builders / DAY, kind: 'worker', worker: 'builder' },
    { label: 'Laboratory', days: est.laboratory / DAY, kind: 'worker', worker: 'laboratory' },
    { label: 'Pet House', days: est.petHouse / DAY, kind: 'worker', worker: 'petHouse' },
  ];
  for (const l of lines) {
    if (l.need > 0 && !['shinyOre', 'glowyOre', 'starryOre'].includes(l.key)) {
      list.push({ label: l.key, days: l.days, kind: 'resource', resource: l.key });
    }
  }
  return list.sort((a, b) => b.days - a.days);
}

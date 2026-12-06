// Progress and remaining cost/time of the account against a target Town Hall.

import type { Item, Worker } from '../data/types';
import { absoluteMaxLevel, countAt, type GameIndex, levelInfo, maxLevelAt } from '../data/gameIndex';
import type { Modifiers, UserState } from '../state/schema';
import { type Amounts, addInto, goldElixirTotal } from './amounts';
import { priceLevel, type StepPrice } from './modifiers';
import { consumedCounts, slotsFor, TOWN_HALL, WALL, type WallMove, wallPieces, wallTargets } from './village';

export type CategoryId = 'buildings' | 'traps' | 'walls' | 'lab' | 'heroes' | 'pets' | 'guardians' | 'equipment';

export const CATEGORY_GROUPS: Record<CategoryId, string[]> = {
  buildings: ['defense', 'resource', 'army', 'core', 'gearUp'],
  traps: ['trap'],
  walls: ['wall'],
  lab: ['elixirTroop', 'darkTroop', 'siege', 'squad', 'elixirSpell', 'darkSpell'],
  heroes: ['hero'],
  pets: ['pet'],
  guardians: ['guardian'],
  equipment: ['equipment'],
};

export const CATEGORY_LABEL: Record<CategoryId, string> = {
  buildings: 'Buildings', traps: 'Traps', walls: 'Walls', lab: 'Laboratory', heroes: 'Heroes',
  pets: 'Pets', guardians: 'Guardians', equipment: 'Hero Equipment',
};

export const GROUP_LABEL: Record<string, string> = {
  defense: 'Defenses', resource: 'Resources', army: 'Army buildings', core: 'Core buildings', gearUp: 'Gear-ups',
  trap: 'Traps', wall: 'Walls', elixirTroop: 'Elixir troops', darkTroop: 'Dark troops', siege: 'Siege machines',
  squad: 'Squads', elixirSpell: 'Elixir spells', darkSpell: 'Dark spells', hero: 'Heroes', pet: 'Pets',
  guardian: 'Guardians', equipment: 'Hero Equipment',
};

/** Groups that count towards the overall (time-weighted) progress. */
export const TIMED_CATEGORIES: CategoryId[] = ['buildings', 'traps', 'lab', 'heroes', 'pets', 'guardians'];

export const CATEGORY_OF_GROUP: Record<string, CategoryId> = Object.fromEntries(
  Object.entries(CATEGORY_GROUPS).flatMap(([cat, groups]) => groups.map((g) => [g, cat as CategoryId])),
);

export interface Remaining {
  base: Amounts;
  cost: Amounts;
  baseTime: number;
  time: number;
  steps: number;
}

export function emptyRemaining(): Remaining {
  return { base: {}, cost: {}, baseTime: 0, time: 0, steps: 0 };
}

function addRemaining(target: Remaining, src: Remaining, factor = 1) {
  addInto(target.base, src.base, factor);
  addInto(target.cost, src.cost, factor);
  target.baseTime += src.baseTime * factor;
  target.time += src.time * factor;
  target.steps += src.steps * factor;
}

export interface Bucket {
  /** Weighted progress: build time for timed upgrades, Gold/Elixir for walls, levels for equipment. */
  done: number;
  total: number;
  levelsDone: number;
  levelsTotal: number;
  remaining: Remaining;
}

export function emptyBucket(): Bucket {
  return { done: 0, total: 0, levelsDone: 0, levelsTotal: 0, remaining: emptyRemaining() };
}

export function pct(b: Pick<Bucket, 'done' | 'total'>): number {
  return b.total > 0 ? (b.done / b.total) * 100 : 100;
}

export interface PricedStep extends StepPrice { level: number }

export interface Chain {
  item: Item;
  index: number;
  worker: Worker;
  from: number;
  to: number;
  steps: PricedStep[];
  remaining: Remaining;
  /** The first step is already running (an ongoing upgrade): it starts now on its own worker. */
  pinned: boolean;
}

export function priceSteps(item: Item, from: number, to: number, mods: Modifiers, now: Date): { steps: PricedStep[]; remaining: Remaining } {
  const steps: PricedStep[] = [];
  const remaining = emptyRemaining();
  for (let lv = from + 1; lv <= to; lv++) {
    const info = levelInfo(item, lv);
    if (!info) break;
    const p = priceLevel(info, item.worker, mods, now);
    steps.push({ ...p, level: lv });
    addInto(remaining.base, p.base);
    addInto(remaining.cost, p.cost);
    remaining.baseTime += p.baseTime;
    remaining.time += p.time;
    remaining.steps += 1;
  }
  return { steps, remaining };
}

function weightOf(item: Item, level: number): number {
  const info = levelInfo(item, level);
  if (!info) return 0;
  if (item.kind === 'equipment') return 1;
  if (item.kind === 'wall') return Math.max(1, goldElixirTotal(info.altCost ? { goldOrElixir: info.cost.gold ?? info.cost.elixir ?? 0 } : info.cost));
  return Math.max(1, info.time);
}

function weightRange(item: Item, from: number, to: number): number {
  let w = 0;
  for (let lv = from + 1; lv <= to; lv++) w += weightOf(item, lv);
  return w;
}

export interface AnalyzeOptions {
  /** Target Town Hall (default: the player's). */
  th?: number;
  mods?: Modifiers;
  now?: Date;
  /** Equipment target: max for the target Town Hall (default) or the absolute max level. */
  equipmentTarget?: 'th' | 'absolute';
}

export interface Analysis {
  th: number;
  groups: Record<string, Bucket>;
  categories: Record<CategoryId, Bucket>;
  /** Time-weighted progress over buildings, traps, Laboratory, heroes, pets and guardians. */
  overall: Bucket;
  chains: Chain[];
  walls: WallMove[];
  /** Everything remaining, all categories. */
  total: Remaining;
  byWorker: Record<Worker, Remaining>;
  /** Input problems found (levels above the Town Hall maximum and similar). */
  issues: string[];
}

export function analyzeAccount(index: GameIndex, state: UserState, opts: AnalyzeOptions = {}): Analysis {
  const th = opts.th ?? state.profile.townHall;
  const mods = opts.mods ?? state.modifiers;
  const now = opts.now ?? new Date();
  const consumed = consumedCounts(index, state);
  const groups: Record<string, Bucket> = {};
  const chains: Chain[] = [];
  const issues: string[] = [];
  const byWorker: Record<Worker, Remaining> = {
    builder: emptyRemaining(), laboratory: emptyRemaining(), petHouse: emptyRemaining(), blacksmith: emptyRemaining(),
  };
  const total = emptyRemaining();
  const nowMs = now.getTime();
  const ongoingBySlot = new Map(state.ongoing.map((o) => [`${o.itemId}#${o.instance}`, o]));

  const bucket = (g: string) => (groups[g] ??= emptyBucket());
  let walls: WallMove[] = [];

  for (const item of index.items) {
    if (item.id === TOWN_HALL) continue;
    const b = bucket(item.group);

    if (item.id === WALL) {
      walls = wallTargets(item, wallPieces(item, state, th), th);
      for (const m of walls) {
        b.done += weightRange(item, 0, m.from) * m.count;
        b.total += weightRange(item, 0, m.to) * m.count;
        b.levelsDone += m.from * m.count;
        b.levelsTotal += m.to * m.count;
        if (m.to > m.from) {
          const { remaining } = priceSteps(item, m.from, m.to, mods, now);
          addRemaining(b.remaining, remaining, m.count);
          addRemaining(byWorker.builder, remaining, m.count);
          addRemaining(total, remaining, m.count);
        }
      }
      continue;
    }

    let target: number | undefined;
    if (item.kind === 'equipment') {
      const owned = !!state.village.equipment[item.id]?.owned;
      const available = countAt(item, th) > 0;
      const include = owned || (available && (!item.claimable || state.goals.includeUnownedEquipment));
      if (!include) continue;
      target = opts.equipmentTarget === 'absolute' ? absoluteMaxLevel(item) : maxLevelAt(item, th);
    }

    for (const slot of slotsFor(item, state, consumed, th, target)) {
      if (slot.aboveMax) issues.push(`${item.name}${slot.index ? ` #${slot.index + 1}` : ''}: level ${slot.level} is above the Town Hall ${th} maximum`);
      if (slot.merged) {
        // A merged slot is complete: its progress up to the merge counts as done.
        const w = weightRange(item, 0, slot.level);
        b.done += w; b.total += w; b.levelsDone += slot.level; b.levelsTotal += slot.level;
        continue;
      }
      b.done += weightRange(item, 0, Math.min(slot.level, slot.target));
      b.total += weightRange(item, 0, slot.target);
      b.levelsDone += Math.min(slot.level, slot.target);
      b.levelsTotal += slot.target;
      if (slot.target <= slot.level) continue;

      const { steps, remaining } = priceSteps(item, slot.level, slot.target, mods, now);
      const og = ongoingBySlot.get(`${item.id}#${slot.index}`);
      let pinned = false;
      if (og && og.toLevel === slot.level + 1 && steps.length) {
        // Already paid and running: only the time left counts.
        const first = steps[0];
        const left = Math.max(0, Math.round((new Date(og.finishesAt).getTime() - nowMs) / 1000));
        const adj = emptyRemaining();
        addInto(adj.base, first.base, -1);
        addInto(adj.cost, first.cost, -1);
        adj.baseTime = left - first.baseTime;
        adj.time = left - first.time;
        addRemaining(remaining, adj);
        steps[0] = { ...first, base: {}, cost: {}, baseTime: left, time: left };
        pinned = true;
      }
      addRemaining(b.remaining, remaining);
      addRemaining(byWorker[item.worker], remaining);
      addRemaining(total, remaining);
      chains.push({ item, index: slot.index, worker: item.worker, from: slot.level, to: slot.target, steps, remaining, pinned });
    }
  }

  const categories = {} as Record<CategoryId, Bucket>;
  const overall = emptyBucket();
  for (const cat of Object.keys(CATEGORY_GROUPS) as CategoryId[]) {
    const c = emptyBucket();
    for (const g of CATEGORY_GROUPS[cat]) {
      const gb = groups[g];
      if (!gb) continue;
      c.done += gb.done; c.total += gb.total; c.levelsDone += gb.levelsDone; c.levelsTotal += gb.levelsTotal;
      addRemaining(c.remaining, gb.remaining);
    }
    categories[cat] = c;
    if (TIMED_CATEGORIES.includes(cat)) {
      overall.done += c.done; overall.total += c.total;
      overall.levelsDone += c.levelsDone; overall.levelsTotal += c.levelsTotal;
      addRemaining(overall.remaining, c.remaining);
    }
  }

  return { th, groups, categories, overall, chains, walls, total, byWorker, issues };
}

// ---------------------------------------------------------------- per item

export interface ItemStatus {
  item: Item;
  slots: ReturnType<typeof slotsFor>;
  maxAtTH: number;
  absoluteMax: number;
  remaining: Remaining;
  /** Slots not merged. */
  active: number;
  maxed: number;
}

export function itemStatus(state: UserState, item: Item, consumed: Map<string, number>,
                           now: Date, th = state.profile.townHall): ItemStatus {
  const slots = slotsFor(item, state, consumed, th);
  const remaining = emptyRemaining();
  let active = 0;
  let maxed = 0;
  for (const s of slots) {
    if (s.merged) continue;
    active++;
    if (s.level >= s.target) maxed++;
    else addRemaining(remaining, priceSteps(item, s.level, s.target, state.modifiers, now).remaining);
  }
  return { item, slots, maxAtTH: maxLevelAt(item, th), absoluteMax: absoluteMaxLevel(item), remaining, active, maxed };
}

/** What a Town Hall upgrade unlocks: new items, extra slots and higher max levels. */
export interface THPreview {
  th: number;
  townHall: PricedStep | null;
  newItems: Item[];
  moreSlots: { item: Item; from: number; to: number }[];
  higherMax: { item: Item; from: number; to: number }[];
}

export function nextTHPreview(index: GameIndex, state: UserState, now = new Date()): THPreview | null {
  const cur = state.profile.townHall;
  if (cur >= index.maxTH) return null;
  const nextTh = cur + 1;
  const thItem = index.get(TOWN_HALL);
  const thLevel = thItem ? levelInfo(thItem, nextTh) : undefined;
  const preview: THPreview = {
    th: nextTh,
    townHall: thItem && thLevel ? { ...priceLevel(thLevel, 'builder', state.modifiers, now), level: nextTh } : null,
    newItems: [], moreSlots: [], higherMax: [],
  };
  for (const item of index.items) {
    if (item.id === TOWN_HALL || item.kind === 'equipment') continue;
    const c0 = countAt(item, cur), c1 = countAt(item, nextTh);
    const m0 = maxLevelAt(item, cur), m1 = maxLevelAt(item, nextTh);
    if ((c0 === 0 || m0 === 0) && c1 > 0 && m1 > 0) preview.newItems.push(item);
    else {
      if (c1 > c0) preview.moreSlots.push({ item, from: c0, to: c1 });
      if (m1 > m0) preview.higherMax.push({ item, from: m0, to: m1 });
    }
  }
  return preview;
}

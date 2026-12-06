// Resolves the player's village into upgrade slots: instance levels, merges, walls and requirements.

import type { FacilityId, Item } from '../data/types';
import { FACILITY_ITEM, FACILITY_LABEL } from '../data/types';
import { countAt, type GameIndex, levelInfo, maxLevelAt } from '../data/gameIndex';
import type { UserState } from '../state/schema';

export const TOWN_HALL = 'building:town-hall';
export const BUILDERS_HUT = 'building:builders-hut';
export const WALL = 'wall:wall';

/** Number of upgrade slots of an item for this player at a Town Hall level. */
export function slotCount(item: Item, th: number, state: UserState): number {
  if (item.id === BUILDERS_HUT) {
    // Builder's Huts are bought with gems; the 6th builder (B.O.B) has no hut to upgrade.
    return Math.min(countAt(item, th), Math.max(0, Math.min(state.builders.count, 5)));
  }
  if (item.kind === 'equipment') return countAt(item, th) > 0 || state.village.equipment[item.id]?.owned ? 1 : 0;
  return countAt(item, th);
}

/** Current level of every slot (0 = not built / not unlocked), padded to the slot count. */
export function instanceLevels(item: Item, state: UserState, th = state.profile.townHall): number[] {
  if (item.id === TOWN_HALL) return [state.profile.townHall];
  if (item.kind === 'equipment') {
    const e = state.village.equipment[item.id];
    return [e?.owned ? Math.max(1, e.level) : 0];
  }
  const n = slotCount(item, th, state);
  const stored = state.village.instances[item.id] ?? [];
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(Math.max(0, Math.floor(stored[i] ?? 0)));
  return out;
}

export function facilityLevel(index: GameIndex, state: UserState, fac: FacilityId): number {
  if (fac === 'townHall') return state.profile.townHall;
  const item = index.get(FACILITY_ITEM[fac]);
  if (!item) return 0;
  return Math.max(0, ...instanceLevels(item, state));
}

/**
 * How many instances of each item have been consumed by merges (Multi-Archer Tower, Ricochet Cannon,
 * Multi-Gear Tower, Super Wizard Tower, Firecracker Tower, Town Hall 17 absorbing the Eagle Artillery).
 * A merged building at or above the merge level consumes its sources; gear-ups consumed with a
 * geared-up source are counted against the gear-up item too.
 */
export function consumedCounts(index: GameIndex, state: UserState): Map<string, number> {
  const out = new Map<string, number>();
  const add = (id: string, n: number) => out.set(id, (out.get(id) ?? 0) + n);
  for (const item of index.items) {
    const mergeLevels = item.levels.filter((l) => l.consumes?.length);
    if (!mergeLevels.length) continue;
    const levels = instanceLevels(item, state);
    for (const ml of mergeLevels) {
      const built = levels.filter((lv) => lv >= ml.level).length;
      if (!built) continue;
      for (const src of ml.consumes!) {
        add(src.item, built);
        if (src.gearedUp) {
          const gear = index.gearUpOf.get(src.item);
          if (gear) add(gear.id, built);
        }
      }
    }
  }
  return out;
}

export interface Slot {
  item: Item;
  index: number;
  level: number;
  /** Target level for the chosen Town Hall (never below the current level). */
  target: number;
  /** The slot was used up by a merge: it counts as complete and cannot be upgraded. */
  merged: boolean;
  /** The stored level is above what the Town Hall allows (likely an input error). */
  aboveMax: boolean;
}

export function slotsFor(item: Item, state: UserState, consumed: Map<string, number>, th = state.profile.townHall,
                         targetOverride?: number): Slot[] {
  const levels = instanceLevels(item, state, th);
  const mergedN = Math.min(levels.length, consumed.get(item.id) ?? 0);
  const max = targetOverride ?? (item.id === TOWN_HALL ? state.profile.townHall : maxLevelAt(item, th));
  return levels.map((level, i) => {
    const merged = i >= levels.length - mergedN;
    return {
      item, index: i, level,
      target: merged ? level : Math.max(level, max),
      merged,
      aboveMax: !merged && level > max,
    };
  });
}

// ---------------------------------------------------------------- walls

export interface WallBand { level: number; count: number }

/** Wall pieces per level, including unbuilt pieces as level 0. */
export function wallPieces(item: Item, state: UserState, th = state.profile.townHall): WallBand[] {
  const total = countAt(item, th);
  const bands: WallBand[] = [];
  let placed = 0;
  for (const [k, v] of Object.entries(state.village.walls)) {
    const level = Number(k);
    const count = Math.max(0, Math.floor(v));
    if (!count || !(level >= 1)) continue;
    bands.push({ level, count });
    placed += count;
  }
  if (placed < total) bands.push({ level: 0, count: total - placed });
  return bands.sort((a, b) => b.level - a.level);
}

export interface WallMove { from: number; to: number; count: number }

/**
 * Target level for every wall piece. Level caps (only 150 walls can reach level 20) are applied to
 * the highest pieces first; the others stop one level below the capped level.
 */
export function wallTargets(item: Item, bands: WallBand[], th: number): WallMove[] {
  const max = maxLevelAt(item, th);
  const cap = item.levelCaps?.find((c) => c.level <= max);
  let capLeft = cap ? cap.maxInstances : Infinity;
  const moves: WallMove[] = [];
  for (const band of [...bands].sort((a, b) => b.level - a.level)) {
    let count = band.count;
    if (cap && max >= cap.level) {
      const atTop = Math.min(count, capLeft);
      capLeft -= atTop;
      if (atTop) moves.push({ from: band.level, to: Math.max(band.level, max), count: atTop });
      count -= atTop;
      if (count) moves.push({ from: band.level, to: Math.max(band.level, cap.level - 1), count });
    } else {
      moves.push({ from: band.level, to: Math.max(band.level, max), count });
    }
  }
  return moves;
}

// ---------------------------------------------------------------- requirements

/**
 * Why `slot` cannot be upgraded to `toLevel` right now. An empty list means it can.
 * Checks: Town Hall, facility level (Laboratory, Pet House, Blacksmith, Hero Hall, production buildings),
 * gear-up prerequisites and merge sources.
 */
export function blockers(index: GameIndex, state: UserState, item: Item, toLevel: number,
                         consumed?: Map<string, number>): string[] {
  const out: string[] = [];
  const lv = levelInfo(item, toLevel);
  if (!lv) return [`${item.name} has no level ${toLevel}`];
  if (item.id === TOWN_HALL) {
    if (toLevel !== state.profile.townHall + 1) out.push(`Town Hall upgrades one level at a time`);
    return out;
  }
  if (lv.th > state.profile.townHall) out.push(`Needs Town Hall ${lv.th}`);
  if (lv.req) {
    const have = facilityLevel(index, state, lv.req.facility);
    if (have < lv.req.level) out.push(`Needs ${FACILITY_LABEL[lv.req.facility]} ${lv.req.level} (you have ${have})`);
  }
  if (toLevel === 1 && item.prereq) {
    const src = index.get(item.prereq.item);
    const best = src ? Math.max(0, ...instanceLevels(src, state)) : 0;
    if (best < item.prereq.level) out.push(`Needs ${src?.name ?? item.prereq.item} level ${item.prereq.level}`);
  }
  if (lv.consumes?.length) {
    const used = consumed ?? consumedCounts(index, state);
    const need = new Map<string, { level: number; n: number }>();
    for (const c of lv.consumes) {
      const cur = need.get(c.item);
      need.set(c.item, { level: c.level, n: (cur?.n ?? 0) + 1 });
    }
    for (const [id, { level, n }] of need) {
      const src = index.get(id);
      if (!src) continue;
      const levels = instanceLevels(src, state);
      const free = levels.slice(0, levels.length - Math.min(levels.length, used.get(id) ?? 0));
      const ready = free.filter((l) => l >= level).length;
      if (ready < n) out.push(`Needs ${n} × ${src.name} at level ${level} to merge (ready: ${ready})`);
    }
  }
  return out;
}

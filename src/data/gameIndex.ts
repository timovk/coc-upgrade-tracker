// Lookup structure over the game data, plus the level rules every screen relies on.

import type { FacilityId, GameData, Item, ItemKind, Level } from './types';
import { FACILITY_ITEM } from './types';

export class GameIndex {
  readonly data: GameData;
  readonly items: Item[];
  readonly maxTH: number;
  private readonly byId = new Map<string, Item>();
  /** Building id → its gear-up item. */
  readonly gearUpOf = new Map<string, Item>();

  constructor(data: GameData) {
    this.data = data;
    this.items = data.items;
    this.maxTH = data.meta.maxTownHall;
    for (const item of data.items) {
      this.byId.set(item.id, item);
      if (item.kind === 'gearUp' && item.prereq) this.gearUpOf.set(item.prereq.item, item);
    }
  }

  get(id: string): Item | undefined {
    return this.byId.get(id);
  }

  item(id: string): Item {
    const it = this.byId.get(id);
    if (!it) throw new Error(`Unknown item ${id}`);
    return it;
  }

  has(id: string): boolean {
    return this.byId.has(id);
  }

  ofKind(...kinds: ItemKind[]): Item[] {
    return this.items.filter((i) => kinds.includes(i.kind));
  }

  ofGroup(...groups: string[]): Item[] {
    return this.items.filter((i) => groups.includes(i.group));
  }

  facilityItem(fac: FacilityId): Item | undefined {
    return this.byId.get(FACILITY_ITEM[fac]);
  }

  /** Town Hall needed to build/upgrade a facility to `level` (facilities[fac][level-1]). */
  facilityTH(fac: FacilityId, level: number): number | undefined {
    return this.data.facilities[fac]?.[level - 1];
  }
}

export function clampTH(th: number, maxTH: number): number {
  return Math.min(maxTH, Math.max(1, Math.round(th)));
}

/** Number of instances allowed at a Town Hall level. */
export function countAt(item: Item, th: number): number {
  if (th < 1) return 0;
  const i = Math.min(th, item.countByTH.length) - 1;
  return item.countByTH[i] ?? 0;
}

export function levelInfo(item: Item, level: number): Level | undefined {
  const lv = item.levels[level - 1];
  return lv && lv.level === level ? lv : item.levels.find((l) => l.level === level);
}

/** Highest level reachable at a Town Hall level: levels are taken in order until one needs a higher TH. */
export function maxLevelAt(item: Item, th: number): number {
  let max = 0;
  for (const lv of item.levels) {
    if (lv.th > th) break;
    max = lv.level;
  }
  return max;
}

export function absoluteMaxLevel(item: Item): number {
  return item.levels.length ? item.levels[item.levels.length - 1].level : 0;
}

/** First Town Hall at which the item can exist (level 1 available and a slot exists). */
export function unlockTH(item: Item): number | null {
  const first = item.levels[0];
  if (!first) return null;
  for (let th = first.th; th <= item.countByTH.length; th++) {
    if (countAt(item, th) > 0) return th;
  }
  return null;
}

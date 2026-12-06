// Pure state transitions. Every function returns a new UserState and never mutates its input.

import type { Item, Worker } from '../data/types';
import { countAt, type GameIndex, maxLevelAt } from '../data/gameIndex';
import type { OngoingUpgrade, QueueEntry, UserState } from './schema';
import { newId } from './migrations';
import { BUILDERS_HUT, TOWN_HALL, WALL } from '../engine/village';

export function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function touched(s: UserState, now = new Date()): UserState {
  s.updatedAt = now.toISOString();
  return s;
}

export function setInstanceLevel(state: UserState, itemId: string, index: number, level: number): UserState {
  const s = clone(state);
  if (itemId === TOWN_HALL) {
    s.profile.townHall = Math.max(1, Math.floor(level));
    return touched(s);
  }
  const arr = [...(s.village.instances[itemId] ?? [])];
  while (arr.length <= index) arr.push(0);
  arr[index] = Math.max(0, Math.floor(level));
  s.village.instances[itemId] = arr;
  return touched(s);
}

export function setAllInstances(state: UserState, itemId: string, levels: number[]): UserState {
  const s = clone(state);
  s.village.instances[itemId] = levels.map((l) => Math.max(0, Math.floor(l)));
  return touched(s);
}

export function setWalls(state: UserState, walls: Record<string, number>): UserState {
  const s = clone(state);
  s.village.walls = {};
  for (const [k, v] of Object.entries(walls)) if (v > 0 && Number(k) >= 1) s.village.walls[k] = Math.floor(v);
  return touched(s);
}

export function setEquipment(state: UserState, id: string, value: { owned: boolean; level: number }): UserState {
  const s = clone(state);
  s.village.equipment[id] = { owned: value.owned, level: value.owned ? Math.max(1, Math.floor(value.level)) : 0 };
  return touched(s);
}

export function update(state: UserState, fn: (s: UserState) => void): UserState {
  const s = clone(state);
  fn(s);
  return touched(s);
}

/**
 * Fill every level at once, for a quick start: `th` = everything at max for that Town Hall
 * (use the current TH for a maxed base, the previous TH for a fresh upgrade), `zero` = nothing built.
 * Common equipment available at the Town Hall is marked owned; event equipment is left untouched.
 */
export function fillVillage(index: GameIndex, state: UserState, mode: { th: number } | 'zero'): UserState {
  const s = clone(state);
  const th = s.profile.townHall;
  for (const item of index.items) {
    if (item.id === TOWN_HALL) continue;
    if (item.id === WALL) {
      if (mode === 'zero') s.village.walls = {};
      else {
        const total = countAt(item, th);
        const lv = maxLevelAt(item, mode.th);
        const cap = item.levelCaps?.find((c) => c.level === lv);
        s.village.walls = {};
        if (lv > 0 && total > 0) {
          if (cap && total > cap.maxInstances) {
            s.village.walls[String(lv)] = cap.maxInstances;
            s.village.walls[String(lv - 1)] = total - cap.maxInstances;
          } else s.village.walls[String(lv)] = total;
        }
      }
      continue;
    }
    if (item.kind === 'equipment') {
      if (mode === 'zero') { delete s.village.equipment[item.id]; continue; }
      const max = maxLevelAt(item, mode.th);
      const existing = s.village.equipment[item.id];
      if (!item.claimable && countAt(item, th) > 0 && max > 0) s.village.equipment[item.id] = { owned: true, level: max };
      else if (existing?.owned) existing.level = Math.max(1, max);
      continue;
    }
    const n = item.id === BUILDERS_HUT ? Math.min(countAt(item, th), s.builders.count, 5) : countAt(item, th);
    const lv = mode === 'zero' ? 0 : maxLevelAt(item, mode.th);
    s.village.instances[item.id] = Array.from({ length: n }, () => lv);
  }
  return touched(s);
}

// ---------------------------------------------------------------- queue

export function addToQueue(state: UserState, e: Omit<QueueEntry, 'id' | 'status' | 'addedAt'>, now = new Date()): UserState {
  const s = clone(state);
  s.queue.push({ ...e, id: newId('q'), status: 'planned', addedAt: now.toISOString() });
  return touched(s, now);
}

export function removeFromQueue(state: UserState, id: string): UserState {
  const s = clone(state);
  s.queue = s.queue.filter((q) => q.id !== id);
  return touched(s);
}

export function moveInQueue(state: UserState, id: string, toIndex: number): UserState {
  const s = clone(state);
  const planned = s.queue.filter((q) => q.status === 'planned');
  const done = s.queue.filter((q) => q.status === 'done');
  const from = planned.findIndex((q) => q.id === id);
  if (from < 0) return state;
  const [entry] = planned.splice(from, 1);
  planned.splice(Math.max(0, Math.min(planned.length, toIndex)), 0, entry);
  s.queue = [...planned, ...done];
  return touched(s);
}

/** Move wall pieces between levels. Returns how many pieces were actually moved. */
function moveWalls(s: UserState, from: number, to: number, count: number, total: number): number {
  const walls = s.village.walls;
  let available: number;
  if (from === 0) {
    const placed = Object.values(walls).reduce((a, b) => a + b, 0);
    available = Math.max(0, total - placed);
  } else available = walls[String(from)] ?? 0;
  const n = Math.min(count, available);
  if (n <= 0) return 0;
  if (from > 0) {
    walls[String(from)] = available - n;
    if (!walls[String(from)]) delete walls[String(from)];
  }
  walls[String(to)] = (walls[String(to)] ?? 0) + n;
  return n;
}

export interface ApplyResult { state: UserState; message: string | null }

/** Mark a queue entry done: the village levels are raised to the entry's target. */
export function markQueueDone(index: GameIndex, state: UserState, id: string, now = new Date()): ApplyResult {
  const s = clone(state);
  const entry = s.queue.find((q) => q.id === id);
  if (!entry || entry.status === 'done') return { state, message: null };
  const item = index.get(entry.itemId);
  let message: string | null = null;
  if (item) message = applyLevel(s, item, entry.instance, entry.fromLevel, entry.toLevel, entry.count ?? 1);
  entry.status = 'done';
  entry.doneAt = now.toISOString();
  s.ongoing = s.ongoing.filter((o) => !(o.itemId === entry.itemId && o.instance === entry.instance && o.toLevel <= entry.toLevel));
  return { state: touched(s, now), message };
}

function applyLevel(s: UserState, item: Item, instance: number, from: number, to: number, count: number): string | null {
  if (item.id === WALL) {
    const moved = moveWalls(s, from, to, count, countAt(item, s.profile.townHall));
    return moved < count ? `Only ${moved} of ${count} wall pieces were at level ${from}.` : null;
  }
  if (item.id === TOWN_HALL) {
    s.profile.townHall = Math.max(s.profile.townHall, to);
    return null;
  }
  if (item.kind === 'equipment') {
    const e = s.village.equipment[item.id] ?? { owned: true, level: 0 };
    s.village.equipment[item.id] = { owned: true, level: Math.max(e.level, to) };
    return null;
  }
  const arr = [...(s.village.instances[item.id] ?? [])];
  while (arr.length <= instance) arr.push(0);
  arr[instance] = Math.max(arr[instance], to);
  s.village.instances[item.id] = arr;
  return null;
}

export function clearDoneQueue(state: UserState): UserState {
  const s = clone(state);
  s.queue = s.queue.filter((q) => q.status !== 'done');
  return touched(s);
}

// ---------------------------------------------------------------- ongoing upgrades

export function startOngoing(state: UserState, o: { itemId: string; instance: number; toLevel: number; worker: Worker; finishesAt: Date }): UserState {
  const s = clone(state);
  s.ongoing = s.ongoing.filter((x) => !(x.itemId === o.itemId && x.instance === o.instance));
  const entry: OngoingUpgrade = { id: newId('o'), itemId: o.itemId, instance: o.instance, toLevel: o.toLevel, worker: o.worker, finishesAt: o.finishesAt.toISOString() };
  s.ongoing.push(entry);
  return touched(s);
}

export function cancelOngoing(state: UserState, id: string): UserState {
  const s = clone(state);
  s.ongoing = s.ongoing.filter((o) => o.id !== id);
  return touched(s);
}

/** Apply every ongoing upgrade whose finish time has passed (the game finishes them automatically). */
export function completeDueOngoing(index: GameIndex, state: UserState, now = new Date()): { state: UserState; completed: OngoingUpgrade[] } {
  const due = state.ongoing.filter((o) => new Date(o.finishesAt).getTime() <= now.getTime());
  if (!due.length) return { state, completed: [] };
  const s = clone(state);
  for (const o of due) {
    const item = index.get(o.itemId);
    if (item) applyLevel(s, item, o.instance, o.toLevel - 1, o.toLevel, 1);
    // A matching planned queue entry that ends at this level is done too.
    for (const q of s.queue) {
      if (q.status === 'planned' && q.itemId === o.itemId && q.instance === o.instance && q.toLevel <= o.toLevel) {
        q.status = 'done';
        q.doneAt = o.finishesAt;
      }
    }
  }
  const dueIds = new Set(due.map((o) => o.id));
  s.ongoing = s.ongoing.filter((o) => !dueIds.has(o.id));
  return { state: touched(s, now), completed: due };
}

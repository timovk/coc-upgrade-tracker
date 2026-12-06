// Validation and migration of saved or imported state. Anything unexpected is repaired with a
// warning instead of crashing; unknown item ids are kept and reported, never dropped.

import { BALANCE_KEYS, type BalanceKey, createDefaultState, defaultModifiers, type Modifiers, type OngoingUpgrade,
  type QueueEntry, SCHEMA_VERSION, type UnavailableBuilder, type UserState } from './schema';
import type { Worker } from '../data/types';

export interface MigrationResult { state: UserState; warnings: string[] }

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

function num(v: unknown, fallback: number, min = -Infinity, max = Infinity): number {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}
const int = (v: unknown, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER) => Math.round(num(v, fallback, min, max));
const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);
const dateOrNull = (v: unknown): string | null => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null);
const WORKERS: Worker[] = ['builder', 'laboratory', 'petHouse', 'blacksmith'];

let idCounter = 0;
export function newId(prefix = 'id'): string {
  idCounter = (idCounter + 1) % 1e6;
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function balances(v: unknown): Record<BalanceKey, number> {
  const src = isObj(v) ? v : {};
  return Object.fromEntries(BALANCE_KEYS.map((k) => [k, num(src[k], 0, 0)])) as Record<BalanceKey, number>;
}

function pct(v: unknown, fallback = 0): number {
  return num(v, fallback, 0, 100);
}

function modifiers(v: unknown): Modifiers {
  const d = defaultModifiers();
  if (!isObj(v)) return d;
  const gp = isObj(v.goldPass) ? v.goldPass : {};
  const ev = isObj(v.event) ? v.event : {};
  const pe = isObj(v.personal) ? v.personal : {};
  const he = isObj(v.helpers) ? v.helpers : {};
  return {
    goldPass: { active: bool(gp.active, false), builderPct: pct(gp.builderPct, 20), researchPct: pct(gp.researchPct, 20) },
    event: {
      active: bool(ev.active, false), label: str(ev.label),
      builderCostPct: pct(ev.builderCostPct), builderTimePct: pct(ev.builderTimePct),
      researchCostPct: pct(ev.researchCostPct), researchTimePct: pct(ev.researchTimePct),
      until: dateOrNull(ev.until),
    },
    personal: {
      builderCostPct: pct(pe.builderCostPct), builderTimePct: pct(pe.builderTimePct),
      researchCostPct: pct(pe.researchCostPct), researchTimePct: pct(pe.researchTimePct),
    },
    helpers: { builderApprentice: int(he.builderApprentice, 0, 0, 24), labAssistant: int(he.labAssistant, 0, 0, 24) },
  };
}

/**
 * Turn anything (a stored or imported save) into a valid UserState.
 * @param knownItem returns false for item ids the current game data does not know.
 */
export function migrate(raw: unknown, knownItem: (id: string) => boolean = () => true, maxTH = 99): MigrationResult {
  const warnings: string[] = [];
  const def = createDefaultState();
  if (!isObj(raw)) return { state: def, warnings: ['The save is not a JSON object; starting fresh.'] };
  const version = raw.schema;
  if (version !== SCHEMA_VERSION) {
    if (typeof version === 'number' && version > SCHEMA_VERSION) {
      warnings.push(`This save was made by a newer version (schema ${version}). Some data may not load.`);
    } else if (version !== undefined) {
      warnings.push(`Unknown save schema ${String(version)}; loading what can be read.`);
    }
  }

  const profile = isObj(raw.profile) ? raw.profile : {};
  const village = isObj(raw.village) ? raw.village : {};
  const unknown = new Set<string>(Array.isArray(raw.unknownItems) ? raw.unknownItems.filter((x): x is string => typeof x === 'string') : []);

  const instances: Record<string, number[]> = {};
  if (isObj(village.instances)) {
    for (const [id, levels] of Object.entries(village.instances)) {
      if (!Array.isArray(levels)) continue;
      if (!knownItem(id)) unknown.add(id);
      instances[id] = levels.map((l) => int(l, 0, 0, 1000));
    }
  }
  const walls: Record<string, number> = {};
  if (isObj(village.walls)) {
    for (const [lv, n] of Object.entries(village.walls)) {
      const level = int(lv, 0, 0, 1000);
      const count = int(n, 0, 0, 10000);
      if (level >= 1 && count > 0) walls[String(level)] = count;
    }
  }
  const equipment: UserState['village']['equipment'] = {};
  if (isObj(village.equipment)) {
    for (const [id, e] of Object.entries(village.equipment)) {
      if (!isObj(e)) continue;
      if (!knownItem(id)) unknown.add(id);
      equipment[id] = { owned: bool(e.owned, false), level: int(e.level, 0, 0, 1000) };
    }
  }

  const buildersRaw = isObj(raw.builders) ? raw.builders : {};
  const unavailable: UnavailableBuilder[] = Array.isArray(buildersRaw.unavailable)
    ? buildersRaw.unavailable.filter(isObj).map((u) => ({ id: str(u.id) || newId('b'), label: str(u.label), until: dateOrNull(u.until) }))
    : [];

  const ongoing: OngoingUpgrade[] = Array.isArray(raw.ongoing)
    ? raw.ongoing.filter(isObj).flatMap((o) => {
      const finishesAt = dateOrNull(o.finishesAt);
      const itemId = str(o.itemId);
      if (!finishesAt || !itemId) { warnings.push('Dropped an ongoing upgrade without item or finish time.'); return []; }
      if (!knownItem(itemId)) unknown.add(itemId);
      const worker = WORKERS.includes(o.worker as Worker) ? (o.worker as Worker) : 'builder';
      return [{ id: str(o.id) || newId('o'), itemId, instance: int(o.instance, 0), toLevel: int(o.toLevel, 1, 1), worker, finishesAt }];
    })
    : [];

  const queue: QueueEntry[] = Array.isArray(raw.queue)
    ? raw.queue.filter(isObj).flatMap((q) => {
      const itemId = str(q.itemId);
      if (!itemId) return [];
      if (!knownItem(itemId)) unknown.add(itemId);
      const entry: QueueEntry = {
        id: str(q.id) || newId('q'), itemId, instance: int(q.instance, 0),
        fromLevel: int(q.fromLevel, 0), toLevel: int(q.toLevel, 1),
        status: q.status === 'done' ? 'done' : 'planned',
        addedAt: dateOrNull(q.addedAt) ?? new Date().toISOString(),
      };
      if (q.count !== undefined) entry.count = int(q.count, 1, 1, 10000);
      const doneAt = dateOrNull(q.doneAt);
      if (doneAt) entry.doneAt = doneAt;
      return [entry];
    })
    : [];

  const goals = isObj(raw.goals) ? raw.goals : {};
  if (unknown.size) warnings.push(`Kept ${unknown.size} item id(s) the current game data does not know: ${[...unknown].join(', ')}`);

  const state: UserState = {
    schema: SCHEMA_VERSION,
    createdAt: dateOrNull(raw.createdAt) ?? def.createdAt,
    updatedAt: dateOrNull(raw.updatedAt) ?? def.updatedAt,
    profile: {
      playerName: str(profile.playerName).slice(0, 60),
      xpLevel: profile.xpLevel === null || profile.xpLevel === undefined ? null : int(profile.xpLevel, 1, 1, 1000),
      townHall: int(profile.townHall, 1, 1, maxTH),
      setupComplete: bool(profile.setupComplete, false),
    },
    village: { instances, walls, equipment },
    builders: { count: int(buildersRaw.count, 5, 0, 10), unavailable },
    balances: balances(raw.balances),
    income: balances(raw.income),
    modifiers: modifiers(raw.modifiers),
    ongoing,
    queue,
    planningPaused: bool(raw.planningPaused, false),
    pausedUntil: dateOrNull(raw.pausedUntil),
    goals: { maxAllEquipment: bool(goals.maxAllEquipment, true), includeUnownedEquipment: bool(goals.includeUnownedEquipment, false) },
    unknownItems: [...unknown],
  };
  return { state, warnings };
}

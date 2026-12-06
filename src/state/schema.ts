// The player's saved state. Kept separate from game data: base costs are never stored here,
// only the player's levels, balances and modifiers. See docs/SCHEMA.md.

import type { ResourceKey, Worker } from '../data/types';
import { RESOURCE_KEYS } from '../data/types';

export const SCHEMA_VERSION = 1 as const;
export const STORAGE_KEY = 'coc-tracker:v1';
export const SNAPSHOT_KEY = 'coc-tracker:snapshots';

export type BalanceKey = ResourceKey | 'raidMedals';
export const BALANCE_KEYS: BalanceKey[] = [...RESOURCE_KEYS, 'raidMedals'];

export interface Profile {
  playerName: string;
  xpLevel: number | null;
  townHall: number;
  setupComplete: boolean;
}

export interface Village {
  /** Per-instance current level for every building, trap, troop, spell, hero, pet, guardian, gear-up. 0 = not built / not unlocked. */
  instances: Record<string, number[]>;
  /** Wall level → number of wall pieces at that level. */
  walls: Record<string, number>;
  equipment: Record<string, { owned: boolean; level: number }>;
}

export interface UnavailableBuilder { id: string; label: string; until: string | null }

export interface Modifiers {
  goldPass: { active: boolean; builderPct: number; researchPct: number };
  event: {
    active: boolean; label: string;
    builderCostPct: number; builderTimePct: number; researchCostPct: number; researchTimePct: number;
    until: string | null;
  };
  personal: { builderCostPct: number; builderTimePct: number; researchCostPct: number; researchTimePct: number };
  /** Helper levels. Level N saves about N hours per day (the helper works one hour a day at (N+1)× speed). */
  helpers: { builderApprentice: number; labAssistant: number };
}

export interface OngoingUpgrade {
  id: string;
  itemId: string;
  instance: number;
  toLevel: number;
  worker: Worker;
  finishesAt: string;
}

export interface QueueEntry {
  id: string;
  itemId: string;
  /** Instance index; for walls this is unused (0). */
  instance: number;
  fromLevel: number;
  toLevel: number;
  /** Walls only: number of pieces upgraded from fromLevel to toLevel. */
  count?: number;
  status: 'planned' | 'done';
  addedAt: string;
  doneAt?: string;
}

export interface UserState {
  schema: typeof SCHEMA_VERSION;
  createdAt: string;
  updatedAt: string;
  profile: Profile;
  village: Village;
  builders: { count: number; unavailable: UnavailableBuilder[] };
  balances: Record<BalanceKey, number>;
  /** Average income per day. */
  income: Record<BalanceKey, number>;
  modifiers: Modifiers;
  ongoing: OngoingUpgrade[];
  queue: QueueEntry[];
  planningPaused: boolean;
  pausedUntil: string | null;
  goals: { maxAllEquipment: boolean; includeUnownedEquipment: boolean };
  /** Item ids found in an imported save that the current game data does not know. Kept, never dropped. */
  unknownItems: string[];
}

export function zeroBalances(): Record<BalanceKey, number> {
  return Object.fromEntries(BALANCE_KEYS.map((k) => [k, 0])) as Record<BalanceKey, number>;
}

export function defaultModifiers(): Modifiers {
  return {
    goldPass: { active: false, builderPct: 20, researchPct: 20 },
    event: { active: false, label: '', builderCostPct: 0, builderTimePct: 0, researchCostPct: 0, researchTimePct: 0, until: null },
    personal: { builderCostPct: 0, builderTimePct: 0, researchCostPct: 0, researchTimePct: 0 },
    helpers: { builderApprentice: 0, labAssistant: 0 },
  };
}

export function createDefaultState(now: Date = new Date()): UserState {
  const iso = now.toISOString();
  return {
    schema: SCHEMA_VERSION,
    createdAt: iso,
    updatedAt: iso,
    profile: { playerName: '', xpLevel: null, townHall: 1, setupComplete: false },
    village: { instances: {}, walls: {}, equipment: {} },
    builders: { count: 5, unavailable: [] },
    balances: zeroBalances(),
    income: zeroBalances(),
    modifiers: defaultModifiers(),
    ongoing: [],
    queue: [],
    planningPaused: false,
    pausedUntil: null,
    goals: { maxAllEquipment: true, includeUnownedEquipment: false },
    unknownItems: [],
  };
}

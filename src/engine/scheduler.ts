// Worker scheduling: builders work in parallel; the Laboratory and the Pet House each run one
// upgrade at a time; the Blacksmith and walls are instant.

import type { Item, Worker } from '../data/types';
import type { GameIndex } from '../data/gameIndex';
import type { BalanceKey, QueueEntry, UserState } from '../state/schema';
import { type Amounts, addInto } from './amounts';
import { helperFactor } from './modifiers';
import { type Analysis, type PricedStep, priceSteps } from './progress';

export const DAY = 86400;

export interface BuilderSlot { index: number; label: string; freeAt: number; unavailable: boolean }

/** Builders and when each becomes free (seconds from now). Unavailable builders without a date never free up. */
export function builderSlots(state: UserState, now: Date): BuilderSlot[] {
  const n = Math.max(0, Math.floor(state.builders.count));
  const slots: BuilderSlot[] = [];
  for (let i = 0; i < n; i++) slots.push({ index: i, label: `Builder ${i + 1}`, freeAt: 0, unavailable: false });
  state.builders.unavailable.slice(0, n).forEach((u, i) => {
    const slot = slots[n - 1 - i];
    slot.unavailable = true;
    slot.label = u.label || slot.label;
    slot.freeAt = u.until ? Math.max(0, (new Date(u.until).getTime() - now.getTime()) / 1000) : Infinity;
  });
  return slots;
}

export function availableBuilderCount(state: UserState, now: Date): number {
  return builderSlots(state, now).filter((b) => b.freeAt !== Infinity).length;
}

/**
 * Longest-processing-time-first schedule of independent chains over parallel workers.
 * Pinned chains (already running) are placed first. Returns the makespan in seconds.
 */
export function lptMakespan(chains: { duration: number; pinned?: boolean }[], freeAt: number[]): number {
  const work = chains.filter((c) => c.duration > 0);
  if (!work.length) return 0;
  const free = freeAt.filter((f) => f !== Infinity).sort((a, b) => a - b);
  if (!free.length) return Infinity;
  const ordered = [...work].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.duration - a.duration);
  let makespan = 0;
  for (const c of ordered) {
    let best = 0;
    for (let i = 1; i < free.length; i++) if (free[i] < free[best]) best = i;
    free[best] += c.duration;
    makespan = Math.max(makespan, free[best]);
  }
  return makespan;
}

export interface WorkerEstimate {
  builders: number;
  laboratory: number;
  petHouse: number;
  /** Longest of the three: when every timed upgrade could be done with unlimited resources. */
  theoretical: number;
}

/** Time (seconds) each worker type needs to finish the analysed upgrades. */
export function workerEstimate(analysis: Analysis, state: UserState, now: Date): WorkerEstimate {
  const slots = builderSlots(state, now);
  const avail = slots.filter((s) => s.freeAt !== Infinity).length;
  const bFactor = helperFactor(state.modifiers.helpers.builderApprentice, Math.max(1, avail));
  const lFactor = helperFactor(state.modifiers.helpers.labAssistant, 1);
  // Ongoing builder upgrades are pinned chains, so builders start free (except unavailable ones).
  const builderChains = analysis.chains.filter((c) => c.worker === 'builder')
    .map((c) => ({ duration: c.remaining.time / bFactor, pinned: c.pinned }));
  const builders = lptMakespan(builderChains, slots.map((s) => s.freeAt));
  const laboratory = analysis.byWorker.laboratory.time / lFactor;
  const petHouse = analysis.byWorker.petHouse.time;
  return { builders, laboratory, petHouse, theoretical: Math.max(builders, laboratory, petHouse) };
}

// ---------------------------------------------------------------- resources

export type PlanKey = 'gold' | 'elixir' | 'goldOrElixir' | 'darkElixir' | 'shinyOre' | 'glowyOre' | 'starryOre';

export interface ResourceLine {
  key: PlanKey;
  need: number;
  have: number;
  shortfall: number;
  income: number;
  /** Days of income needed to cover the shortfall (0 if covered, Infinity without income). */
  days: number;
}

function daysFor(short: number, perDay: number): number {
  if (short <= 0) return 0;
  return perDay > 0 ? short / perDay : Infinity;
}

/**
 * Compare a total cost with balances and daily income. The Gold-or-Elixir part (walls) is covered by
 * whatever Gold and Elixir is left after the fixed Gold and Elixir costs.
 */
export function resourceForecast(need: Amounts, balances: Record<BalanceKey, number>, income: Record<BalanceKey, number>): ResourceLine[] {
  const lines: ResourceLine[] = [];
  const simple = (key: 'gold' | 'elixir' | 'darkElixir' | 'shinyOre' | 'glowyOre' | 'starryOre') => {
    const n = need[key] ?? 0, have = balances[key] ?? 0, inc = income[key] ?? 0;
    const shortfall = Math.max(0, n - have);
    lines.push({ key, need: n, have, shortfall, income: inc, days: daysFor(shortfall, inc) });
  };
  simple('gold');
  simple('elixir');
  const flex = need.goldOrElixir ?? 0;
  if (flex > 0) {
    const g = need.gold ?? 0, e = need.elixir ?? 0;
    const have = Math.max(0, (balances.gold ?? 0) - g) + Math.max(0, (balances.elixir ?? 0) - e);
    const inc = (income.gold ?? 0) + (income.elixir ?? 0);
    const combinedShort = Math.max(0, g + e + flex - (balances.gold ?? 0) - (balances.elixir ?? 0));
    const days = Math.max(lines[0].days, lines[1].days, daysFor(combinedShort, inc));
    lines.push({ key: 'goldOrElixir', need: flex, have, shortfall: Math.max(0, flex - have), income: inc, days });
  }
  simple('darkElixir');
  simple('shinyOre');
  simple('glowyOre');
  simple('starryOre');
  return lines;
}

// ---------------------------------------------------------------- queue

export interface QueueJob {
  entry: QueueEntry;
  item: Item | undefined;
  worker: Worker;
  steps: PricedStep[];
  count: number;
  cost: Amounts;
  baseCost: Amounts;
  /** Effective duration after boosts and helpers (seconds). */
  duration: number;
}

export interface ScheduledEntry {
  entryId: string;
  job: QueueJob;
  start: number;
  end: number;
  builder: number | null;
  waitedFor: 'resources' | 'worker' | 'previous level' | null;
  problem: string | null;
}

export interface QueueSchedule {
  entries: ScheduledEntry[];
  /** Upgrades already running, with the builder they occupy. */
  running: { ongoingId: string; worker: Worker; builder: number | null; end: number }[];
  /** Seconds from now when the last planned entry finishes (0 for an empty queue). */
  finish: number;
  paused: boolean;
  startOffset: number;
  totalCost: Amounts;
  realistic: boolean;
}

export function buildQueueJobs(index: GameIndex, state: UserState, now: Date): QueueJob[] {
  const avail = Math.max(1, availableBuilderCount(state, now));
  const bFactor = helperFactor(state.modifiers.helpers.builderApprentice, avail);
  const lFactor = helperFactor(state.modifiers.helpers.labAssistant, 1);
  return state.queue.filter((e) => e.status === 'planned').map((entry) => {
    const item = index.get(entry.itemId);
    if (!item) return { entry, item, worker: 'builder' as Worker, steps: [], count: 0, cost: {}, baseCost: {}, duration: 0 };
    const count = item.kind === 'wall' ? Math.max(1, entry.count ?? 1) : 1;
    const { steps, remaining } = priceSteps(item, entry.fromLevel, entry.toLevel, state.modifiers, now);
    const cost = addInto({}, remaining.cost, count);
    const baseCost = addInto({}, remaining.base, count);
    let duration = remaining.time * (item.kind === 'wall' ? 0 : 1);
    if (item.worker === 'builder') duration /= bFactor;
    if (item.worker === 'laboratory') duration /= lFactor;
    return { entry, item, worker: item.worker, steps, count, cost, baseCost, duration };
  });
}

/**
 * List scheduling in queue order: each entry goes to the first free worker of its kind, after the
 * previous level of the same instance. In realistic mode an entry also waits until balances plus
 * daily income cover it; resources are spent in queue order.
 */
export function scheduleQueue(index: GameIndex, state: UserState, now: Date, realistic: boolean): QueueSchedule {
  const jobs = buildQueueJobs(index, state, now);
  const slots = builderSlots(state, now);
  const builderFree = slots.map((s) => s.freeAt);
  let labFree = 0;
  let petFree = 0;
  const chainEnd = new Map<string, number>();
  const nowMs = now.getTime();

  // Ongoing upgrades occupy workers and block their instance until they finish.
  const running: QueueSchedule['running'] = [];
  for (const og of state.ongoing) {
    const left = Math.max(0, (new Date(og.finishesAt).getTime() - nowMs) / 1000);
    chainEnd.set(`${og.itemId}#${og.instance}`, left);
    let builder: number | null = null;
    if (og.worker === 'laboratory') labFree = Math.max(labFree, left);
    else if (og.worker === 'petHouse') petFree = Math.max(petFree, left);
    else if (og.worker === 'builder') {
      let best = -1;
      for (let i = 0; i < builderFree.length; i++) {
        if (builderFree[i] === Infinity) continue;
        if (best < 0 || builderFree[i] < builderFree[best]) best = i;
      }
      if (best >= 0) { builderFree[best] = Math.max(builderFree[best], left); builder = best; }
    }
    running.push({ ongoingId: og.id, worker: og.worker, builder, end: left });
  }

  let startOffset = 0;
  const paused = state.planningPaused;
  if (paused) {
    const until = state.pausedUntil ? (new Date(state.pausedUntil).getTime() - nowMs) / 1000 : Infinity;
    startOffset = Math.max(0, until);
  }

  const spent: Record<string, number> = {};
  let resourceGate = 0;
  const totalCost: Amounts = {};
  const entries: ScheduledEntry[] = [];
  let finish = 0;

  for (const job of jobs) {
    const base: ScheduledEntry = { entryId: job.entry.id, job, start: Infinity, end: Infinity, builder: null, waitedFor: null, problem: null };
    if (!job.item) { entries.push({ ...base, problem: 'Unknown item (not in the current game data)' }); continue; }
    if (job.entry.toLevel <= job.entry.fromLevel || !job.steps.length) {
      entries.push({ ...base, problem: 'Nothing to upgrade (already at this level?)' }); continue;
    }
    addInto(totalCost, job.cost);
    const key = `${job.entry.itemId}#${job.entry.instance}`;
    const chainReady = job.item.kind === 'wall' ? 0 : chainEnd.get(key) ?? 0;
    let ready = Math.max(startOffset, chainReady);
    let waitedFor: ScheduledEntry['waitedFor'] = chainReady > startOffset ? 'previous level' : null;

    if (realistic) {
      const t = Math.max(resourceGate, resourceReadyTime(job.cost, spent, state));
      resourceGate = t;
      if (t > ready) { ready = t; waitedFor = 'resources'; }
      spend(job.cost, spent, state, t);
    }

    let start = ready;
    let builder: number | null = null;
    if (job.duration > 0 && job.worker === 'builder') {
      let best = -1;
      for (let i = 0; i < builderFree.length; i++) {
        if (builderFree[i] === Infinity) continue;
        if (best < 0 || builderFree[i] < builderFree[best]) best = i;
      }
      if (best < 0) { entries.push({ ...base, problem: 'No builder available' }); continue; }
      if (builderFree[best] > start) { start = builderFree[best]; waitedFor = 'worker'; }
      builder = best;
      builderFree[best] = start + job.duration;
    } else if (job.duration > 0 && job.worker === 'laboratory') {
      if (labFree > start) { start = labFree; waitedFor = 'worker'; }
      labFree = start + job.duration;
    } else if (job.duration > 0 && job.worker === 'petHouse') {
      if (petFree > start) { start = petFree; waitedFor = 'worker'; }
      petFree = start + job.duration;
    }
    const end = start + job.duration;
    if (job.item.kind !== 'wall') chainEnd.set(key, end);
    finish = Math.max(finish, end);
    entries.push({ ...base, start, end, builder, waitedFor });
  }
  return { entries, running, finish, paused, startOffset, totalCost, realistic };
}

const SIMPLE_KEYS = ['darkElixir', 'shinyOre', 'glowyOre', 'starryOre'] as const;

/** Earliest time (s) at which balance + income − already spent covers `cost`. */
function resourceReadyTime(cost: Amounts, spent: Record<string, number>, state: UserState): number {
  let t = 0;
  const at = (need: number, bal: number, perDay: number) => {
    if (need <= bal) return 0;
    return perDay > 0 ? ((need - bal) / perDay) * DAY : Infinity;
  };
  for (const k of SIMPLE_KEYS) {
    const c = cost[k] ?? 0;
    if (!c) continue;
    t = Math.max(t, at((spent[k] ?? 0) + c, state.balances[k] ?? 0, state.income[k] ?? 0));
  }
  const g = cost.gold ?? 0, e = cost.elixir ?? 0, f = cost.goldOrElixir ?? 0;
  if (g) t = Math.max(t, at((spent.gold ?? 0) + g, state.balances.gold, state.income.gold));
  if (e) t = Math.max(t, at((spent.elixir ?? 0) + e, state.balances.elixir, state.income.elixir));
  if (f) {
    t = Math.max(t, at((spent.gold ?? 0) + (spent.elixir ?? 0) + g + e + f,
      state.balances.gold + state.balances.elixir, state.income.gold + state.income.elixir));
  }
  return t;
}

/** Record spending at time t. The Gold-or-Elixir part is paid from whichever has more left. */
function spend(cost: Amounts, spent: Record<string, number>, state: UserState, t: number) {
  for (const k of SIMPLE_KEYS) if (cost[k]) spent[k] = (spent[k] ?? 0) + cost[k]!;
  if (cost.gold) spent.gold = (spent.gold ?? 0) + cost.gold;
  if (cost.elixir) spent.elixir = (spent.elixir ?? 0) + cost.elixir;
  let f = cost.goldOrElixir ?? 0;
  if (!f) return;
  const days = Number.isFinite(t) ? t / DAY : 0;
  const leftG = state.balances.gold + state.income.gold * days - (spent.gold ?? 0);
  const leftE = state.balances.elixir + state.income.elixir * days - (spent.elixir ?? 0);
  const first = leftG >= leftE ? 'gold' : 'elixir';
  const second = first === 'gold' ? 'elixir' : 'gold';
  const fromFirst = Math.min(f, Math.max(0, first === 'gold' ? leftG : leftE));
  spent[first] = (spent[first] ?? 0) + fromFirst;
  f -= fromFirst;
  spent[second] = (spent[second] ?? 0) + f;
}

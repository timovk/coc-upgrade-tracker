// Cost and time modifiers. Base data is never changed: every function returns a new value.
//
// Layering (docs/DATA_STRATEGY.md): base → event → Gold Pass → personal.
// Gold Pass rounding follows the game (Clash of Clans wiki, "Season Challenges", Builder and Research Boosts):
//   * costs are reduced by the percentage, fractions rounded UP;
//   * times under 30 minutes are reduced exactly, fractional seconds rounded UP;
//   * times from 30 minutes to 1 day (inclusive) are rounded DOWN to 10 minutes;
//   * times over 1 day are rounded DOWN to the hour.
// The Builder Boost covers everything a builder upgrades (buildings, traps, walls, heroes, guardians, gear-ups).
// The Research Boost covers the Laboratory and the Pet House. Hero Equipment (Ore) is never discounted.
// The game does not document rounding for events or other reductions: those are applied exactly
// (costs and seconds rounded up) and labelled as estimates in the UI.

import type { Level, Worker } from '../data/types';
import type { Modifiers } from '../state/schema';
import { defaultModifiers } from '../state/schema';
import { type Amounts, levelAmounts, mapAmounts } from './amounts';

export type BoostCategory = 'builder' | 'research' | 'none';

export function boostCategory(worker: Worker): BoostCategory {
  if (worker === 'builder') return 'builder';
  if (worker === 'laboratory' || worker === 'petHouse') return 'research';
  return 'none';
}

const EPS = 1e-7;

function clampPct(pct: number): number {
  if (!Number.isFinite(pct)) return 0;
  return Math.min(100, Math.max(0, pct));
}

/** Reduce a cost by pct, rounding fractions up (game rule for Gold Pass boosts). */
export function reduceCost(amount: number, pct: number): number {
  const p = clampPct(pct);
  if (p === 0 || amount <= 0) return amount;
  return Math.max(0, Math.ceil((amount * (100 - p)) / 100 - EPS));
}

/** Gold Pass time reduction with the game's rounding bands. */
export function goldPassTime(seconds: number, pct: number): number {
  const p = clampPct(pct);
  if (p === 0 || seconds <= 0) return seconds;
  const t = (seconds * (100 - p)) / 100;
  if (seconds < 30 * 60) return Math.max(0, Math.ceil(t - EPS));
  if (seconds <= 86400) return Math.floor(t / 600 + EPS) * 600;
  return Math.floor(t / 3600 + EPS) * 3600;
}

/** Exact percentage reduction of a time (used for events and custom reductions). */
export function reduceTimeExact(seconds: number, pct: number): number {
  const p = clampPct(pct);
  if (p === 0 || seconds <= 0) return seconds;
  return Math.max(0, Math.ceil((seconds * (100 - p)) / 100 - EPS));
}

export interface ActivePercents {
  eventCost: number; eventTime: number;
  goldPass: number;
  personalCost: number; personalTime: number;
}

export function activePercents(mods: Modifiers, cat: BoostCategory, now: Date): ActivePercents {
  const none: ActivePercents = { eventCost: 0, eventTime: 0, goldPass: 0, personalCost: 0, personalTime: 0 };
  if (cat === 'none') return none;
  const ev = mods.event;
  const eventLive = ev.active && (!ev.until || new Date(ev.until).getTime() > now.getTime());
  const b = cat === 'builder';
  return {
    eventCost: eventLive ? (b ? ev.builderCostPct : ev.researchCostPct) : 0,
    eventTime: eventLive ? (b ? ev.builderTimePct : ev.researchTimePct) : 0,
    goldPass: mods.goldPass.active ? (b ? mods.goldPass.builderPct : mods.goldPass.researchPct) : 0,
    personalCost: b ? mods.personal.builderCostPct : mods.personal.researchCostPct,
    personalTime: b ? mods.personal.builderTimePct : mods.personal.researchTimePct,
  };
}

export function applyCostPercents(amount: number, p: ActivePercents): number {
  let v = reduceCost(amount, p.eventCost);
  v = reduceCost(v, p.goldPass);
  return reduceCost(v, p.personalCost);
}

export function applyTimePercents(seconds: number, p: ActivePercents): number {
  let v = reduceTimeExact(seconds, p.eventTime);
  v = goldPassTime(v, p.goldPass);
  return reduceTimeExact(v, p.personalTime);
}

export interface StepPrice {
  base: Amounts;
  cost: Amounts;
  baseTime: number;
  time: number;
}

/** Base and effective price of reaching `level`. */
export function priceLevel(level: Level, worker: Worker, mods: Modifiers, now: Date): StepPrice {
  const base = levelAmounts(level);
  const p = activePercents(mods, boostCategory(worker), now);
  return {
    base,
    cost: mapAmounts(base, (v) => applyCostPercents(v, p)),
    baseTime: level.time,
    time: applyTimePercents(level.time, p),
  };
}

export type ScenarioId = 'none' | 'goldPass' | 'mine';

export const SCENARIO_LABEL: Record<ScenarioId, string> = {
  none: 'No boosts',
  goldPass: 'Gold Pass 20%',
  mine: 'My configuration',
};

/** Modifier sets for the comparison scenarios. "mine" is the player's own configuration. */
export function scenarioModifiers(id: ScenarioId, mine: Modifiers): Modifiers {
  if (id === 'mine') return mine;
  const m = defaultModifiers();
  if (id === 'goldPass') m.goldPass = { active: true, builderPct: 20, researchPct: 20 };
  return m;
}

/**
 * Speed factor of a helper that saves `level` hours per day, spread over `parallel` workers.
 * Estimate: assumes the helper is used every day.
 */
export function helperFactor(level: number, parallel = 1): number {
  if (!(level > 0) || !(parallel > 0)) return 1;
  return 1 + level / (24 * parallel);
}

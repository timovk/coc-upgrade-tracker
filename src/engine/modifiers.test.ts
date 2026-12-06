import { describe, expect, it } from 'vitest';
import { defaultModifiers } from '../state/schema';
import { activePercents, boostCategory, goldPassTime, helperFactor, priceLevel, reduceCost, reduceTimeExact, scenarioModifiers } from './modifiers';
import { level } from '../test/fixtures';

const MIN = 60, H = 3600, D = 86400;

describe('Gold Pass rounding (examples from the game wiki)', () => {
  it('under 30 minutes: exact, e.g. a 20 minute upgrade takes 16 minutes with 20%', () => {
    expect(goldPassTime(20 * MIN, 20)).toBe(16 * MIN);
  });
  it('under 30 minutes: fractional seconds round up', () => {
    expect(goldPassTime(25, 10)).toBe(23); // 22.5 → 23
    expect(goldPassTime(29 * MIN, 10)).toBe(1566); // 1566 exactly
  });
  it('30 minutes to 1 day: rounds down to 10 minutes, e.g. 1 day with 10% → 21h 30m', () => {
    expect(goldPassTime(D, 10)).toBe(21 * H + 30 * MIN);
    expect(goldPassTime(30 * MIN, 20)).toBe(20 * MIN); // 24m → 20m
    expect(goldPassTime(30 * MIN, 0)).toBe(30 * MIN);
  });
  it('over 1 day: rounds down to the hour, e.g. 4 days with 20% → 76 hours', () => {
    expect(goldPassTime(4 * D, 20)).toBe(76 * H);
    expect(goldPassTime(D + H, 15)).toBe(21 * H); // 21.25h → 21h
  });
  it('costs round fractions up', () => {
    expect(reduceCost(1000, 20)).toBe(800);
    expect(reduceCost(1001, 20)).toBe(801); // 800.8 → 801
    expect(reduceCost(7, 15)).toBe(6);
    expect(reduceCost(30_000_000, 20)).toBe(24_000_000);
    expect(reduceCost(5, 0)).toBe(5);
  });
  it('guards against bad percentages', () => {
    expect(reduceCost(1000, NaN)).toBe(1000);
    expect(reduceCost(1000, 150)).toBe(0);
    expect(reduceTimeExact(100, -5)).toBe(100);
  });
});

describe('categories and layering', () => {
  it('maps workers to boost categories', () => {
    expect(boostCategory('builder')).toBe('builder');
    expect(boostCategory('laboratory')).toBe('research');
    expect(boostCategory('petHouse')).toBe('research');
    expect(boostCategory('blacksmith')).toBe('none');
  });

  it('never changes the base value and keeps it next to the effective one', () => {
    const lv = level(5, 10, { gold: 1_000_000 }, 4 * D);
    const mods = defaultModifiers();
    mods.goldPass = { active: true, builderPct: 20, researchPct: 10 };
    const p = priceLevel(lv, 'builder', mods, new Date());
    expect(p.base).toEqual({ gold: 1_000_000 });
    expect(p.cost).toEqual({ gold: 800_000 });
    expect(p.baseTime).toBe(4 * D);
    expect(p.time).toBe(76 * H);
    expect(lv.cost).toEqual({ gold: 1_000_000 });
  });

  it('uses the research boost for the Laboratory and nothing for equipment', () => {
    const mods = defaultModifiers();
    mods.goldPass = { active: true, builderPct: 20, researchPct: 10 };
    expect(priceLevel(level(2, 5, { elixir: 1000 }, D), 'laboratory', mods, new Date()).cost).toEqual({ elixir: 900 });
    expect(priceLevel(level(2, 5, { shinyOre: 120 }, 0), 'blacksmith', mods, new Date()).cost).toEqual({ shinyOre: 120 });
  });

  it('applies event, then Gold Pass, then personal reductions', () => {
    const mods = defaultModifiers();
    mods.event = { ...mods.event, active: true, builderCostPct: 50, builderTimePct: 0, until: null };
    mods.goldPass = { active: true, builderPct: 20, researchPct: 0 };
    mods.personal.builderCostPct = 10;
    const p = priceLevel(level(2, 5, { gold: 1001 }, 0), 'builder', mods, new Date());
    // 1001 → 501 (500.5 up) → 401 (400.8 up) → 361 (360.9 up)
    expect(p.cost.gold).toBe(361);
  });

  it('ignores an event that has ended', () => {
    const mods = defaultModifiers();
    mods.event = { ...mods.event, active: true, builderCostPct: 50, until: '2026-01-01T00:00:00Z' };
    expect(activePercents(mods, 'builder', new Date('2026-06-01')).eventCost).toBe(0);
    expect(activePercents(mods, 'builder', new Date('2025-06-01')).eventCost).toBe(50);
  });

  it('reports Gold-or-Elixir wall costs as one flexible amount', () => {
    const p = priceLevel(level(10, 9, { gold: 200_000 }, 0, { altCost: { elixir: 200_000 } }), 'builder', defaultModifiers(), new Date());
    expect(p.base).toEqual({ goldOrElixir: 200_000 });
  });

  it('builds the comparison scenarios', () => {
    const mine = defaultModifiers();
    mine.personal.builderTimePct = 5;
    expect(scenarioModifiers('none', mine).goldPass.active).toBe(false);
    expect(scenarioModifiers('none', mine).personal.builderTimePct).toBe(0);
    expect(scenarioModifiers('goldPass', mine).goldPass).toEqual({ active: true, builderPct: 20, researchPct: 20 });
    expect(scenarioModifiers('mine', mine)).toBe(mine);
  });

  it('models helpers as hours saved per day', () => {
    expect(helperFactor(0)).toBe(1);
    expect(helperFactor(12, 1)).toBe(1.5);
    expect(helperFactor(6, 6)).toBeCloseTo(1 + 6 / 144);
  });
});

import { describe, expect, it } from 'vitest';
import { addToQueue, fillVillage, startOngoing } from '../state/actions';
import { analyzeAccount } from './progress';
import { builderSlots, DAY, lptMakespan, resourceForecast, scheduleQueue, workerEstimate } from './scheduler';
import { item, level, realIndex, state, synthIndex } from '../test/fixtures';
import { zeroBalances } from '../state/schema';

const NOW = new Date('2026-12-06T12:00:00Z');

describe('lptMakespan', () => {
  it('runs chains in parallel', () => {
    expect(lptMakespan([{ duration: 10 }, { duration: 10 }, { duration: 10 }], [0, 0])).toBe(20);
    expect(lptMakespan([{ duration: 30 }, { duration: 20 }, { duration: 10 }], [0, 0])).toBe(30);
  });
  it('respects builders that free up later and builders that never do', () => {
    expect(lptMakespan([{ duration: 10 }], [5, Infinity])).toBe(15);
    expect(lptMakespan([{ duration: 10 }], [Infinity])).toBe(Infinity);
    expect(lptMakespan([], [])).toBe(0);
  });
});

describe('builders', () => {
  it('marks unavailable builders', () => {
    const s = state(10, (s) => {
      s.builders.count = 3;
      s.builders.unavailable = [{ id: 'x', label: 'On holiday', until: null }, { id: 'y', label: 'Busy', until: new Date(NOW.getTime() + DAY * 1000).toISOString() }];
    });
    const slots = builderSlots(s, NOW);
    expect(slots.map((b) => b.freeAt)).toEqual([0, DAY, Infinity]);
  });
});

const fast = item('building:a', [level(1, 1, { gold: 100 }, 0), level(2, 1, { gold: 1000 }, 100), level(3, 1, { gold: 2000 }, 200)], { countByTH: Array(19).fill(2) });
const lab = item('troop:t', [level(1, 1, {}, 0), level(2, 1, { elixir: 500 }, 300)], { kind: 'troop', group: 'elixirTroop', worker: 'laboratory' });
const sidx = synthIndex([fast, lab]);

function queued(entries: { itemId: string; instance: number; fromLevel: number; toLevel: number }[], patch: Parameters<typeof state>[1] = () => {}) {
  let s = state(5, patch);
  for (const e of entries) s = addToQueue(s, e, NOW);
  return s;
}

describe('scheduleQueue', () => {
  it('uses builders in parallel and chains levels of the same instance', () => {
    const s = queued([
      { itemId: 'building:a', instance: 0, fromLevel: 1, toLevel: 2 },
      { itemId: 'building:a', instance: 1, fromLevel: 1, toLevel: 2 },
      { itemId: 'building:a', instance: 0, fromLevel: 2, toLevel: 3 },
    ], (s) => { s.builders.count = 3; });
    const q = scheduleQueue(sidx, s, NOW, false);
    expect(q.entries.map((e) => [e.start, e.end])).toEqual([[0, 100], [0, 100], [100, 300]]);
    expect(q.entries[2].waitedFor).toBe('previous level');
    expect(q.finish).toBe(300);
  });

  it('waits for a free builder', () => {
    const s = queued([
      { itemId: 'building:a', instance: 0, fromLevel: 1, toLevel: 2 },
      { itemId: 'building:a', instance: 1, fromLevel: 1, toLevel: 3 },
    ], (s) => { s.builders.count = 1; });
    const q = scheduleQueue(sidx, s, NOW, false);
    expect(q.entries.map((e) => [e.start, e.end, e.waitedFor])).toEqual([[0, 100, null], [100, 400, 'worker']]);
  });

  it('runs the Laboratory separately from builders', () => {
    const s = queued([
      { itemId: 'building:a', instance: 0, fromLevel: 1, toLevel: 2 },
      { itemId: 'troop:t', instance: 0, fromLevel: 1, toLevel: 2 },
    ], (s) => { s.builders.count = 1; });
    const q = scheduleQueue(sidx, s, NOW, false);
    expect(q.entries.map((e) => [e.start, e.end])).toEqual([[0, 100], [0, 300]]);
  });

  it('ongoing upgrades occupy their worker and block their instance', () => {
    let s = queued([{ itemId: 'building:a', instance: 0, fromLevel: 2, toLevel: 3 }], (s) => { s.builders.count = 2; });
    s = startOngoing(s, { itemId: 'building:a', instance: 0, toLevel: 2, worker: 'builder', finishesAt: new Date(NOW.getTime() + 50_000) });
    const q = scheduleQueue(sidx, s, NOW, false);
    expect(q.entries[0].start).toBe(50);
    expect(q.entries[0].waitedFor).toBe('previous level');
  });

  it('realistic mode waits until income covers the cost, spending in queue order', () => {
    const s = queued([
      { itemId: 'building:a', instance: 0, fromLevel: 1, toLevel: 2 }, // 1000 gold
      { itemId: 'building:a', instance: 1, fromLevel: 1, toLevel: 2 }, // 1000 gold
    ], (s) => { s.builders.count = 2; s.balances.gold = 1500; s.income.gold = 1000; });
    const q = scheduleQueue(sidx, s, NOW, true);
    expect(q.entries[0].start).toBe(0);
    expect(q.entries[1].start).toBeCloseTo(0.5 * DAY);
    expect(q.entries[1].waitedFor).toBe('resources');
    const theory = scheduleQueue(sidx, s, NOW, false);
    expect(theory.entries[1].start).toBe(0);
  });

  it('never finishes without the needed income', () => {
    const s = queued([{ itemId: 'building:a', instance: 0, fromLevel: 1, toLevel: 2 }], (s) => { s.balances.gold = 10; });
    expect(scheduleQueue(sidx, s, NOW, true).finish).toBe(Infinity);
  });

  it('pausing moves every planned start to the resume date', () => {
    const s = queued([{ itemId: 'building:a', instance: 0, fromLevel: 1, toLevel: 2 }], (s) => {
      s.planningPaused = true;
      s.pausedUntil = new Date(NOW.getTime() + DAY * 1000).toISOString();
    });
    expect(scheduleQueue(sidx, s, NOW, false).entries[0].start).toBe(DAY);
  });

  it('flags unknown items instead of dropping them', () => {
    const s = queued([{ itemId: 'building:gone', instance: 0, fromLevel: 1, toLevel: 2 }]);
    expect(scheduleQueue(sidx, s, NOW, false).entries[0].problem).toMatch(/Unknown item/);
  });
});

describe('resourceForecast', () => {
  it('covers Gold-or-Elixir with what is left of both', () => {
    const bal = { ...zeroBalances(), gold: 1000, elixir: 500 };
    const inc = { ...zeroBalances(), gold: 100, elixir: 100 };
    const lines = resourceForecast({ gold: 800, goldOrElixir: 1000 }, bal, inc);
    const flex = lines.find((l) => l.key === 'goldOrElixir')!;
    expect(flex.have).toBe(700);
    expect(flex.shortfall).toBe(300);
    expect(flex.days).toBe(1.5); // (800 + 1000 − 1500) / 200
    expect(lines.find((l) => l.key === 'gold')!.days).toBe(0);
  });
  it('reports Infinity without income', () => {
    const lines = resourceForecast({ darkElixir: 10 }, zeroBalances(), zeroBalances());
    expect(lines.find((l) => l.key === 'darkElixir')!.days).toBe(Infinity);
  });
});

describe('workerEstimate on real data', () => {
  it('more builders never take longer', () => {
    const idx = realIndex();
    const base = fillVillage(idx, state(15), { th: 14 });
    let prev = Infinity;
    for (const n of [2, 3, 4, 5, 6]) {
      const s = { ...base, builders: { count: n, unavailable: [] } };
      const est = workerEstimate(analyzeAccount(idx, s, { now: NOW }), s, NOW);
      expect(est.builders).toBeLessThanOrEqual(prev);
      prev = est.builders;
    }
  });

  it('the Lab Assistant shortens the Laboratory estimate', () => {
    const idx = realIndex();
    const s = fillVillage(idx, state(15), { th: 14 });
    const a = analyzeAccount(idx, s, { now: NOW });
    const plain = workerEstimate(a, s, NOW).laboratory;
    s.modifiers.helpers.labAssistant = 12;
    expect(workerEstimate(a, s, NOW).laboratory).toBeCloseTo(plain / 1.5);
  });
});

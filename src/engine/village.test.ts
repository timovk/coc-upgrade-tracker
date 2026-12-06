import { describe, expect, it } from 'vitest';
import { maxLevelAt } from '../data/gameIndex';
import { blockers, consumedCounts, facilityLevel, slotsFor, wallPieces, wallTargets } from './village';
import { realIndex, state } from '../test/fixtures';

const idx = realIndex();

describe('real game data (TH19, game version 19.32.5)', () => {
  it('has the expected maximum levels', () => {
    const max = (id: string, th = 19) => maxLevelAt(idx.item(id), th);
    expect(max('hero:barbarian-king')).toBe(115);
    expect(max('hero:archer-queen')).toBe(115);
    expect(max('hero:grand-warden')).toBe(90);
    expect(max('hero:royal-champion')).toBe(60);
    expect(max('hero:minion-prince')).toBe(100);
    expect(max('hero:dragon-duke')).toBe(30);
    expect(max('building:air-defense')).toBe(17);
    expect(max('wall:wall')).toBe(20);
    expect(max('building:firecracker-tower')).toBe(2);
    expect(max('building:firecracker-tower', 18)).toBe(0);
  });

  it('keeps per-TH counts', () => {
    expect(idx.item('wall:wall').countByTH[18]).toBe(350);
    expect(idx.item('building:air-defense').countByTH[18]).toBe(5);
    expect(idx.item('building:cannon').countByTH[0]).toBe(1);
  });

  it('every level is ordered and gated by a valid Town Hall', () => {
    for (const item of idx.items) {
      let prevTh = 0;
      item.levels.forEach((lv, i) => {
        expect(lv.level).toBe(i + 1);
        expect(lv.th).toBeGreaterThanOrEqual(prevTh);
        prevTh = lv.th;
      });
    }
  });

  it('never has negative or non-integer costs', () => {
    for (const item of idx.items) {
      for (const lv of item.levels) {
        for (const v of Object.values(lv.cost)) expect(Number.isInteger(v) && v >= 0).toBe(true);
        expect(Number.isInteger(lv.time) && lv.time >= 0).toBe(true);
      }
    }
  });

  it('wall Gold and Elixir alternatives always cost the same', () => {
    for (const lv of idx.item('wall:wall').levels) {
      if (!lv.altCost) continue;
      expect(Object.values(lv.altCost)).toEqual(Object.values(lv.cost));
    }
  });
});

describe('merges', () => {
  it('counts Archer Towers consumed by built Multi-Archer Towers', () => {
    const s = state(16, (s) => {
      s.village.instances['building:multi-archer-tower'] = [1, 2];
      s.village.instances['building:archer-tower'] = [21, 21, 21, 21, 21, 21, 21, 21];
    });
    const c = consumedCounts(idx, s);
    expect(c.get('building:archer-tower')).toBe(4);
    const slots = slotsFor(idx.item('building:archer-tower'), s, c);
    expect(slots.filter((x) => x.merged).map((x) => x.index)).toEqual([4, 5, 6, 7]);
  });

  it('Town Hall 17 absorbs the Eagle Artillery', () => {
    expect(consumedCounts(idx, state(16)).get('building:eagle-artillery') ?? 0).toBe(0);
    expect(consumedCounts(idx, state(17)).get('building:eagle-artillery')).toBe(1);
  });

  it('the Multi-Gear Tower consumes both gear-ups', () => {
    const s = state(17, (s) => { s.village.instances['building:multi-gear-tower'] = [1]; });
    const c = consumedCounts(idx, s);
    expect(c.get('gearUp:archer-tower')).toBe(1);
    expect(c.get('gearUp:cannon')).toBe(1);
    expect(c.get('gearUp:mortar') ?? 0).toBe(0);
  });

  it('blocks a merge until enough sources are at the merge level', () => {
    const mat = idx.item('building:multi-archer-tower');
    const s = state(16, (s) => { s.village.instances['building:archer-tower'] = [21, 20, 20, 20, 20, 20, 20, 20]; });
    expect(blockers(idx, s, mat, 1)).toEqual(['Needs 2 × Archer Tower at level 21 to merge (ready: 1)']);
    s.village.instances['building:archer-tower'][1] = 21;
    expect(blockers(idx, s, mat, 1)).toEqual([]);
  });
});

describe('requirements', () => {
  it('checks Town Hall and facility levels', () => {
    const bk = idx.item('hero:barbarian-king');
    const s = state(7, (s) => { s.village.instances['building:hero-hall'] = [1]; });
    expect(blockers(idx, s, bk, 2)).toEqual([]);
    expect(blockers(idx, s, bk, 115)).toContain('Needs Town Hall 19');
    const barb = idx.item('troop:barbarian');
    const lab = barb.levels[2].req!;
    expect(lab.facility).toBe('laboratory');
    expect(blockers(idx, state(10), barb, 3)[0]).toMatch(/^Needs Laboratory \d+ \(you have 0\)$/);
  });

  it('reads facility levels from the instances (single source of truth)', () => {
    const s = state(12, (s) => { s.village.instances['building:laboratory'] = [9]; });
    expect(facilityLevel(idx, s, 'laboratory')).toBe(9);
    expect(facilityLevel(idx, s, 'townHall')).toBe(12);
    expect(facilityLevel(idx, s, 'petHouse')).toBe(0);
  });

  it('a gear-up needs its building at the required level', () => {
    const gear = idx.item('gearUp:cannon');
    const s = state(8, (s) => { s.village.instances['building:cannon'] = [6, 6]; });
    expect(blockers(idx, s, gear, 1)).toEqual(['Needs Cannon level 7']);
    s.village.instances['building:cannon'][0] = 7;
    expect(blockers(idx, s, gear, 1)).toEqual([]);
  });
});

describe('walls', () => {
  const wall = idx.item('wall:wall');
  it('adds unbuilt pieces as level 0', () => {
    const s = state(10, (s) => { s.village.walls = { '10': 200 }; });
    expect(wallPieces(wall, s)).toEqual([{ level: 10, count: 200 }, { level: 0, count: 75 }]);
  });

  it('only 150 walls can reach level 20; the rest stop at 19', () => {
    const bands = [{ level: 19, count: 350 }];
    expect(wallTargets(wall, bands, 19)).toEqual([
      { from: 19, to: 20, count: 150 },
      { from: 19, to: 19, count: 200 },
    ]);
  });

  it('applies the cap to the highest pieces first', () => {
    const bands = [{ level: 18, count: 300 }, { level: 20, count: 50 }];
    expect(wallTargets(wall, bands, 19)).toEqual([
      { from: 20, to: 20, count: 50 },
      { from: 18, to: 20, count: 100 },
      { from: 18, to: 19, count: 200 },
    ]);
  });

  it('has no cap below Town Hall 19', () => {
    expect(wallTargets(wall, [{ level: 5, count: 325 }], 18)).toEqual([{ from: 5, to: 19, count: 325 }]);
  });
});

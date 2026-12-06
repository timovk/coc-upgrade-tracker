import { describe, expect, it } from 'vitest';
import { countAt, levelInfo, maxLevelAt } from '../data/gameIndex';
import { fillVillage, startOngoing } from '../state/actions';
import { addInto, type Amounts, levelAmounts } from './amounts';
import { analyzeAccount, nextTHPreview, pct } from './progress';
import { consumedCounts } from './village';
import { realIndex, state } from '../test/fixtures';

const idx = realIndex();
const NOW = new Date('2026-12-06T12:00:00Z');

describe('a maxed village', () => {
  for (const th of [1, 5, 9, 12, 15, 17, 18, 19]) {
    it(`is 100% at TH${th} with nothing remaining`, () => {
      const s = fillVillage(idx, state(th), { th });
      const a = analyzeAccount(idx, s, { now: NOW });
      expect(a.issues).toEqual([]);
      expect(pct(a.overall)).toBe(100);
      for (const [cat, b] of Object.entries(a.categories)) expect([cat, pct(b)]).toEqual([cat, 100]);
      expect(a.total.steps).toBe(0);
      expect(a.chains).toEqual([]);
    });
  }
});

describe('an empty village', () => {
  it('needs exactly the sum of every level cost (independent recount)', () => {
    const th = 10;
    const s = fillVillage(idx, state(th), 'zero');
    const a = analyzeAccount(idx, s, { now: NOW });
    const expected: Amounts = {};
    let time = 0;
    const consumed = consumedCounts(idx, s);
    for (const item of idx.items) {
      if (item.id === 'building:town-hall') continue;
      if (item.kind === 'equipment' && item.claimable) continue;
      const n = item.kind === 'equipment' ? (countAt(item, th) > 0 ? 1 : 0)
        : item.id === 'building:builders-hut' ? Math.min(5, s.builders.count) : countAt(item, th) - (consumed.get(item.id) ?? 0);
      for (let lv = 1; lv <= maxLevelAt(item, th); lv++) {
        const info = levelInfo(item, lv)!;
        addInto(expected, levelAmounts(info), n);
        if (item.kind !== 'wall') time += info.time * n;
      }
    }
    expect(a.total.base).toEqual(expected);
    expect(a.total.cost).toEqual(expected); // no modifiers
    expect(a.total.baseTime).toBe(time);
    expect(pct(a.overall)).toBeLessThan(1);
  });

  it('a lower TH maximum is the starting point of the next TH', () => {
    const s = fillVillage(idx, state(16), { th: 15 });
    const a = analyzeAccount(idx, s, { now: NOW });
    expect(pct(a.overall)).toBeGreaterThan(50);
    expect(pct(a.overall)).toBeLessThan(100);
    expect(a.categories.heroes.remaining.steps).toBeGreaterThan(0);
  });
});

describe('modifiers in the analysis', () => {
  it('keeps base totals unchanged and reduces effective totals with the Gold Pass', () => {
    const s = fillVillage(idx, state(14), { th: 13 });
    const plain = analyzeAccount(idx, s, { now: NOW });
    s.modifiers.goldPass = { active: true, builderPct: 20, researchPct: 20 };
    const gp = analyzeAccount(idx, s, { now: NOW });
    expect(gp.total.base).toEqual(plain.total.base);
    expect(gp.total.baseTime).toBe(plain.total.baseTime);
    expect(gp.total.cost.gold!).toBeLessThan(plain.total.cost.gold!);
    expect(gp.total.time).toBeLessThan(plain.total.time);
    // Ore is never discounted.
    expect(gp.total.cost.shinyOre).toBe(plain.total.cost.shinyOre);
  });
});

describe('ongoing upgrades', () => {
  it('count only the time left, not the already paid cost', () => {
    const th = 12;
    let s = fillVillage(idx, state(th), { th });
    s.village.instances['building:cannon'][0] -= 1;
    const before = analyzeAccount(idx, s, { now: NOW });
    const step = levelInfo(idx.item('building:cannon'), maxLevelAt(idx.item('building:cannon'), th))!;
    expect(before.total.base.gold).toBe(step.cost.gold);
    s = startOngoing(s, { itemId: 'building:cannon', instance: 0, toLevel: step.level, worker: 'builder', finishesAt: new Date(NOW.getTime() + 3600_000) });
    const after = analyzeAccount(idx, s, { now: NOW });
    expect(after.total.base.gold ?? 0).toBe(0);
    expect(after.total.time).toBe(3600);
    expect(after.chains[0].pinned).toBe(true);
  });
});

describe('equipment', () => {
  it('includes owned and free common equipment; event equipment only when asked', () => {
    const s = fillVillage(idx, state(19), { th: 19 });
    expect(pct(analyzeAccount(idx, s, { now: NOW }).categories.equipment)).toBe(100);
    s.goals.includeUnownedEquipment = true;
    const a = analyzeAccount(idx, s, { now: NOW });
    expect(pct(a.categories.equipment)).toBeLessThan(100);
    expect(a.total.base.starryOre).toBeGreaterThan(0);
  });
});

describe('next Town Hall preview', () => {
  it('TH18 → TH19 lists the new buildings and the Town Hall cost', () => {
    const p = nextTHPreview(idx, state(18), NOW)!;
    expect(p.th).toBe(19);
    expect(p.townHall?.base).toEqual(levelInfo(idx.item('building:town-hall'), 19)!.cost);
    const ids = p.newItems.map((i) => i.id);
    expect(ids).toContain('building:firecracker-tower');
    expect(ids).toContain('building:guardian-shrine');
    expect(nextTHPreview(idx, state(19), NOW)).toBeNull();
  });
});

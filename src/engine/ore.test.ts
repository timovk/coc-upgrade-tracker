import { describe, expect, it } from 'vitest';
import { absoluteMaxLevel, levelInfo } from '../data/gameIndex';
import { fillVillage, setEquipment } from '../state/actions';
import { oreBetween, oreSummary } from './ore';
import { nextUpgrades, rankCandidates } from './planner';
import { realIndex, state } from '../test/fixtures';

const idx = realIndex();

describe('Ore', () => {
  it('sums Ore costs level by level', () => {
    const ff = idx.item('equipment:frost-flake');
    expect(oreBetween(ff, 1, 3)).toEqual({ shinyOre: 120 + 240, glowyOre: 20 });
    let manual = 0;
    for (let lv = 2; lv <= absoluteMaxLevel(ff); lv++) manual += levelInfo(ff, lv)!.cost.starryOre ?? 0;
    expect(oreBetween(ff, 1, absoluteMaxLevel(ff)).starryOre).toBe(manual);
  });

  it('reports spent, remaining and % invested', () => {
    let s = state(16);
    s = setEquipment(s, 'equipment:frost-flake', { owned: true, level: 3 });
    const sum = oreSummary(idx, s, 'absolute', false);
    const row = sum.rows.find((r) => r.item.id === 'equipment:frost-flake')!;
    expect(row.spent).toEqual({ shinyOre: 360, glowyOre: 20 });
    expect(row.remaining.shinyOre).toBeGreaterThan(0);
    expect(sum.pctInvested.shinyOre).toBeGreaterThan(0);
    expect(sum.pctInvested.shinyOre).toBeLessThan(100);
    const rc = sum.perHero.find((h) => h.heroId === 'hero:royal-champion')!;
    expect(rc.spent).toEqual({ shinyOre: 360, glowyOre: 20 });
  });

  it('a maxed TH19 account has spent everything for free equipment', () => {
    const s = fillVillage(idx, state(19), { th: 19 });
    const sum = oreSummary(idx, s, 'th', false);
    expect(sum.remaining).toEqual({});
    expect(sum.pctInvested.shinyOre).toBe(100);
  });

  it('includes unowned event equipment only when asked', () => {
    const s = fillVillage(idx, state(19), { th: 19 });
    expect(oreSummary(idx, s, 'absolute', true).remaining.starryOre).toBeGreaterThan(0);
  });

  it('limits upgrades by the Blacksmith level', () => {
    let s = state(16, (s) => { s.village.instances['building:blacksmith'] = [1]; });
    s = setEquipment(s, 'equipment:frost-flake', { owned: true, level: 1 });
    const row = oreSummary(idx, s, 'th', false).rows.find((r) => r.item.id === 'equipment:frost-flake')!;
    const info = levelInfo(row.item, row.blacksmithMax + 1);
    expect(info?.req?.level).toBeGreaterThan(1);
  });
});

describe('planner', () => {
  it('lists the next level of every unfinished slot with its blockers', () => {
    const s = fillVillage(idx, state(12), { th: 11 });
    const list = nextUpgrades(idx, s);
    expect(list.length).toBeGreaterThan(20);
    const lab = list.find((c) => c.item.id === 'building:laboratory')!;
    expect(lab.blockers).toEqual([]);
    const ranked = rankCandidates(list, 'progression');
    expect(ranked[0].blockers).toEqual([]);
    expect(ranked.findIndex((c) => c.item.id === 'building:laboratory')).toBeLessThan(15);
  });

  it('affordability follows balances', () => {
    const s = fillVillage(idx, state(12), { th: 11 });
    s.balances.gold = 1e9; s.balances.elixir = 1e9; s.balances.darkElixir = 1e7;
    expect(nextUpgrades(idx, s).filter((c) => c.item.kind !== 'equipment').every((c) => c.affordableNow)).toBe(true);
  });
});

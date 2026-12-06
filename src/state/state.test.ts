import { describe, expect, it } from 'vitest';
import { addToQueue, completeDueOngoing, fillVillage, markQueueDone, moveInQueue, setInstanceLevel, startOngoing } from './actions';
import { exportPayload, parseImport, pushSnapshot } from './io';
import { migrate } from './migrations';
import { createDefaultState } from './schema';
import { realIndex, state } from '../test/fixtures';
import { fmtCompact, fmtDuration, fmtInt, fmtPct } from '../engine/format';

const idx = realIndex();
const known = (id: string) => idx.has(id);

describe('migrate', () => {
  it('turns garbage into a valid default state with a warning', () => {
    const r = migrate('nope');
    expect(r.state.profile.townHall).toBe(1);
    expect(r.warnings.length).toBe(1);
  });

  it('repairs bad values and keeps unknown items', () => {
    const r = migrate({
      schema: 1,
      profile: { townHall: '15', playerName: 'Chief', xpLevel: -4 },
      village: { instances: { 'building:cannon': [3, 'x', -1], 'building:future-thing': [2] }, walls: { '5': 10, foo: 3 } },
      balances: { gold: -5, elixir: '1000' },
      modifiers: { goldPass: { active: true, builderPct: 250 } },
      queue: [{ itemId: 'building:cannon', fromLevel: 3, toLevel: 4 }, { nothing: true }],
    }, known, 19);
    expect(r.state.profile.townHall).toBe(15);
    expect(r.state.profile.xpLevel).toBe(1);
    expect(r.state.village.instances['building:cannon']).toEqual([3, 0, 0]);
    expect(r.state.village.walls).toEqual({ '5': 10 });
    expect(r.state.balances.gold).toBe(0);
    expect(r.state.balances.elixir).toBe(1000);
    expect(r.state.modifiers.goldPass.builderPct).toBe(100);
    expect(r.state.queue).toHaveLength(1);
    expect(r.state.unknownItems).toEqual(['building:future-thing']);
    expect(r.state.village.instances['building:future-thing']).toEqual([2]);
    expect(r.warnings.some((w) => w.includes('building:future-thing'))).toBe(true);
  });

  it('clamps the Town Hall to the data maximum', () => {
    expect(migrate({ profile: { townHall: 40 } }, known, 19).state.profile.townHall).toBe(19);
  });
});

describe('export / import', () => {
  it('round-trips a full state', () => {
    let s = fillVillage(idx, state(14), { th: 13 });
    s = addToQueue(s, { itemId: 'building:cannon', instance: 0, fromLevel: 18, toLevel: 19 });
    const text = JSON.stringify(exportPayload(s, idx.data.meta));
    const back = parseImport(text, known, 19);
    expect(back.warnings).toEqual([]);
    expect(back.state).toEqual(s);
  });

  it('rejects files that are not tracker exports', () => {
    expect(() => parseImport('{', known, 19)).toThrow(/not valid JSON/);
    expect(() => parseImport('{"app":"other"}', known, 19)).toThrow(/not exported by this tracker/);
    expect(() => parseImport('[1,2]', known, 19)).toThrow(/does not contain/);
  });

  it('keeps the three newest snapshots', () => {
    let list = pushSnapshot([], createDefaultState(), 'a', new Date(1000));
    for (const r of ['b', 'c', 'd']) list = pushSnapshot(list, createDefaultState(), r, new Date(2000));
    expect(list.map((x) => x.reason)).toEqual(['d', 'c', 'b']);
  });
});

describe('queue and ongoing actions', () => {
  it('marking done raises the instance level', () => {
    let s = state(10, (s) => { s.village.instances['building:cannon'] = [5, 5]; });
    s = addToQueue(s, { itemId: 'building:cannon', instance: 1, fromLevel: 5, toLevel: 7 });
    const r = markQueueDone(idx, s, s.queue[0].id);
    expect(r.state.village.instances['building:cannon']).toEqual([5, 7]);
    expect(r.state.queue[0].status).toBe('done');
    expect(s.village.instances['building:cannon']).toEqual([5, 5]); // input untouched
  });

  it('marking walls done moves pieces between levels', () => {
    let s = state(10, (s) => { s.village.walls = { '8': 100, '9': 175 }; });
    s = addToQueue(s, { itemId: 'wall:wall', instance: 0, fromLevel: 8, toLevel: 9, count: 30 });
    const r = markQueueDone(idx, s, s.queue[0].id);
    expect(r.state.village.walls).toEqual({ '8': 70, '9': 205 });
    expect(r.message).toBeNull();
  });

  it('warns when fewer wall pieces exist than planned', () => {
    let s = state(10, (s) => { s.village.walls = { '8': 5 }; });
    s = addToQueue(s, { itemId: 'wall:wall', instance: 0, fromLevel: 8, toLevel: 9, count: 30 });
    expect(markQueueDone(idx, s, s.queue[0].id).message).toBe('Only 5 of 30 wall pieces were at level 8.');
  });

  it('reorders planned entries', () => {
    let s = state(10);
    for (const i of [0, 1, 2]) s = addToQueue(s, { itemId: 'building:cannon', instance: i, fromLevel: 1, toLevel: 2 });
    const ids = s.queue.map((q) => q.id);
    s = moveInQueue(s, ids[2], 0);
    expect(s.queue.map((q) => q.id)).toEqual([ids[2], ids[0], ids[1]]);
  });

  it('finished ongoing upgrades are applied automatically', () => {
    let s = state(10, (s) => { s.village.instances['building:cannon'] = [5]; });
    s = startOngoing(s, { itemId: 'building:cannon', instance: 0, toLevel: 6, worker: 'builder', finishesAt: new Date('2026-12-01T10:00:00Z') });
    s = addToQueue(s, { itemId: 'building:cannon', instance: 0, fromLevel: 5, toLevel: 6 });
    const early = completeDueOngoing(idx, s, new Date('2026-12-01T09:00:00Z'));
    expect(early.completed).toEqual([]);
    const r = completeDueOngoing(idx, s, new Date('2026-12-01T11:00:00Z'));
    expect(r.completed).toHaveLength(1);
    expect(r.state.village.instances['building:cannon']).toEqual([6]);
    expect(r.state.ongoing).toEqual([]);
    expect(r.state.queue[0].status).toBe('done');
  });

  it('the Town Hall level lives in the profile', () => {
    expect(setInstanceLevel(state(10), 'building:town-hall', 0, 11).profile.townHall).toBe(11);
  });
});

describe('format', () => {
  it('formats numbers, durations and percentages', () => {
    expect(fmtInt(1234567)).toBe('1,234,567');
    expect(fmtCompact(950)).toBe('950');
    expect(fmtCompact(12500)).toBe('12.5K');
    expect(fmtCompact(3_400_000)).toBe('3.4M');
    expect(fmtCompact(27_000_000)).toBe('27M');
    expect(fmtDuration(0)).toBe('0s');
    expect(fmtDuration(90061)).toBe('1d 1h');
    expect(fmtDuration(5400)).toBe('1h 30m');
    expect(fmtPct(99.99)).toBe('99.9%');
    expect(fmtPct(100)).toBe('100%');
    expect(fmtPct(42.25)).toBe('42.3%');
  });
});

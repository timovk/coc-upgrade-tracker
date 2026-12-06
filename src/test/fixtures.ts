// Test helpers: the real generated game data plus small synthetic items.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { GameData, Item, Level } from '../data/types';
import { GameIndex } from '../data/gameIndex';
import { validateGameData } from '../data/loader';
import { createDefaultState, type UserState } from '../state/schema';

let cached: GameData | null = null;

export function realData(): GameData {
  if (!cached) {
    const path = fileURLToPath(new URL('../../public/data/game-data.json', import.meta.url));
    cached = validateGameData(JSON.parse(readFileSync(path, 'utf8')));
  }
  return cached;
}

export function realIndex(): GameIndex {
  return new GameIndex(realData());
}

export function state(th: number, patch: (s: UserState) => void = () => {}): UserState {
  const s = createDefaultState(new Date('2026-12-01T00:00:00Z'));
  s.profile.townHall = th;
  patch(s);
  return s;
}

export function level(n: number, th: number, cost: Level['cost'], time: number, extra: Partial<Level> = {}): Level {
  return { level: n, th, cost, time, ...extra };
}

export function item(id: string, levels: Level[], extra: Partial<Item> = {}): Item {
  return {
    id, name: id, internalName: id, kind: 'building', group: 'defense', worker: 'builder',
    countByTH: Array(19).fill(1), levels, source: 'test', ...extra,
  };
}

export function synthIndex(items: Item[], maxTH = 19): GameIndex {
  const fac = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
  return new GameIndex({
    meta: { schemaVersion: 1, game: { version: 'test', fingerprint: 'test' }, maxTownHall: maxTH, generatedAt: '', sources: [], excluded: [], notes: [], warnings: [] },
    facilities: { townHall: fac(maxTH), laboratory: fac(15), petHouse: fac(10), blacksmith: fac(9), heroHall: fac(10),
      barracks: fac(15), darkBarracks: fac(10), spellFactory: fac(8), darkSpellFactory: fac(6), siegeWorkshop: fac(8), squadBarracks: fac(10) },
    items,
    superTroops: [],
  });
}

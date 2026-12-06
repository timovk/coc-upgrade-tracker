// Loads game data at runtime (not bundled), so data updates never need an app rebuild.

import type { GameData, Verification } from './types';

export const SUPPORTED_SCHEMA = 1;

export class DataError extends Error {}

/** Structural checks: fail loudly instead of showing wrong numbers. */
export function validateGameData(raw: unknown): GameData {
  const d = raw as GameData;
  if (!d || typeof d !== 'object' || !d.meta || !Array.isArray(d.items) || !d.facilities) {
    throw new DataError('Game data file is malformed.');
  }
  if (d.meta.schemaVersion !== SUPPORTED_SCHEMA) {
    throw new DataError(`Game data schema ${d.meta.schemaVersion} is not supported (expected ${SUPPORTED_SCHEMA}).`);
  }
  const seen = new Set<string>();
  for (const item of d.items) {
    if (!item.id || seen.has(item.id)) throw new DataError(`Duplicate or missing item id: ${item.id}`);
    seen.add(item.id);
    item.levels.forEach((lv, i) => {
      if (lv.level !== i + 1) throw new DataError(`${item.id}: levels out of order at index ${i}`);
      if (!(lv.th >= 1 && lv.th <= d.meta.maxTownHall)) throw new DataError(`${item.id} L${lv.level}: invalid Town Hall ${lv.th}`);
    });
    if (item.countByTH.length !== d.meta.maxTownHall) throw new DataError(`${item.id}: countByTH has ${item.countByTH.length} entries`);
  }
  return d;
}

export async function loadGameData(base = './data/'): Promise<{ data: GameData; verification: Verification | null }> {
  const res = await fetch(`${base}game-data.json`, { cache: 'no-cache' });
  if (!res.ok) throw new DataError(`Could not load game data (HTTP ${res.status}).`);
  const data = validateGameData(await res.json());
  let verification: Verification | null = null;
  try {
    const v = await fetch(`${base}verification.json`, { cache: 'no-cache' });
    if (v.ok) verification = (await v.json()) as Verification;
  } catch {
    verification = null;
  }
  return { data, verification };
}

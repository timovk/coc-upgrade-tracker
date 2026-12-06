// JSON export/import and rolling snapshots.

import type { GameData } from '../data/types';
import { migrate, type MigrationResult } from './migrations';
import type { UserState } from './schema';

export const EXPORT_APP = 'coc-upgrade-tracker';

export interface ExportFile {
  app: typeof EXPORT_APP;
  exportedAt: string;
  gameVersion: string | null;
  dataFingerprint: string | null;
  state: UserState;
}

export function exportPayload(state: UserState, meta: GameData['meta'] | null, now = new Date()): ExportFile {
  return {
    app: EXPORT_APP,
    exportedAt: now.toISOString(),
    gameVersion: meta?.game.version ?? null,
    dataFingerprint: meta?.game.fingerprint ?? null,
    state,
  };
}

export function exportFileName(state: UserState, now = new Date()): string {
  const name = state.profile.playerName.replace(/[^\w-]+/g, '_').slice(0, 30) || 'village';
  const d = now.toISOString().slice(0, 10);
  return `coc-tracker-${name}-TH${state.profile.townHall}-${d}.json`;
}

/** Parse an exported file (or a bare state object). Throws with a readable message on invalid JSON. */
export function parseImport(text: string, knownItem: (id: string) => boolean, maxTH: number): MigrationResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('This file is not valid JSON.');
  }
  if (typeof raw === 'object' && raw !== null && 'app' in raw) {
    const f = raw as Partial<ExportFile>;
    if (f.app !== EXPORT_APP) throw new Error('This file was not exported by this tracker.');
    return migrate(f.state, knownItem, maxTH);
  }
  if (typeof raw === 'object' && raw !== null && 'profile' in raw && 'village' in raw) return migrate(raw, knownItem, maxTH);
  throw new Error('This file does not contain tracker data.');
}

export interface Snapshot { id: string; savedAt: string; reason: string; state: UserState }

export const MAX_SNAPSHOTS = 3;

/** Add a snapshot, keeping the newest MAX_SNAPSHOTS. */
export function pushSnapshot(list: Snapshot[], state: UserState, reason: string, now = new Date()): Snapshot[] {
  const snap: Snapshot = { id: `s-${now.getTime()}`, savedAt: now.toISOString(), reason, state };
  return [snap, ...list].slice(0, MAX_SNAPSHOTS);
}

/** An automatic daily snapshot is due when the newest one is older than 20 hours. */
export function dailySnapshotDue(list: Snapshot[], now = new Date()): boolean {
  if (!list.length) return true;
  return now.getTime() - new Date(list[0].savedAt).getTime() > 20 * 3600 * 1000;
}

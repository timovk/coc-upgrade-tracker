// App store: holds the UserState, autosaves to localStorage (debounced, plus on page hide),
// keeps rolling snapshots and exposes Preact hooks.

import { createContext } from 'preact';
import { useContext, useEffect, useState } from 'preact/hooks';
import type { GameIndex } from '../data/gameIndex';
import type { Verification } from '../data/types';
import { completeDueOngoing } from '../state/actions';
import { dailySnapshotDue, parseImport, pushSnapshot, type Snapshot } from '../state/io';
import { migrate } from '../state/migrations';
import { createDefaultState, SNAPSHOT_KEY, STORAGE_KEY, type UserState } from '../state/schema';

export interface Toast { id: number; text: string; kind: 'info' | 'warn' | 'error' }

type Listener = () => void;

function readJSON(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export class Store {
  readonly index: GameIndex;
  readonly verification: Verification | null;
  private state: UserState;
  private listeners = new Set<Listener>();
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private toastSeq = 0;
  toasts: Toast[] = [];
  snapshots: Snapshot[] = [];
  saveError: string | null = null;
  lastSavedAt: string | null = null;
  loadWarnings: string[] = [];

  constructor(index: GameIndex, verification: Verification | null) {
    this.index = index;
    this.verification = verification;
    const stored = readJSON(STORAGE_KEY);
    if (stored) {
      const r = migrate(stored, (id) => index.has(id), index.maxTH);
      this.state = r.state;
      this.loadWarnings = r.warnings;
    } else {
      this.state = createDefaultState();
    }
    const snaps = readJSON(SNAPSHOT_KEY);
    this.snapshots = Array.isArray(snaps) ? (snaps as Snapshot[]) : [];
    this.tick(false);
    if (stored && this.state.profile.setupComplete && dailySnapshotDue(this.snapshots)) {
      this.snapshots = pushSnapshot(this.snapshots, this.state, 'Daily automatic backup');
      this.writeSnapshots();
    }
    if (typeof window !== 'undefined') {
      const flush = () => this.flush();
      window.addEventListener('pagehide', flush);
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
    }
  }

  get(): UserState {
    return this.state;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const l of this.listeners) l();
  }

  set(next: UserState | ((s: UserState) => UserState)) {
    this.state = typeof next === 'function' ? next(this.state) : next;
    this.scheduleSave();
    this.emit();
  }

  /** Apply ongoing upgrades whose time has passed. */
  tick(notify = true) {
    const r = completeDueOngoing(this.index, this.state);
    if (!r.completed.length) return;
    this.state = r.state;
    this.scheduleSave();
    for (const o of r.completed) {
      const name = this.index.get(o.itemId)?.name ?? o.itemId;
      this.toast(`${name} reached level ${o.toLevel}`);
    }
    if (notify) this.emit();
  }

  private scheduleSave() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush(), 400);
  }

  flush() {
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      this.lastSavedAt = new Date().toISOString();
      if (this.saveError) { this.saveError = null; this.emit(); }
    } catch (e) {
      this.saveError = `Saving failed: ${(e as Error).message || 'storage unavailable'}. Export a backup.`;
      this.emit();
    }
  }

  private writeSnapshots() {
    try {
      localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(this.snapshots));
    } catch {
      // Snapshots are a convenience; the main save reports storage errors.
    }
  }

  snapshot(reason: string) {
    this.snapshots = pushSnapshot(this.snapshots, this.state, reason);
    this.writeSnapshots();
    this.emit();
  }

  restoreSnapshot(id: string) {
    const snap = this.snapshots.find((s) => s.id === id);
    if (!snap) return;
    const r = migrate(snap.state, (i) => this.index.has(i), this.index.maxTH);
    this.snapshot('Before restoring a backup');
    this.set(r.state);
    this.toast('Backup restored');
  }

  importText(text: string): string[] {
    const r = parseImport(text, (i) => this.index.has(i), this.index.maxTH);
    this.snapshot('Before import');
    this.set(r.state);
    return r.warnings;
  }

  reset() {
    this.snapshot('Before reset');
    this.set(createDefaultState());
  }

  toast(text: string, kind: Toast['kind'] = 'info') {
    const t = { id: ++this.toastSeq, text, kind };
    this.toasts = [...this.toasts, t];
    this.emit();
    setTimeout(() => {
      this.toasts = this.toasts.filter((x) => x.id !== t.id);
      this.emit();
    }, kind === 'info' ? 3500 : 7000);
  }
}

export const StoreContext = createContext<Store | null>(null);

export function useStore(): Store {
  const s = useContext(StoreContext);
  if (!s) throw new Error('Store missing');
  return s;
}

/** Re-render when the store changes; returns the current state. */
export function useAppState(): UserState {
  const store = useStore();
  const [, force] = useState(0);
  useEffect(() => store.subscribe(() => force((n) => n + 1)), [store]);
  return store.get();
}

/** Current time, refreshed every `ms`. Also applies finished ongoing upgrades. */
export function useNow(ms = 30_000): Date {
  const store = useStore();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => { setNow(new Date()); store.tick(); }, ms);
    return () => clearInterval(id);
  }, [store, ms]);
  return now;
}

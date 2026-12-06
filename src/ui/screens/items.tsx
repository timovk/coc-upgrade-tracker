// Item lists: buildings & traps (+ walls), army (troops, spells, sieges, squads) and heroes (+ pets, guardians).

import type { ComponentChildren } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import type { Item } from '../../data/types';
import { countAt, maxLevelAt, unlockTH } from '../../data/gameIndex';
import { fmtDuration, fmtInt, fmtPct } from '../../engine/format';
import { addInto, type Amounts } from '../../engine/amounts';
import { priceSteps, GROUP_LABEL, itemStatus } from '../../engine/progress';
import { consumedCounts, TOWN_HALL, WALL, wallPieces, wallTargets } from '../../engine/village';
import { addToQueue, setWalls } from '../../state/actions';
import { useAppState, useNow, useStore } from '../store';
import { Btn, Card, Chips, CostView, Empty, Notice, NumberInput, ProgressBar, SearchBox, Select, Sheet, TimeView, VerBadge } from '../components/common';
import { Icons } from '../components/icons';
import { ItemSheet } from './itemSheet';

type StatusFilter = 'all' | 'todo' | 'maxed' | 'locked';
type SortId = 'default' | 'time' | 'name';

export function ItemListScreen({ title, groups, extra, footer }: { title: string; groups: string[]; extra?: ComponentChildren; footer?: ComponentChildren }) {
  const store = useStore();
  const state = useAppState();
  const now = useNow();
  const index = store.index;
  const th = state.profile.townHall;
  const [group, setGroup] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sort, setSort] = useState<SortId>('default');
  const [open, setOpen] = useState<string | null>(null);

  const consumed = useMemo(() => consumedCounts(index, state), [index, state]);
  const rows = useMemo(() => index.items
    .filter((i) => groups.includes(i.group) && i.id !== TOWN_HALL && i.id !== WALL)
    .map((item) => {
      const st = itemStatus(state, item, consumed, now);
      const locked = maxLevelAt(item, th) === 0 || countAt(item, th) === 0;
      return { item, st, locked, maxed: !locked && st.active > 0 && st.maxed === st.active, merged: st.active === 0 && st.slots.length > 0 };
    }), [index, state, consumed, now, groups, th]);

  const q = query.trim().toLowerCase();
  const visible = rows.filter((r) => {
    if (group !== 'all' && r.item.group !== group) return false;
    if (q && !r.item.name.toLowerCase().includes(q)) return false;
    if (statusFilter === 'todo' && (r.locked || r.maxed || r.merged)) return false;
    if (statusFilter === 'maxed' && !(r.maxed || r.merged)) return false;
    if (statusFilter === 'locked' && !r.locked) return false;
    if (statusFilter === 'all' && r.locked && !q) return false;
    return true;
  });
  if (sort === 'time') visible.sort((a, b) => b.st.remaining.time - a.st.remaining.time);
  if (sort === 'name') visible.sort((a, b) => a.item.name.localeCompare(b.item.name));

  const groupOptions = [{ id: 'all', label: 'All' }, ...groups.filter((g) => rows.some((r) => r.item.group === g)).map((g) => ({ id: g, label: GROUP_LABEL[g] ?? g }))];
  const lockedCount = rows.filter((r) => r.locked).length;
  const openItem = open ? index.get(open) : undefined;

  return (
    <div class="screen">
      <h1 class="screen-title">{title}</h1>
      {extra}
      <div class="toolbar">
        <SearchBox value={query} onChange={setQuery} placeholder={`Search ${title.toLowerCase()}`} />
        <Select label="Status" value={statusFilter} onChange={setStatusFilter} options={[
          { id: 'all', label: 'Available' }, { id: 'todo', label: 'Not maxed' }, { id: 'maxed', label: 'Maxed' }, { id: 'locked', label: `Locked (${lockedCount})` },
        ]} />
        <Select label="Sort" value={sort} onChange={setSort} options={[
          { id: 'default', label: 'Game order' }, { id: 'time', label: 'Most time left' }, { id: 'name', label: 'Name' },
        ]} />
      </div>
      {groupOptions.length > 2 ? <Chips label="Group" options={groupOptions} value={group} onChange={setGroup} /> : null}
      {visible.length ? (
        <div class="item-grid">
          {visible.map(({ item, st, locked, maxed, merged }) => (
            <button type="button" class={`item-card ${maxed || merged ? 'is-maxed' : ''} ${locked ? 'is-locked' : ''}`} key={item.id} onClick={() => setOpen(item.id)}>
              <div class="item-card-head">
                <span class="item-name">{item.name}</span>
                <VerBadge status={store.verification?.items[item.id]?.status} compact />
              </div>
              {locked ? (
                <span class="muted small">Unlocks at TH{unlockTH(item) ?? '?'}</span>
              ) : merged ? (
                <span class="muted small">All merged</span>
              ) : (
                <>
                  <LevelChips levels={st.slots.filter((s) => !s.merged).map((s) => s.level)} max={st.maxAtTH} mergedCount={st.slots.filter((s) => s.merged).length} />
                  {maxed ? (
                    <span class="ok-tag"><Icons.check size={14} /> Max for TH{th}</span>
                  ) : (
                    <div class="item-remaining small">
                      <CostView cost={st.remaining.cost} />
                      {st.remaining.time ? <TimeView time={st.remaining.time} /> : null}
                    </div>
                  )}
                </>
              )}
            </button>
          ))}
        </div>
      ) : <Empty>Nothing matches these filters.</Empty>}
      {footer}
      {openItem ? <ItemSheet item={openItem} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

function LevelChips({ levels, max, mergedCount }: { levels: number[]; max: number; mergedCount: number }) {
  const counts = new Map<number, number>();
  for (const l of levels) counts.set(l, (counts.get(l) ?? 0) + 1);
  const entries = [...counts.entries()].sort((a, b) => b[0] - a[0]);
  return (
    <div class="level-chips">
      {entries.map(([lv, n]) => (
        <span class={`lv ${lv >= max ? 'max' : lv === 0 ? 'none' : ''}`} key={lv}>{lv === 0 ? 'Not built' : `L${lv}`}{n > 1 ? ` ×${n}` : ''}</span>
      ))}
      <span class="muted small">/ {max}</span>
      {mergedCount ? <span class="lv merged">{mergedCount} merged</span> : null}
    </div>
  );
}

// ---------------------------------------------------------------- walls

export function WallsCard() {
  const store = useStore();
  const state = useAppState();
  const now = useNow();
  const item = store.index.get(WALL);
  const [open, setOpen] = useState(false);
  if (!item) return null;
  const th = state.profile.townHall;
  const bands = wallPieces(item, state);
  const moves = wallTargets(item, bands, th);
  const total = countAt(item, th);
  const remaining: Amounts = {};
  let levelsDone = 0, levelsTotal = 0;
  for (const m of moves) {
    levelsDone += m.from * m.count;
    levelsTotal += m.to * m.count;
    if (m.to > m.from) addInto(remaining, priceSteps(item, m.from, m.to, state.modifiers, now).remaining.cost, m.count);
  }
  const max = maxLevelAt(item, th);
  if (!total) return null;
  return (
    <Card title={<><Icons.wall size={18} /> Walls</>} actions={<Btn small onClick={() => setOpen(true)}>Edit</Btn>}>
      <div class="level-chips">
        {bands.map((b) => <span class={`lv ${b.level >= max ? 'max' : b.level === 0 ? 'none' : ''}`} key={b.level}>{b.level === 0 ? 'Not placed' : `L${b.level}`} ×{b.count}</span>)}
      </div>
      <ProgressBar value={levelsTotal ? (levelsDone / levelsTotal) * 100 : 100} label="Wall levels" />
      <div class="small">Remaining: <CostView cost={remaining} empty="Nothing — walls maxed" /></div>
      {open ? <WallSheet onClose={() => setOpen(false)} /> : null}
    </Card>
  );
}

function WallSheet({ onClose }: { onClose: () => void }) {
  const store = useStore();
  const state = useAppState();
  const now = useNow();
  const item = store.index.item(WALL);
  const th = state.profile.townHall;
  const max = maxLevelAt(item, th);
  const total = countAt(item, th);
  const placed = Object.values(state.village.walls).reduce((a, b) => a + b, 0);
  const cap = item.levelCaps?.find((c) => c.level <= max);
  const [from, setFrom] = useState(() => Math.max(0, ...Object.keys(state.village.walls).map(Number).filter((l) => l < max).slice(0, 1)));
  const [to, setTo] = useState(Math.min(max, from + 1));
  const [count, setCount] = useState(10);
  const step = priceSteps(item, from, Math.max(from, to), state.modifiers, now);
  const levels = Array.from({ length: max }, (_, i) => max - i);
  const setLevel = (lv: number, n: number) => store.set((s) => setWalls(s, { ...s.village.walls, [String(lv)]: n }));
  return (
    <Sheet title="Walls" onClose={onClose} wide>
      <p class="small">Enter how many wall pieces you have at each level. Town Hall {th} allows <strong>{fmtInt(total)}</strong> pieces; you entered <strong>{fmtInt(placed)}</strong>.</p>
      {placed > total ? <Notice kind="warn">That is more than Town Hall {th} allows. Check the counts.</Notice> : null}
      {cap ? <Notice>Only {cap.maxInstances} walls can reach level {cap.level} (game rule); the rest stop at level {cap.level - 1}.</Notice> : null}
      <div class="wall-grid">
        {levels.map((lv) => (
          <label class="wall-row" key={lv}>
            <span>Level {lv}</span>
            <NumberInput value={state.village.walls[String(lv)] ?? 0} onChange={(n) => setLevel(lv, n)} max={total} width="5em" label={`Walls at level ${lv}`} />
          </label>
        ))}
      </div>
      <h3>Queue wall upgrades</h3>
      <div class="row gap wrap">
        <label>From <NumberInput value={from} onChange={setFrom} max={max} width="3em" label="From level" /></label>
        <label>To <NumberInput value={to} onChange={setTo} max={max} min={1} width="3em" label="To level" /></label>
        <label>Pieces <NumberInput value={count} onChange={setCount} min={1} max={total} width="4em" label="Pieces" /></label>
        <Btn small variant="primary" disabled={to <= from} onClick={() => {
          store.set((s) => addToQueue(s, { itemId: WALL, instance: 0, fromLevel: from, toLevel: to, count }));
          store.toast(`Queued ${count} walls ${from} → ${to}`);
        }}>Add to queue</Btn>
      </div>
      {to > from ? <p class="small">Per piece: <CostView cost={step.remaining.cost} base={step.remaining.base} /> · total for {count}: <CostView cost={addInto({}, step.remaining.cost, count)} /></p> : null}
      <p class="muted small">Wall upgrades are instant. From level 9, the game lets you pay with Gold or Elixir; the planner counts that as "Gold or Elixir".</p>
    </Sheet>
  );
}

// ---------------------------------------------------------------- super troops

export function SuperTroopsCard() {
  const store = useStore();
  const state = useAppState();
  const list = store.index.data.superTroops;
  if (!list.length) return null;
  return (
    <Card title="Super Troops">
      <p class="muted small">Super Troops have no upgrades of their own: they use the base troop's level. Boosting needs the base troop at the listed level.</p>
      <div class="table-wrap">
        <table class="compact">
          <thead><tr><th>Super Troop</th><th>Needs</th><th>Boost</th><th /></tr></thead>
          <tbody>
            {list.map((st) => {
              const base = store.index.get(st.baseItem);
              const lv = state.village.instances[st.baseItem]?.[0] ?? 0;
              const ok = lv >= st.minBaseLevel;
              return (
                <tr key={st.id}>
                  <td>{st.name}</td>
                  <td>{base?.name ?? st.baseItem} L{st.minBaseLevel}</td>
                  <td><CostView cost={st.boostCost} /> · {st.boostHours / 24}d</td>
                  <td>{ok ? <span class="ok-tag"><Icons.check size={13} /> Ready</span> : <span class="muted small">L{lv}</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export function CategorySummary({ items }: { items: Item[] }) {
  const store = useStore();
  const state = useAppState();
  const now = useNow();
  const consumed = consumedCounts(store.index, state);
  const cost: Amounts = {};
  let time = 0, done = 0, all = 0;
  for (const item of items) {
    const st = itemStatus(state, item, consumed, now);
    addInto(cost, st.remaining.cost);
    time += st.remaining.time;
    done += st.maxed; all += st.active;
  }
  return (
    <div class="summary-strip">
      <span>{done}/{all} maxed ({fmtPct(all ? (done / all) * 100 : 100, 0)})</span>
      <CostView cost={cost} empty="Nothing left" />
      {time ? <span><Icons.clock size={13} /> {fmtDuration(time)}</span> : null}
    </div>
  );
}

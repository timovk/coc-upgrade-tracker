// Item ledgers: buildings & traps (+ walls), army (troops, spells, sieges, squads) and heroes
// (+ pets, guardians). One row per item: art, levels, progress, remaining cost and time, status.

import type { ComponentChildren } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import type { Item } from '../../data/types';
import { countAt, maxLevelAt, unlockTH } from '../../data/gameIndex';
import { fmtInt, fmtPct } from '../../engine/format';
import { addInto, type Amounts } from '../../engine/amounts';
import { GROUP_LABEL, type ItemStatus, itemStatus, priceSteps } from '../../engine/progress';
import { consumedCounts, TOWN_HALL, WALL, wallPieces, wallTargets } from '../../engine/village';
import { addToQueue, setWalls } from '../../state/actions';
import { useAppState, useNow, useStore } from '../store';
import {
  Art, Btn, CostView, Drawer, Empty, Field, ItemArt, Meter, Note, NumberInput, SearchBox, Section, Select, Tabs, TimeView, VerBadge,
} from '../components/common';
import { Icons } from '../components/icons';
import { ItemSheet } from './itemSheet';

type StatusFilter = 'all' | 'todo' | 'maxed' | 'locked';
type SortId = 'default' | 'time' | 'name';

interface Row { item: Item; st: ItemStatus; locked: boolean; maxed: boolean; merged: boolean }

export function ItemListScreen({ title, groups, summary, extra, footer }: {
  title: string; groups: string[]; summary?: ComponentChildren; extra?: ComponentChildren; footer?: ComponentChildren;
}) {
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
  const rows: Row[] = useMemo(() => index.items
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

  const present = groups.filter((g) => rows.some((r) => r.item.group === g));
  const groupTabs = [
    { id: 'all', label: 'All', count: rows.filter((r) => !r.locked).length },
    ...present.map((g) => ({ id: g, label: GROUP_LABEL[g] ?? g, count: rows.filter((r) => r.item.group === g && !r.locked).length })),
  ];
  const lockedCount = rows.filter((r) => r.locked).length;
  const openItem = open ? index.get(open) : undefined;
  // Game order with every group shown: break the ledger into its groups.
  const sections = sort === 'default' && group === 'all' && present.length > 1
    ? present.map((g) => ({ g, list: visible.filter((r) => r.item.group === g) })).filter((s) => s.list.length)
    : [{ g: '', list: visible }];

  return (
    <div class="page">
      <header class="page-head">
        <div>
          <h1 class="page-title">{title}</h1>
          <p class="page-sub">Town Hall {th} targets. Tap an item to set levels, queue upgrades or mark one as running.</p>
        </div>
        {summary ? <div class="page-meta">{summary}</div> : null}
      </header>
      {extra}
      <section class="section">
        <div class="toolbar" style={{ marginBottom: '0.5rem' }}>
          <SearchBox value={query} onChange={setQuery} placeholder={`Search ${title.toLowerCase()}`} />
          <Select label="Status" value={statusFilter} onChange={setStatusFilter} options={[
            { id: 'all', label: 'Available' }, { id: 'todo', label: 'Not maxed' }, { id: 'maxed', label: 'Maxed' }, { id: 'locked', label: `Locked (${lockedCount})` },
          ]} />
          <Select label="Sort" value={sort} onChange={setSort} options={[
            { id: 'default', label: 'Game order' }, { id: 'time', label: 'Most time left' }, { id: 'name', label: 'Name' },
          ]} />
        </div>
        {groupTabs.length > 2 ? <Tabs label="Group" options={groupTabs} value={group} onChange={setGroup} /> : null}
        {visible.length ? (
          <div style={{ marginTop: '0.9rem' }}>
            <div class="ihead" aria-hidden="true">
              <span /><span>Item</span><span>Progress</span><span>Remaining cost</span><span class="r">Time left</span><span class="r">Level</span>
            </div>
            {sections.map((s) => (
              <div class={s.g ? 'igroup' : ''} key={s.g || 'flat'}>
                {s.g ? (
                  <div class="igroup-head">
                    <h3>{GROUP_LABEL[s.g] ?? s.g}</h3>
                    <span class="sec-line" />
                    <span>{s.list.filter((r) => r.maxed || r.merged).length}/{s.list.length} maxed</span>
                  </div>
                ) : null}
                <div class="ilist">
                  {s.list.map((r) => <ItemRow key={r.item.id} row={r} th={th} onOpen={() => setOpen(r.item.id)} />)}
                </div>
              </div>
            ))}
          </div>
        ) : <Empty>Nothing matches these filters.</Empty>}
      </section>
      {footer}
      {openItem ? <ItemSheet item={openItem} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

function ItemRow({ row, th, onOpen }: { row: Row; th: number; onOpen: () => void }) {
  const store = useStore();
  const { item, st, locked, maxed, merged } = row;
  const active = st.slots.filter((s) => !s.merged);
  let done = 0, total = 0;
  for (const s of active) { done += Math.min(s.level, s.target); total += s.target; }
  const p = total ? (done / total) * 100 : 100;
  const lowest = active.length ? Math.min(...active.map((s) => s.level)) : 0;
  const finished = maxed || merged;
  const status = locked
    ? <span class="status lock"><Icons.lock size={13} /> TH{unlockTH(item) ?? '?'}</span>
    : merged ? <span class="status max"><Icons.check size={13} /> Merged</span>
    : maxed ? <span class="status max"><Icons.check size={13} /> Max</span>
    : <span class="i-lv">{lowest}<small> / {st.maxAtTH}</small></span>;
  return (
    <button type="button" class={`irow ${finished ? 'is-max' : ''} ${locked ? 'is-lock' : ''}`} onClick={onOpen}
      aria-label={`${item.name}: ${locked ? `unlocks at Town Hall ${unlockTH(item) ?? '?'}` : finished ? `max for Town Hall ${th}` : `level ${lowest} of ${st.maxAtTH}`}`}>
      <ItemArt item={item} size={44} dim={locked} class="i-art" />
      <span class="i-main">
        <span class="i-name">{item.name} <VerBadge status={store.verification?.items[item.id]?.status} compact /></span>
        <span class="i-levels">
          {locked ? `Unlocks at Town Hall ${unlockTH(item) ?? '?'}` : merged ? 'All copies merged' : <Levels slots={st.slots} max={st.maxAtTH} />}
        </span>
      </span>
      {locked || merged ? <span class="i-prog" /> : (
        <span class="i-prog" title={`${fmtInt(done)} of ${fmtInt(total)} levels`}><Meter value={p} /><span class="xsmall muted">{fmtPct(p, 0)}</span></span>
      )}
      <span class="i-cost">{!locked && !finished ? <CostView cost={st.remaining.cost} /> : null}</span>
      <span class="i-time">{!locked && st.remaining.time ? <TimeView time={st.remaining.time} /> : null}</span>
      <span class="i-status">{status}</span>
      {!locked && !finished ? (
        <span class="i-meta"><CostView cost={st.remaining.cost} />{st.remaining.time ? <TimeView time={st.remaining.time} /> : null}</span>
      ) : null}
    </button>
  );
}

/** "L12 ×3 · L11 · Not built" — every distinct level, highest first, maxed levels in green. */
function Levels({ slots, max }: { slots: ItemStatus['slots']; max: number }) {
  const counts = new Map<number, number>();
  for (const s of slots) if (!s.merged) counts.set(s.level, (counts.get(s.level) ?? 0) + 1);
  const merged = slots.filter((s) => s.merged).length;
  const entries = [...counts.entries()].sort((a, b) => b[0] - a[0]);
  return (
    <>
      {entries.map(([lv, n], i) => (
        <span key={lv}>
          {i ? ' · ' : ''}
          <b class={lv >= max ? 'ok-text' : ''}>{lv === 0 ? 'Not built' : `L${lv}`}</b>{n > 1 ? ` ×${n}` : ''}
        </span>
      ))}
      {merged ? ` · ${merged} merged` : ''}
    </>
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
  const p = levelsTotal ? (levelsDone / levelsTotal) * 100 : 100;
  return (
    <Section title="Walls" meta={`${fmtInt(total)} pieces · max level ${max}`} actions={<Btn small onClick={() => setOpen(true)}>Edit walls</Btn>}>
      <div class="row" style={{ gap: '0.9rem', alignItems: 'center' }}>
        <ItemArt item={item} size={44} />
        <div class="grow" style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
          <div class="walls-band">
            {bands.map((b) => <span key={b.level}><b class={b.level >= max ? 'ok-text' : ''}>{b.level === 0 ? 'Not placed' : `L${b.level}`}</b> ×{b.count}</span>)}
          </div>
          <Meter value={p} showPct label="Wall levels" />
          <div class="small">Remaining <CostView cost={remaining} empty="nothing: walls maxed" /></div>
        </div>
      </div>
      {open ? <WallSheet onClose={() => setOpen(false)} /> : null}
    </Section>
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
    <Drawer title="Walls" sub={<><span>Town Hall {th} allows <b>{fmtInt(total)}</b> pieces</span><span>You entered <b class={placed > total ? 'bad-text' : ''}>{fmtInt(placed)}</b></span></>}
      art={<Art k={`item:${WALL}`} size={60} />} onClose={onClose} narrow>
      {placed > total ? <Note kind="warn">That is more than Town Hall {th} allows. Check the counts.</Note> : null}
      {cap ? <Note>Only {cap.maxInstances} walls can reach level {cap.level} (game rule); the rest stop at level {cap.level - 1}.</Note> : null}
      <Section title="Pieces per level">
        <div class="wall-grid">
          {levels.map((lv) => (
            <label class="wall-row" key={lv}>
              <span><b>L{lv}</b></span>
              <NumberInput value={state.village.walls[String(lv)] ?? 0} onChange={(n) => setLevel(lv, n)} max={total} width="5em" label={`Walls at level ${lv}`} />
            </label>
          ))}
        </div>
      </Section>
      <Section title="Queue wall upgrades">
        <div class="inset" style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
          <div class="row wrap" style={{ gap: '0.75rem', alignItems: 'flex-end' }}>
            <Field label="From level"><NumberInput value={from} onChange={setFrom} max={max} width="4em" label="From level" /></Field>
            <Field label="To level"><NumberInput value={to} onChange={setTo} max={max} min={1} width="4em" label="To level" /></Field>
            <Field label="Pieces"><NumberInput value={count} onChange={setCount} min={1} max={total} width="5em" label="Pieces" /></Field>
            <Btn variant="primary" disabled={to <= from} onClick={() => {
              store.set((s) => addToQueue(s, { itemId: WALL, instance: 0, fromLevel: from, toLevel: to, count }));
              store.toast(`Queued ${count} walls ${from} → ${to}`);
            }}>Add to queue</Btn>
          </div>
          {to > from ? (
            <div class="small" style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
              <span><span class="muted">Per piece</span> <CostView cost={step.remaining.cost} base={step.remaining.base} /></span>
              <span><span class="muted">Total for {count}</span> <CostView cost={addInto({}, step.remaining.cost, count)} /></span>
            </div>
          ) : null}
        </div>
      </Section>
      <p class="small muted">Wall upgrades are instant. From level 9, the game lets you pay with Gold or Elixir; the planner counts that as "Gold or Elixir".</p>
    </Drawer>
  );
}

// ---------------------------------------------------------------- super troops

export function SuperTroopsCard() {
  const store = useStore();
  const state = useAppState();
  const list = store.index.data.superTroops;
  if (!list.length) return null;
  const ready = list.filter((st) => (state.village.instances[st.baseItem]?.[0] ?? 0) >= st.minBaseLevel).length;
  return (
    <Section title="Super Troops" meta={`${ready} of ${list.length} can be boosted`}>
      <div class="table-wrap">
        <table class="ledger tight">
          <thead><tr><th>Super Troop</th><th>Needs</th><th>Boost</th><th class="num">Status</th></tr></thead>
          <tbody>
            {list.map((st) => {
              const base = store.index.get(st.baseItem);
              const lv = state.village.instances[st.baseItem]?.[0] ?? 0;
              const ok = lv >= st.minBaseLevel;
              return (
                <tr key={st.id}>
                  <td><span class="name-cell">{base ? <ItemArt item={base} size={28} /> : null}<span>{st.name}</span></span></td>
                  <td class="dim">{base?.name ?? st.baseItem} L{st.minBaseLevel}</td>
                  <td class="nowrap"><CostView cost={st.boostCost} /> <span class="muted">· {st.boostHours / 24}d</span></td>
                  <td class="num">{ok ? <span class="status max"><Icons.check size={13} /> Ready</span> : <span class="status">At L{lv}</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p class="sec-foot">Super Troops have no upgrades of their own: they use the base troop's level. Boosting needs the base troop at the listed level.</p>
    </Section>
  );
}

/** Page-head summary of a set of items: maxed count, remaining cost and time. */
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
    <>
      <span><b style={{ color: 'var(--text)' }}>{done}/{all}</b> maxed ({fmtPct(all ? (done / all) * 100 : 100, 0)})</span>
      <CostView cost={cost} empty="Nothing left" />
      {time ? <TimeView time={time} /> : null}
    </>
  );
}

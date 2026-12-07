// Item details drawer: edit every copy, queue upgrades, mark upgrades as running and read the
// full level table with base and effective costs, requirements and provenance.

import { useMemo, useState } from 'preact/hooks';
import type { Item } from '../../data/types';
import { FACILITY_LABEL } from '../../data/types';
import { absoluteMaxLevel, levelInfo, maxLevelAt, unlockTH } from '../../data/gameIndex';
import { fmtDateTime, fmtDuration } from '../../engine/format';
import { priceLevel } from '../../engine/modifiers';
import { GROUP_LABEL, itemStatus } from '../../engine/progress';
import { blockers, consumedCounts } from '../../engine/village';
import { addToQueue, cancelOngoing, setAllInstances, setEquipment, setInstanceLevel, startOngoing } from '../../state/actions';
import { useAppState, useNow, useStore } from '../store';
import { Btn, CostView, Drawer, Field, ItemArt, Note, NumberInput, Section, Stepper, Tag, TimeView, Toggle, VerBadge } from '../components/common';
import { WORKER_ONE } from '../components/charts';
import { Icons } from '../components/icons';

export function ItemSheet({ item, onClose }: { item: Item; onClose: () => void }) {
  const store = useStore();
  const state = useAppState();
  const now = useNow(15_000);
  const index = store.index;
  const th = state.profile.townHall;
  const consumed = useMemo(() => consumedCounts(index, state), [index, state]);
  const status = itemStatus(state, item, consumed, now);
  const maxAtTH = maxLevelAt(item, th);
  const absMax = absoluteMaxLevel(item);
  const ver = store.verification?.items[item.id];
  const [showAll, setShowAll] = useState(false);
  const [ongoingFor, setOngoingFor] = useState<number | null>(null);
  const isEquipment = item.kind === 'equipment';
  const unlock = unlockTH(item);
  const merger = useMemo(() => index.items.find((i) => i.levels.some((l) => l.consumes?.some((c) => c.item === item.id || index.gearUpOf.get(c.item)?.id === item.id))), [index, item]);

  const queue = (instance: number, from: number, to: number) => {
    if (to <= from) return;
    store.set((s) => addToQueue(s, { itemId: item.id, instance, fromLevel: from, toLevel: to }));
    store.toast(`Queued ${item.name}${status.slots.length > 1 ? ` #${instance + 1}` : ''} → level ${to}`);
  };

  const ongoing = state.ongoing.filter((o) => o.itemId === item.id);
  const instancesQueued = new Set(state.queue.filter((q) => q.itemId === item.id && q.status === 'planned').map((q) => q.instance));
  const levelRows = item.levels.filter((lv) => showAll || lv.level <= Math.max(maxAtTH, 1) + 1);
  const active = status.slots.filter((s) => !s.merged);
  const nextLevel = active.length ? Math.min(...active.map((s) => s.level)) + 1 : 0;
  const multi = status.slots.length > 1;

  return (
    <Drawer onClose={onClose} art={<ItemArt item={item} size={60} />}
      title={<>{item.name} <VerBadge status={ver?.status} compact /></>}
      sub={<>
        <span>{GROUP_LABEL[item.group] ?? item.group}</span>
        <span>Max at TH{th} <b class="gold-text">{maxAtTH || '—'}</b></span>
        <span>Game max <b>{absMax}</b></span>
        {unlock ? <span>Unlocks at TH{unlock}</span> : null}
        {item.rarity ? <span class={`rar-${item.rarity}`} style={{ textTransform: 'capitalize' }}>{item.rarity}</span> : null}
      </>}>
      {item.notes?.length || (maxAtTH === 0 && !isEquipment) ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          {item.notes?.map((n) => <Note key={n}>{n}</Note>)}
          {maxAtTH === 0 && !isEquipment ? <Note kind="warn">Not available at Town Hall {th}{unlock ? ` (unlocks at TH${unlock})` : ''}.</Note> : null}
        </div>
      ) : null}

      {isEquipment ? (
        <EquipmentEditor item={item} />
      ) : (
        <Section title={multi ? `Your ${status.slots.length} copies` : 'Your level'} actions={multi ? (
          <>
            <Btn small onClick={() => store.set((s) => setAllInstances(s, item.id, status.slots.map((sl) => (sl.merged ? sl.level : maxAtTH))))}>All max</Btn>
            <Btn small variant="ghost" onClick={() => store.set((s) => setAllInstances(s, item.id, status.slots.map((sl) => (sl.merged ? sl.level : 0))))}>All not built</Btn>
          </>
        ) : undefined}>
          <ul class="slots">
            {status.slots.map((slot) => {
              const og = ongoing.find((o) => o.instance === slot.index);
              const nextBlock = slot.level < slot.target ? blockers(index, state, item, slot.level + 1, consumed) : [];
              return (
                <li class={`slot ${slot.merged ? 'merged' : ''}`} key={slot.index}>
                  <div class="slot-main">
                    <span class="slot-name">{multi ? `#${slot.index + 1}` : 'Level'}</span>
                    {slot.merged ? (
                      <span class="muted small">Merged{merger ? ` into ${merger.name}` : ''}: counts as complete</span>
                    ) : (
                      <Stepper label={`${item.name} ${slot.index + 1} level`} value={slot.level} max={absMax}
                        onChange={(v) => store.set((s) => setInstanceLevel(s, item.id, slot.index, v))} />
                    )}
                    {!slot.merged && slot.level >= slot.target && slot.level > 0 ? <Tag tone="green"><Icons.check size={12} /> Max</Tag> : null}
                    {slot.aboveMax ? <Tag tone="red">Above TH{th} max</Tag> : null}
                    {instancesQueued.has(slot.index) ? <Tag tone="gold">Queued</Tag> : null}
                  </div>
                  {!slot.merged && slot.level < slot.target ? (
                    <div class="slot-actions">
                      {og ? (
                        <span class="running">
                          <Icons.hammer size={14} /> Upgrading to {og.toLevel}, done {fmtDateTime(og.finishesAt)}
                          <Btn small variant="ghost" onClick={() => store.set((s) => cancelOngoing(s, og.id))}>Cancel</Btn>
                        </span>
                      ) : (
                        <>
                          <Btn small onClick={() => queue(slot.index, slot.level, slot.level + 1)}>Queue → {slot.level + 1}</Btn>
                          {slot.target > slot.level + 1 ? <Btn small onClick={() => queue(slot.index, slot.level, slot.target)}>Queue → max {slot.target}</Btn> : null}
                          {levelInfo(item, slot.level + 1)?.time ? (
                            <Btn small variant="ghost" onClick={() => setOngoingFor(ongoingFor === slot.index ? null : slot.index)}>Upgrading now…</Btn>
                          ) : null}
                        </>
                      )}
                      {nextBlock.length && !og ? <small class="blocked"><Icons.lock size={12} /> {nextBlock.join(' · ')}</small> : null}
                    </div>
                  ) : null}
                  {ongoingFor === slot.index && !og ? (
                    <OngoingForm item={item} level={slot.level} onDone={(finishesAt) => {
                      store.set((s) => startOngoing(s, { itemId: item.id, instance: slot.index, toLevel: slot.level + 1, worker: item.worker, finishesAt }));
                      setOngoingFor(null);
                    }} />
                  ) : null}
                </li>
              );
            })}
          </ul>
          {merger && !status.slots.some((s) => s.merged) ? (
            <p class="sec-foot">Some of these can later be merged into {merger.name}; merged ones then count as complete.</p>
          ) : null}
        </Section>
      )}

      <Section title={`Remaining to max for TH${th}`}>
        <div class="remaining">
          <div><span class="label">Cost</span><div style={{ marginTop: '0.25rem' }}><CostView cost={status.remaining.cost} base={status.remaining.base} empty="Nothing" /></div></div>
          <div>
            <span class="label">{WORKER_ONE[item.worker]} time</span>
            <div style={{ marginTop: '0.25rem' }}>{status.remaining.time > 0 ? <TimeView time={status.remaining.time} base={status.remaining.baseTime} /> : <span class="muted">None</span>}</div>
          </div>
        </div>
      </Section>

      <Section title="Levels" meta={`${item.levels.length} in the game`}>
        <div class="table-wrap">
          <table class="ledger levels tight">
            <thead><tr><th>Lvl</th><th>Cost</th><th>Time</th><th class="num">TH</th><th>Needs</th></tr></thead>
            <tbody>
              {levelRows.map((lv) => {
                const p = priceLevel(lv, item.worker, state.modifiers, now);
                const reached = status.slots.some((s) => s.level >= lv.level);
                const cls = lv.level === nextLevel && lv.th <= th && !reached ? 'next' : reached ? 'reached' : lv.th > th ? 'future' : '';
                return (
                  <tr key={lv.level} class={cls}>
                    <td><b>{lv.level}</b></td>
                    <td><CostView cost={p.cost} base={p.base} compact={false} empty={lv.level === 1 && !lv.time ? 'Unlock' : 'Free'} /></td>
                    <td>{lv.time ? <TimeView time={p.time} base={p.baseTime} /> : <span class="muted">{item.kind === 'wall' || item.kind === 'equipment' ? 'Instant' : '—'}</span>}</td>
                    <td class="num">{lv.th}</td>
                    <td class="small">
                      {lv.req ? `${FACILITY_LABEL[lv.req.facility]} ${lv.req.level}` : ''}
                      {lv.consumes ? `Merges ${lv.consumes.map((c) => `${index.get(c.item)?.name ?? c.item} L${c.level}${c.gearedUp ? ' (geared)' : ''}`).join(' + ')}` : ''}
                      {lv.level === 1 && item.prereq ? `${index.get(item.prereq.item)?.name} L${item.prereq.level}` : ''}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!showAll && item.levels.length > levelRows.length ? (
          <div style={{ marginTop: '0.5rem' }}><Btn small variant="ghost" onClick={() => setShowAll(true)}>Show all {item.levels.length} levels</Btn></div>
        ) : null}
      </Section>

      <Section title="Source">
        <div class="provenance">
          <p>Game file <code>{item.source}</code>, game version {index.data.meta.game.version}.</p>
          <p>
            Wiki cross-check: <VerBadge status={ver?.status} />
            {ver?.levelsCompared ? `, ${ver.levelsCompared} levels compared` : ''}{ver?.page ? ` (page "${ver.page}")` : ''}.
            {ver?.reason ? ` ${ver.reason}` : ''}
          </p>
          {ver?.mismatches?.length ? (
            <ul>
              {ver.mismatches.map((m) => (
                <li key={`${m.level}-${m.field}`}>L{m.level} {m.field}: game {String(m.game)}, wiki {String(m.wiki)}{m.explanation ? `: ${m.explanation}` : ''}</li>
              ))}
            </ul>
          ) : null}
        </div>
      </Section>
    </Drawer>
  );
}

export function EquipmentEditor({ item }: { item: Item }) {
  const store = useStore();
  const state = useAppState();
  const e = state.village.equipment[item.id] ?? { owned: false, level: 0 };
  const max = absoluteMaxLevel(item);
  const th = state.profile.townHall;
  const thMax = maxLevelAt(item, th);
  const queue = (to: number) => {
    store.set((s) => addToQueue(s, { itemId: item.id, instance: 0, fromLevel: e.level, toLevel: to }));
    store.toast(`Queued ${item.name} → level ${to}`);
  };
  const nextBlock = e.owned && e.level < max ? blockers(store.index, state, item, e.level + 1) : [];
  return (
    <Section title="Your equipment">
      <Toggle checked={e.owned} label={item.claimable ? 'Owned (event / shop equipment)' : 'Owned (free from the Blacksmith)'}
        onChange={(owned) => store.set((s) => setEquipment(s, item.id, { owned, level: owned ? Math.max(1, e.level) : 0 }))} />
      {e.owned ? (
        <ul class="slots" style={{ marginTop: '0.6rem' }}>
          <li class="slot">
            <div class="slot-main">
              <span class="slot-name">Level</span>
              <Stepper label={`${item.name} level`} value={Math.max(1, e.level)} min={1} max={max}
                onChange={(v) => store.set((s) => setEquipment(s, item.id, { owned: true, level: v }))} />
              {e.level >= max ? <Tag tone="green"><Icons.check size={12} /> Max</Tag> : null}
            </div>
            {e.level < max ? (
              <div class="slot-actions">
                <Btn small onClick={() => queue(e.level + 1)}>Queue → {e.level + 1}</Btn>
                {thMax > e.level + 1 ? <Btn small onClick={() => queue(thMax)}>Queue → {thMax} (TH{th} max)</Btn> : null}
                {nextBlock.length ? <small class="blocked"><Icons.lock size={12} /> {nextBlock.join(' · ')}</small> : null}
              </div>
            ) : null}
          </li>
        </ul>
      ) : null}
    </Section>
  );
}

function OngoingForm({ item, level, onDone }: { item: Item; level: number; onDone: (finishesAt: Date) => void }) {
  const store = useStore();
  const state = useAppState();
  const info = levelInfo(item, level + 1);
  const full = info ? priceLevel(info, item.worker, state.modifiers, new Date()).time : 0;
  const [d, setD] = useState(Math.floor(full / 86400));
  const [h, setH] = useState(Math.floor((full % 86400) / 3600));
  const [m, setM] = useState(Math.floor((full % 3600) / 60));
  const secs = d * 86400 + h * 3600 + m * 60;
  return (
    <div class="inset" style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
      <p class="small" style={{ color: 'var(--text-2)' }}>Time left on the in-game timer (full upgrade: {fmtDuration(full)}). Costs of a running upgrade are already paid.</p>
      <div class="row wrap" style={{ gap: '0.75rem', alignItems: 'flex-end' }}>
        <Field label="Days"><NumberInput value={d} onChange={setD} max={60} width="3.5em" label="Days left" /></Field>
        <Field label="Hours"><NumberInput value={h} onChange={setH} max={23} width="3.5em" label="Hours left" /></Field>
        <Field label="Minutes"><NumberInput value={m} onChange={setM} max={59} width="3.5em" label="Minutes left" /></Field>
        <Btn variant="primary" disabled={secs <= 0} onClick={() => {
          const busy = state.ongoing.filter((o) => o.worker === 'builder').length;
          if (item.worker === 'builder' && busy >= state.builders.count) store.toast('All builders are already busy', 'warn');
          onDone(new Date(Date.now() + secs * 1000));
        }}>Start timer</Btn>
      </div>
    </div>
  );
}

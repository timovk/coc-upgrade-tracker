// Detail sheet for one item: edit every instance, queue upgrades, mark upgrades as running and
// read the full level table with base and effective costs, requirements and provenance.

import { useMemo, useState } from 'preact/hooks';
import type { Item } from '../../data/types';
import { FACILITY_LABEL } from '../../data/types';
import { absoluteMaxLevel, levelInfo, maxLevelAt, unlockTH } from '../../data/gameIndex';
import { fmtDateTime, fmtDuration } from '../../engine/format';
import { priceLevel } from '../../engine/modifiers';
import { itemStatus } from '../../engine/progress';
import { blockers, consumedCounts } from '../../engine/village';
import { addToQueue, cancelOngoing, setAllInstances, setEquipment, setInstanceLevel, startOngoing } from '../../state/actions';
import { GROUP_LABEL } from '../../engine/progress';
import { useAppState, useNow, useStore } from '../store';
import { Btn, CostView, Notice, NumberInput, Sheet, Stepper, TimeView, Toggle, VerBadge } from '../components/common';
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

  return (
    <Sheet title={<>{item.name} <VerBadge status={ver?.status} compact /></>} onClose={onClose} wide>
      <div class="item-meta">
        <span class="pill">{GROUP_LABEL[item.group] ?? item.group}</span>
        <span>Max at TH{th}: <strong>{maxAtTH || '—'}</strong></span>
        <span>Game max: <strong>{absMax}</strong></span>
        {unlock ? <span>Unlocks at TH{unlock}</span> : null}
        {item.rarity ? <span class={`pill rarity-${item.rarity}`}>{item.rarity}</span> : null}
      </div>
      {item.notes?.map((n) => <Notice key={n}>{n}</Notice>)}
      {maxAtTH === 0 && !isEquipment ? <Notice kind="warn">Not available at Town Hall {th}{unlock ? ` (unlocks at TH${unlock})` : ''}.</Notice> : null}

      {isEquipment ? (
        <EquipmentEditor item={item} />
      ) : (
        <div class="instances">
          {status.slots.length > 1 ? (
            <div class="bulk">
              <span>Set all:</span>
              <Btn small onClick={() => store.set((s) => setAllInstances(s, item.id, status.slots.map((sl) => (sl.merged ? sl.level : maxAtTH))))}>Max for TH{th}</Btn>
              <Btn small variant="ghost" onClick={() => store.set((s) => setAllInstances(s, item.id, status.slots.map((sl) => (sl.merged ? sl.level : 0))))}>Not built</Btn>
            </div>
          ) : null}
          {status.slots.map((slot) => {
            const og = ongoing.find((o) => o.instance === slot.index);
            const nextBlock = slot.level < slot.target ? blockers(index, state, item, slot.level + 1, consumed) : [];
            return (
              <div class={`instance ${slot.merged ? 'merged' : ''}`} key={slot.index}>
                <div class="instance-main">
                  <span class="instance-name">{status.slots.length > 1 ? `#${slot.index + 1}` : 'Level'}</span>
                  {slot.merged ? (
                    <span class="muted">Merged{merger ? ` into ${merger.name}` : ''} — counts as complete</span>
                  ) : (
                    <Stepper label={`${item.name} ${slot.index + 1} level`} value={slot.level} max={absMax}
                      onChange={(v) => store.set((s) => setInstanceLevel(s, item.id, slot.index, v))} />
                  )}
                  {!slot.merged && slot.level >= slot.target && slot.level > 0 ? <span class="ok-tag"><Icons.check size={14} /> Max</span> : null}
                  {slot.aboveMax ? <span class="warn-tag">Above TH{th} max</span> : null}
                  {instancesQueued.has(slot.index) ? <span class="pill">Queued</span> : null}
                </div>
                {!slot.merged && slot.level < slot.target ? (
                  <div class="instance-actions">
                    {og ? (
                      <span class="ongoing">
                        <Icons.hammer size={14} /> Upgrading to {og.toLevel} — done {fmtDateTime(og.finishesAt)}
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
                    {nextBlock.length && !og ? <small class="blocked">{nextBlock.join(' · ')}</small> : null}
                  </div>
                ) : null}
                {ongoingFor === slot.index && !og ? (
                  <OngoingForm item={item} level={slot.level} onDone={(finishesAt) => {
                    store.set((s) => startOngoing(s, { itemId: item.id, instance: slot.index, toLevel: slot.level + 1, worker: item.worker, finishesAt }));
                    setOngoingFor(null);
                  }} />
                ) : null}
              </div>
            );
          })}
          {merger && !status.slots.some((s) => s.merged) ? (
            <p class="muted small">Some of these can later be merged into {merger.name}; merged ones then count as complete.</p>
          ) : null}
        </div>
      )}

      <div class="remaining-box">
        <strong>Remaining to max for TH{th}</strong>
        <div><CostView cost={status.remaining.cost} base={status.remaining.base} empty="Nothing" /></div>
        {status.remaining.time > 0 ? <div><TimeView time={status.remaining.time} base={status.remaining.baseTime} /> of {item.worker === 'builder' ? 'builder' : item.worker === 'laboratory' ? 'Laboratory' : item.worker === 'petHouse' ? 'Pet House' : 'Blacksmith'} time</div> : null}
      </div>

      <h3>Levels</h3>
      <div class="table-wrap">
        <table class="levels">
          <thead><tr><th>Lvl</th><th>Cost</th><th>Time</th><th>TH</th><th>Needs</th></tr></thead>
          <tbody>
            {levelRows.map((lv) => {
              const p = priceLevel(lv, item.worker, state.modifiers, now);
              const reached = status.slots.some((s) => s.level >= lv.level);
              return (
                <tr key={lv.level} class={`${lv.th > th ? 'future' : ''} ${reached ? 'reached' : ''}`}>
                  <td>{lv.level}</td>
                  <td><CostView cost={p.cost} base={p.base} compact={false} empty={lv.level === 1 && !lv.time ? 'Unlock' : 'Free'} /></td>
                  <td>{lv.time ? <TimeView time={p.time} base={p.baseTime} /> : <span class="muted">{item.kind === 'wall' || item.kind === 'equipment' ? 'Instant' : '—'}</span>}</td>
                  <td>{lv.th}</td>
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
        <Btn small variant="ghost" onClick={() => setShowAll(true)}>Show all {item.levels.length} levels</Btn>
      ) : null}

      <div class="provenance small muted">
        <p>Source: game file <code>{item.source}</code> (game version {index.data.meta.game.version}).</p>
        <p>
          Wiki cross-check: <VerBadge status={ver?.status} />
          {ver?.levelsCompared ? ` — ${ver.levelsCompared} levels compared` : ''}{ver?.page ? ` (page "${ver.page}")` : ''}.
          {ver?.reason ? ` ${ver.reason}` : ''}
        </p>
        {ver?.mismatches?.length ? (
          <ul>
            {ver.mismatches.map((m) => (
              <li key={`${m.level}-${m.field}`}>L{m.level} {m.field}: game {String(m.game)}, wiki {String(m.wiki)}{m.explanation ? ` — ${m.explanation}` : ''}</li>
            ))}
          </ul>
        ) : null}
      </div>
    </Sheet>
  );
}

function EquipmentEditor({ item }: { item: Item }) {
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
    <div class="instances">
      <Toggle checked={e.owned} label={item.claimable ? 'Owned (event / shop equipment)' : 'Owned (free from the Blacksmith)'}
        onChange={(owned) => store.set((s) => setEquipment(s, item.id, { owned, level: owned ? Math.max(1, e.level) : 0 }))} />
      {e.owned ? (
        <div class="instance">
          <div class="instance-main">
            <span class="instance-name">Level</span>
            <Stepper label={`${item.name} level`} value={Math.max(1, e.level)} min={1} max={max}
              onChange={(v) => store.set((s) => setEquipment(s, item.id, { owned: true, level: v }))} />
            {e.level >= max ? <span class="ok-tag"><Icons.check size={14} /> Max</span> : null}
          </div>
          {e.level < max ? (
            <div class="instance-actions">
              <Btn small onClick={() => queue(e.level + 1)}>Queue → {e.level + 1}</Btn>
              {thMax > e.level + 1 ? <Btn small onClick={() => queue(thMax)}>Queue → {thMax} (TH{th} max)</Btn> : null}
              {nextBlock.length ? <small class="blocked">{nextBlock.join(' · ')}</small> : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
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
    <div class="ongoing-form">
      <p class="small">Time left on the in-game timer (full upgrade: {fmtDuration(full)}). Costs of a running upgrade are already paid.</p>
      <div class="row gap">
        <label>Days <NumberInput value={d} onChange={setD} max={60} width="3em" label="Days left" /></label>
        <label>Hours <NumberInput value={h} onChange={setH} max={23} width="3em" label="Hours left" /></label>
        <label>Min <NumberInput value={m} onChange={setM} max={59} width="3em" label="Minutes left" /></label>
        <Btn small variant="primary" disabled={secs <= 0} onClick={() => {
          const busy = state.ongoing.filter((o) => o.worker === 'builder').length;
          if (item.worker === 'builder' && busy >= state.builders.count) store.toast('All builders are already busy', 'warn');
          onDone(new Date(Date.now() + secs * 1000));
        }}>Start</Btn>
      </div>
    </div>
  );
}

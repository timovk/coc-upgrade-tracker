// Upgrade queue: order, workers, earliest completion dates, pause, done history.

import { useMemo, useState } from 'preact/hooks';
import { addSeconds, fmtCompact, fmtDate, fmtDateTime, fmtDays, fmtDuration } from '../../engine/format';
import { builderSlots, resourceForecast, scheduleQueue } from '../../engine/scheduler';
import { cancelOngoing, clearDoneQueue, markQueueDone, moveInQueue, removeFromQueue, update } from '../../state/actions';
import { useAppState, useNow, useStore } from '../store';
import { Btn, Card, CostView, Empty, Notice, ResourceLabel, Toggle } from '../components/common';
import { Timeline, type TimelineBar, WORKER_ONE } from '../components/charts';
import { Icons } from '../components/icons';

export function QueueScreen() {
  const store = useStore();
  const state = useAppState();
  const now = useNow();
  const index = store.index;
  const hasIncome = Object.values(state.income).some((v) => v > 0);
  const [realistic, setRealistic] = useState(hasIncome);
  const [showDone, setShowDone] = useState(false);
  const q = useMemo(() => scheduleQueue(index, state, now, realistic), [index, state, now, realistic]);
  const slots = builderSlots(state, now);
  const planned = state.queue.filter((e) => e.status === 'planned');
  const done = state.queue.filter((e) => e.status === 'done');
  const lines = resourceForecast(q.totalCost, state.balances, state.income).filter((l) => l.need > 0);

  const lanes = [
    ...slots.map((s) => ({ id: `b${s.index}`, label: s.label, worker: 'builder' as const })),
    { id: 'lab', label: 'Laboratory', worker: 'laboratory' as const },
    { id: 'pet', label: 'Pet House', worker: 'petHouse' as const },
  ];
  const bars: TimelineBar[] = [];
  for (const r of q.running) {
    const og = state.ongoing.find((o) => o.id === r.ongoingId);
    if (!og || r.end <= 0) continue;
    const lane = r.worker === 'builder' ? `b${r.builder}` : r.worker === 'laboratory' ? 'lab' : 'pet';
    bars.push({ id: r.ongoingId, lane, worker: r.worker, start: 0, end: r.end, running: true,
      label: `${index.get(og.itemId)?.name ?? og.itemId} → ${og.toLevel} (running)`, detail: `done ${fmtDateTime(og.finishesAt)}` });
  }
  for (const e of q.entries) {
    if (e.problem || !Number.isFinite(e.end) || e.end <= e.start) continue;
    const lane = e.job.worker === 'builder' ? `b${e.builder}` : e.job.worker === 'laboratory' ? 'lab' : 'pet';
    bars.push({ id: e.entryId, lane, worker: e.job.worker, start: e.start, end: e.end, label: `${e.job.item?.name} → ${e.job.entry.toLevel}`,
      detail: `${fmtDateTime(addSeconds(now, e.start)!)} – ${fmtDateTime(addSeconds(now, e.end)!)}` });
  }
  const usedLanes = lanes.filter((l) => bars.some((b) => b.lane === l.id));

  const doneMsg = (id: string) => {
    const r = markQueueDone(index, state, id);
    store.set(r.state);
    if (r.message) store.toast(r.message, 'warn');
  };

  return (
    <div class="screen">
      <h1 class="screen-title">Upgrade queue</h1>
      <div class="grid-2">
        <Card title="Plan">
          <Toggle checked={realistic} onChange={setRealistic} label="Realistic: wait for resources"
            hint={hasIncome ? 'Uses your balances and daily income. Resources are spent in queue order.' : 'Set your daily income in the Planner or Settings to use this.'} />
          <Toggle checked={state.planningPaused} onChange={(v) => store.set((s) => update(s, (x) => { x.planningPaused = v; if (!v) x.pausedUntil = null; }))}
            label="Pause planning" hint="Running upgrades continue; planned ones start after the pause." />
          {state.planningPaused ? (
            <label class="row gap small">Resume on
              <input type="date" class="input" value={state.pausedUntil ? state.pausedUntil.slice(0, 10) : ''}
                onChange={(e) => {
                  const v = (e.currentTarget as HTMLInputElement).value;
                  store.set((s) => update(s, (x) => { x.pausedUntil = v ? new Date(`${v}T00:00:00`).toISOString() : null; }));
                }} />
            </label>
          ) : null}
          <div class="big-date">
            <span class="muted small">Earliest completion</span>
            <strong>{!planned.length ? '—' : q.paused && !state.pausedUntil ? 'Paused' : Number.isFinite(q.finish) ? fmtDateTime(addSeconds(now, q.finish)!) : 'Not with current income'}</strong>
            {planned.length && Number.isFinite(q.finish) && !(q.paused && !state.pausedUntil) ? <span class="small">in {fmtDuration(q.finish)}</span> : null}
          </div>
          <p class="small muted">{slots.length} builders, {slots.filter((s) => s.unavailable).length} unavailable, {state.ongoing.filter((o) => o.worker === 'builder').length} busy now
            {state.modifiers.helpers.builderApprentice ? ` · Builder's Apprentice L${state.modifiers.helpers.builderApprentice}` : ''}
            {state.modifiers.helpers.labAssistant ? ` · Lab Assistant L${state.modifiers.helpers.labAssistant}` : ''}
            {state.modifiers.goldPass.active ? ' · Gold Pass active' : ''}.
          </p>
        </Card>

        <Card title="Queue cost">
          {lines.length ? (
            <table class="compact">
              <thead><tr><th>Resource</th><th>Needed</th><th>Have</th><th>Short</th><th>Days</th></tr></thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.key} class={l.shortfall > 0 ? 'short' : ''}>
                    <td><ResourceLabel k={l.key} /></td><td>{fmtCompact(l.need)}</td><td>{fmtCompact(l.have)}</td>
                    <td>{l.shortfall > 0 ? fmtCompact(l.shortfall) : '—'}</td><td>{fmtDays(l.days)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <Empty>Nothing queued.</Empty>}
        </Card>
      </div>

      {state.ongoing.length ? (
        <Card title="Running now">
          <ul class="queue-list">
            {state.ongoing.map((o) => (
              <li class="queue-item running" key={o.id}>
                <div class="q-main">
                  <strong>{index.get(o.itemId)?.name ?? o.itemId}{(state.village.instances[o.itemId]?.length ?? 0) > 1 ? ` #${o.instance + 1}` : ''} → {o.toLevel}</strong>
                  <span class="small muted">{WORKER_ONE[o.worker]}{q.running.find((r) => r.ongoingId === o.id)?.builder != null ? ` ${q.running.find((r) => r.ongoingId === o.id)!.builder! + 1}` : ''} · done {fmtDateTime(o.finishesAt)} ({fmtDuration((new Date(o.finishesAt).getTime() - now.getTime()) / 1000)})</span>
                </div>
                <Btn small variant="ghost" onClick={() => store.set((s) => cancelOngoing(s, o.id))}>Cancel</Btn>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {usedLanes.length ? (
        <Card title="Timeline">
          <Timeline bars={bars} lanes={usedLanes} now={now} horizon={Math.max(...bars.map((b) => b.end))} />
        </Card>
      ) : null}

      <Card title={`Planned (${planned.length})`}>
        {q.paused && !state.pausedUntil && planned.length ? <Notice>Planning is paused with no resume date, so no dates are shown.</Notice> : null}
        {planned.length ? (
          <ol class="queue-list">
            {q.entries.map((e, i) => {
              const it = e.job.item;
              const entry = e.job.entry;
              const multi = it && (state.village.instances[it.id]?.length ?? 0) > 1;
              const showDates = !(q.paused && !state.pausedUntil);
              return (
                <li class={`queue-item ${e.problem ? 'problem' : ''}`} key={e.entryId}>
                  <span class="q-num">{i + 1}</span>
                  <div class="q-main">
                    <strong>{it?.name ?? entry.itemId}{multi ? ` #${entry.instance + 1}` : ''}{it?.kind === 'wall' ? ` ×${e.job.count}` : ''} <span class="muted">{entry.fromLevel} → {entry.toLevel}</span></strong>
                    <span class="small"><CostView cost={e.job.cost} base={e.job.baseCost} />{e.job.duration ? <> · <Icons.clock size={12} /> {fmtDuration(e.job.duration)}</> : null}</span>
                    {e.problem ? <span class="small warn-text">{e.problem}</span> : showDates ? (
                      <span class="small muted">
                        {it ? WORKER_ONE[e.job.worker] : ''}{e.builder !== null ? ` ${e.builder + 1}` : ''}
                        {Number.isFinite(e.start) ? ` · start ${fmtDate(addSeconds(now, e.start)!)} · done ${fmtDateTime(addSeconds(now, e.end)!)}` : ' · not affordable with current income'}
                        {e.waitedFor ? ` · waits for ${e.waitedFor}` : ''}
                      </span>
                    ) : null}
                  </div>
                  <div class="q-actions">
                    <button type="button" class="icon-btn" aria-label="Move up" disabled={i === 0} onClick={() => store.set((s) => moveInQueue(s, entry.id, i - 1))}><Icons.up size={16} /></button>
                    <button type="button" class="icon-btn" aria-label="Move down" disabled={i === q.entries.length - 1} onClick={() => store.set((s) => moveInQueue(s, entry.id, i + 1))}><Icons.down size={16} /></button>
                    <button type="button" class="icon-btn ok" aria-label="Mark done" title="Mark done (raises the level)" onClick={() => doneMsg(entry.id)}><Icons.check size={16} /></button>
                    <button type="button" class="icon-btn danger" aria-label="Remove" onClick={() => store.set((s) => removeFromQueue(s, entry.id))}><Icons.trash size={16} /></button>
                  </div>
                </li>
              );
            })}
          </ol>
        ) : <Empty>Add upgrades from the Buildings, Army, Heroes or Equipment screens, or from the Planner's suggestions.</Empty>}
        <p class="muted small">Builders work in parallel: each entry goes to the next free builder, after the previous level of the same building. The Laboratory and Pet House run one upgrade at a time. Walls and equipment are instant. Helpers are estimated as hours saved per day.</p>
      </Card>

      {done.length ? (
        <Card title={`Done (${done.length})`} actions={<><Btn small variant="ghost" onClick={() => setShowDone(!showDone)}>{showDone ? 'Hide' : 'Show'}</Btn><Btn small variant="ghost" onClick={() => store.set(clearDoneQueue(state))}>Clear</Btn></>}>
          {showDone ? (
            <ul class="queue-list">
              {done.map((d) => (
                <li class="queue-item done" key={d.id}>
                  <div class="q-main">
                    <span>{index.get(d.itemId)?.name ?? d.itemId}{d.count ? ` ×${d.count}` : ''} {d.fromLevel} → {d.toLevel}</span>
                    <span class="small muted">{d.doneAt ? fmtDateTime(d.doneAt) : ''}</span>
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
        </Card>
      ) : null}
    </div>
  );
}

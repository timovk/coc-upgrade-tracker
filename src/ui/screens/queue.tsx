// Upgrade queue: order, workers, earliest completion dates, pause, done history.

import { useMemo, useState } from 'preact/hooks';
import { addSeconds, fmtCompact, fmtDate, fmtDateTime, fmtDays, fmtDuration } from '../../engine/format';
import { builderSlots, resourceForecast, scheduleQueue } from '../../engine/scheduler';
import { cancelOngoing, clearDoneQueue, markQueueDone, moveInQueue, removeFromQueue, update } from '../../state/actions';
import { useAppState, useNow, useStore } from '../store';
import { Art, Btn, CostView, Empty, Field, ItemArt, Note, ResourceLabel, Section, Toggle } from '../components/common';
import { Timeline, type TimelineBar, WORKER_ART, WORKER_ONE } from '../components/charts';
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

  const laneLabel = (label: string, art: string) => <><Art k={art} size={22} /><span>{label}</span></>;
  const lanes = [
    ...slots.map((s) => ({ id: `b${s.index}`, label: laneLabel(s.label, WORKER_ART.builder), worker: 'builder' as const })),
    { id: 'lab', label: laneLabel('Laboratory', WORKER_ART.laboratory), worker: 'laboratory' as const },
    { id: 'pet', label: laneLabel('Pet House', WORKER_ART.petHouse), worker: 'petHouse' as const },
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

  const pausedNoDate = q.paused && !state.pausedUntil;
  const finishText = !planned.length ? '—' : pausedNoDate ? 'Paused' : Number.isFinite(q.finish) ? fmtDateTime(addSeconds(now, q.finish)!) : 'Not with current income';
  const finishBad = planned.length > 0 && !pausedNoDate && !Number.isFinite(q.finish);

  return (
    <div class="page">
      <header class="page-head">
        <div>
          <h1 class="page-title">Upgrade queue</h1>
          <p class="page-sub">Your order of upgrades, scheduled over builders, the Laboratory and the Pet House.</p>
        </div>
        <div class="page-meta">
          <span><b style={{ color: 'var(--text)' }}>{planned.length}</b> planned</span>
          <span><b style={{ color: 'var(--text)' }}>{state.ongoing.length}</b> running</span>
          <span><b style={{ color: 'var(--text)' }}>{done.length}</b> done</span>
        </div>
      </header>

      <div class="split wide-right">
        <Section title="Plan">
          <div class="finish">
            <span class="label">Earliest completion</span>
            <span class={`figure ${finishBad ? 'bad' : ''}`}>{finishText}</span>
            {planned.length && Number.isFinite(q.finish) && !pausedNoDate ? <span class="small muted">in {fmtDuration(q.finish)}</span> : null}
          </div>
          <div class="form-stack" style={{ marginTop: '1rem' }}>
            <Toggle checked={realistic} onChange={setRealistic} label="Realistic: wait for resources"
              hint={hasIncome ? 'Uses your balances and daily income. Resources are spent in queue order.' : 'Set your daily income in the Planner or Settings to use this.'} />
            <Toggle checked={state.planningPaused} onChange={(v) => store.set((s) => update(s, (x) => { x.planningPaused = v; if (!v) x.pausedUntil = null; }))}
              label="Pause planning" hint="Running upgrades continue; planned ones start after the pause." />
            {state.planningPaused ? (
              <Field label="Resume on" htmlFor="resume-date">
                <input id="resume-date" type="date" class="input" value={state.pausedUntil ? state.pausedUntil.slice(0, 10) : ''}
                  onChange={(e) => {
                    const v = (e.currentTarget as HTMLInputElement).value;
                    store.set((s) => update(s, (x) => { x.pausedUntil = v ? new Date(`${v}T00:00:00`).toISOString() : null; }));
                  }} />
              </Field>
            ) : null}
          </div>
          <p class="sec-foot">{slots.length} builders, {slots.filter((s) => s.unavailable).length} unavailable, {state.ongoing.filter((o) => o.worker === 'builder').length} busy now
            {state.modifiers.helpers.builderApprentice ? ` · Builder's Apprentice L${state.modifiers.helpers.builderApprentice}` : ''}
            {state.modifiers.helpers.labAssistant ? ` · Lab Assistant L${state.modifiers.helpers.labAssistant}` : ''}
            {state.modifiers.goldPass.active ? ' · Gold Pass active' : ''}.
          </p>
        </Section>

        <Section title="Queue cost">
          {lines.length ? (
            <div class="table-wrap">
              <table class="ledger">
                <thead><tr><th>Resource</th><th class="num">Needed</th><th class="num">Have</th><th class="num">Short</th><th class="num">Days</th></tr></thead>
                <tbody>
                  {lines.map((l) => (
                    <tr key={l.key} class={l.shortfall > 0 ? 'hl' : ''}>
                      <td><ResourceLabel k={l.key} /></td>
                      <td class="num">{fmtCompact(l.need)}</td>
                      <td class="num">{fmtCompact(l.have)}</td>
                      <td class="num">{l.shortfall > 0 ? fmtCompact(l.shortfall) : <span class="faint">—</span>}</td>
                      <td class="num">{fmtDays(l.days)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <Empty>Nothing queued.</Empty>}
        </Section>
      </div>

      {state.ongoing.length ? (
        <Section title="Running now" meta={`${state.ongoing.length} upgrade${state.ongoing.length === 1 ? '' : 's'}`}>
          <ul class="qlist">
            {state.ongoing.map((o) => {
              const it = index.get(o.itemId);
              const b = q.running.find((r) => r.ongoingId === o.id)?.builder;
              return (
                <li class="qrow running" key={o.id}>
                  <span class="q-n"><Icons.hammer size={16} /></span>
                  {it ? <ItemArt item={it} size={36} /> : <span class="art-ph" />}
                  <div class="q-main">
                    <span class="q-title">{it?.name ?? o.itemId}{(state.village.instances[o.itemId]?.length ?? 0) > 1 ? ` #${o.instance + 1}` : ''}<span class="lv">→ {o.toLevel}</span></span>
                    <span class="q-when">{WORKER_ONE[o.worker]}{b != null ? ` ${b + 1}` : ''} · done <b>{fmtDateTime(o.finishesAt)}</b> ({fmtDuration((new Date(o.finishesAt).getTime() - now.getTime()) / 1000)})</span>
                  </div>
                  <div class="q-actions"><Btn small variant="ghost" onClick={() => store.set((s) => cancelOngoing(s, o.id))}>Cancel</Btn></div>
                </li>
              );
            })}
          </ul>
        </Section>
      ) : null}

      {usedLanes.length ? (
        <Section title="Timeline">
          <Timeline bars={bars} lanes={usedLanes} now={now} horizon={Math.max(...bars.map((b) => b.end))} />
        </Section>
      ) : null}

      <Section title="Planned" meta={`${planned.length} upgrade${planned.length === 1 ? '' : 's'}`}>
        {pausedNoDate && planned.length ? <div style={{ marginBottom: '0.6rem' }}><Note>Planning is paused with no resume date, so no dates are shown.</Note></div> : null}
        {planned.length ? (
          <ol class="qlist">
            {q.entries.map((e, i) => {
              const it = e.job.item;
              const entry = e.job.entry;
              const multi = it && (state.village.instances[it.id]?.length ?? 0) > 1;
              return (
                <li class={`qrow ${e.problem ? 'problem' : ''}`} key={e.entryId}>
                  <span class="q-n">{i + 1}</span>
                  {it ? <ItemArt item={it} size={36} /> : <span class="art-ph" />}
                  <div class="q-main">
                    <span class="q-title">
                      {it?.name ?? entry.itemId}{multi ? ` #${entry.instance + 1}` : ''}{it?.kind === 'wall' ? ` ×${e.job.count}` : ''}
                      <span class="lv">{entry.fromLevel} → {entry.toLevel}</span>
                    </span>
                    <span class="q-sub row wrap" style={{ gap: '0.15rem 0.8rem' }}>
                      <CostView cost={e.job.cost} base={e.job.baseCost} />
                      {e.job.duration ? <span class="time"><Icons.clock size={13} />{fmtDuration(e.job.duration)}</span> : null}
                    </span>
                    {e.problem ? <span class="q-when"><Icons.warn size={12} /> {e.problem}</span> : !pausedNoDate ? (
                      <span class="q-when">
                        {it ? WORKER_ONE[e.job.worker] : ''}{e.builder !== null ? ` ${e.builder + 1}` : ''}
                        {Number.isFinite(e.start) ? <> · start {fmtDate(addSeconds(now, e.start)!)} · done <b>{fmtDateTime(addSeconds(now, e.end)!)}</b></> : ' · not affordable with current income'}
                        {e.waitedFor ? ` · waits for ${e.waitedFor}` : ''}
                      </span>
                    ) : null}
                  </div>
                  <div class="q-actions">
                    <button type="button" class="iconbtn" aria-label="Move up" disabled={i === 0} onClick={() => store.set((s) => moveInQueue(s, entry.id, i - 1))}><Icons.up size={16} /></button>
                    <button type="button" class="iconbtn" aria-label="Move down" disabled={i === q.entries.length - 1} onClick={() => store.set((s) => moveInQueue(s, entry.id, i + 1))}><Icons.down size={16} /></button>
                    <button type="button" class="iconbtn ok" aria-label="Mark done" title="Mark done (raises the level)" onClick={() => doneMsg(entry.id)}><Icons.check size={16} /></button>
                    <button type="button" class="iconbtn danger" aria-label="Remove" onClick={() => store.set((s) => removeFromQueue(s, entry.id))}><Icons.trash size={16} /></button>
                  </div>
                </li>
              );
            })}
          </ol>
        ) : <Empty>Add upgrades from the Buildings, Army, Heroes or Equipment screens, or from the Planner's suggestions.</Empty>}
        <p class="sec-foot">Builders work in parallel: each entry goes to the next free builder, after the previous level of the same building. The Laboratory and Pet House run one upgrade at a time. Walls and equipment are instant. Helpers are estimated as hours saved per day.</p>
      </Section>

      {done.length ? (
        <Section title="Done" meta={`${done.length}`} actions={<><Btn small variant="ghost" onClick={() => setShowDone(!showDone)}>{showDone ? 'Hide' : 'Show'}</Btn><Btn small variant="ghost" onClick={() => store.set(clearDoneQueue(state))}>Clear</Btn></>}>
          {showDone ? (
            <ul class="qlist">
              {done.map((d) => {
                const it = index.get(d.itemId);
                return (
                  <li class="qrow done" key={d.id}>
                    <span class="q-n"><Icons.check size={14} /></span>
                    {it ? <ItemArt item={it} size={36} /> : <span class="art-ph" />}
                    <div class="q-main">
                      <span class="q-title">{it?.name ?? d.itemId}{d.count ? ` ×${d.count}` : ''}<span class="lv">{d.fromLevel} → {d.toLevel}</span></span>
                      <span class="q-when">{d.doneAt ? fmtDateTime(d.doneAt) : ''}</span>
                    </div>
                    <span />
                  </li>
                );
              })}
            </ul>
          ) : null}
        </Section>
      ) : null}
    </div>
  );
}

// Home: overall progress, workers, queue preview, resources and warnings.

import { useMemo } from 'preact/hooks';
import { fmtDate, fmtDateTime, fmtDays, fmtDuration, fmtPct, addSeconds } from '../../engine/format';
import { analyzeAccount, CATEGORY_LABEL, type CategoryId, nextTHPreview, pct, TIMED_CATEGORIES } from '../../engine/progress';
import { builderSlots, DAY, resourceForecast, scheduleQueue } from '../../engine/scheduler';
import { BALANCE_KEYS } from '../../state/schema';
import { useAppState, useNow, useStore } from '../store';
import { Card, CostView, Notice, ResourceLabel, Ring, Stat, TimeView } from '../components/common';
import { BarList } from '../components/charts';
import { Icons } from '../components/icons';
import { fmtCompact } from '../../engine/format';
import { navigate } from '../router';

export function Dashboard() {
  const store = useStore();
  const state = useAppState();
  const now = useNow();
  const index = store.index;
  const a = useMemo(() => analyzeAccount(index, state, { now }), [index, state, now]);
  const realistic = Object.values(state.income).some((v) => v > 0);
  const q = useMemo(() => scheduleQueue(index, state, now, realistic), [index, state, now, realistic]);
  const preview = useMemo(() => nextTHPreview(index, state, now), [index, state, now]);
  const th = state.profile.townHall;
  const slots = builderSlots(state, now);
  const busyBuilders = state.ongoing.filter((o) => o.worker === 'builder');
  const labBusy = state.ongoing.find((o) => o.worker === 'laboratory');
  const petBusy = state.ongoing.find((o) => o.worker === 'petHouse');
  const planned = q.entries.filter((e) => !e.problem).slice(0, 4);
  const shortages = resourceForecast(q.totalCost, state.balances, state.income).filter((l) => l.shortfall > 0);

  const cats = (Object.keys(CATEGORY_LABEL) as CategoryId[]).filter((c) => a.categories[c].total > 0);

  return (
    <div class="screen">
      <div class="hero-row">
        <div>
          <h1 class="screen-title">{state.profile.playerName || 'My village'}</h1>
          <p class="muted">Town Hall {th}{state.profile.xpLevel ? ` · XP ${state.profile.xpLevel}` : ''}</p>
        </div>
      </div>

      {store.saveError ? <Notice kind="error">{store.saveError}</Notice> : null}
      {store.loadWarnings.map((w) => <Notice kind="warn" key={w}>{w}</Notice>)}
      {a.issues.length ? (
        <Notice kind="warn">
          {a.issues.length} level{a.issues.length > 1 ? 's are' : ' is'} above what Town Hall {th} allows. Check your Town Hall level or these items:
          <ul class="small">{a.issues.slice(0, 5).map((i) => <li key={i}>{i}</li>)}</ul>
        </Notice>
      ) : null}

      <div class="grid-2">
        <Card title={`Progress at TH${th}`}>
          <div class="progress-hero">
            <Ring value={pct(a.overall)} sub="time-weighted" label="Overall progress" />
            <div class="progress-side">
              <Stat label="Builder time left" value={fmtDuration(a.byWorker.builder.time)} />
              <Stat label="Lab time left" value={fmtDuration(a.byWorker.laboratory.time)} />
              <Stat label="Pet House time left" value={fmtDuration(a.byWorker.petHouse.time)} />
            </div>
          </div>
          <BarList max={100} data={cats.map((c) => ({
            id: c, label: CATEGORY_LABEL[c], value: pct(a.categories[c]), display: fmtPct(pct(a.categories[c]), 0),
            tip: `${a.categories[c].levelsDone.toLocaleString('en')} of ${a.categories[c].levelsTotal.toLocaleString('en')} levels${TIMED_CATEGORIES.includes(c) ? '' : c === 'walls' ? ' (weighted by cost)' : ' (by level)'}`,
          }))} />
          <p class="muted small">Overall progress counts buildings, traps, research, heroes, pets and guardians, weighted by upgrade time. Walls and equipment are tracked separately.</p>
        </Card>

        <Card title="Workers" actions={<a class="link" href="#/queue">Queue →</a>}>
          <div class="workers">
            {slots.map((b, i) => {
              const og = busyBuilders[i];
              const item = og ? index.get(og.itemId) : undefined;
              return (
                <div class={`worker ${b.unavailable ? 'unavailable' : og ? 'busy' : 'idle'}`} key={b.index}>
                  <Icons.hammer size={16} />
                  <span class="worker-name">{b.label}</span>
                  <span class="worker-state small">
                    {b.unavailable ? (Number.isFinite(b.freeAt) ? `Unavailable until ${fmtDate(addSeconds(now, b.freeAt)!)}` : 'Unavailable')
                      : og ? <>{item?.name ?? og.itemId} → {og.toLevel} · {fmtDuration((new Date(og.finishesAt).getTime() - now.getTime()) / 1000)}</>
                      : 'Idle'}
                  </span>
                </div>
              );
            })}
            {busyBuilders.length > slots.filter((s) => !s.unavailable).length ? <Notice kind="warn">More running builder upgrades than available builders.</Notice> : null}
            <div class={`worker ${labBusy ? 'busy' : 'idle'}`}>
              <Icons.army size={16} /><span class="worker-name">Laboratory</span>
              <span class="worker-state small">{labBusy ? <>{index.get(labBusy.itemId)?.name} → {labBusy.toLevel} · {fmtDuration((new Date(labBusy.finishesAt).getTime() - now.getTime()) / 1000)}</> : 'Idle'}</span>
            </div>
            {index.facilityItem('petHouse') && th >= 14 ? (
              <div class={`worker ${petBusy ? 'busy' : 'idle'}`}>
                <Icons.heroes size={16} /><span class="worker-name">Pet House</span>
                <span class="worker-state small">{petBusy ? <>{index.get(petBusy.itemId)?.name} → {petBusy.toLevel} · {fmtDuration((new Date(petBusy.finishesAt).getTime() - now.getTime()) / 1000)}</> : 'Idle'}</span>
              </div>
            ) : null}
          </div>
          <p class="muted small">Mark a running upgrade from its item ("Upgrading now…"). It completes automatically when the timer ends.</p>
        </Card>

        <Card title="Upgrade queue" actions={<a class="link" href="#/queue">Open →</a>}>
          {state.planningPaused ? <Notice>Planning is paused{state.pausedUntil ? ` until ${fmtDate(state.pausedUntil)}` : ''}.</Notice> : null}
          {planned.length ? (
            <>
              <ul class="mini-queue">
                {planned.map((e) => (
                  <li key={e.entryId}>
                    <span>{e.job.item?.name}{e.job.item?.kind === 'wall' ? ` ×${e.job.count}` : ''} → {e.job.entry.toLevel}</span>
                    <span class="muted small">{Number.isFinite(e.end) ? `done ${fmtDateTime(addSeconds(now, e.end)!)}` : 'not affordable with current income'}</span>
                  </li>
                ))}
              </ul>
              <p class="small">Earliest completion of the whole queue{realistic ? ' (with your income)' : ''}: <strong>{Number.isFinite(q.finish) ? fmtDateTime(addSeconds(now, q.finish)!) : 'never with the current income'}</strong></p>
            </>
          ) : <p class="muted">The queue is empty. Add upgrades from any item, or from the planner's suggestions.</p>}
          {shortages.length ? (
            <Notice kind="warn">Short for the queue: {shortages.map((l) => <span key={l.key} class="nowrap"><ResourceLabel k={l.key} /> {fmtCompact(l.shortfall)} ({fmtDays(l.days)}) </span>)}</Notice>
          ) : null}
        </Card>

        <Card title="Resources" actions={<a class="link" href="#/settings">Edit →</a>}>
          <div class="res-grid">
            {BALANCE_KEYS.map((k) => (
              <div class="res-cell" key={k}>
                <ResourceLabel k={k} />
                <strong>{fmtCompact(state.balances[k])}</strong>
                {state.income[k] ? <small class="muted">+{fmtCompact(state.income[k])}/day</small> : null}
              </div>
            ))}
          </div>
          <p class="small">Still needed to max TH{th}: <CostView cost={a.overall.remaining.cost} empty="nothing" /></p>
        </Card>

        {preview ? (
          <Card title={`Next: Town Hall ${preview.th}`} actions={<a class="link" href="#/analytics">Details →</a>}>
            {preview.townHall ? (
              <p>Upgrade: <CostView cost={preview.townHall.cost} base={preview.townHall.base} /> · <TimeView time={preview.townHall.time} base={preview.townHall.baseTime} /></p>
            ) : null}
            <p class="small">
              Unlocks {preview.newItems.length} new item{preview.newItems.length === 1 ? '' : 's'}
              {preview.newItems.length ? `: ${preview.newItems.slice(0, 6).map((i) => i.name).join(', ')}${preview.newItems.length > 6 ? '…' : ''}` : ''}.
              {' '}{preview.higherMax.length} items get higher levels, {preview.moreSlots.length} get extra copies.
            </p>
            <ProgressLine label={`TH${th} completion`} value={pct(a.overall)} />
          </Card>
        ) : (
          <Card title="Max Town Hall">
            <p>You are at the highest Town Hall in the data (TH{index.maxTH}).</p>
          </Card>
        )}

        <Card title="Shortcuts">
          <div class="shortcut-grid">
            <button type="button" class="shortcut" onClick={() => navigate('build')}><Icons.build /> Buildings</button>
            <button type="button" class="shortcut" onClick={() => navigate('army')}><Icons.army /> Army</button>
            <button type="button" class="shortcut" onClick={() => navigate('heroes')}><Icons.heroes /> Heroes</button>
            <button type="button" class="shortcut" onClick={() => navigate('gear')}><Icons.gear /> Equipment</button>
            <button type="button" class="shortcut" onClick={() => navigate('planner')}><Icons.plan /> Planner</button>
            <button type="button" class="shortcut" onClick={() => navigate('analytics')}><Icons.chart /> Analytics</button>
          </div>
          <p class="muted small">Remaining work at TH{th}: {fmtDays(a.byWorker.builder.time / DAY / Math.max(1, slots.filter((s) => !s.unavailable).length))} of builder time per available builder.</p>
        </Card>
      </div>
    </div>
  );
}

function ProgressLine({ label, value }: { label: string; value: number }) {
  return (
    <div class="progress-line">
      <span class="small">{label}</span>
      <div class="pbar small"><div class="pbar-fill" style={{ width: `${Math.min(100, value)}%` }} /></div>
      <span class="small">{fmtPct(value, 0)}</span>
    </div>
  );
}

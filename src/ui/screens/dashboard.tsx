// Village overview: Town Hall progress, what every worker is doing, what is next in the queue,
// storage against what is still needed, and the next Town Hall.

import { useMemo } from 'preact/hooks';
import { addSeconds, fmtCompact, fmtDate, fmtDateTime, fmtDays, fmtDuration, fmtInt, fmtPct } from '../../engine/format';
import { analyzeAccount, CATEGORY_LABEL, type CategoryId, nextTHPreview, pct, TIMED_CATEGORIES } from '../../engine/progress';
import { builderSlots, DAY, resourceForecast, scheduleQueue } from '../../engine/scheduler';
import { BALANCE_KEYS } from '../../state/schema';
import type { OngoingUpgrade } from '../../state/schema';
import type { Worker } from '../../data/types';
import { useAppState, useNow, useStore } from '../store';
import { Art, CostView, ItemArt, Meter, Note, ResourceLabel, Section, ThArt, TimeView } from '../components/common';
import { BarList, WORKER_ART } from '../components/charts';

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
  const available = slots.filter((s) => !s.unavailable).length;
  const busyBuilders = state.ongoing.filter((o) => o.worker === 'builder');
  const labBusy = state.ongoing.find((o) => o.worker === 'laboratory');
  const petBusy = state.ongoing.find((o) => o.worker === 'petHouse');
  const showPets = !!index.facilityItem('petHouse') && th >= 14;
  const planned = q.entries.filter((e) => !e.problem).slice(0, 4);
  const shortages = resourceForecast(q.totalCost, state.balances, state.income).filter((l) => l.shortfall > 0);
  const cats = (Object.keys(CATEGORY_LABEL) as CategoryId[]).filter((c) => a.categories[c].total > 0);
  const overall = pct(a.overall);
  const need = a.overall.remaining.cost;

  return (
    <div class="page">
      {store.saveError ? <Note kind="error">{store.saveError}</Note> : null}
      {store.loadWarnings.map((w) => <Note kind="warn" key={w}>{w}</Note>)}
      {a.issues.length ? (
        <Note kind="warn">
          {a.issues.length} level{a.issues.length > 1 ? 's are' : ' is'} above what Town Hall {th} allows. Check your Town Hall level or these items:
          <ul>{a.issues.slice(0, 5).map((i) => <li key={i}>{i}</li>)}</ul>
        </Note>
      ) : null}

      <section class="village" aria-label="Village progress">
        <ThArt th={th} size={132} class="village-art" />
        <div class="village-id">
          <span class="label">Town Hall</span>
          <h1>{th}<small>{state.profile.playerName || 'My village'}{state.profile.xpLevel ? ` · XP ${state.profile.xpLevel}` : ''}</small></h1>
        </div>
        <div class="village-prog">
          <span class="label">Progress to max Town Hall {th}</span>
          <Meter value={overall} lg showPct label={`Overall progress ${fmtPct(overall)}`} />
          <div class="village-line">
            <span><b>{fmtInt(a.overall.levelsDone)}</b> of {fmtInt(a.overall.levelsTotal)} levels</span>
            <span>Builder time left <b>{fmtDuration(a.byWorker.builder.time)}</b></span>
            <span>Lab time left <b>{fmtDuration(a.byWorker.laboratory.time)}</b></span>
            {showPets || a.byWorker.petHouse.time > 0 ? <span>Pet House time left <b>{fmtDuration(a.byWorker.petHouse.time)}</b></span> : null}
          </div>
          <p class="xsmall faint">
            Weighted by upgrade time over buildings, traps, research, heroes, pets and guardians; walls and equipment are tracked separately.
            {' '}About {fmtDays(a.byWorker.builder.time / DAY / Math.max(1, available))} of builder time per available builder.
          </p>
        </div>
      </section>

      <div class="split wide-left">
        <div class="stack">
          <Section title="Workers" meta={`${Math.max(0, available - busyBuilders.length)} of ${available} builders idle`} actions={<a class="btn btn-ghost btn-sm" href="#/queue">Queue</a>}>
            <ul class="roster">
              {slots.map((b, i) => {
                const og = busyBuilders[i];
                return b.unavailable ? (
                  <li class="off" key={b.index}>
                    <Art k="res:builder" size={30} />
                    <div><span class="who">{b.label}</span><span class="what">{Number.isFinite(b.freeAt) ? `Unavailable until ${fmtDate(addSeconds(now, b.freeAt)!)}` : 'Unavailable'}</span></div>
                    <span />
                  </li>
                ) : <WorkerRow key={b.index} label={b.label} worker="builder" og={og} now={now} />;
              })}
              <WorkerRow label="Laboratory" worker="laboratory" og={labBusy} now={now} />
              {showPets ? <WorkerRow label="Pet House" worker="petHouse" og={petBusy} now={now} /> : null}
            </ul>
            {busyBuilders.length > available ? <div style={{ marginTop: '0.6rem' }}><Note kind="warn">More running builder upgrades than available builders.</Note></div> : null}
            <p class="sec-foot">Mark a running upgrade from its item ("Upgrading now…"). It completes automatically when the timer ends.</p>
          </Section>

          <Section title="Up next" meta={state.queue.some((x) => x.status === 'planned') ? `${state.queue.filter((x) => x.status === 'planned').length} planned` : undefined}
            actions={<a class="btn btn-ghost btn-sm" href="#/queue">Open queue</a>}>
            {state.planningPaused ? <div style={{ marginBottom: '0.6rem' }}><Note>Planning is paused{state.pausedUntil ? ` until ${fmtDate(state.pausedUntil)}` : ''}.</Note></div> : null}
            {planned.length ? (
              <>
                <ol class="qlist">
                  {planned.map((e, i) => (
                    <li class="qrow" key={e.entryId}>
                      <span class="q-n">{i + 1}</span>
                      {e.job.item ? <ItemArt item={e.job.item} size={36} /> : <span class="art-ph" />}
                      <div class="q-main">
                        <span class="q-title">{e.job.item?.name}{e.job.item?.kind === 'wall' ? ` ×${e.job.count}` : ''}<span class="lv">→ {e.job.entry.toLevel}</span></span>
                        <span class="q-when">{Number.isFinite(e.end) ? <>Done <b>{fmtDateTime(addSeconds(now, e.end)!)}</b></> : 'Not affordable with current income'}</span>
                      </div>
                      <span />
                    </li>
                  ))}
                </ol>
                <p class="sec-foot">
                  Earliest completion of the whole queue{realistic ? ' (with your income)' : ''}:{' '}
                  <strong class="gold-text">{Number.isFinite(q.finish) ? fmtDateTime(addSeconds(now, q.finish)!) : 'never with the current income'}</strong>
                </p>
              </>
            ) : <p class="empty">The queue is empty. Add upgrades from any item, or from the planner's suggestions.</p>}
            {shortages.length ? (
              <div style={{ marginTop: '0.6rem' }}>
                <Note kind="warn">
                  Short for the queue:{' '}
                  {shortages.map((l) => <span key={l.key} class="nowrap" style={{ marginRight: '0.8rem' }}><ResourceLabel k={l.key} /> {fmtCompact(l.shortfall)} ({fmtDays(l.days)})</span>)}
                </Note>
              </div>
            ) : null}
          </Section>
        </div>

        <div class="stack">
          <Section title="Progress by category">
            <BarList max={100} data={cats.map((c) => ({
              id: c, label: CATEGORY_LABEL[c], value: pct(a.categories[c]), display: fmtPct(pct(a.categories[c]), 0),
              tip: `${a.categories[c].levelsDone.toLocaleString('en')} of ${a.categories[c].levelsTotal.toLocaleString('en')} levels${TIMED_CATEGORIES.includes(c) ? '' : c === 'walls' ? ' (weighted by cost)' : ' (by level)'}`,
            }))} />
          </Section>

          <Section title="Storage" actions={<a class="btn btn-ghost btn-sm" href="#/settings">Edit</a>}>
            <div class="table-wrap">
              <table class="ledger tight">
                <thead><tr><th>Resource</th><th class="num">Stored</th><th class="num">Per day</th><th class="num">To max TH{th}</th></tr></thead>
                <tbody>
                  {BALANCE_KEYS.map((k) => (
                    <tr key={k}>
                      <td><ResourceLabel k={k} /></td>
                      <td class="num">{fmtCompact(state.balances[k])}</td>
                      <td class="num dim">{state.income[k] ? `+${fmtCompact(state.income[k])}` : '—'}</td>
                      <td class="num">{k !== 'raidMedals' && need[k] ? fmtCompact(need[k]!) : <span class="faint">—</span>}</td>
                    </tr>
                  ))}
                  {need.goldOrElixir ? (
                    <tr><td><ResourceLabel k="goldOrElixir" /></td><td class="num dim">—</td><td class="num dim">—</td><td class="num">{fmtCompact(need.goldOrElixir)}</td></tr>
                  ) : null}
                </tbody>
              </table>
            </div>
            <p class="sec-foot">"To max" covers buildings, traps, research, heroes, pets and guardians at Town Hall {th}, with your boosts applied.</p>
          </Section>

          {preview ? (
            <Section title={`Next: Town Hall ${preview.th}`} actions={<a class="btn btn-ghost btn-sm" href="#/analytics">Details</a>}>
              <div class="row" style={{ gap: '1rem', alignItems: 'flex-start' }}>
                <ThArt th={preview.th} size={72} />
                <div class="grow" style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                  {preview.townHall ? (
                    <div class="row gap wrap"><CostView cost={preview.townHall.cost} base={preview.townHall.base} /><TimeView time={preview.townHall.time} base={preview.townHall.baseTime} /></div>
                  ) : null}
                  <p class="small" style={{ color: 'var(--text-2)' }}>
                    Unlocks <b>{preview.newItems.length}</b> new item{preview.newItems.length === 1 ? '' : 's'};
                    {' '}<b>{preview.higherMax.length}</b> items get higher levels, <b>{preview.moreSlots.length}</b> get extra copies.
                  </p>
                  {preview.newItems.length ? (
                    <div class="unlocks" aria-label="New items">
                      {preview.newItems.slice(0, 12).map((i) => <span key={i.id} title={i.name}><ItemArt item={i} size={36} /></span>)}
                      {preview.newItems.length > 12 ? <span class="small muted" style={{ alignSelf: 'center' }}>+{preview.newItems.length - 12}</span> : null}
                    </div>
                  ) : null}
                </div>
              </div>
            </Section>
          ) : (
            <Section title="Max Town Hall">
              <p class="small">You are at the highest Town Hall in the data (TH{index.maxTH}).</p>
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}

function WorkerRow({ label, worker, og, now }: { label: string; worker: Worker; og: OngoingUpgrade | undefined; now: Date }) {
  const store = useStore();
  const item = og ? store.index.get(og.itemId) : undefined;
  if (!og) {
    return (
      <li class="idle">
        <Art k={WORKER_ART[worker]} size={30} />
        <div><span class="who">{label}</span><span class="what">Idle</span></div>
        <span />
      </li>
    );
  }
  const left = (new Date(og.finishesAt).getTime() - now.getTime()) / 1000;
  return (
    <li>
      {item ? <ItemArt item={item} size={30} /> : <Art k={WORKER_ART[worker]} size={30} />}
      <div><span class="who">{label}</span><span class="what">{item?.name ?? og.itemId} → level {og.toLevel}</span></div>
      <span class="when">{fmtDuration(left)}<small>{fmtDateTime(og.finishesAt)}</small></span>
    </li>
  );
}

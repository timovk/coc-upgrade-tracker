// Analytics: completion per category and group, worker time, remaining totals, boost scenarios,
// the next Town Hall and the fully maxed account.

import { useMemo, useState } from 'preact/hooks';
import { addSeconds, fmtCompact, fmtDate, fmtDays, fmtDuration, fmtInt, fmtPct } from '../../engine/format';
import type { Modifiers } from '../../state/schema';
import { defaultModifiers } from '../../state/schema';
import { SCENARIO_LABEL, type ScenarioId, scenarioModifiers } from '../../engine/modifiers';
import { analyzeAccount, CATEGORY_LABEL, type CategoryId, GROUP_LABEL, nextTHPreview, pct, TIMED_CATEGORIES } from '../../engine/progress';
import { DAY, resourceForecast, workerEstimate } from '../../engine/scheduler';
import { useAppState, useNow, useStore } from '../store';
import { CostView, Field, ItemArt, Kpi, Kpis, Meter, Note, NumberInput, ResourceLabel, Section, ThArt, TimeView } from '../components/common';
import { BarList } from '../components/charts';
import { levelInfo } from '../../data/gameIndex';
import { addInto, type Amounts } from '../../engine/amounts';

export function AnalyticsScreen() {
  const store = useStore();
  const state = useAppState();
  const now = useNow(60_000);
  const index = store.index;
  const th = state.profile.townHall;
  const a = useMemo(() => analyzeAccount(index, state, { now }), [index, state, now]);
  const est = workerEstimate(a, state, now);
  const preview = useMemo(() => nextTHPreview(index, state, now), [index, state, now]);
  const lines = resourceForecast(a.overall.remaining.cost, state.balances, state.income);
  const resDays = Math.max(0, ...lines.filter((l) => !l.key.endsWith('Ore')).map((l) => l.days));
  const realistic = Math.max(est.theoretical / DAY, resDays);
  const hasIncome = Object.values(state.income).some((v) => v > 0);
  const cats = (Object.keys(CATEGORY_LABEL) as CategoryId[]).filter((c) => a.categories[c].total > 0);

  return (
    <div class="page">
      <header class="page-head">
        <div>
          <h1 class="page-title">Analytics</h1>
          <p class="page-sub">Everything measured against a maxed Town Hall {th}, with your boosts applied.</p>
        </div>
      </header>

      <Kpis n={4}>
        <Kpi label={`Completion at TH${th}`} value={fmtPct(pct(a.overall))} sub={th < index.maxTH ? `A maxed TH${th} is the usual point to go to TH${th + 1}` : 'Highest Town Hall in the data'} />
        <Kpi label="Levels done" value={`${fmtInt(a.overall.levelsDone)} / ${fmtInt(a.overall.levelsTotal)}`} sub={`${fmtInt(a.overall.remaining.steps)} upgrades left`} />
        <Kpi label="Finish, unlimited resources" value={est.theoretical ? fmtDate(addSeconds(now, est.theoretical) ?? now) : 'Done'} sub={fmtDays(est.theoretical / DAY)} />
        <Kpi label="Finish with your income" bad={hasIncome && !Number.isFinite(realistic)}
          value={hasIncome ? (Number.isFinite(realistic) ? fmtDate(addSeconds(now, realistic * DAY)!) : 'Never') : '—'}
          sub={hasIncome ? (Number.isFinite(realistic) ? fmtDays(realistic) : 'with the current income') : 'Set your daily income in the Planner'} />
      </Kpis>

      <div class="split">
        <Section title="Completion by category">
          <BarList max={100} data={cats.map((c) => ({ id: c, label: CATEGORY_LABEL[c], value: pct(a.categories[c]), display: fmtPct(pct(a.categories[c]), 0),
            tip: `Remaining: ${fmtDuration(a.categories[c].remaining.time)} · ${a.categories[c].remaining.steps} upgrades` }))} />
          <p class="sec-foot">Weights: {TIMED_CATEGORIES.map((c) => CATEGORY_LABEL[c]).join(', ')} by upgrade time; walls by cost; equipment by levels.</p>
        </Section>

        <Section title="Time needed, unlimited resources">
          <BarList data={[
            { id: 'b', label: 'Builders', value: est.builders / DAY, display: fmtDays(est.builders / DAY), highlight: est.builders === est.theoretical && est.theoretical > 0 },
            { id: 'l', label: 'Laboratory', value: est.laboratory / DAY, display: fmtDays(est.laboratory / DAY), highlight: est.laboratory === est.theoretical && est.theoretical > 0 },
            { id: 'p', label: 'Pet House', value: est.petHouse / DAY, display: fmtDays(est.petHouse / DAY), highlight: est.petHouse === est.theoretical && est.theoretical > 0 },
          ]} />
          <p class="sec-foot">The longest bar, in red, is the bottleneck. Builder time uses longest-first scheduling over your available builders. Helpers are estimated as hours saved per day. Storage limits are not modelled.</p>
        </Section>
      </div>

      <Section title="By group">
        <div class="table-wrap">
          <table class="ledger">
            <thead><tr><th>Group</th><th style={{ minWidth: '8rem' }}>Done</th><th class="num">Levels</th><th>Cost left</th><th class="num">Time left</th></tr></thead>
            <tbody>
              {Object.entries(a.groups).filter(([, b]) => b.total > 0).map(([g, b]) => (
                <tr key={g}>
                  <td class="name">{GROUP_LABEL[g] ?? g}</td>
                  <td><Meter value={pct(b)} showPct label={`${GROUP_LABEL[g] ?? g} done`} /></td>
                  <td class="num dim">{fmtInt(b.levelsDone)}/{fmtInt(b.levelsTotal)}</td>
                  <td><CostView cost={b.remaining.cost} empty="—" /></td>
                  <td class="num">{b.remaining.time ? fmtDuration(b.remaining.time) : <span class="faint">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title={`Remaining resources to max TH${th}`}>
        <div class="table-wrap">
          <table class="ledger">
            <thead><tr><th>Resource</th><th class="num">Needed</th><th class="num">Base</th><th class="num">Have</th><th class="num">Short</th><th class="num">Days</th></tr></thead>
            <tbody>
              {lines.filter((l) => l.need > 0).map((l) => (
                <tr key={l.key} class={l.shortfall ? 'hl' : ''}>
                  <td><ResourceLabel k={l.key} /></td>
                  <td class="num">{fmtCompact(l.need)}</td>
                  <td class="num dim">{fmtCompact(a.overall.remaining.base[l.key] ?? 0)}</td>
                  <td class="num">{fmtCompact(l.have)}</td>
                  <td class="num">{l.shortfall ? fmtCompact(l.shortfall) : <span class="faint">—</span>}</td>
                  <td class="num">{fmtDays(l.days)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p class="sec-foot">"Needed" includes your active modifiers; "Base" is the unmodified game cost. Walls and equipment are not included here (see their screens).</p>
      </Section>

      <Scenarios />

      {preview ? (
        <Section title={`What Town Hall ${preview.th} brings`}>
          <div class="row" style={{ gap: '1.1rem', alignItems: 'flex-start' }}>
            <ThArt th={preview.th} size={88} />
            <div class="grow" style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
              {preview.townHall ? (
                <div><span class="label">Town Hall upgrade</span><div class="row gap wrap" style={{ marginTop: '0.25rem' }}><CostView cost={preview.townHall.cost} base={preview.townHall.base} /><TimeView time={preview.townHall.time} base={preview.townHall.baseTime} /></div></div>
              ) : null}
              {preview.newItems.length ? (
                <div>
                  <span class="label">New ({preview.newItems.length})</span>
                  <ul class="roster" style={{ marginTop: '0.3rem', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', columnGap: '1.25rem' }}>
                    {preview.newItems.map((i) => (
                      <li key={i.id} style={{ gridTemplateColumns: '30px minmax(0, 1fr)' }}><ItemArt item={i} size={30} /><span class="who">{i.name}</span></li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {preview.moreSlots.length ? (
                <div><span class="label">More copies</span><p class="small" style={{ marginTop: '0.25rem', color: 'var(--text-2)' }}>{preview.moreSlots.map((m) => `${m.item.name} ${m.from}→${m.to}`).join(', ')}</p></div>
              ) : null}
              {preview.higherMax.length ? (
                <details>
                  <summary class="small">{preview.higherMax.length} items get higher max levels</summary>
                  <p class="small" style={{ color: 'var(--text-2)' }}>{preview.higherMax.map((m) => `${m.item.name} ${m.from}→${m.to}`).join(', ')}</p>
                </details>
              ) : null}
              <NextTHTotals th={preview.th} />
            </div>
          </div>
        </Section>
      ) : null}

      <MaxAccount />
    </div>
  );
}

function NextTHTotals({ th }: { th: number }) {
  const store = useStore();
  const state = useAppState();
  const now = useNow(60_000);
  const a = useMemo(() => analyzeAccount(store.index, state, { th, now }), [store, state, th, now]);
  return (
    <div class="note">
      <div>
        Everything to max TH{th} from where you are now: <CostView cost={a.overall.remaining.cost} />
        {' '}· {fmtDuration(a.byWorker.builder.time)} builder time · {fmtDuration(a.byWorker.laboratory.time)} lab time.
      </div>
    </div>
  );
}

function MaxAccount() {
  const store = useStore();
  const state = useAppState();
  const now = useNow(60_000);
  const index = store.index;
  const top = index.maxTH;
  const a = useMemo(() => analyzeAccount(index, state, { th: top, now }), [index, state, top, now]);
  const est = workerEstimate(a, state, now);
  const thItem = index.get('building:town-hall');
  const thCost: Amounts = {};
  let thTime = 0;
  if (thItem) for (let lv = state.profile.townHall + 1; lv <= top; lv++) { const info = levelInfo(thItem, lv); if (info) { addInto(thCost, info.cost); thTime += info.time; } }
  if (state.profile.townHall >= top) return null;
  const n = top - state.profile.townHall;
  return (
    <Section title={`Max account: Town Hall ${top}`}>
      <div class="row" style={{ gap: '1.1rem', alignItems: 'flex-start' }}>
        <ThArt th={top} size={72} />
        <div class="grow" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <p class="small" style={{ color: 'var(--text-2)' }}>From your current village to everything maxed at TH{top}, including {n} Town Hall upgrade{n > 1 ? 's' : ''} (<CostView cost={thCost} />, {fmtDuration(thTime)}):</p>
          <div style={{ fontSize: '1.05rem' }}><CostView cost={addInto({ ...a.overall.remaining.base }, thCost)} /></div>
          <p class="small muted">Lower bound with your builders: about {fmtDays((est.builders + thTime) / DAY)} of builder time and {fmtDays(est.laboratory / DAY)} of research. Real progress is slower because each Town Hall gates the next levels.</p>
        </div>
      </div>
    </Section>
  );
}

function Scenarios() {
  const store = useStore();
  const state = useAppState();
  const now = useNow(60_000);
  const [custom, setCustom] = useState({ builderTimePct: 10, researchTimePct: 10, costPct: 0 });
  const ids: (ScenarioId | 'custom')[] = ['none', 'goldPass', 'mine', 'custom'];
  const rows = useMemo(() => ids.map((id) => {
    let mods: Modifiers;
    if (id === 'custom') {
      mods = defaultModifiers();
      mods.personal = { builderTimePct: custom.builderTimePct, researchTimePct: custom.researchTimePct, builderCostPct: custom.costPct, researchCostPct: custom.costPct };
      mods.helpers = state.modifiers.helpers;
    } else {
      mods = scenarioModifiers(id, state.modifiers);
      if (id !== 'mine') mods = { ...mods, helpers: state.modifiers.helpers };
    }
    const s = { ...state, modifiers: mods };
    const a = analyzeAccount(store.index, s, { now, mods });
    const est = workerEstimate(a, s, now);
    const lines = resourceForecast(a.overall.remaining.cost, state.balances, state.income);
    const resDays = Math.max(0, ...lines.filter((l) => !l.key.endsWith('Ore')).map((l) => l.days));
    return { id, a, est, realistic: Math.max(est.theoretical / DAY, resDays) };
  }), [store, state, now, custom]);
  const hasIncome = Object.values(state.income).some((v) => v > 0);
  return (
    <Section title="Scenarios" meta="Remaining to max, by boost">
      <div class="table-wrap">
        <table class="ledger">
          <thead><tr><th>Scenario</th><th class="num">Gold</th><th class="num">Elixir</th><th class="num">Dark Elixir</th><th class="num">Builders</th><th class="num">Lab</th><th class="num">Finish (theory)</th><th class="num">Finish (income)</th></tr></thead>
          <tbody>
            {rows.map((r) => {
              const c = r.a.overall.remaining.cost;
              return (
                <tr key={r.id}>
                  <td class="name">{r.id === 'custom' ? 'Custom' : SCENARIO_LABEL[r.id]}</td>
                  <td class="num">{fmtCompact(c.gold ?? 0)}</td>
                  <td class="num">{fmtCompact(c.elixir ?? 0)}</td>
                  <td class="num">{fmtCompact(c.darkElixir ?? 0)}</td>
                  <td class="num">{fmtDays(r.est.builders / DAY)}</td>
                  <td class="num">{fmtDays(r.est.laboratory / DAY)}</td>
                  <td class="num">{fmtDays(r.est.theoretical / DAY)}</td>
                  <td class="num">{hasIncome ? fmtDays(r.realistic) : <span class="faint">—</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div class="row wrap" style={{ gap: '0.75rem 1.25rem', alignItems: 'flex-end', margin: '0.9rem 0' }}>
        <span class="label" style={{ alignSelf: 'center' }}>Custom scenario</span>
        <Field label="Builder time −%"><NumberInput value={custom.builderTimePct} max={90} width="4em" label="Custom builder time reduction" onChange={(v) => setCustom({ ...custom, builderTimePct: v })} /></Field>
        <Field label="Research time −%"><NumberInput value={custom.researchTimePct} max={90} width="4em" label="Custom research time reduction" onChange={(v) => setCustom({ ...custom, researchTimePct: v })} /></Field>
        <Field label="Cost −%"><NumberInput value={custom.costPct} max={90} width="4em" label="Custom cost reduction" onChange={(v) => setCustom({ ...custom, costPct: v })} /></Field>
      </div>
      <Note>Gold Pass reductions use the game's rounding. Event and custom reductions are applied exactly (the game does not document their rounding), so treat them as estimates. All scenarios keep your helpers.</Note>
    </Section>
  );
}

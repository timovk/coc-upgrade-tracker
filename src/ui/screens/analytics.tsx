// Analytics: completion per category and group, next TH, remaining totals and boost scenarios.

import { useMemo, useState } from 'preact/hooks';
import { addSeconds, fmtCompact, fmtDate, fmtDays, fmtDuration, fmtInt, fmtPct } from '../../engine/format';
import type { Modifiers } from '../../state/schema';
import { defaultModifiers } from '../../state/schema';
import { SCENARIO_LABEL, type ScenarioId, scenarioModifiers } from '../../engine/modifiers';
import { analyzeAccount, CATEGORY_LABEL, type CategoryId, GROUP_LABEL, nextTHPreview, pct, TIMED_CATEGORIES } from '../../engine/progress';
import { DAY, resourceForecast, workerEstimate } from '../../engine/scheduler';
import { useAppState, useNow, useStore } from '../store';
import { Card, CostView, Notice, NumberInput, ResourceLabel, Ring, Stat, TimeView } from '../components/common';
import { BarList, WORKER_COLOR } from '../components/charts';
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
    <div class="screen">
      <h1 class="screen-title">Analytics</h1>
      <div class="grid-2">
        <Card title={`Completion at Town Hall ${th}`}>
          <div class="progress-hero">
            <Ring value={pct(a.overall)} sub="overall" />
            <div class="progress-side">
              <Stat label="Levels done" value={`${fmtInt(a.overall.levelsDone)} / ${fmtInt(a.overall.levelsTotal)}`} />
              <Stat label="Upgrades left" value={fmtInt(a.overall.remaining.steps)} />
              <Stat label="Progress to TH" value={th < index.maxTH ? `${th + 1}: ${fmtPct(pct(a.overall), 0)}` : 'Max TH'} sub={th < index.maxTH ? 'a maxed TH is the usual point to upgrade' : undefined} />
            </div>
          </div>
          <BarList max={100} data={cats.map((c) => ({ id: c, label: CATEGORY_LABEL[c], value: pct(a.categories[c]), display: fmtPct(pct(a.categories[c]), 0),
            tip: `Remaining: ${fmtDuration(a.categories[c].remaining.time)} · ${a.categories[c].remaining.steps} upgrades` }))} />
          <p class="muted small">Weights: {TIMED_CATEGORIES.map((c) => CATEGORY_LABEL[c]).join(', ')} by upgrade time; walls by cost; equipment by levels.</p>
        </Card>

        <Card title="Time needed (unlimited resources)">
          <BarList data={[
            { id: 'b', label: 'Builders', value: est.builders / DAY, display: fmtDays(est.builders / DAY), highlight: est.builders === est.theoretical && est.theoretical > 0 },
            { id: 'l', label: 'Laboratory', value: est.laboratory / DAY, display: fmtDays(est.laboratory / DAY), highlight: est.laboratory === est.theoretical && est.theoretical > 0 },
            { id: 'p', label: 'Pet House', value: est.petHouse / DAY, display: fmtDays(est.petHouse / DAY), highlight: est.petHouse === est.theoretical && est.theoretical > 0 },
          ]} color={WORKER_COLOR.builder} />
          <p class="small">Theoretical finish: <strong>{est.theoretical ? fmtDate(addSeconds(now, est.theoretical) ?? now) : 'done'}</strong> ({fmtDays(est.theoretical / DAY)}). The longest bar, in red, is the bottleneck.</p>
          <p class="small">Realistic finish with your income: <strong>{hasIncome ? (Number.isFinite(realistic) ? `${fmtDate(addSeconds(now, realistic * DAY)!)} (${fmtDays(realistic)})` : 'never with the current income') : 'set your daily income in the Planner'}</strong></p>
          <p class="muted small">Builder time uses longest-first scheduling over your available builders. Helpers are estimated as hours saved per day. Storage limits are not modelled.</p>
        </Card>
      </div>

      <Card title="By group">
        <div class="table-wrap">
          <table class="compact">
            <thead><tr><th>Group</th><th>Done</th><th>Levels</th><th>Cost left</th><th>Time left</th></tr></thead>
            <tbody>
              {Object.entries(a.groups).filter(([, b]) => b.total > 0).map(([g, b]) => (
                <tr key={g}>
                  <td>{GROUP_LABEL[g] ?? g}</td>
                  <td>{fmtPct(pct(b), 0)}</td>
                  <td>{fmtInt(b.levelsDone)}/{fmtInt(b.levelsTotal)}</td>
                  <td><CostView cost={b.remaining.cost} empty="—" /></td>
                  <td>{b.remaining.time ? fmtDuration(b.remaining.time) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title={`Remaining resources to max TH${th}`}>
        <div class="table-wrap">
          <table class="compact">
            <thead><tr><th>Resource</th><th>Needed</th><th>Base</th><th>Have</th><th>Short</th><th>Days</th></tr></thead>
            <tbody>
              {lines.filter((l) => l.need > 0).map((l) => (
                <tr key={l.key}>
                  <td><ResourceLabel k={l.key} /></td>
                  <td>{fmtCompact(l.need)}</td>
                  <td class="muted">{fmtCompact(a.overall.remaining.base[l.key] ?? 0)}</td>
                  <td>{fmtCompact(l.have)}</td>
                  <td>{l.shortfall ? fmtCompact(l.shortfall) : '—'}</td>
                  <td>{fmtDays(l.days)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p class="muted small">"Needed" includes your active modifiers; "Base" is the unmodified game cost. Walls and equipment are not included here (see their screens).</p>
      </Card>

      <Scenarios />

      {preview ? (
        <Card title={`What Town Hall ${preview.th} brings`}>
          {preview.townHall ? <p>Town Hall upgrade: <CostView cost={preview.townHall.cost} base={preview.townHall.base} /> · <TimeView time={preview.townHall.time} base={preview.townHall.baseTime} /></p> : null}
          {preview.newItems.length ? <p><strong>New:</strong> {preview.newItems.map((i) => i.name).join(', ')}</p> : null}
          {preview.moreSlots.length ? <p><strong>More copies:</strong> {preview.moreSlots.map((m) => `${m.item.name} ${m.from}→${m.to}`).join(', ')}</p> : null}
          {preview.higherMax.length ? (
            <details>
              <summary>{preview.higherMax.length} items get higher max levels</summary>
              <p class="small">{preview.higherMax.map((m) => `${m.item.name} ${m.from}→${m.to}`).join(', ')}</p>
            </details>
          ) : null}
          <NextTHTotals th={preview.th} />
        </Card>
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
  return <p class="small">Everything to max TH{th} from where you are now: <CostView cost={a.overall.remaining.cost} /> · {fmtDuration(a.byWorker.builder.time)} builder time · {fmtDuration(a.byWorker.laboratory.time)} lab time.</p>;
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
  return (
    <Card title={`Max account (TH${top})`}>
      <p class="small">From your current village to everything maxed at TH{top}, including {top - state.profile.townHall} Town Hall upgrade{top - state.profile.townHall > 1 ? 's' : ''} (<CostView cost={thCost} />, {fmtDuration(thTime)}):</p>
      <p><CostView cost={addInto({ ...a.overall.remaining.base }, thCost)} /></p>
      <p class="small">Lower bound with your builders: about {fmtDays((est.builders + thTime) / DAY)} of builder time and {fmtDays(est.laboratory / DAY)} of research. Real progress is slower because each Town Hall gates the next levels.</p>
    </Card>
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
    <Card title="Scenarios">
      <div class="table-wrap">
        <table class="compact">
          <thead><tr><th>Scenario</th><th>Gold</th><th>Elixir</th><th>Dark Elixir</th><th>Builders</th><th>Lab</th><th>Finish (theory)</th><th>Finish (income)</th></tr></thead>
          <tbody>
            {rows.map((r) => {
              const c = r.a.overall.remaining.cost;
              return (
                <tr key={r.id}>
                  <td>{r.id === 'custom' ? 'Custom' : SCENARIO_LABEL[r.id]}</td>
                  <td>{fmtCompact(c.gold ?? 0)}</td>
                  <td>{fmtCompact(c.elixir ?? 0)}</td>
                  <td>{fmtCompact(c.darkElixir ?? 0)}</td>
                  <td>{fmtDays(r.est.builders / DAY)}</td>
                  <td>{fmtDays(r.est.laboratory / DAY)}</td>
                  <td>{fmtDays(r.est.theoretical / DAY)}</td>
                  <td>{hasIncome ? fmtDays(r.realistic) : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div class="row gap wrap small">
        <span>Custom:</span>
        <label>Builder time −<NumberInput value={custom.builderTimePct} max={90} width="3em" label="Custom builder time reduction" onChange={(v) => setCustom({ ...custom, builderTimePct: v })} />%</label>
        <label>Research time −<NumberInput value={custom.researchTimePct} max={90} width="3em" label="Custom research time reduction" onChange={(v) => setCustom({ ...custom, researchTimePct: v })} />%</label>
        <label>Cost −<NumberInput value={custom.costPct} max={90} width="3em" label="Custom cost reduction" onChange={(v) => setCustom({ ...custom, costPct: v })} />%</label>
      </div>
      <Notice>Gold Pass reductions use the game's rounding. Event and custom reductions are applied exactly (the game does not document their rounding), so treat them as estimates. All scenarios keep your helpers.</Notice>
    </Card>
  );
}

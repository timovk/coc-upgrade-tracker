// Resource planning: income, days to afford, bottleneck, best next upgrades, most expensive steps.

import { useMemo, useState } from 'preact/hooks';
import { fmtCompact, fmtDays, fmtDuration, RESOURCE_LABEL } from '../../engine/format';
import type { AmountKey } from '../../engine/amounts';
import { analyzeAccount, CATEGORY_LABEL, type CategoryId } from '../../engine/progress';
import { bottlenecks, mostExpensive, nextUpgrades, rankCandidates, SORT_LABEL, type SortMode } from '../../engine/planner';
import { DAY, resourceForecast, workerEstimate } from '../../engine/scheduler';
import { BALANCE_KEYS } from '../../state/schema';
import { addToQueue } from '../../state/actions';
import { useAppState, useNow, useStore } from '../store';
import { Btn, Card, Chips, CostView, Empty, Notice, NumberInput, ResourceLabel, Select, TimeView, Toggle } from '../components/common';
import { BarList } from '../components/charts';

export function PlannerScreen() {
  const store = useStore();
  const state = useAppState();
  const now = useNow(60_000);
  const index = store.index;
  const th = state.profile.townHall;
  const a = useMemo(() => analyzeAccount(index, state, { now }), [index, state, now]);
  const est = workerEstimate(a, state, now);
  const lines = resourceForecast(a.overall.remaining.cost, state.balances, state.income).filter((l) => l.need > 0);
  const necks = bottlenecks(est, lines).filter((b) => b.days > 0);
  const [sort, setSort] = useState<SortMode>('progression');
  const [cat, setCat] = useState<CategoryId | 'all'>('all');
  const [readyOnly, setReadyOnly] = useState(true);
  const [affordOnly, setAffordOnly] = useState(false);
  const [expKey, setExpKey] = useState<AmountKey>('gold');
  const candidates = useMemo(() => nextUpgrades(index, state, now), [index, state, now]);
  const shown = rankCandidates(candidates, sort)
    .filter((c) => cat === 'all' || c.category === cat)
    .filter((c) => !readyOnly || (!c.blockers.length && !c.ongoing))
    .filter((c) => !affordOnly || c.affordableNow)
    .slice(0, 40);
  const queuedKeys = new Set(state.queue.filter((q) => q.status === 'planned').map((q) => `${q.itemId}#${q.instance}`));
  const expensive = mostExpensive(a, expKey, 10);

  return (
    <div class="screen">
      <h1 class="screen-title">Resource planner</h1>
      <div class="grid-2">
        <Card title="Balance and daily income">
          <div class="table-wrap">
            <table class="compact inputs">
              <thead><tr><th>Resource</th><th>Balance</th><th>Income / day</th></tr></thead>
              <tbody>
                {BALANCE_KEYS.map((k) => (
                  <tr key={k}>
                    <td><ResourceLabel k={k} /></td>
                    <td><NumberInput value={state.balances[k]} width="7em" label={`${RESOURCE_LABEL[k]} balance`} onChange={(v) => store.set((s) => ({ ...s, balances: { ...s.balances, [k]: v } }))} /></td>
                    <td><NumberInput value={state.income[k]} width="6em" label={`${RESOURCE_LABEL[k]} income per day`} onChange={(v) => store.set((s) => ({ ...s, income: { ...s.income, [k]: v } }))} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p class="muted small">Income is your realistic average per day (farming, collectors, events, Gold Pass rewards). Every estimate below divides by it.</p>
        </Card>

        <Card title={`Days to afford everything for TH${th}`}>
          {lines.length ? (
            <>
              <BarList data={lines.map((l, i) => ({
                id: l.key, label: <ResourceLabel k={l.key} />, value: l.days, display: fmtDays(l.days),
                highlight: i === lines.reduce((m, x, j) => (x.days > lines[m].days ? j : m), 0) && l.days > 0,
                tip: `Need ${fmtCompact(l.need)} · have ${fmtCompact(l.have)} · short ${fmtCompact(l.shortfall)} · income ${fmtCompact(l.income)}/day`,
              }))} />
              <p class="muted small">The red bar is the resource that takes longest. ∞ means no income is set for a resource you are short of.</p>
            </>
          ) : <Empty>Nothing left to pay for at TH{th}.</Empty>}
        </Card>

        <Card title="Bottleneck">
          {necks.length ? (
            <>
              {!Object.values(state.income).some((v) => v > 0) ? <Notice>No daily income is set, so every shortfall shows as ∞. Enter your income on the left.</Notice> : null}
              <p><strong>{necks[0].kind === 'resource' ? RESOURCE_LABEL[necks[0].label as AmountKey] : necks[0].label}</strong> limits you: {fmtDays(necks[0].days)}.</p>
              <ol class="small">
                {necks.slice(0, 6).map((b) => <li key={b.label}>{b.kind === 'resource' ? RESOURCE_LABEL[b.label as AmountKey] : b.label}: {fmtDays(b.days)}</li>)}
              </ol>
              <p class="muted small">Workers assume unlimited resources; resources assume unlimited workers. The real finish is at least the larger of the two.</p>
            </>
          ) : <Empty>No bottleneck: you are maxed for TH{th}.</Empty>}
        </Card>

        <Card title="Most expensive upgrades left" actions={
          <Select label="Resource" value={expKey} onChange={setExpKey} options={(['gold', 'elixir', 'darkElixir'] as AmountKey[]).map((k) => ({ id: k, label: RESOURCE_LABEL[k] }))} />
        }>
          {expensive.length ? (
            <ol class="small expensive">
              {expensive.map((e) => (
                <li key={`${e.item.id}-${e.index}-${e.level}`}>
                  <span>{e.item.name}{(state.village.instances[e.item.id]?.length ?? 0) > 1 ? ` #${e.index + 1}` : ''} → {e.level}</span>
                  <span><CostView cost={{ [expKey]: e.amount }} /> · {fmtDuration(e.price.time)}</span>
                </li>
              ))}
            </ol>
          ) : <Empty>No remaining {RESOURCE_LABEL[expKey]} upgrades.</Empty>}
        </Card>
      </div>

      <Card title="Best next upgrades">
        <Chips label="Sort" value={sort} onChange={setSort} options={(Object.keys(SORT_LABEL) as SortMode[]).map((id) => ({ id, label: SORT_LABEL[id] }))} />
        <div class="toolbar">
          <Select label="Category" value={cat} onChange={setCat} options={[{ id: 'all', label: 'All categories' }, ...(Object.keys(CATEGORY_LABEL) as CategoryId[]).map((c) => ({ id: c, label: CATEGORY_LABEL[c] }))]} />
          <Toggle checked={readyOnly} onChange={setReadyOnly} label="Can start now" />
          <Toggle checked={affordOnly} onChange={setAffordOnly} label="Affordable now" />
        </div>
        {shown.length ? (
          <ul class="queue-list">
            {shown.map((c) => {
              const key = `${c.item.id}#${c.index}`;
              const multi = (state.village.instances[c.item.id]?.length ?? 0) > 1;
              return (
                <li class={`queue-item ${c.blockers.length ? 'problem' : ''}`} key={c.key}>
                  <div class="q-main">
                    <strong>{c.item.name}{multi ? ` #${c.index + 1}` : ''}{c.item.kind === 'wall' ? ` (${c.count} at L${c.from})` : ''} <span class="muted">{c.from} → {c.to}</span></strong>
                    <span class="small"><CostView cost={c.price.cost} base={c.price.base} />{c.price.time ? <> · <TimeView time={c.price.time} base={c.price.baseTime} /></> : null}</span>
                    <span class="small muted">
                      {CATEGORY_LABEL[c.category]} · {c.affordableNow ? 'affordable now' : `affordable in ${fmtDays(c.daysToAfford)}`}
                      {c.ongoing ? ' · upgrading now' : ''}{c.blockers.length ? ` · ${c.blockers.join(' · ')}` : ''}
                    </span>
                  </div>
                  <Btn small disabled={queuedKeys.has(key) && c.item.kind !== 'wall'} onClick={() => {
                    store.set((s) => addToQueue(s, { itemId: c.item.id, instance: c.index, fromLevel: c.from, toLevel: c.to, ...(c.item.kind === 'wall' ? { count: c.count } : {}) }));
                    store.toast(`Queued ${c.item.name} → ${c.to}`);
                  }}>{queuedKeys.has(key) && c.item.kind !== 'wall' ? 'Queued' : 'Queue'}</Btn>
                </li>
              );
            })}
          </ul>
        ) : <Empty>No upgrades match. Try turning off the filters.</Empty>}
        <p class="muted small">"Progression first" puts Laboratory, Pet House, Blacksmith, Hero Hall, Clan Castle and army buildings first, then heroes, research, defenses and the rest; longer upgrades first within a tier to keep builders busy. Showing up to 40.</p>
      </Card>
      <p class="muted small">Builder time for all of TH{th}: {fmtDays(est.builders / DAY)} with your builders.</p>
    </div>
  );
}

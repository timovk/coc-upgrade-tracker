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
import { Btn, CostView, Empty, ItemArt, Note, NumberInput, ResourceLabel, Section, Select, Tabs, TimeView, Toggle } from '../components/common';
import { BarList } from '../components/charts';
import { Icons } from '../components/icons';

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
  const neckName = (b: (typeof necks)[number]) => (b.kind === 'resource' ? RESOURCE_LABEL[b.label as AmountKey] : b.label);
  const slowest = lines.reduce((m, x, j) => (x.days > lines[m].days ? j : m), 0);

  return (
    <div class="page">
      <header class="page-head">
        <div>
          <h1 class="page-title">Resource planner</h1>
          <p class="page-sub">What to upgrade next, and how long your income needs to pay for Town Hall {th}.</p>
        </div>
        <div class="page-meta"><span>Builder time for all of TH{th}: <b style={{ color: 'var(--text)' }}>{fmtDays(est.builders / DAY)}</b> with your builders</span></div>
      </header>

      <div class="split">
        <Section title="Balance and daily income">
          <div class="table-wrap">
            <table class="ledger inputs">
              <thead><tr><th>Resource</th><th class="num">Balance</th><th class="num">Income / day</th></tr></thead>
              <tbody>
                {BALANCE_KEYS.map((k) => (
                  <tr key={k}>
                    <td><ResourceLabel k={k} size={20} /></td>
                    <td class="num"><NumberInput value={state.balances[k]} width="7em" label={`${RESOURCE_LABEL[k]} balance`} onChange={(v) => store.set((s) => ({ ...s, balances: { ...s.balances, [k]: v } }))} /></td>
                    <td class="num"><NumberInput value={state.income[k]} width="6em" label={`${RESOURCE_LABEL[k]} income per day`} onChange={(v) => store.set((s) => ({ ...s, income: { ...s.income, [k]: v } }))} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p class="sec-foot">Income is your realistic average per day (farming, collectors, events, Gold Pass rewards). Every estimate on this page divides by it.</p>
        </Section>

        <div class="stack">
          <Section title="Bottleneck">
            {necks.length ? (
              <>
                {!Object.values(state.income).some((v) => v > 0) ? <div style={{ marginBottom: '0.7rem' }}><Note>No daily income is set, so every shortfall shows as ∞. Enter your income in the table.</Note></div> : null}
                <div class="finish">
                  <span class="label">Limits you</span>
                  <span class="figure">{neckName(necks[0])}</span>
                  <span class="small" style={{ color: 'var(--red-ink)' }}>{fmtDays(necks[0].days)}</span>
                </div>
                {necks.length > 1 ? (
                  <table class="ledger tight" style={{ marginTop: '0.8rem' }}>
                    <tbody>
                      {necks.slice(0, 6).map((b, i) => (
                        <tr key={b.label} class={i === 0 ? 'hl' : ''}><td>{neckName(b)}</td><td class="dim">{b.kind === 'worker' ? 'Worker' : 'Resource'}</td><td class="num">{fmtDays(b.days)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                <p class="sec-foot">Workers assume unlimited resources; resources assume unlimited workers. The real finish is at least the larger of the two.</p>
              </>
            ) : <Empty>No bottleneck: you are maxed for TH{th}.</Empty>}
          </Section>

          <Section title={`Days to afford TH${th}`}>
            {lines.length ? (
              <>
                <BarList data={lines.map((l, i) => ({
                  id: l.key, label: <ResourceLabel k={l.key} />, value: l.days, display: fmtDays(l.days),
                  highlight: i === slowest && l.days > 0,
                  tip: `Need ${fmtCompact(l.need)} · have ${fmtCompact(l.have)} · short ${fmtCompact(l.shortfall)} · income ${fmtCompact(l.income)}/day`,
                }))} />
                <p class="sec-foot">The red bar is the resource that takes longest. ∞ means no income is set for a resource you are short of.</p>
              </>
            ) : <Empty>Nothing left to pay for at TH{th}.</Empty>}
          </Section>
        </div>
      </div>

      <Section title="Best next upgrades" meta={`${shown.length} shown`}>
        <Tabs label="Sort" value={sort} onChange={setSort} options={(Object.keys(SORT_LABEL) as SortMode[]).map((id) => ({ id, label: SORT_LABEL[id] }))} />
        <div class="toolbar" style={{ margin: '0.8rem 0 0.6rem', gap: '0.5rem 1.25rem' }}>
          <Select label="Category" value={cat} onChange={setCat} options={[{ id: 'all', label: 'All categories' }, ...(Object.keys(CATEGORY_LABEL) as CategoryId[]).map((c) => ({ id: c, label: CATEGORY_LABEL[c] }))]} />
          <Toggle checked={readyOnly} onChange={setReadyOnly} label="Can start now" />
          <Toggle checked={affordOnly} onChange={setAffordOnly} label="Affordable now" />
        </div>
        {shown.length ? (
          <ol class="qlist">
            {shown.map((c, i) => {
              const key = `${c.item.id}#${c.index}`;
              const multi = (state.village.instances[c.item.id]?.length ?? 0) > 1;
              const queued = queuedKeys.has(key) && c.item.kind !== 'wall';
              return (
                <li class={`qrow ${c.blockers.length ? 'problem' : ''}`} key={c.key}>
                  <span class="q-n">{i + 1}</span>
                  <ItemArt item={c.item} size={36} />
                  <div class="q-main">
                    <span class="q-title">
                      {c.item.name}{multi ? ` #${c.index + 1}` : ''}{c.item.kind === 'wall' ? ` (${c.count} at L${c.from})` : ''}
                      <span class="lv">{c.from} → {c.to}</span>
                    </span>
                    <span class="q-sub row wrap" style={{ gap: '0.15rem 0.8rem' }}>
                      <CostView cost={c.price.cost} base={c.price.base} />
                      {c.price.time ? <TimeView time={c.price.time} base={c.price.baseTime} /> : null}
                    </span>
                    <span class="q-when">
                      {CATEGORY_LABEL[c.category]} · {c.affordableNow ? <span class="ok-text">affordable now</span> : `affordable in ${fmtDays(c.daysToAfford)}`}
                      {c.ongoing ? ' · upgrading now' : ''}{c.blockers.length ? <> · <Icons.lock size={11} /> {c.blockers.join(' · ')}</> : ''}
                    </span>
                  </div>
                  <div class="q-actions">
                    <Btn small variant={queued ? undefined : 'primary'} disabled={queued} onClick={() => {
                      store.set((s) => addToQueue(s, { itemId: c.item.id, instance: c.index, fromLevel: c.from, toLevel: c.to, ...(c.item.kind === 'wall' ? { count: c.count } : {}) }));
                      store.toast(`Queued ${c.item.name} → ${c.to}`);
                    }}>{queued ? 'Queued' : 'Queue'}</Btn>
                  </div>
                </li>
              );
            })}
          </ol>
        ) : <Empty>No upgrades match. Try turning off the filters.</Empty>}
        <p class="sec-foot">"Progression first" puts Laboratory, Pet House, Blacksmith, Hero Hall, Clan Castle and army buildings first, then heroes, research, defenses and the rest; longer upgrades first within a tier to keep builders busy. Showing up to 40.</p>
      </Section>

      <Section title="Most expensive upgrades left" actions={
        <Select label="Resource" value={expKey} onChange={setExpKey} options={(['gold', 'elixir', 'darkElixir'] as AmountKey[]).map((k) => ({ id: k, label: RESOURCE_LABEL[k] }))} />
      }>
        {expensive.length ? (
          <div class="table-wrap">
            <table class="ledger tight">
              <thead><tr><th class="num" style={{ width: '2rem' }}>#</th><th>Upgrade</th><th class="num">Cost</th><th class="num">Time</th></tr></thead>
              <tbody>
                {expensive.map((e, i) => (
                  <tr key={`${e.item.id}-${e.index}-${e.level}`}>
                    <td class="num dim">{i + 1}</td>
                    <td><span class="name-cell"><ItemArt item={e.item} size={28} /><span>{e.item.name}{(state.village.instances[e.item.id]?.length ?? 0) > 1 ? ` #${e.index + 1}` : ''} <span class="muted">→ {e.level}</span></span></span></td>
                    <td class="num"><CostView cost={{ [expKey]: e.amount }} /></td>
                    <td class="num dim">{fmtDuration(e.price.time)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>No remaining {RESOURCE_LABEL[expKey]} upgrades.</Empty>}
      </Section>
    </div>
  );
}

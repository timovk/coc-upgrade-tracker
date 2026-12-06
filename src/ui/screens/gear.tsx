// Hero Equipment and Ore dashboard.

import { useMemo, useState } from 'preact/hooks';
import { maxLevelAt } from '../../data/gameIndex';
import { fmtDays, fmtInt, fmtPct } from '../../engine/format';
import { ORE_KEYS, oreBetween, oreSummary } from '../../engine/ore';
import { setEquipment } from '../../state/actions';
import { useAppState, useStore } from '../store';
import { Card, Chips, CostView, Notice, NumberInput, ProgressBar, ResourceLabel, Toggle, VerBadge } from '../components/common';
import { BarList } from '../components/charts';
import { resColor } from '../components/icons';
import { ItemSheet } from './itemSheet';

export function GearScreen() {
  const store = useStore();
  const state = useAppState();
  const index = store.index;
  const th = state.profile.townHall;
  const [open, setOpen] = useState<string | null>(null);
  const [heroFilter, setHeroFilter] = useState('all');
  const thSummary = useMemo(() => oreSummary(index, state, 'th', state.goals.includeUnownedEquipment), [index, state]);
  const goal = useMemo(() => oreSummary(index, state, 'absolute', state.goals.includeUnownedEquipment), [index, state]);
  const heroes = index.ofKind('hero').filter((h) => thSummary.rows.some((r) => r.item.hero === h.id));
  const rows = thSummary.rows.filter((r) => maxLevelAt(r.item, th) > 0 || r.owned).filter((r) => heroFilter === 'all' || r.item.hero === heroFilter);
  const openItem = open ? index.get(open) : undefined;

  if (!index.facilityItem('blacksmith') || !thSummary.rows.some((r) => maxLevelAt(r.item, th) > 0)) {
    return (
      <div class="screen">
        <h1 class="screen-title">Hero Equipment</h1>
        <Notice>Hero Equipment unlocks with the Blacksmith at Town Hall 8.</Notice>
      </div>
    );
  }

  return (
    <div class="screen">
      <h1 class="screen-title">Hero Equipment & Ore</h1>
      <div class="grid-2">
        <Card title="Ore balance">
          <div class="ore-balances">
            {ORE_KEYS.map((k) => (
              <label class="ore-cell" key={k}>
                <ResourceLabel k={k} />
                <NumberInput value={state.balances[k]} onChange={(v) => store.set((s) => ({ ...s, balances: { ...s.balances, [k]: v } }))} label={`${k} balance`} width="6em" />
                <small class="muted">income/day
                  <NumberInput value={state.income[k]} onChange={(v) => store.set((s) => ({ ...s, income: { ...s.income, [k]: v } }))} label={`${k} income per day`} width="4.5em" />
                </small>
              </label>
            ))}
          </div>
          <p class="muted small">Raid Medals: {fmtInt(state.balances.raidMedals)} (edit in Settings). Ore income is an average per day: divide weekly Ore by 7.</p>
        </Card>

        <Card title={`Ore invested (max for TH${th})`}>
          <BarList max={100} data={ORE_KEYS.map((k) => ({
            id: k, label: <ResourceLabel k={k} />, value: thSummary.pctInvested[k], display: fmtPct(thSummary.pctInvested[k], 0),
            tip: `Spent ${fmtInt(thSummary.spent[k] ?? 0)} · remaining ${fmtInt(thSummary.remaining[k] ?? 0)}`,
          }))} />
          <table class="compact">
            <thead><tr><th>Ore</th><th>Remaining</th><th>Have</th><th>Short</th><th>Farming</th></tr></thead>
            <tbody>
              {thSummary.forecast.map((l) => (
                <tr key={l.key}>
                  <td><ResourceLabel k={l.key} /></td>
                  <td>{fmtInt(l.need)}</td>
                  <td>{fmtInt(l.have)}</td>
                  <td>{fmtInt(l.shortfall)}</td>
                  <td>{fmtDays(l.days)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p class="muted small">Farming estimate = shortfall ÷ your daily Ore income. Equipment upgrades are instant; Ore is never discounted by the Gold Pass.</p>
        </Card>

        <Card title="Goal: MAX ALL EQUIPMENT" class="goal-card">
          <Toggle checked={state.goals.includeUnownedEquipment} onChange={(v) => store.set((s) => ({ ...s, goals: { ...s.goals, includeUnownedEquipment: v } }))}
            label="Include equipment I don't own yet" hint="Event and shop equipment (epic/legendary) count only when owned unless this is on." />
          <p class="small">Every included item at the game's maximum level (needs a maxed Blacksmith):</p>
          <div class="ore-goal">
            {ORE_KEYS.map((k) => (
              <div key={k}>
                <ResourceLabel k={k} />
                <strong>{fmtInt(goal.remaining[k] ?? 0)}</strong>
                <ProgressBar small value={goal.pctInvested[k]} color={resColor(k)} label={`${k} invested`} />
                <small class="muted">{fmtPct(goal.pctInvested[k], 0)} invested · {fmtDays(goal.forecast.find((l) => l.key === k)?.days ?? 0)}</small>
              </div>
            ))}
          </div>
        </Card>

        <Card title="By hero">
          <div class="table-wrap">
            <table class="compact">
              <thead><tr><th>Hero</th><th>Items maxed</th><th>Ore remaining (TH{th})</th></tr></thead>
              <tbody>
                {thSummary.perHero.filter((h) => h.items > 0).map((h) => (
                  <tr key={h.heroId}>
                    <td>{h.hero?.name ?? h.heroId}</td>
                    <td>{h.maxed}/{h.items}</td>
                    <td><CostView cost={h.remaining} empty="Maxed" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <h2 class="section-title">Equipment</h2>
      <Chips label="Hero" value={heroFilter} onChange={setHeroFilter} options={[{ id: 'all', label: 'All' }, ...heroes.map((h) => ({ id: h.id, label: h.name }))]} />
      <div class="item-grid">
        {rows.map((r) => {
          const next = r.owned && r.level < r.target ? oreBetween(r.item, r.level, r.level + 1) : null;
          return (
            <div class={`item-card equip ${r.owned ? '' : 'is-locked'} ${r.owned && r.level >= r.target ? 'is-maxed' : ''}`} key={r.item.id}>
              <button type="button" class="item-card-head linklike" onClick={() => setOpen(r.item.id)}>
                <span class="item-name">{r.item.name}</span>
                <VerBadge status={store.verification?.items[r.item.id]?.status} compact />
              </button>
              <div class="small muted">{r.hero?.name} · <span class={`rarity-${r.item.rarity}`}>{r.item.rarity}</span>{r.item.claimable ? ' · event/shop' : ''}</div>
              <Toggle checked={r.owned} label={r.owned ? `Level ${r.level} / ${r.target}` : 'Not owned'}
                onChange={(owned) => store.set((s) => setEquipment(s, r.item.id, { owned, level: owned ? Math.max(1, r.level) : 0 }))} />
              {r.owned && r.blacksmithMax < r.target ? <small class="warn-text">Blacksmith limits this to level {r.blacksmithMax}</small> : null}
              {next ? <div class="small">Next: <CostView cost={next} /> · to max: <CostView cost={r.remaining} /></div> : null}
              {r.owned && r.level < r.target ? null : r.owned ? <span class="ok-tag small">Max for TH{th}</span> : <small class="muted">To max: <CostView cost={oreBetween(r.item, 0, r.target)} /></small>}
            </div>
          );
        })}
      </div>
      {openItem ? <ItemSheet item={openItem} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

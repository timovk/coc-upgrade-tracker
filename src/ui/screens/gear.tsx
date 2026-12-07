// Hero Equipment and Ore: stock and income, Ore still needed, the max-all goal, and every piece
// of equipment grouped by hero.

import { useMemo, useState } from 'preact/hooks';
import { maxLevelAt } from '../../data/gameIndex';
import { fmtCompact, fmtDays, fmtInt, fmtPct } from '../../engine/format';
import { ORE_KEYS, oreBetween, oreSummary, type OreRow } from '../../engine/ore';
import { setEquipment } from '../../state/actions';
import { useAppState, useStore } from '../store';
import { CostView, ItemArt, Meter, Note, NumberInput, ResourceLabel, Section, Tabs, Toggle, VerBadge } from '../components/common';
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
      <div class="page">
        <header class="page-head"><div><h1 class="page-title">Hero Equipment</h1></div></header>
        <Note>Hero Equipment unlocks with the Blacksmith at Town Hall 8.</Note>
      </div>
    );
  }

  const owned = thSummary.rows.filter((r) => r.owned).length;
  const maxed = thSummary.rows.filter((r) => r.owned && r.level >= r.target).length;
  const groups = heroes.filter((h) => heroFilter === 'all' || h.id === heroFilter)
    .map((h) => ({ hero: h, list: rows.filter((r) => r.item.hero === h.id) })).filter((g) => g.list.length);
  const setBal = (k: string, v: number) => store.set((s) => ({ ...s, balances: { ...s.balances, [k]: v } }));
  const setInc = (k: string, v: number) => store.set((s) => ({ ...s, income: { ...s.income, [k]: v } }));

  return (
    <div class="page">
      <header class="page-head">
        <div>
          <h1 class="page-title">Hero Equipment & Ore</h1>
          <p class="page-sub">Equipment upgrades are instant; Ore is never discounted by the Gold Pass.</p>
        </div>
        <div class="page-meta">
          <span><b style={{ color: 'var(--text)' }}>{owned}</b> owned</span>
          <span><b style={{ color: 'var(--text)' }}>{maxed}</b> at TH{th} max</span>
          <span>Raid Medals <b style={{ color: 'var(--text)' }}>{fmtInt(state.balances.raidMedals)}</b></span>
        </div>
      </header>

      <div class="split">
        <Section title="Ore stock">
          <div class="table-wrap">
            <table class="ledger inputs">
              <thead><tr><th>Ore</th><th class="num">Stored</th><th class="num">Income per day</th></tr></thead>
              <tbody>
                {ORE_KEYS.map((k) => (
                  <tr key={k}>
                    <td><ResourceLabel k={k} size={20} /></td>
                    <td class="num"><NumberInput value={state.balances[k]} onChange={(v) => setBal(k, v)} label={`${k} balance`} width="6.5em" /></td>
                    <td class="num"><NumberInput value={state.income[k]} onChange={(v) => setInc(k, v)} label={`${k} income per day`} width="5em" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p class="sec-foot">Ore income is an average per day: divide weekly Ore by 7. Raid Medals are edited in Settings.</p>
        </Section>

        <Section title={`Ore to max for TH${th}`}>
          <div class="table-wrap">
            <table class="ledger">
              <thead><tr><th>Ore</th><th style={{ minWidth: '5rem' }}>Invested</th><th class="num">Remaining</th><th class="num">Short</th><th class="num">Farming</th></tr></thead>
              <tbody>
                {thSummary.forecast.map((l) => {
                  const k = l.key as typeof ORE_KEYS[number];
                  return (
                    <tr key={k}>
                      <td><ResourceLabel k={k} /></td>
                      <td title={`Spent ${fmtInt(thSummary.spent[k] ?? 0)} · remaining ${fmtInt(thSummary.remaining[k] ?? 0)}`}>
                        <Meter value={thSummary.pctInvested[k]} showPct label={`${k} invested`} />
                      </td>
                      <td class="num" title={fmtInt(l.need)}>{fmtCompact(l.need)}</td>
                      <td class={`num ${l.shortfall > 0 ? 'bad-text' : 'dim'}`} title={fmtInt(l.shortfall)}>{l.shortfall > 0 ? fmtCompact(l.shortfall) : '—'}</td>
                      <td class="num">{fmtDays(l.days)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p class="sec-foot">Farming estimate = shortfall ÷ your daily Ore income.</p>
        </Section>
      </div>

      <div class="split">
        <Section title="Goal: max all equipment">
          <Toggle checked={state.goals.includeUnownedEquipment} onChange={(v) => store.set((s) => ({ ...s, goals: { ...s.goals, includeUnownedEquipment: v } }))}
            label="Include equipment I don't own yet" hint="Event and shop equipment (epic/legendary) count only when owned unless this is on." />
          <p class="small muted" style={{ margin: '0.8rem 0 0.6rem' }}>Every included item at the game's maximum level (needs a maxed Blacksmith):</p>
          <div class="ore-cols">
            {ORE_KEYS.map((k) => (
              <div class="ore-col" key={k}>
                <ResourceLabel k={k} />
                <span class="figure" title={fmtInt(goal.remaining[k] ?? 0)}>{fmtCompact(goal.remaining[k] ?? 0)}</span>
                <Meter value={goal.pctInvested[k]} label={`${k} invested`} />
                <small class="muted">{fmtPct(goal.pctInvested[k], 0)} invested · {fmtDays(goal.forecast.find((l) => l.key === k)?.days ?? 0)}</small>
              </div>
            ))}
          </div>
        </Section>

        <Section title="By hero">
          <div class="table-wrap">
            <table class="ledger tight">
              <thead><tr><th>Hero</th><th class="num">Maxed</th><th>Ore remaining (TH{th})</th></tr></thead>
              <tbody>
                {thSummary.perHero.filter((h) => h.items > 0).map((h) => (
                  <tr key={h.heroId}>
                    <td><span class="name-cell">{h.hero ? <ItemArt item={h.hero} size={28} /> : null}{h.hero?.name ?? h.heroId}</span></td>
                    <td class={`num ${h.maxed === h.items ? 'ok-text' : ''}`}>{h.maxed}/{h.items}</td>
                    <td><CostView cost={h.remaining} empty="Maxed" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      </div>

      <Section title="Equipment" meta={`${rows.length} available at TH${th}`}>
        <Tabs label="Hero" value={heroFilter} onChange={setHeroFilter} options={[{ id: 'all', label: 'All' }, ...heroes.map((h) => ({ id: h.id, label: h.name }))]} />
        <div style={{ marginTop: '0.6rem' }}>
          {groups.map(({ hero, list }) => (
            <div class="gear-hero" key={hero.id}>
              <div class="gear-hero-head">
                <ItemArt item={hero} size={36} />
                <h3>{hero.name}</h3>
                <span>{list.filter((r) => r.owned && r.level >= r.target).length}/{list.length} at max</span>
              </div>
              <div class="gear-grid">
                {list.map((r) => <GearRow key={r.item.id} r={r} th={th} onOpen={() => setOpen(r.item.id)} />)}
              </div>
            </div>
          ))}
        </div>
      </Section>
      {openItem ? <ItemSheet item={openItem} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

function GearRow({ r, th, onOpen }: { r: OreRow; th: number; onOpen: () => void }) {
  const store = useStore();
  const next = r.owned && r.level < r.target ? oreBetween(r.item, r.level, r.level + 1) : null;
  const done = r.owned && r.level >= r.target;
  return (
    <div class={`gear ${r.owned ? '' : 'not-owned'}`}>
      <ItemArt item={r.item} size={40} />
      <button type="button" class="g-name" onClick={onOpen}>{r.item.name} <VerBadge status={store.verification?.items[r.item.id]?.status} compact /></button>
      <Toggle checked={r.owned} label={r.owned ? <span class={done ? 'ok-text' : ''}>{r.level}<span class="faint">/{r.target}</span></span> : <span class="muted small">Not owned</span>}
        onChange={(owned) => store.set((s) => setEquipment(s, r.item.id, { owned, level: owned ? Math.max(1, r.level) : 0 }))} />
      <div class="g-sub">
        <span class={`rar-${r.item.rarity}`} style={{ textTransform: 'capitalize' }}>{r.item.rarity}</span>
        {r.item.claimable ? <span>event/shop</span> : null}
        {r.owned && r.blacksmithMax < r.target ? <span class="warn-text">Blacksmith limits this to level {r.blacksmithMax}</span> : null}
        {next ? <span>Next <CostView cost={next} /></span> : null}
        {next ? <span>Max <CostView cost={r.remaining} /></span> : null}
        {done ? <span class="ok-text">Max for TH{th}</span> : null}
        {!r.owned ? <span>To max <CostView cost={oreBetween(r.item, 0, r.target)} /></span> : null}
      </div>
    </div>
  );
}

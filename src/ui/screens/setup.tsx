// First-run setup wizard. Every value stays editable later in Settings and on the item screens.

import { useState } from 'preact/hooks';
import type { FacilityId } from '../../data/types';
import { FACILITY_ITEM, FACILITY_LABEL } from '../../data/types';
import { maxLevelAt } from '../../data/gameIndex';
import { RESOURCE_LABEL } from '../../engine/format';
import { fillVillage, update } from '../../state/actions';
import { newId } from '../../state/migrations';
import { BALANCE_KEYS, type UserState } from '../../state/schema';
import { useAppState, useStore } from '../store';
import { Art, Btn, Field, ItemArt, Note, NumberInput, ResourceLabel, Select, Stepper, ThArt, Toggle } from '../components/common';
import { HELPER_MAX } from './settings';

const KEY_FACILITIES: FacilityId[] = ['laboratory', 'blacksmith', 'petHouse', 'heroHall'];
const STEPS = ['Your Town Hall', 'Starting point', 'Key buildings', 'Builders', 'Resources', 'Boosts'];

type Start = 'maxCurrent' | 'maxPrevious' | 'empty' | 'keep';

export function SetupWizard({ onDone }: { onDone: () => void }) {
  const store = useStore();
  const state = useAppState();
  const index = store.index;
  const [step, setStep] = useState(0);
  const hasLevels = Object.keys(state.village.instances).length > 0;
  const [start, setStart] = useState<Start>(hasLevels ? 'keep' : 'maxPrevious');
  const set = (fn: (s: UserState) => void) => store.set((s) => update(s, fn));
  const th = state.profile.townHall;

  const applyStart = () => {
    if (start === 'keep') return;
    const mode = start === 'empty' ? 'zero' as const : { th: start === 'maxCurrent' ? th : Math.max(1, th - 1) };
    store.set((s) => fillVillage(index, s, mode));
  };

  const next = () => {
    if (step === 1) applyStart();
    if (step < STEPS.length - 1) setStep(step + 1);
    else {
      set((s) => { s.profile.setupComplete = true; });
      store.snapshot('After setup');
      onDone();
    }
  };

  return (
    <div class="wizard" data-wizard>
      <aside class="wizard-art">
        <ThArt th={th} size={240} />
        <div>
          <span class="label" style={{ color: 'var(--gold)' }}>Town Hall</span>
          <div class="figure">{th}</div>
          <p>{state.profile.playerName || 'Home Village'} · game data {index.data.meta.game.version}</p>
        </div>
      </aside>

      <main class="wizard-main">
        <div class="wizard-steps" aria-hidden="true">{STEPS.map((s, i) => <span key={s} class={i <= step ? 'on' : ''} />)}</div>
        <header>
          <p class="label">Setup · step {step + 1} of {STEPS.length}</p>
          <h1 style={{ marginTop: '0.3rem' }}>{STEPS[step]}</h1>
        </header>

        {step === 0 ? (
          <>
            <p class="small" style={{ color: 'var(--text-2)' }}>Track every upgrade of your Home Village with costs and times from the game's own data. Everything is stored only in this browser.</p>
            <Field label="Town Hall level">
              <div class="th-picker" role="radiogroup" aria-label="Town Hall">
                {Array.from({ length: index.maxTH }, (_, i) => i + 1).map((n) => (
                  <button type="button" role="radio" aria-checked={n === th} aria-label={`Town Hall ${n}`} key={n}
                    class={`th-pick ${n === th ? 'on' : ''}`} onClick={() => set((s) => { s.profile.townHall = n; })}>
                    <ThArt th={n} size={40} />{n}
                  </button>
                ))}
              </div>
            </Field>
            <div class="fields">
              <Field label="Player name (optional)" htmlFor="w-name">
                <input id="w-name" class="input" style={{ width: '100%' }} value={state.profile.playerName} maxLength={60} onInput={(e) => set((s) => { s.profile.playerName = (e.currentTarget as HTMLInputElement).value; })} />
              </Field>
              <Field label="XP level (optional)"><NumberInput value={state.profile.xpLevel} min={1} max={1000} label="XP level" onChange={(v) => set((s) => { s.profile.xpLevel = v; })} /></Field>
            </div>
          </>
        ) : null}

        {step === 1 ? (
          <>
            <p class="small" style={{ color: 'var(--text-2)' }}>Entering hundreds of levels by hand is slow. Pick the closest starting point, then correct what differs on each screen.</p>
            <ul class="choices" role="radiogroup" aria-label="Starting point">
              {hasLevels ? <Choice checked={start === 'keep'} onSelect={() => setStart('keep')} title="Keep my current levels" text="Nothing is changed." /> : null}
              {th > 1 ? <Choice checked={start === 'maxPrevious'} onSelect={() => setStart('maxPrevious')} title={`Maxed for Town Hall ${th - 1}`} text={`Typical right after upgrading to TH${th}: everything at the TH${th - 1} maximum, new TH${th} items not built.`} /> : null}
              <Choice checked={start === 'maxCurrent'} onSelect={() => setStart('maxCurrent')} title={`Maxed for Town Hall ${th}`} text="Everything at the maximum for your Town Hall." />
              <Choice checked={start === 'empty'} onSelect={() => setStart('empty')} title="Empty" text="Nothing built; enter every level yourself." />
            </ul>
            {start !== 'keep' && hasLevels ? <Note kind="warn">This replaces the levels you already entered (a backup is kept in Settings).</Note> : null}
            <p class="small muted">Event equipment (epic/legendary) is never marked as owned automatically; tick it on the Equipment screen.</p>
          </>
        ) : null}

        {step === 2 ? (
          <>
            <p class="small" style={{ color: 'var(--text-2)' }}>These buildings decide what you can research and upgrade. Set their current levels.</p>
            <ul class="roster">
              {KEY_FACILITIES.map((fac) => {
                const item = index.get(FACILITY_ITEM[fac]);
                if (!item) return null;
                const max = maxLevelAt(item, th);
                const level = state.village.instances[item.id]?.[0] ?? 0;
                return (
                  <li key={fac} class={max === 0 ? 'off' : ''} style={{ gridTemplateColumns: '40px minmax(0, 1fr) auto' }}>
                    <ItemArt item={item} size={40} />
                    <div><span class="who">{FACILITY_LABEL[fac]}</span><span class="what">{max === 0 ? `Not available at TH${th}` : `Max ${max} at TH${th}`}</span></div>
                    {max === 0 ? <span /> : <Stepper label={FACILITY_LABEL[fac]} value={level} max={max} onChange={(v) => set((s) => { s.village.instances[item.id] = [v]; })} />}
                  </li>
                );
              })}
            </ul>
          </>
        ) : null}

        {step === 3 ? (
          <div class="form-stack">
            <div class="row" style={{ gap: '0.9rem', alignItems: 'flex-end' }}>
              <Art k="res:builder" size={44} />
              <Field label="How many builders do you have?" hint="Count B.O.B (the 6th builder from the Builder Base) if you have it.">
                <Select label="Builders" value={String(state.builders.count)} onChange={(v) => set((s) => { s.builders.count = Number(v); })}
                  options={['1', '2', '3', '4', '5', '6'].map((n) => ({ id: n, label: n }))} />
              </Field>
            </div>
            <Field label="Builders you do not want to plan with" hint="For example one builder kept free for walls. You can set dates later in Settings.">
              <Stepper label="Unavailable builders" value={state.builders.unavailable.length} max={state.builders.count}
                onChange={(n) => set((s) => {
                  while (s.builders.unavailable.length < n) s.builders.unavailable.push({ id: newId('b'), label: 'Unavailable', until: null });
                  s.builders.unavailable.length = n;
                })} />
            </Field>
          </div>
        ) : null}

        {step === 4 ? (
          <>
            <p class="small" style={{ color: 'var(--text-2)' }}>Current balances. Daily income is optional but makes the realistic estimates possible.</p>
            <div class="table-wrap">
              <table class="ledger inputs">
                <thead><tr><th>Resource</th><th class="num">Balance</th><th class="num">Income / day</th></tr></thead>
                <tbody>
                  {BALANCE_KEYS.map((k) => (
                    <tr key={k}>
                      <td><ResourceLabel k={k} size={20} /></td>
                      <td class="num"><NumberInput value={state.balances[k]} width="7em" label={`${RESOURCE_LABEL[k]} balance`} onChange={(v) => set((s) => { s.balances[k] = v; })} /></td>
                      <td class="num"><NumberInput value={state.income[k]} width="6em" label={`${RESOURCE_LABEL[k]} income`} onChange={(v) => set((s) => { s.income[k] = v; })} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : null}

        {step === 5 ? (
          <div class="form-stack">
            <Toggle checked={state.modifiers.goldPass.active} label="I have the Gold Pass boosts this season"
              hint="Builder and Research boosts reduce cost and time (up to 20%)."
              onChange={(v) => set((s) => { s.modifiers.goldPass.active = v; })} />
            {state.modifiers.goldPass.active ? (
              <div class="fields">
                <Field label="Builder Boost"><Select label="Builder boost" value={String(state.modifiers.goldPass.builderPct)} onChange={(v) => set((s) => { s.modifiers.goldPass.builderPct = Number(v); })} options={['5', '10', '15', '20'].map((p) => ({ id: p, label: `${p}%` }))} /></Field>
                <Field label="Research Boost"><Select label="Research boost" value={String(state.modifiers.goldPass.researchPct)} onChange={(v) => set((s) => { s.modifiers.goldPass.researchPct = Number(v); })} options={['5', '10', '15', '20'].map((p) => ({ id: p, label: `${p}%` }))} /></Field>
              </div>
            ) : null}
            <div class="fields">
              <Field label="Builder's Apprentice level" hint="0 if you don't use it">
                <NumberInput value={state.modifiers.helpers.builderApprentice} max={HELPER_MAX.builderApprentice} label="Builder's Apprentice" onChange={(v) => set((s) => { s.modifiers.helpers.builderApprentice = Math.round(v); })} />
              </Field>
              <Field label="Lab Assistant level" hint="0 if you don't use it">
                <NumberInput value={state.modifiers.helpers.labAssistant} max={HELPER_MAX.labAssistant} label="Lab Assistant" onChange={(v) => set((s) => { s.modifiers.helpers.labAssistant = Math.round(v); })} />
              </Field>
            </div>
            <p class="small muted">Event discounts and other reductions can be set in Settings at any time.</p>
          </div>
        ) : null}

        <footer class="wizard-nav">
          {step > 0 ? <Btn variant="ghost" onClick={() => setStep(step - 1)}>Back</Btn> : <span />}
          <Btn variant="primary" onClick={next}>{step === STEPS.length - 1 ? 'Finish' : 'Next'}</Btn>
        </footer>
        <p class="wizard-foot">Unofficial fan-made planner, not affiliated with or endorsed by Supercell. Game artwork © Supercell, used under its Fan Content Policy.</p>
      </main>
    </div>
  );
}

function Choice({ checked, onSelect, title, text }: { checked: boolean; onSelect: () => void; title: string; text: string }) {
  return (
    <li>
      <button type="button" role="radio" aria-checked={checked} class={`choice ${checked ? 'on' : ''}`} onClick={onSelect}>
        <span class="choice-dot" aria-hidden="true" />
        <span><strong>{title}</strong><br /><span class="small muted">{text}</span></span>
      </button>
    </li>
  );
}

// Settings: profile, builders, balances, boosts and helpers, goals, backup/restore.

import { useRef, useState } from 'preact/hooks';
import { fmtDateTime, RESOURCE_LABEL } from '../../engine/format';
import { newId } from '../../state/migrations';
import { BALANCE_KEYS, type UserState } from '../../state/schema';
import { exportFileName, exportPayload } from '../../state/io';
import { update } from '../../state/actions';
import { useAppState, useStore } from '../store';
import { Art, Btn, Field, Note, NumberInput, ResourceLabel, Section, Select, ThArt, Toggle } from '../components/common';
import { Icons } from '../components/icons';

/** Helper level limits in the current game (Builder's Apprentice 1–8, Lab Assistant 1–12). */
export const HELPER_MAX = { builderApprentice: 8, labAssistant: 12 };
const GP_PCTS = ['0', '5', '10', '15', '20'];

export function SettingsScreen({ onRerunSetup }: { onRerunSetup: () => void }) {
  const store = useStore();
  const state = useAppState();
  const set = (fn: (s: UserState) => void) => store.set((s) => update(s, fn));
  const m = state.modifiers;
  const fileRef = useRef<HTMLInputElement>(null);
  const [importMsg, setImportMsg] = useState<string[] | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const doExport = () => {
    const payload = exportPayload(state, store.index.data.meta);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = exportFileName(state);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    store.toast('Backup downloaded');
  };

  const doImport = async (file: File) => {
    try {
      const text = await file.text();
      const warnings = store.importText(text);
      setImportMsg(warnings.length ? warnings : ['Import complete.']);
      store.toast('Backup imported');
    } catch (e) {
      setImportMsg([(e as Error).message]);
      store.toast('Import failed', 'error');
    }
  };

  return (
    <div class="page">
      <header class="page-head">
        <div>
          <h1 class="page-title">Settings</h1>
          <p class="page-sub">Everything here is saved in this browser as you type.</p>
        </div>
        <div class="page-meta">{store.lastSavedAt ? <span>Last saved {fmtDateTime(store.lastSavedAt)}</span> : null}</div>
      </header>

      <div class="form-grid">
        <div class="stack">
          <Section title="Profile">
            <div class="row" style={{ gap: '1rem', alignItems: 'flex-start' }}>
              <ThArt th={state.profile.townHall} size={64} />
              <div class="form-stack grow">
                <div class="fields">
                  <Field label="Player name" htmlFor="pname">
                    <input id="pname" class="input" style={{ width: '100%' }} value={state.profile.playerName} maxLength={60}
                      onInput={(e) => set((s) => { s.profile.playerName = (e.currentTarget as HTMLInputElement).value; })} />
                  </Field>
                  <Field label="XP level"><NumberInput value={state.profile.xpLevel} min={1} max={1000} label="XP level" onChange={(v) => set((s) => { s.profile.xpLevel = v; })} /></Field>
                  <Field label="Town Hall" hint="Changing it keeps your levels; new slots start at 0.">
                    <Select label="Town Hall" value={String(state.profile.townHall)} onChange={(v) => set((s) => { s.profile.townHall = Number(v); })}
                      options={Array.from({ length: store.index.maxTH }, (_, i) => ({ id: String(i + 1), label: `Town Hall ${i + 1}` }))} />
                  </Field>
                </div>
                <div><Btn variant="ghost" onClick={onRerunSetup}>Run the setup wizard again</Btn></div>
              </div>
            </div>
          </Section>

          <Section title="Builders">
            <div class="form-stack">
              <div class="row" style={{ gap: '0.9rem', alignItems: 'flex-start' }}>
                <Art k="res:builder" size={40} />
                <Field label="Builders" hint="Including B.O.B (the 6th builder from the Builder Base), if you have it.">
                  <Select label="Builders" value={String(state.builders.count)} onChange={(v) => set((s) => { s.builders.count = Number(v); })}
                    options={['1', '2', '3', '4', '5', '6'].map((n) => ({ id: n, label: n }))} />
                </Field>
              </div>
              <span class="label">Unavailable builders</span>
              {state.builders.unavailable.map((u, i) => (
                <div class="unavailable-row" key={u.id}>
                  <Field label="Reason">
                    <input class="input" aria-label="Reason" placeholder="e.g. reserved for walls" value={u.label}
                      onInput={(e) => set((s) => { s.builders.unavailable[i].label = (e.currentTarget as HTMLInputElement).value; })} />
                  </Field>
                  <Field label="Until">
                    <input type="date" class="input" aria-label="Until" value={u.until ? u.until.slice(0, 10) : ''}
                      onChange={(e) => set((s) => { const v = (e.currentTarget as HTMLInputElement).value; s.builders.unavailable[i].until = v ? new Date(`${v}T00:00:00`).toISOString() : null; })} />
                  </Field>
                  <button type="button" class="iconbtn danger" style={{ height: '36px', width: '36px' }} aria-label="Remove" onClick={() => set((s) => { s.builders.unavailable.splice(i, 1); })}><Icons.trash size={16} /></button>
                </div>
              ))}
              <div>
                <Btn small disabled={state.builders.unavailable.length >= state.builders.count}
                  onClick={() => set((s) => { s.builders.unavailable.push({ id: newId('b'), label: '', until: null }); })}><Icons.plus size={14} /> Add unavailable builder</Btn>
              </div>
            </div>
            <p class="sec-foot">An unavailable builder without a date is left out of every plan.</p>
          </Section>

          <Section title="Resources">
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
          </Section>

          <Section title="Goals">
            <div class="form-stack">
              <Toggle checked={state.goals.maxAllEquipment} label="Show the MAX ALL EQUIPMENT goal" onChange={(v) => set((s) => { s.goals.maxAllEquipment = v; })} />
              <Toggle checked={state.goals.includeUnownedEquipment} label="Count equipment I don't own yet" onChange={(v) => set((s) => { s.goals.includeUnownedEquipment = v; })} />
            </div>
          </Section>
        </div>

        <div class="stack">
          <Section title="Gold Pass">
            <div class="form-stack">
              <Toggle checked={m.goldPass.active} label="Gold Pass boosts active this season" onChange={(v) => set((s) => { s.modifiers.goldPass.active = v; })} />
              <div class="fields">
                <Field label="Builder Boost">
                  <Select label="Builder boost" value={String(m.goldPass.builderPct)} onChange={(v) => set((s) => { s.modifiers.goldPass.builderPct = Number(v); })} options={GP_PCTS.map((p) => ({ id: p, label: `${p}%` }))} />
                </Field>
                <Field label="Research Boost">
                  <Select label="Research boost" value={String(m.goldPass.researchPct)} onChange={(v) => set((s) => { s.modifiers.goldPass.researchPct = Number(v); })} options={GP_PCTS.map((p) => ({ id: p, label: `${p}%` }))} />
                </Field>
              </div>
            </div>
            <p class="sec-foot">Cuts cost and time. Builder Boost: buildings, traps, walls, heroes, guardians. Research Boost: Laboratory and Pet House. Uses the game's rounding. Base costs are never changed.</p>
          </Section>

          <Section title="Event discount">
            <div class="form-stack">
              <Toggle checked={m.event.active} label="An event discount is running" onChange={(v) => set((s) => { s.modifiers.event.active = v; })} />
              {m.event.active ? (
                <>
                  <Field label="Name"><input class="input" style={{ width: '100%' }} value={m.event.label} placeholder="e.g. Builder discount event" onInput={(e) => set((s) => { s.modifiers.event.label = (e.currentTarget as HTMLInputElement).value; })} /></Field>
                  <div class="fields">
                    <PctField label="Builder cost −" value={m.event.builderCostPct} onChange={(v) => set((s) => { s.modifiers.event.builderCostPct = v; })} />
                    <PctField label="Builder time −" value={m.event.builderTimePct} onChange={(v) => set((s) => { s.modifiers.event.builderTimePct = v; })} />
                    <PctField label="Research cost −" value={m.event.researchCostPct} onChange={(v) => set((s) => { s.modifiers.event.researchCostPct = v; })} />
                    <PctField label="Research time −" value={m.event.researchTimePct} onChange={(v) => set((s) => { s.modifiers.event.researchTimePct = v; })} />
                  </div>
                  <Field label="Ends">
                    <input type="date" class="input" value={m.event.until ? m.event.until.slice(0, 10) : ''}
                      onChange={(e) => set((s) => { const v = (e.currentTarget as HTMLInputElement).value; s.modifiers.event.until = v ? new Date(`${v}T23:59:59`).toISOString() : null; })} />
                  </Field>
                </>
              ) : null}
            </div>
            <p class="sec-foot">Applied before the Gold Pass. Event rounding is not documented, so results are estimates.</p>
          </Section>

          <Section title="Other reductions and helpers">
            <div class="form-stack">
              <div class="fields">
                <PctField label="Builder cost −" value={m.personal.builderCostPct} onChange={(v) => set((s) => { s.modifiers.personal.builderCostPct = v; })} />
                <PctField label="Builder time −" value={m.personal.builderTimePct} onChange={(v) => set((s) => { s.modifiers.personal.builderTimePct = v; })} />
                <PctField label="Research cost −" value={m.personal.researchCostPct} onChange={(v) => set((s) => { s.modifiers.personal.researchCostPct = v; })} />
                <PctField label="Research time −" value={m.personal.researchTimePct} onChange={(v) => set((s) => { s.modifiers.personal.researchTimePct = v; })} />
              </div>
              <div class="fields">
                <Field label="Builder's Apprentice level" hint={`0 = none, max ${HELPER_MAX.builderApprentice}`}>
                  <NumberInput value={m.helpers.builderApprentice} max={HELPER_MAX.builderApprentice} label="Builder's Apprentice level" onChange={(v) => set((s) => { s.modifiers.helpers.builderApprentice = Math.round(v); })} />
                </Field>
                <Field label="Lab Assistant level" hint={`0 = none, max ${HELPER_MAX.labAssistant}`}>
                  <NumberInput value={m.helpers.labAssistant} max={HELPER_MAX.labAssistant} label="Lab Assistant level" onChange={(v) => set((s) => { s.modifiers.helpers.labAssistant = Math.round(v); })} />
                </Field>
              </div>
            </div>
            <p class="sec-foot">A helper at level N saves about N hours per day if you use it daily. Plans treat this as an estimate.</p>
          </Section>

          <Section title="Backup and restore">
            <div class="form-stack">
              <p class="small" style={{ color: 'var(--text-2)' }}>Your data stays in this browser (autosaved). {store.lastSavedAt ? `Last saved ${fmtDateTime(store.lastSavedAt)}.` : ''}</p>
              {store.saveError ? <Note kind="error">{store.saveError}</Note> : null}
              <div class="row gap wrap">
                <Btn variant="primary" onClick={doExport}><Icons.download size={16} /> Export JSON</Btn>
                <Btn onClick={() => fileRef.current?.click()}><Icons.upload size={16} /> Import JSON</Btn>
                <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => {
                  const f = (e.currentTarget as HTMLInputElement).files?.[0];
                  if (f) void doImport(f);
                  (e.currentTarget as HTMLInputElement).value = '';
                }} />
                <Btn onClick={() => { store.snapshot('Manual backup'); store.toast('Backup saved in this browser'); }}>Save a backup now</Btn>
              </div>
              {importMsg ? <Note kind={importMsg[0] === 'Import complete.' ? 'ok' : 'warn'}>{importMsg.map((w) => <div key={w}>{w}</div>)}</Note> : null}
              <span class="label">Backups in this browser</span>
              {store.snapshots.length ? (
                <ul class="snapshots">
                  {store.snapshots.map((s) => (
                    <li key={s.id}>
                      <span>{fmtDateTime(s.savedAt)} <span class="muted">· {s.reason} · TH{s.state.profile?.townHall}</span></span>
                      <Btn small onClick={() => store.restoreSnapshot(s.id)}>Restore</Btn>
                    </li>
                  ))}
                </ul>
              ) : <p class="muted small">None yet. One is made every day, and before every import, restore or reset.</p>}
              <span class="label">Reset</span>
              {confirmReset ? (
                <div class="row gap wrap">
                  <span class="small bad-text">Delete all your data? A backup is kept above.</span>
                  <Btn variant="danger" onClick={() => { store.reset(); setConfirmReset(false); }}>Yes, reset</Btn>
                  <Btn variant="ghost" onClick={() => setConfirmReset(false)}>Cancel</Btn>
                </div>
              ) : <div><Btn variant="danger" onClick={() => setConfirmReset(true)}>Reset everything</Btn></div>}
            </div>
          </Section>
        </div>
      </div>
    </div>
  );
}

function PctField({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <Field label={label}>
      <span class="row" style={{ gap: '0.35rem' }}><NumberInput value={value} max={90} width="4em" label={label} onChange={onChange} /><span class="muted">%</span></span>
    </Field>
  );
}

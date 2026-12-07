// Data & Sources: data age, provenance, wiki cross-check per item, artwork credit, exclusions,
// assumptions and the fan content disclaimer.

import { useState } from 'preact/hooks';
import type { VerificationStatus } from '../../data/types';
import { fmtDate, fmtDateTime } from '../../engine/format';
import { artManifest } from '../art';
import { useStore } from '../store';
import { ItemArt, Note, SearchBox, Section, Tabs, VerBadge } from '../components/common';

export const STALE_AFTER_DAYS = 45;

export function dataAgeDays(generatedAt: string, now = new Date()): number {
  return Math.floor((now.getTime() - new Date(generatedAt).getTime()) / 86400000);
}

export function DataScreen() {
  const store = useStore();
  const meta = store.index.data.meta;
  const ver = store.verification;
  const art = artManifest();
  const age = dataAgeDays(meta.generatedAt);
  const [filter, setFilter] = useState<VerificationStatus | 'all'>('all');
  const [q, setQ] = useState('');
  const counts: Record<VerificationStatus, number> = { verified: 0, explained: 0, mismatch: 0, unchecked: 0 };
  for (const v of Object.values(ver?.items ?? {})) counts[v.status]++;
  const items = store.index.items
    .map((i) => ({ item: i, v: ver?.items[i.id] }))
    .filter((r) => filter === 'all' || (r.v?.status ?? 'unchecked') === filter)
    .filter((r) => !q || r.item.name.toLowerCase().includes(q.toLowerCase()));
  const artDates = art ? Object.values(art.art).map((e) => e.downloaded).sort() : [];
  const missingNames = (art?.missing ?? []).map((k) => store.index.get(k.replace(/^item:/, ''))?.name ?? k);

  return (
    <div class="page">
      <header class="page-head">
        <div>
          <h1 class="page-title">Data & sources</h1>
          <p class="page-sub">Where every number comes from, and how it was checked.</p>
        </div>
      </header>

      <div class="split">
        <Section title="Data last updated">
          <div class="finish">
            <span class={`figure ${age > STALE_AFTER_DAYS ? 'bad' : ''}`}>{fmtDate(meta.generatedAt)}</span>
            <span class="small muted">{age === 0 ? 'today' : `${age} days ago`}</span>
          </div>
          {age > STALE_AFTER_DAYS ? <div style={{ marginTop: '0.7rem' }}><Note kind="warn">The data is over {STALE_AFTER_DAYS} days old. If the game has had a balance update since then, some numbers may be outdated.</Note></div> : null}
          <dl class="kv" style={{ marginTop: '1rem' }}>
            <dt>Game version</dt><dd>{meta.game.version}</dd>
            <dt>Max Town Hall</dt><dd>{meta.maxTownHall}</dd>
            <dt>Data fingerprint</dt><dd><code class="wrap-any">{meta.game.fingerprint}</code></dd>
            <dt>Wiki cross-check</dt><dd>{ver ? fmtDateTime(ver.checkedAt) : 'not available'}</dd>
            <dt>Items</dt><dd>{store.index.items.length} ({store.index.items.reduce((a, i) => a + i.levels.length, 0)} levels)</dd>
          </dl>
        </Section>

        <Section title="Sources">
          <ul class="sources">
            {meta.sources.map((s) => (
              <li key={s.id}><strong>{s.name}</strong><br /><span class="small" style={{ color: 'var(--text-2)' }}>{s.role}</span><br /><a class="small wrap-any" href={s.url} target="_blank" rel="noopener noreferrer">{s.url}</a></li>
            ))}
            {ver ? <li><strong>Clash of Clans Wiki (Fandom)</strong><br /><span class="small" style={{ color: 'var(--text-2)' }}>Independent cross-check of every level's cost, time and requirement.</span><br /><a class="small wrap-any" href="https://clashofclans.fandom.com/" target="_blank" rel="noopener noreferrer">clashofclans.fandom.com</a></li> : null}
          </ul>
          <p class="sec-foot">Costs, times and requirements come only from the game's own data files. The wiki is used to check them, never to fill gaps. A difference is only marked as explained after it was reviewed against a third source.</p>
        </Section>
      </div>

      <Section title="Cross-check per item" meta={`${items.length} shown`}>
        <div class="ver-summary">
          <span><VerBadge status="verified" compact /> {counts.verified} match the wiki</span>
          <span><VerBadge status="explained" compact /> {counts.explained} reviewed differences</span>
          <span><VerBadge status="mismatch" compact /> {counts.mismatch} unexplained mismatches</span>
          <span><VerBadge status="unchecked" compact /> {counts.unchecked} not checked</span>
        </div>
        <div class="toolbar" style={{ marginBottom: '0.5rem' }}>
          <SearchBox value={q} onChange={setQ} placeholder="Search items" />
        </div>
        <Tabs label="Status" value={filter} onChange={setFilter} options={[
          { id: 'all', label: 'All' }, { id: 'explained', label: 'Reviewed', count: counts.explained },
          { id: 'mismatch', label: 'Mismatch', count: counts.mismatch }, { id: 'unchecked', label: 'Unchecked', count: counts.unchecked },
          { id: 'verified', label: 'Verified', count: counts.verified },
        ]} />
        <div class="table-wrap" style={{ marginTop: '0.4rem' }}>
          <table class="ledger tight">
            <thead><tr><th>Item</th><th>Status</th><th class="num">Levels compared</th><th>Notes</th></tr></thead>
            <tbody>
              {items.map(({ item, v }) => (
                <tr key={item.id}>
                  <td><span class="name-cell"><ItemArt item={item} size={28} /><span>{item.name}<br /><span class="muted xsmall">{item.kind}</span></span></span></td>
                  <td><VerBadge status={v?.status} /></td>
                  <td class="num">{v?.levelsCompared ?? 0}/{item.levels.length}</td>
                  <td class="small">
                    {v?.reason ?? ''}
                    {v?.mismatches?.map((m) => <div key={`${m.level}${m.field}`}>L{m.level} {m.field}: game {String(m.game)} vs wiki {String(m.wiki)}{m.explanation ? `: ${m.explanation}` : ''}</div>)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <div class="split">
        <Section title="Not tracked">
          <ul class="small prose" style={{ color: 'var(--text-2)' }}>
            {meta.excluded.map((e, i) => <li key={`${e.name}-${i}`}><strong style={{ color: 'var(--text)' }}>{e.name}</strong>{e.internalName ? <span class="muted"> ({e.internalName})</span> : null}: {e.reason}</li>)}
            <li><strong style={{ color: 'var(--text)' }}>Builder Base and Clan Capital</strong>: out of scope (Home Village only).</li>
            <li><strong style={{ color: 'var(--text)' }}>Supercharges</strong> (TH16+ extra building levels): not tracked yet.</li>
          </ul>
        </Section>
        <Section title="Notes and assumptions">
          <ul class="small prose" style={{ color: 'var(--text-2)' }}>
            {meta.notes.map((n) => <li key={n}>{n}</li>)}
            {meta.warnings.map((w) => <li key={w} class="warn-text">Data warning: {w}</li>)}
            <li>Gold Pass reductions use the game's documented rounding. Event and custom reductions are applied exactly and are estimates.</li>
            <li>Builder's Apprentice and Lab Assistant: level N is modelled as N hours saved per day (estimate).</li>
            <li>Realistic plans spend resources in queue order and ignore storage capacity limits.</li>
            <li>Merged buildings (e.g. Multi-Archer Tower) mark the last source copies as merged and complete.</li>
            <li>Progress is weighted by upgrade time; walls by cost; equipment by levels.</li>
          </ul>
        </Section>
      </div>

      <div class="split">
        <Section title="Artwork">
          <div class="prose small" style={{ color: 'var(--text-2)' }}>
            <p>Game artwork (buildings, troops, heroes, equipment, Town Halls and resources) is © Supercell and used under Supercell's Fan Content Policy. It is decoration only: every number comes from the game data above, never from an image.</p>
            {art ? (
              <p>
                {Object.keys(art.art).length} images from the <a href="https://clashofclans.fandom.com/" target="_blank" rel="noopener noreferrer">Clash of Clans Wiki</a> (Fandom), downloaded {artDates.length ? fmtDate(artDates[artDates.length - 1]) : '—'}; each file's source page is listed in <a href="./art/manifest.json" target="_blank" rel="noopener">art/manifest.json</a>.
                {missingNames.length ? ` No image was found for ${missingNames.join(', ')}; ${missingNames.length === 1 ? 'it shows' : 'they show'} an empty frame instead of invented art.` : ''}
              </p>
            ) : <p>The artwork list could not be loaded; screens show empty frames instead.</p>}
            <p>Fonts: Barlow, Barlow Semi Condensed and Lilita One (SIL Open Font License), bundled with the app.</p>
          </div>
        </Section>
        <Section title="Disclaimer">
          <div class="prose small" style={{ color: 'var(--text-2)' }}>
            <p>This content is not affiliated with, endorsed, sponsored, or specifically approved by Supercell and Supercell is not responsible for it. For more information see Supercell's Fan Content Policy: <a href="https://www.supercell.com/fan-content-policy" target="_blank" rel="noopener noreferrer">www.supercell.com/fan-content-policy</a>.</p>
            <p class="muted">Clash of Clans is a trademark of Supercell.</p>
          </div>
        </Section>
      </div>
    </div>
  );
}

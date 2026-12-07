// Hand-written charts. Single-series bars use one hue from a shared baseline; the timeline colours
// workers with a palette validated for colour-vision deficiency on the stone surface (builder gold,
// laboratory purple, pet house teal), always with a legend and lane labels, so colour is never the
// only cue.

import type { ComponentChildren } from 'preact';
import type { Worker } from '../../data/types';
import { fmtDate, fmtDuration } from '../../engine/format';

export const WORKER_COLOR: Record<Worker, string> = {
  builder: '#c4902a',
  laboratory: '#a955d4',
  petHouse: '#00a3ad',
  blacksmith: '#8f8170',
};

export const WORKER_LABEL: Record<Worker, string> = {
  builder: 'Builders', laboratory: 'Laboratory', petHouse: 'Pet House', blacksmith: 'Blacksmith',
};

/** Singular label for one worker ("Builder 2", "Laboratory"). */
export const WORKER_ONE: Record<Worker, string> = {
  builder: 'Builder', laboratory: 'Laboratory', petHouse: 'Pet House', blacksmith: 'Blacksmith',
};

/** Art key for each worker: the builder, or the building that does the work. */
export const WORKER_ART: Record<Worker, string> = {
  builder: 'res:builder', laboratory: 'item:building:laboratory', petHouse: 'item:building:pet-house', blacksmith: 'item:building:blacksmith',
};

export interface BarDatum { id: string; label: ComponentChildren; value: number; display: string; tip?: string; highlight?: boolean }

/** Horizontal bars from a shared zero baseline; value label at the bar end; tooltip on hover/focus. */
export function BarList({ data, max, unit, color = 'var(--gold)', highlightColor = 'var(--red)' }: {
  data: BarDatum[]; max?: number; unit?: string; color?: string; highlightColor?: string;
}) {
  const top = max ?? Math.max(0, ...data.map((d) => (Number.isFinite(d.value) ? d.value : 0)));
  return (
    <div class="bars" role="list">
      {data.map((d) => {
        const finite = Number.isFinite(d.value);
        const w = top > 0 ? (finite ? Math.max(0, Math.min(100, (d.value / top) * 100)) : 100) : 0;
        return (
          <div class="bar-row" role="listitem" tabIndex={0} key={d.id} aria-label={`${typeof d.label === 'string' ? d.label : ''} ${d.display}${unit ? ` ${unit}` : ''}`}>
            <div class="bar-label">{d.label}</div>
            <div class="bar-track">
              <div class={`bar-fill ${finite ? '' : 'infinite'}`} style={{ width: `${w}%`, backgroundColor: d.highlight ? highlightColor : color }} />
              <span class={`bar-value ${d.highlight ? 'bad-text' : ''}`}>{d.display}</span>
            </div>
            {d.tip ? <div class="tip" role="tooltip">{d.tip}</div> : null}
          </div>
        );
      })}
    </div>
  );
}

export interface TimelineBar { id: string; lane: string; worker: Worker; start: number; end: number; label: string; detail: string; running?: boolean }

/** Gantt-style timeline: one lane per worker, bars from start to end (seconds from now). */
export function Timeline({ bars, lanes, now, horizon }: { bars: TimelineBar[]; lanes: { id: string; label: ComponentChildren; worker: Worker }[]; now: Date; horizon: number }) {
  const H = horizon > 0 && Number.isFinite(horizon) ? horizon : 1;
  const ticks = 4;
  const used = new Set(bars.map((b) => b.worker));
  return (
    <div class="timeline">
      <div class="legend" aria-label="Legend">
        {(['builder', 'laboratory', 'petHouse'] as Worker[]).filter((w) => used.has(w)).map((w) => (
          <span class="legend-item" key={w}><span class="swatch" style={{ backgroundColor: WORKER_COLOR[w] }} />{WORKER_LABEL[w]}</span>
        ))}
        {bars.some((b) => b.running) ? <span class="legend-item"><span class="swatch running" />Running now</span> : null}
        <span class="legend-item muted">Span {fmtDuration(H)}</span>
      </div>
      <div style={{ borderTop: '1px solid var(--rule-2)' }}>
        {lanes.map((lane) => (
          <div class="tl-lane" key={lane.id}>
            <div class="tl-label">{lane.label}</div>
            <div class="tl-track">
              {bars.filter((b) => b.lane === lane.id && Number.isFinite(b.end)).map((b) => {
                const left = (Math.max(0, b.start) / H) * 100;
                const width = Math.max(0.8, ((b.end - Math.max(0, b.start)) / H) * 100);
                return (
                  <div class={`tl-bar ${b.running ? 'running' : ''}`} tabIndex={0} key={b.id} style={{ left: `${left}%`, width: `${Math.min(100 - left, width)}%`, backgroundColor: WORKER_COLOR[b.worker] }}
                    aria-label={`${b.label}: ${b.detail}`}>
                    <div class="tip" role="tooltip"><strong>{b.label}</strong><br />{b.detail}</div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <div class="tl-axis" aria-hidden="true">
        {Array.from({ length: ticks + 1 }, (_, i) => (
          <span key={i} style={{ left: `${(i / ticks) * 100}%` }}>{i === 0 ? 'Now' : fmtDate(now.getTime() + (H * i * 1000) / ticks)}</span>
        ))}
      </div>
    </div>
  );
}

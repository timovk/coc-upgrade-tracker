// Hand-written SVG/HTML charts. Single-series bars use one hue; the timeline colours workers with a
// palette validated for colour-vision deficiency (blue / orange / aqua on the dark surface), always
// with a legend and text labels so colour is never the only cue.

import type { ComponentChildren } from 'preact';
import type { Worker } from '../../data/types';
import { fmtDate, fmtDuration } from '../../engine/format';

export const WORKER_COLOR: Record<Worker, string> = {
  builder: '#338ced',
  laboratory: '#e76624',
  petHouse: '#00a888',
  blacksmith: '#9c9c9c',
};

export const WORKER_LABEL: Record<Worker, string> = {
  builder: 'Builders', laboratory: 'Laboratory', petHouse: 'Pet House', blacksmith: 'Blacksmith',
};

/** Singular label for one worker ("Builder 2", "Laboratory"). */
export const WORKER_ONE: Record<Worker, string> = {
  builder: 'Builder', laboratory: 'Laboratory', petHouse: 'Pet House', blacksmith: 'Blacksmith',
};

export interface BarDatum { id: string; label: ComponentChildren; value: number; display: string; tip?: string; highlight?: boolean }

/** Horizontal bars from a shared zero baseline; value label at the bar tip; tooltip on hover/focus. */
export function BarList({ data, max, unit, color = 'var(--gold)', highlightColor = 'var(--danger)' }: {
  data: BarDatum[]; max?: number; unit?: string; color?: string; highlightColor?: string;
}) {
  const top = max ?? Math.max(0, ...data.map((d) => (Number.isFinite(d.value) ? d.value : 0)));
  return (
    <div class="barlist" role="list">
      {data.map((d) => {
        const finite = Number.isFinite(d.value);
        const w = top > 0 ? (finite ? Math.max(0, Math.min(100, (d.value / top) * 100)) : 100) : 0;
        return (
          <div class="bar-row" role="listitem" tabIndex={0} key={d.id} aria-label={`${typeof d.label === 'string' ? d.label : ''} ${d.display}${unit ? ` ${unit}` : ''}`}>
            <div class="bar-label">{d.label}</div>
            <div class="bar-track">
              <div class={`bar-fill ${finite ? '' : 'infinite'}`} style={{ width: `${w}%`, background: d.highlight ? highlightColor : color }} />
              <span class="bar-value">{d.display}</span>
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
export function Timeline({ bars, lanes, now, horizon }: { bars: TimelineBar[]; lanes: { id: string; label: string; worker: Worker }[]; now: Date; horizon: number }) {
  const H = horizon > 0 && Number.isFinite(horizon) ? horizon : 1;
  const ticks = 4;
  const used = new Set(bars.map((b) => b.worker));
  return (
    <div class="timeline">
      <div class="legend" aria-label="Legend">
        {(['builder', 'laboratory', 'petHouse'] as Worker[]).filter((w) => used.has(w)).map((w) => (
          <span class="legend-item" key={w}><span class="swatch" style={{ background: WORKER_COLOR[w] }} />{WORKER_LABEL[w]}</span>
        ))}
        {bars.some((b) => b.running) ? <span class="legend-item"><span class="swatch running" />Running now</span> : null}
      </div>
      {lanes.map((lane) => (
        <div class="tl-lane" key={lane.id}>
          <div class="tl-label">{lane.label}</div>
          <div class="tl-track">
            {bars.filter((b) => b.lane === lane.id && Number.isFinite(b.end)).map((b) => {
              const left = (Math.max(0, b.start) / H) * 100;
              const width = Math.max(0.8, ((b.end - Math.max(0, b.start)) / H) * 100);
              return (
                <div class={`tl-bar ${b.running ? 'running' : ''}`} tabIndex={0} key={b.id} style={{ left: `${left}%`, width: `${Math.min(100 - left, width)}%`, background: WORKER_COLOR[b.worker] }}
                  aria-label={`${b.label}: ${b.detail}`}>
                  <div class="tip" role="tooltip"><strong>{b.label}</strong><br />{b.detail}</div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
      <div class="tl-axis" aria-hidden="true">
        {Array.from({ length: ticks + 1 }, (_, i) => (
          <span key={i} style={{ left: `${(i / ticks) * 100}%` }}>{i === 0 ? 'Now' : fmtDate(now.getTime() + (H * i * 1000) / ticks)}</span>
        ))}
      </div>
      <p class="muted small">Span: {fmtDuration(H)}</p>
    </div>
  );
}

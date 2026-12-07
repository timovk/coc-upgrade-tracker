// Interface icons (simple line drawings for controls) and game art helpers.
// Game objects and resources always use the official artwork (see ../art.ts); line icons are only
// for actions and tools, never stand-ins for game things.

import type { JSX } from 'preact';
import type { AmountKey } from '../../engine/amounts';
import { RESOURCE_LABEL } from '../../engine/format';
import { artSrc } from '../art';

type P = { size?: number; class?: string; title?: string };

function Svg({ size = 20, class: cls, title, children }: P & { children: JSX.Element | JSX.Element[] }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" class={cls} aria-hidden={title ? undefined : 'true'} role={title ? 'img' : undefined}>
      {title ? <title>{title}</title> : null}
      {children}
    </svg>
  );
}

const stroke = { fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } as const;

export const Icons = {
  more: (p: P) => <Svg {...p}><path {...stroke} d="M4 7h16M4 12h16M4 17h16" /></Svg>,
  queue: (p: P) => <Svg {...p}><path {...stroke} d="M9 6h11M9 12h11M9 18h11" /><path {...stroke} d="M4 5.5h1.5v1.5H4zM4 11.5h1.5V13H4zM4 17.5h1.5V19H4z" /></Svg>,
  chart: (p: P) => <Svg {...p}><path {...stroke} d="M4 4v16h16" /><path {...stroke} d="M8 16v-5M12 16V7M16 16v-8" /></Svg>,
  plan: (p: P) => <Svg {...p}><path {...stroke} d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4" /></Svg>,
  settings: (p: P) => <Svg {...p}><path {...stroke} d="M4 7h10M18 7h2M4 17h4M12 17h8" /><path {...stroke} d="M14 5v4h4V5zM8 15v4h4v-4z" /></Svg>,
  data: (p: P) => <Svg {...p}><path {...stroke} d="M6 3h9l4 4v14H6z" /><path {...stroke} d="M15 3v4h4M9 12h7M9 16h7" /></Svg>,
  plus: (p: P) => <Svg {...p}><path {...stroke} d="M12 5v14M5 12h14" /></Svg>,
  minus: (p: P) => <Svg {...p}><path {...stroke} d="M5 12h14" /></Svg>,
  check: (p: P) => <Svg {...p}><path {...stroke} stroke-width={2.4} d="M5 12.5l4.5 4.5L19 7" /></Svg>,
  close: (p: P) => <Svg {...p}><path {...stroke} d="M6 6l12 12M18 6 6 18" /></Svg>,
  up: (p: P) => <Svg {...p}><path {...stroke} d="M6 15l6-6 6 6" /></Svg>,
  down: (p: P) => <Svg {...p}><path {...stroke} d="M6 9l6 6 6-6" /></Svg>,
  chevron: (p: P) => <Svg {...p}><path {...stroke} d="M9 6l6 6-6 6" /></Svg>,
  trash: (p: P) => <Svg {...p}><path {...stroke} d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></Svg>,
  clock: (p: P) => <Svg {...p}><circle {...stroke} cx="12" cy="12" r="8.5" /><path {...stroke} d="M12 7.5V12l3 2" /></Svg>,
  hammer: (p: P) => <Svg {...p}><path {...stroke} d="M13.5 6.5l4 4M3.5 20.5l9-9M10.5 4.5l6 6 3-3-6-6z" /></Svg>,
  lock: (p: P) => <Svg {...p}><path {...stroke} d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3" /></Svg>,
  warn: (p: P) => <Svg {...p}><path {...stroke} d="M12 3.5 2.5 20h19z" /><path {...stroke} d="M12 10v4.5M12 17.2v.3" /></Svg>,
  info: (p: P) => <Svg {...p}><circle {...stroke} cx="12" cy="12" r="8.5" /><path {...stroke} d="M12 11v5.5M12 7.8v.4" /></Svg>,
  search: (p: P) => <Svg {...p}><circle {...stroke} cx="11" cy="11" r="6" /><path {...stroke} d="M16 16l4 4" /></Svg>,
  download: (p: P) => <Svg {...p}><path {...stroke} d="M12 4v11M7 10l5 5 5-5M5 20h14" /></Svg>,
  upload: (p: P) => <Svg {...p}><path {...stroke} d="M12 20V9M7 14l5-5 5 5M5 4h14" /></Svg>,
};

export type ResKey = AmountKey | 'raidMedals';

/** Official resource icon. Gold-or-Elixir (walls from level 9) shows both coins. */
export function ResIcon({ k, size = 16 }: { k: ResKey; size?: number }) {
  if (k === 'goldOrElixir') {
    return <span class="res-pair" title="Gold or Elixir"><ResIcon k="gold" size={size} /><ResIcon k="elixir" size={size} /></span>;
  }
  const src = artSrc(`res:${k}`);
  if (!src) return <span class="art-ph" style={{ width: `${size}px`, height: `${size}px` }} aria-hidden="true" />;
  return <img src={src} width={size} height={size} class="res-icon" alt="" aria-hidden="true" title={RESOURCE_LABEL[k]} style={{ width: `${size}px`, height: `${size}px` }} />;
}

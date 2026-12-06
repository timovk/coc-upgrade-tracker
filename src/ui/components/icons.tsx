// Original, simple SVG icons (no game art is used).

import type { JSX } from 'preact';
import type { AmountKey } from '../../engine/amounts';

type P = { size?: number; class?: string; title?: string };

function Svg({ size = 20, class: cls, title, children }: P & { children: JSX.Element | JSX.Element[] }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" class={cls} aria-hidden={title ? undefined : 'true'} role={title ? 'img' : undefined}>
      {title ? <title>{title}</title> : null}
      {children}
    </svg>
  );
}

const stroke = { fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } as const;

export const Icons = {
  home: (p: P) => <Svg {...p}><path {...stroke} d="M3 11 12 4l9 7" /><path {...stroke} d="M5 10v10h5v-6h4v6h5V10" /></Svg>,
  build: (p: P) => <Svg {...p}><path {...stroke} d="M4 20h16" /><path {...stroke} d="M6 20V9l6-5 6 5v11" /><path {...stroke} d="M10 20v-5h4v5" /></Svg>,
  army: (p: P) => <Svg {...p}><path {...stroke} d="M14.5 4.5 19.5 9.5 9 20H4v-5z" /><path {...stroke} d="M12 7l5 5" /></Svg>,
  heroes: (p: P) => <Svg {...p}><path {...stroke} d="M4 8l4 3 4-6 4 6 4-3-2 11H6z" /></Svg>,
  gear: (p: P) => <Svg {...p}><path {...stroke} d="M12 3l7 4v6c0 4-3 7-7 8-4-1-7-4-7-8V7z" /><path {...stroke} d="M9 12l2 2 4-4" /></Svg>,
  more: (p: P) => <Svg {...p}><circle cx="5" cy="12" r="1.8" fill="currentColor" /><circle cx="12" cy="12" r="1.8" fill="currentColor" /><circle cx="19" cy="12" r="1.8" fill="currentColor" /></Svg>,
  queue: (p: P) => <Svg {...p}><path {...stroke} d="M8 6h12M8 12h12M8 18h12" /><circle cx="4" cy="6" r="1.2" fill="currentColor" /><circle cx="4" cy="12" r="1.2" fill="currentColor" /><circle cx="4" cy="18" r="1.2" fill="currentColor" /></Svg>,
  chart: (p: P) => <Svg {...p}><path {...stroke} d="M4 20V4" /><path {...stroke} d="M4 20h16" /><path {...stroke} d="M8 16v-4M12 16V8M16 16v-6" /></Svg>,
  plan: (p: P) => <Svg {...p}><rect {...stroke} x="4" y="5" width="16" height="15" rx="2" /><path {...stroke} d="M8 3v4M16 3v4M4 10h16" /></Svg>,
  settings: (p: P) => <Svg {...p}><circle {...stroke} cx="12" cy="12" r="3" /><path {...stroke} d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1" /></Svg>,
  data: (p: P) => <Svg {...p}><ellipse {...stroke} cx="12" cy="6" rx="7" ry="3" /><path {...stroke} d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6" /><path {...stroke} d="M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3" /></Svg>,
  plus: (p: P) => <Svg {...p}><path {...stroke} d="M12 5v14M5 12h14" /></Svg>,
  minus: (p: P) => <Svg {...p}><path {...stroke} d="M5 12h14" /></Svg>,
  check: (p: P) => <Svg {...p}><path {...stroke} d="M5 12l5 5 9-10" /></Svg>,
  close: (p: P) => <Svg {...p}><path {...stroke} d="M6 6l12 12M18 6 6 18" /></Svg>,
  up: (p: P) => <Svg {...p}><path {...stroke} d="M6 15l6-6 6 6" /></Svg>,
  down: (p: P) => <Svg {...p}><path {...stroke} d="M6 9l6 6 6-6" /></Svg>,
  trash: (p: P) => <Svg {...p}><path {...stroke} d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></Svg>,
  clock: (p: P) => <Svg {...p}><circle {...stroke} cx="12" cy="12" r="9" /><path {...stroke} d="M12 7v5l3 2" /></Svg>,
  hammer: (p: P) => <Svg {...p}><path {...stroke} d="M14 6l4 4M3 21l9-9M11 4l6 6 3-3-6-6z" /></Svg>,
  warn: (p: P) => <Svg {...p}><path {...stroke} d="M12 3 2 20h20z" /><path {...stroke} d="M12 10v4M12 17v.5" /></Svg>,
  info: (p: P) => <Svg {...p}><circle {...stroke} cx="12" cy="12" r="9" /><path {...stroke} d="M12 11v6M12 7.5v.5" /></Svg>,
  search: (p: P) => <Svg {...p}><circle {...stroke} cx="11" cy="11" r="6" /><path {...stroke} d="M16 16l4 4" /></Svg>,
  pause: (p: P) => <Svg {...p}><path {...stroke} d="M9 5v14M15 5v14" /></Svg>,
  play: (p: P) => <Svg {...p}><path {...stroke} d="M7 5l12 7-12 7z" /></Svg>,
  download: (p: P) => <Svg {...p}><path {...stroke} d="M12 4v11M7 10l5 5 5-5M5 20h14" /></Svg>,
  upload: (p: P) => <Svg {...p}><path {...stroke} d="M12 20V9M7 14l5-5 5 5M5 4h14" /></Svg>,
  wall: (p: P) => <Svg {...p}><path {...stroke} d="M3 7h18v12H3zM3 13h18M9 7v6M15 13v6" /></Svg>,
};

const RES_COLOR: Record<AmountKey | 'raidMedals', string> = {
  gold: '#F5C542', elixir: '#D04BE0', goldOrElixir: '#E8899A', darkElixir: '#7a68e8',
  shinyOre: '#9fd7f5', glowyOre: '#b98cff', starryOre: '#ffd36b', raidMedals: '#cfd5e2',
};

export function resColor(k: AmountKey | 'raidMedals'): string {
  return RES_COLOR[k];
}

/** Small resource marker: coin, drop or gem shape in the resource colour. */
export function ResIcon({ k, size = 14 }: { k: AmountKey | 'raidMedals'; size?: number }) {
  const c = RES_COLOR[k];
  let shape: JSX.Element;
  switch (k) {
    case 'gold':
      shape = <><circle cx="12" cy="12" r="9" fill={c} /><circle cx="12" cy="12" r="5.5" fill="none" stroke="#a67c00" stroke-width="1.6" /></>;
      break;
    case 'elixir':
    case 'darkElixir':
      shape = <path d="M12 2c4 6 7 9 7 13a7 7 0 0 1-14 0c0-4 3-7 7-13z" fill={c} stroke={k === 'darkElixir' ? '#2c2350' : '#7a1f86'} stroke-width="1.2" />;
      break;
    case 'goldOrElixir':
      shape = <><path d="M12 3a9 9 0 0 0 0 18z" fill={RES_COLOR.gold} /><path d="M12 3a9 9 0 0 1 0 18z" fill={RES_COLOR.elixir} /></>;
      break;
    case 'shinyOre':
      shape = <path d="M12 2l8 7-8 13-8-13z" fill={c} stroke="#4f8fb3" stroke-width="1.2" />;
      break;
    case 'glowyOre':
      shape = <path d="M12 2l8 5v10l-8 5-8-5V7z" fill={c} stroke="#6a3fc0" stroke-width="1.2" />;
      break;
    case 'starryOre':
      shape = <path d="M12 2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.3 5.9 20.6l1.4-6.8L2.2 9.1l6.9-.8z" fill={c} stroke="#b88a00" stroke-width="1.2" />;
      break;
    default:
      shape = <path d="M12 3l3 6h6l-5 4 2 7-6-4-6 4 2-7-5-4h6z" fill={c} />;
  }
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" class="res-icon">{shape}</svg>;
}

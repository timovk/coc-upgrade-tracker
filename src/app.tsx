import { useEffect, useMemo, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import { GameIndex } from './data/gameIndex';
import { loadGameData } from './data/loader';
import type { GameData, Verification } from './data/types';
import { fmtCompact, fmtDate, fmtInt, RESOURCE_LABEL } from './engine/format';
import { builderSlots } from './engine/scheduler';
import { navigate, type Route, useRoute } from './ui/router';
import { Store, StoreContext, useAppState, useNow, useStore } from './ui/store';
import { loadArt } from './ui/art';
import { Icons, ResIcon } from './ui/components/icons';
import { Art, Note, ThArt } from './ui/components/common';
import { Dashboard } from './ui/screens/dashboard';
import { CategorySummary, ItemListScreen, SuperTroopsCard, WallsCard } from './ui/screens/items';
import { GearScreen } from './ui/screens/gear';
import { QueueScreen } from './ui/screens/queue';
import { AnalyticsScreen } from './ui/screens/analytics';
import { PlannerScreen } from './ui/screens/planner';
import { SettingsScreen } from './ui/screens/settings';
import { DataScreen, dataAgeDays, STALE_AFTER_DAYS } from './ui/screens/dataSources';
import { SetupWizard } from './ui/screens/setup';

type Loaded = { data: GameData; verification: Verification | null };

/** Supercell's Fan Content Policy disclaimer, verbatim. */
export const FAN_DISCLAIMER = 'This content is not affiliated with, endorsed, sponsored, or specifically approved by Supercell and Supercell is not responsible for it. For more information see Supercell’s Fan Content Policy: www.supercell.com/fan-content-policy.';

export function App() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    // Artwork is decoration: it loads alongside the data and never blocks or fails the app.
    Promise.all([loadGameData(), loadArt()]).then(([d]) => setLoaded(d)).catch((e: Error) => setError(e.message));
  }, []);
  const store = useMemo(() => (loaded ? new Store(new GameIndex(loaded.data), loaded.verification) : null), [loaded]);

  if (error) {
    return (
      <div class="boot">
        <h1>Could not load game data</h1>
        <Note kind="error">{error}</Note>
        <p class="muted">No numbers are shown without verified data. Check your connection and reload.</p>
        <button type="button" class="btn btn-primary" onClick={() => location.reload()}>Reload</button>
      </div>
    );
  }
  if (!store) return <div class="boot"><div class="loader" role="progressbar" aria-label="Loading" /><p class="label">Loading game data</p></div>;
  return (
    <StoreContext.Provider value={store}>
      <Shell />
    </StoreContext.Provider>
  );
}

type Glyph = (p: { size?: number }) => JSX.Element;
interface NavItem { route: Route; label: string; short: string; art?: string; icon?: Glyph; group: 'village' | 'planning' | 'app' }

// Village sections are game things, so they carry game art; tools carry plain line icons.
const NAV: NavItem[] = [
  { route: 'home', label: 'Village overview', short: 'Village', art: 'th', group: 'village' },
  { route: 'build', label: 'Buildings & traps', short: 'Build', art: 'item:building:cannon', group: 'village' },
  { route: 'army', label: 'Army', short: 'Army', art: 'item:troop:barbarian', group: 'village' },
  { route: 'heroes', label: 'Heroes & pets', short: 'Heroes', art: 'item:hero:barbarian-king', group: 'village' },
  { route: 'gear', label: 'Equipment & Ore', short: 'Gear', art: 'item:equipment:giant-gauntlet', group: 'village' },
  { route: 'queue', label: 'Upgrade queue', short: 'Queue', icon: Icons.queue, group: 'planning' },
  { route: 'analytics', label: 'Analytics', short: 'Analytics', icon: Icons.chart, group: 'planning' },
  { route: 'planner', label: 'Resource planner', short: 'Planner', icon: Icons.plan, group: 'planning' },
  { route: 'settings', label: 'Settings', short: 'Settings', icon: Icons.settings, group: 'app' },
  { route: 'data', label: 'Data & sources', short: 'Data', icon: Icons.data, group: 'app' },
];
const GROUP_LABEL = { village: 'Village', planning: 'Planning', app: 'App' } as const;
const MOBILE: Route[] = ['home', 'build', 'army', 'heroes', 'gear'];
const MORE_ROUTES: Route[] = ['queue', 'analytics', 'planner', 'settings', 'data'];
const PAGE_LABEL = { ...Object.fromEntries(NAV.map((n) => [n.route, n.label])), more: 'More' } as Record<Route, string>;

function NavGlyph({ n, th, size }: { n: NavItem; th: number; size: number }) {
  if (n.art === 'th') return <ThArt th={th} size={size} />;
  if (n.art) return <Art k={n.art} size={size} />;
  return n.icon ? <n.icon size={size} /> : null;
}

function Shell() {
  const store = useStore();
  const state = useAppState();
  const route = useRoute();
  const [wizard, setWizard] = useState(false);
  // The wizard shows on first run, after a reset, or when asked for from Settings.
  if (wizard || !state.profile.setupComplete) return <SetupWizard onDone={() => { setWizard(false); navigate('home'); }} />;
  const th = state.profile.townHall;
  const queued = state.queue.filter((q) => q.status === 'planned').length;

  return (
    <div class="app">
      <a class="skip" href="#main">Skip to content</a>
      <aside class="rail" aria-label="Main navigation">
        <a class="rail-brand" href="#/home" aria-label={`Town Hall ${th}: village overview`}>
          <ThArt th={th} size={58} />
          <div>
            <span class="label">Town Hall</span>
            <b>{th}</b>
            <small>{state.profile.playerName || 'My village'}</small>
          </div>
        </a>
        <nav>
          {(['village', 'planning', 'app'] as const).map((g) => (
            <div key={g}>
              <div class="rail-group">{GROUP_LABEL[g]}</div>
              {NAV.filter((n) => n.group === g).map((n) => (
                <a key={n.route} href={`#/${n.route}`} class={`rail-link ${route === n.route ? 'on' : ''}`} aria-current={route === n.route ? 'page' : undefined}>
                  <NavGlyph n={n} th={th} size={24} />
                  {n.label}
                  {n.route === 'queue' && queued ? <span class="rail-count" title={`${queued} planned`}>{queued}</span> : null}
                </a>
              ))}
            </div>
          ))}
        </nav>
        <div class="rail-foot"><DataLine /></div>
      </aside>

      <div class="main">
        <Hud route={route} />
        <main id="main" class="content" tabIndex={-1}>
          {store.saveError && route !== 'home' ? <div style={{ marginBottom: '1rem' }}><Note kind="error">{store.saveError}</Note></div> : null}
          <Screen route={route} onRerunSetup={() => setWizard(true)} />
        </main>
        <footer class="footer">
          <p>Unofficial fan-made planner. Game artwork © Supercell. {FAN_DISCLAIMER}</p>
          <p style={{ marginTop: '0.3rem' }}><a href="#/data">Data, artwork & sources</a></p>
        </footer>
      </div>

      <nav class="tabbar" aria-label="Main navigation">
        {NAV.filter((n) => MOBILE.includes(n.route)).map((n) => (
          <a key={n.route} href={`#/${n.route}`} class={route === n.route ? 'on' : ''} aria-current={route === n.route ? 'page' : undefined}>
            <NavGlyph n={n} th={th} size={26} /><span>{n.short}</span>
          </a>
        ))}
        <a href="#/more" class={MORE_ROUTES.includes(route) || route === 'more' ? 'on' : ''} aria-current={route === 'more' ? 'page' : undefined}>
          <Icons.more size={26} /><span>More</span>{queued ? <span class="count" title={`${queued} planned`}>{queued}</span> : null}
        </a>
      </nav>
      <Toasts />
    </div>
  );
}

/** The village status bar: Town Hall, stored resources and idle builders, always in view. */
function Hud({ route }: { route: Route }) {
  const state = useAppState();
  const now = useNow();
  const th = state.profile.townHall;
  const slots = builderSlots(state, now);
  const available = slots.filter((s) => !s.unavailable).length;
  const busy = state.ongoing.filter((o) => o.worker === 'builder').length;
  const idle = Math.max(0, available - busy);
  const keys = (['gold', 'elixir', 'darkElixir'] as const).filter((k) => k !== 'darkElixir' || th >= 7 || state.balances.darkElixir > 0);
  return (
    <header class="hud">
      <a class="hud-th" href="#/home" aria-label={`Town Hall ${th}`}><ThArt th={th} size={30} /><b>TH{th}</b></a>
      <span class="hud-page">{PAGE_LABEL[route]}</span>
      <div class="hud-stats">
        {keys.map((k) => (
          <a class="counter" href="#/settings" key={k} title={`${RESOURCE_LABEL[k]}: ${fmtInt(state.balances[k])} stored. Edit in Settings.`}>
            <ResIcon k={k} size={20} />{fmtCompact(state.balances[k])}
          </a>
        ))}
        <span class="hud-sep opt" aria-hidden="true" />
        <span class="counter opt" title={`${idle} of ${available} builders idle${available < slots.length ? `, ${slots.length - available} unavailable` : ''}`}>
          <Art k="res:builder" size={20} />{idle}/{available}
        </span>
      </div>
    </header>
  );
}

function Screen({ route, onRerunSetup }: { route: Route; onRerunSetup: () => void }) {
  const store = useStore();
  switch (route) {
    case 'home': return <Dashboard />;
    case 'build': return (
      <ItemListScreen key="build" title="Buildings & traps" groups={['defense', 'resource', 'army', 'core', 'gearUp', 'trap']}
        summary={<CategorySummary items={store.index.ofGroup('defense', 'resource', 'army', 'core', 'gearUp', 'trap').filter((i) => i.id !== 'building:town-hall')} />}
        extra={<WallsCard />} />
    );
    case 'army': return (
      <ItemListScreen key="army" title="Army" groups={['elixirTroop', 'darkTroop', 'siege', 'squad', 'elixirSpell', 'darkSpell']}
        summary={<CategorySummary items={store.index.ofGroup('elixirTroop', 'darkTroop', 'siege', 'squad', 'elixirSpell', 'darkSpell')} />}
        footer={<SuperTroopsCard />} />
    );
    case 'heroes': return (
      <ItemListScreen key="heroes" title="Heroes, pets & guardians" groups={['hero', 'pet', 'guardian']}
        summary={<CategorySummary items={store.index.ofGroup('hero', 'pet', 'guardian')} />} />
    );
    case 'gear': return <GearScreen />;
    case 'queue': return <QueueScreen />;
    case 'analytics': return <AnalyticsScreen />;
    case 'planner': return <PlannerScreen />;
    case 'settings': return <SettingsScreen onRerunSetup={onRerunSetup} />;
    case 'data': return <DataScreen />;
    case 'more': return <MoreScreen />;
  }
}

function MoreScreen() {
  const state = useAppState();
  const queued = state.queue.filter((q) => q.status === 'planned').length;
  return (
    <div class="page">
      <header class="page-head"><div><h1 class="page-title">More</h1><p class="page-sub">Planning tools, settings and data sources</p></div></header>
      {(['planning', 'app'] as const).map((g) => (
        <section class="section" key={g}>
          <header class="sec-head"><h2 class="sec-title">{GROUP_LABEL[g]}</h2><span class="sec-line" /></header>
          <ul class="more-list">
            {NAV.filter((n) => n.group === g && MORE_ROUTES.includes(n.route)).map((n) => (
              <li key={n.route}>
                <a href={`#/${n.route}`}>
                  <NavGlyph n={n} th={state.profile.townHall} size={22} />
                  {n.label}
                  {n.route === 'queue' && queued ? <span class="gold-text small">{queued} planned</span> : null}
                  <span class="chev"><Icons.chevron size={18} /></span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <p class="small"><DataLine /></p>
    </div>
  );
}

/** When the game data was built and from which game version; red when stale. */
function DataLine() {
  const store = useStore();
  const meta = store.index.data.meta;
  const stale = dataAgeDays(meta.generatedAt) > STALE_AFTER_DAYS;
  return (
    <a href="#/data" class={stale ? 'stale' : ''} title="Data last updated. Open the sources.">
      {stale ? <Icons.warn size={12} /> : null} Data updated {fmtDate(meta.generatedAt)} · game {meta.game.version}
    </a>
  );
}

function Toasts() {
  const store = useStore();
  useAppState();
  return (
    <div class="toasts" aria-live="polite">
      {store.toasts.map((t) => <div key={t.id} class={`toast ${t.kind}`}>{t.text}</div>)}
    </div>
  );
}

import { useEffect, useMemo, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import { GameIndex } from './data/gameIndex';
import { loadGameData } from './data/loader';
import type { GameData, Verification } from './data/types';
import { fmtDate } from './engine/format';
import { navigate, type Route, useRoute } from './ui/router';
import { Store, StoreContext, useAppState, useStore } from './ui/store';
import { Icons } from './ui/components/icons';
import { Notice } from './ui/components/common';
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

export function App() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    loadGameData().then(setLoaded).catch((e: Error) => setError(e.message));
  }, []);
  const store = useMemo(() => (loaded ? new Store(new GameIndex(loaded.data), loaded.verification) : null), [loaded]);

  if (error) {
    return (
      <div class="boot">
        <h1>Could not load game data</h1>
        <Notice kind="error">{error}</Notice>
        <p>No numbers are shown without verified data. Check your connection and reload.</p>
        <button type="button" class="btn primary" onClick={() => location.reload()}>Reload</button>
      </div>
    );
  }
  if (!store) return <div class="boot"><div class="spinner" aria-label="Loading" /><p>Loading game data…</p></div>;
  return (
    <StoreContext.Provider value={store}>
      <Shell />
    </StoreContext.Provider>
  );
}

interface NavItem { route: Route; label: string; short?: string; icon: (p: { size?: number }) => JSX.Element }

const NAV: NavItem[] = [
  { route: 'home', label: 'Home', icon: Icons.home },
  { route: 'build', label: 'Buildings & traps', short: 'Build', icon: Icons.build },
  { route: 'army', label: 'Army', icon: Icons.army },
  { route: 'heroes', label: 'Heroes & pets', short: 'Heroes', icon: Icons.heroes },
  { route: 'gear', label: 'Equipment & Ore', short: 'Gear', icon: Icons.gear },
  { route: 'queue', label: 'Upgrade queue', short: 'Queue', icon: Icons.queue },
  { route: 'analytics', label: 'Analytics', icon: Icons.chart },
  { route: 'planner', label: 'Resource planner', short: 'Planner', icon: Icons.plan },
  { route: 'settings', label: 'Settings', icon: Icons.settings },
  { route: 'data', label: 'Data & sources', short: 'Data', icon: Icons.data },
];
const MOBILE: Route[] = ['home', 'build', 'army', 'heroes', 'gear'];
const MORE_ROUTES: Route[] = ['queue', 'analytics', 'planner', 'settings', 'data'];

function Shell() {
  const store = useStore();
  const state = useAppState();
  const route = useRoute();
  const [wizard, setWizard] = useState(false);
  // The wizard shows on first run, after a reset, or when asked for from Settings.
  if (wizard || !state.profile.setupComplete) return <SetupWizard onDone={() => { setWizard(false); navigate('home'); }} />;
  const queued = state.queue.filter((q) => q.status === 'planned').length;

  return (
    <div class="shell">
      <a class="skip" href="#main">Skip to content</a>
      <aside class="sidebar" aria-label="Main navigation">
        <div class="brand"><span class="brand-mark" aria-hidden="true">▲</span> Upgrade Tracker</div>
        <nav>
          {NAV.map((n) => (
            <a key={n.route} href={`#/${n.route}`} class={`side-link ${route === n.route ? 'active' : ''}`} aria-current={route === n.route ? 'page' : undefined}>
              <n.icon size={18} /> {n.label}{n.route === 'queue' && queued ? <span class="badge">{queued}</span> : null}
            </a>
          ))}
        </nav>
        <DataBadge />
      </aside>
      <div class="main-col">
        <header class="topbar">
          <span class="brand small-brand"><span class="brand-mark" aria-hidden="true">▲</span> TH{state.profile.townHall}{state.profile.playerName ? ` · ${state.profile.playerName}` : ''}</span>
          <DataBadge compact />
        </header>
        {store.saveError && route !== 'home' ? <div class="pad"><Notice kind="error">{store.saveError}</Notice></div> : null}
        <main id="main" tabIndex={-1}>
          <Screen route={route} onRerunSetup={() => setWizard(true)} />
        </main>
        <footer class="app-footer small muted">
          Unofficial fan tool, not endorsed by Supercell. <a href="#/data">Data & sources</a>
        </footer>
      </div>
      <nav class="bottomnav" aria-label="Main navigation">
        {NAV.filter((n) => MOBILE.includes(n.route)).map((n) => (
          <a key={n.route} href={`#/${n.route}`} class={route === n.route ? 'active' : ''} aria-current={route === n.route ? 'page' : undefined}>
            <n.icon size={22} /><span>{n.short ?? n.label}</span>
          </a>
        ))}
        <a href="#/more" class={MORE_ROUTES.includes(route) || route === 'more' ? 'active' : ''}>
          <Icons.more size={22} /><span>More</span>{queued ? <span class="dot-badge">{queued}</span> : null}
        </a>
      </nav>
      <Toasts />
    </div>
  );
}

function Screen({ route, onRerunSetup }: { route: Route; onRerunSetup: () => void }) {
  const store = useStore();
  switch (route) {
    case 'home': return <Dashboard />;
    case 'build': return (
      <ItemListScreen key="build" title="Buildings & traps" groups={['defense', 'resource', 'army', 'core', 'gearUp', 'trap']}
        extra={<><CategorySummary items={store.index.ofGroup('defense', 'resource', 'army', 'core', 'gearUp', 'trap').filter((i) => i.id !== 'building:town-hall')} /><WallsCard /></>} />
    );
    case 'army': return (
      <ItemListScreen key="army" title="Army" groups={['elixirTroop', 'darkTroop', 'siege', 'squad', 'elixirSpell', 'darkSpell']}
        extra={<CategorySummary items={store.index.ofGroup('elixirTroop', 'darkTroop', 'siege', 'squad', 'elixirSpell', 'darkSpell')} />}
        footer={<SuperTroopsCard />} />
    );
    case 'heroes': return (
      <ItemListScreen key="heroes" title="Heroes, pets & guardians" groups={['hero', 'pet', 'guardian']}
        extra={<CategorySummary items={store.index.ofGroup('hero', 'pet', 'guardian')} />} />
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
  return (
    <div class="screen">
      <h1 class="screen-title">More</h1>
      <div class="more-list">
        {NAV.filter((n) => MORE_ROUTES.includes(n.route)).map((n) => (
          <a key={n.route} href={`#/${n.route}`} class="more-link"><n.icon size={22} /> {n.label}</a>
        ))}
      </div>
    </div>
  );
}

function DataBadge({ compact }: { compact?: boolean }) {
  const store = useStore();
  const meta = store.index.data.meta;
  const age = dataAgeDays(meta.generatedAt);
  const stale = age > STALE_AFTER_DAYS;
  return (
    <a href="#/data" class={`data-badge ${stale ? 'stale' : ''} ${compact ? 'compact' : ''}`} title="Data last updated — tap for sources">
      {stale ? <Icons.warn size={14} /> : <Icons.data size={14} />}
      <span>{compact ? 'Data' : 'DATA LAST UPDATED'} {fmtDate(meta.generatedAt)}{compact ? '' : ` · game ${meta.game.version}`}</span>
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

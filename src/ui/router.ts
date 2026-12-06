// Hash router: works on GitHub Pages and from any sub-path without server rewrites.

import { useEffect, useState } from 'preact/hooks';

export type Route = 'home' | 'build' | 'army' | 'heroes' | 'gear' | 'queue' | 'analytics' | 'planner' | 'settings' | 'data' | 'more';

export const ROUTES: Route[] = ['home', 'build', 'army', 'heroes', 'gear', 'queue', 'analytics', 'planner', 'settings', 'data', 'more'];

export function parseRoute(hash: string): Route {
  const r = hash.replace(/^#\/?/, '').split(/[/?]/)[0] as Route;
  return ROUTES.includes(r) ? r : 'home';
}

export function navigate(route: Route) {
  if (parseRoute(location.hash) !== route) location.hash = `#/${route}`;
  window.scrollTo(0, 0);
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseRoute(location.hash));
  useEffect(() => {
    const on = () => { setRoute(parseRoute(location.hash)); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

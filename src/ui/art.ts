// Official Clash of Clans artwork (c) Supercell, used under the Fan Content Policy. The images and
// their provenance come from data-pipeline/fetch_art.py; public/art/manifest.json lists them.
// The art is decoration only: if the manifest fails to load, every screen still works without it.

export interface ArtEntry { path: string; file: string; source: string; page?: string; downloaded: string }
export interface ArtManifest { generatedAt: string; notice: string; policy: string; art: Record<string, ArtEntry>; missing: string[] }

let manifest: ArtManifest | null = null;

export async function loadArt(base = './'): Promise<void> {
  try {
    const res = await fetch(`${base}art/manifest.json`, { cache: 'no-cache' });
    if (res.ok) manifest = (await res.json()) as ArtManifest;
  } catch {
    manifest = null;
  }
}

/** URL of an art key ('item:building:cannon', 'th:15', 'res:gold'), or null when there is none. */
export function artSrc(key: string): string | null {
  const e = manifest?.art[key];
  return e ? `./${e.path}` : null;
}

export function artManifest(): ArtManifest | null {
  return manifest;
}

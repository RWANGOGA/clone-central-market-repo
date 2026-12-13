import { apiUrl } from './apiBase';

/**
 * Uganda's administrative units, region down to village, as the API serves
 * them (api/src/lib/gazetteer.ts). Units are addressed by register id, e.g.
 * "village:kampala-kampala-central-bukesa/church-zone"; names are for people.
 */

export const LEVELS = ['region', 'district', 'county', 'subCounty', 'parish', 'village'] as const;
export type Level = (typeof LEVELS)[number];

export const LEVEL_LABEL: Record<Level, string> = {
  region: 'Region',
  district: 'District',
  county: 'County or municipality',
  subCounty: 'Sub-county, town council or division',
  parish: 'Parish or ward',
  village: 'Village or cell',
};

export type Chain = Record<Level, string | null>;

export type GeoPlace = {
  id: string;
  name: string;
  kind: string;
  level: Level;
  parentId: string | null;
  childCount: number;
  childLevels: Level[];
  center: { lat: number; lng: number } | null;
  bbox: { west: number; south: number; east: number; north: number } | null;
  hasOutline: boolean;
};

export type PlaceDetail = GeoPlace & { label: string; chain: Chain; lineage: GeoPlace[] };
export type SearchHit = GeoPlace & { label: string; chain: Chain };

export type LevelCount = { level: Level; label: string; count: number; geometryAvailable: boolean };

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T | null> {
  try {
    const response = await fetch(apiUrl(path), { signal });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

/**
 * Children are fetched one parent at a time and kept for the session: they
 * only change when the register is rebuilt, which is a deploy.
 */
const childCache = new Map<string, Promise<GeoPlace[] | null>>();

export function fetchChildren(parentId: string | null, signal?: AbortSignal): Promise<GeoPlace[] | null> {
  const key = parentId ?? '';
  const cached = childCache.get(key);
  if (cached) return cached;
  const request = getJson<{ data: GeoPlace[] }>(
    parentId ? `/api/geo/children?parent=${encodeURIComponent(parentId)}` : '/api/geo/children',
    signal,
  ).then((body) => body?.data ?? null);
  childCache.set(key, request);
  // A failed load is not cached, so the next attempt asks again.
  request.then((value) => {
    if (!value) childCache.delete(key);
  });
  return request;
}

export async function fetchPlace(id: string, signal?: AbortSignal): Promise<PlaceDetail | null> {
  const body = await getJson<{ data: PlaceDetail }>(`/api/geo/place?id=${encodeURIComponent(id)}`, signal);
  return body?.data ?? null;
}

export async function searchPlaces(
  q: string,
  opts: { within?: string | null; levels?: Level[]; limit?: number; signal?: AbortSignal } = {},
): Promise<SearchHit[]> {
  const params = new URLSearchParams({ q });
  if (opts.within) params.set('within', opts.within);
  for (const level of opts.levels ?? []) params.append('level', level);
  if (opts.limit) params.set('limit', String(opts.limit));
  const body = await getJson<{ data: SearchHit[] }>(`/api/geo/search?${params.toString()}`, opts.signal);
  return body?.data ?? [];
}

export type Overview = { regions: (GeoPlace & { children: GeoPlace[] })[]; levels: LevelCount[]; attribution: string };

export async function fetchOverview(signal?: AbortSignal): Promise<Overview | null> {
  const body = await getJson<{
    data: Overview['regions'];
    meta: { levels: LevelCount[]; attribution: string };
  }>('/api/geo/hierarchy', signal);
  return body ? { regions: body.data, levels: body.meta.levels, attribution: body.meta.attribution } : null;
}

/**
 * Resolve a chain of names to the deepest unit it reaches. Used for addresses
 * saved before place ids existed: they carry names only.
 */
export async function resolveNames(chain: Partial<Chain>, signal?: AbortSignal): Promise<{ placeId: string | null; chain: Chain } | null> {
  const params = new URLSearchParams();
  for (const level of LEVELS) if (chain[level]) params.set(level, chain[level]!);
  const body = await getJson<{ data: { placeId: string | null; chain: Chain } }>(`/api/geo/validate?${params.toString()}`, signal);
  return body?.data ?? null;
}

export type Outline = {
  place: GeoPlace;
  /** The unit actually drawn: the place itself, or its parish for a village. */
  drawn: GeoPlace;
  center: { lat: number; lng: number } | null;
  bbox: GeoPlace['bbox'];
  feature: GeoJSON.Feature | null;
};

export async function fetchOutline(id: string, signal?: AbortSignal): Promise<Outline | null> {
  const body = await getJson<{ data: Outline }>(`/api/geo/outline?id=${encodeURIComponent(id)}`, signal);
  return body?.data ?? null;
}

export type BoundaryLayer = 'regions' | 'districts' | 'cities' | 'counties' | 'subcounties' | 'parishes';

const boundaryCache = new Map<string, Promise<GeoJSON.FeatureCollection | null>>();

/** Outlines for one layer, narrowed to a parent. Cached per layer and parent. */
export function fetchBoundaries(
  layer: BoundaryLayer,
  within?: string | null,
): Promise<GeoJSON.FeatureCollection | null> {
  const key = `${layer}|${within ?? ''}`;
  const cached = boundaryCache.get(key);
  if (cached) return cached;
  const path = `/api/geo/boundaries/${layer}${within ? `?within=${encodeURIComponent(within)}` : ''}`;
  const request = getJson<GeoJSON.FeatureCollection>(path);
  boundaryCache.set(key, request);
  request.then((value) => {
    if (!value) boundaryCache.delete(key);
  });
  return request;
}

/**
 * The result of asking which unit a pin sits in.
 *
 * `outside` is not an error: the point is real but no outline covers it (a
 * lake, a border), so the form keeps the manual picker. `unreachable` keeps
 * the message honest when the API is down.
 */
export type ReverseGeocode =
  | {
      state: 'found';
      chain: Chain;
      placeId: string;
      label: string;
      precision: Level;
      lineage: GeoPlace[];
      next: GeoPlace[];
    }
  | { state: 'outside' }
  | { state: 'rejected'; message: string }
  | { state: 'unreachable' };

export async function reverseGeocode(lat: number, lng: number, signal?: AbortSignal): Promise<ReverseGeocode> {
  try {
    const params = new URLSearchParams({ lat: String(lat), lng: String(lng) });
    const response = await fetch(apiUrl(`/api/geo/reverse?${params.toString()}`), { signal });
    if (response.status === 404) return { state: 'outside' };
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      return { state: 'rejected', message: (body as { error?: string } | null)?.error ?? 'Could not check that location.' };
    }
    const data = (body as { data: Chain & { placeId: string; label: string; precision: Level; lineage: GeoPlace[]; next: GeoPlace[] } }).data;
    const chain = Object.fromEntries(LEVELS.map((l) => [l, data[l] ?? null])) as Chain;
    return {
      state: 'found',
      chain,
      placeId: data.placeId,
      label: data.label,
      precision: data.precision,
      lineage: data.lineage,
      next: data.next,
    };
  } catch {
    return { state: 'unreachable' };
  }
}

/** "Church Zone, Bukesa, Kampala Central, Kampala" from a chain. */
export function describeChain(chain: Partial<Chain>, depth = 4): string {
  return (['village', 'parish', 'subCounty', 'district'] as Level[])
    .map((l) => chain[l])
    .filter(Boolean)
    .slice(0, depth)
    .join(', ');
}

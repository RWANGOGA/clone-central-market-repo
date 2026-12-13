import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

/**
 * Uganda's administrative units, region down to village, held in memory.
 *
 * Source: the uganda-locale dataset (CC BY 4.0), which compiles the Electoral
 * Commission's 2022 admin-units gazetteer, with boundaries from processed UBOS
 * census data. scripts/build-gazetteer.mjs compiles it into
 * data/geo/uganda/gazetteer.json.gz. See that folder's NOTICE.md.
 *
 * The file is static within a deploy, about 830 KB gzipped, so it is read once
 * per process and indexed. A database copy would need a 71,000-row seed on
 * every environment and would drift from the file the moment one was missed.
 *
 * Six levels, always in this order. A unit's level comes from its kind:
 *
 *   region     Region
 *   district   District, Capital city (Kampala)
 *   county     County, Municipality, City
 *   subCounty  Sub-county, Town council, Division
 *   parish     Parish, Ward
 *   village    Village (including the cells of a ward)
 *
 * Not every chain has every level. Kampala has no county tier: its divisions
 * hang directly off the capital city. A handful of sub-counties likewise sit
 * directly under a district. The rules below treat a missing tier as skipped,
 * never as a gap to fill with a guess.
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

const LEVEL_OF_KIND: Record<string, Level> = {
  Region: 'region',
  District: 'district',
  'Capital city': 'district',
  County: 'county',
  Municipality: 'county',
  City: 'county',
  'Sub-county': 'subCounty',
  'Town council': 'subCounty',
  Division: 'subCounty',
  Parish: 'parish',
  Ward: 'parish',
  Village: 'village',
};

export type Unit = {
  id: string;
  name: string;
  kind: string;
  level: Level;
  parent: Unit | null;
  children: Unit[];
  /** An interior point, from the unit's outline. Villages have none. */
  center: { lat: number; lng: number } | null;
  bbox: { west: number; south: number; east: number; north: number } | null;
  /** Lower-cased, accent-free name used for matching. */
  key: string;
};

export type Chain = Record<Level, string | null>;

type RawUnit = [string, string, string, number, number?, number?, number?, number?, number?, number?];

type RawGazetteer = {
  format: number;
  source: Record<string, string | null>;
  units: RawUnit[];
  villages: [number, string][];
};

type Index = {
  roots: Unit[];
  byId: Map<string, Unit>;
  all: Unit[];
  source: Record<string, string | null>;
  counts: Record<Level, number>;
};

/**
 * Data lives at api/data/geo/uganda. `next start` and the Docker standalone
 * server both run with api/ (or its copy) as the working directory; the
 * module-relative path covers tests and scripts run from elsewhere.
 */
export function dataDir(): string {
  const candidates = [
    process.env.GEO_DATA_DIR,
    path.resolve(process.cwd(), 'data/geo/uganda'),
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data/geo/uganda'),
  ].filter((p): p is string => Boolean(p));
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, 'gazetteer.json.gz'))) return candidate;
  }
  throw new Error(`Uganda gazetteer not found. Looked in: ${candidates.join(', ')}`);
}

/** Names compare without case, accents, punctuation runs or a trailing " Region". */
export function nameKey(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+region$/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function slug(name: string): string {
  return nameKey(name).replace(/ /g, '-') || 'unnamed';
}

/**
 * Regions are shown as "Central Region": that is how every existing order,
 * market and customer row in the database already names them.
 */
function displayName(kind: string, name: string): string {
  if (kind === 'Region' && !/region$/i.test(name)) return `${name} Region`;
  // The source title-cases everything, so "Nakasero IV" arrives as "Nakasero
  // Iv". A roman numeral after the first word is put back in capitals.
  return name.replace(/(?<=\S\s+)(x{0,3})(ix|iv|v?i{0,3})(?=$|[\s,)])/gi, (match) => (match ? match.toUpperCase() : match));
}

let index: Index | null = null;

function build(raw: RawGazetteer): Index {
  const all: Unit[] = [];
  const byId = new Map<string, Unit>();
  const roots: Unit[] = [];
  const counts = Object.fromEntries(LEVELS.map((l) => [l, 0])) as Record<Level, number>;

  for (const row of raw.units) {
    const [id, rawName, kind, parentIndex, lat, lng, west, south, east, north] = row;
    const level = LEVEL_OF_KIND[kind];
    if (!level) throw new Error(`Unknown unit kind "${kind}" on ${id}`);
    const name = displayName(kind, rawName);
    const unit: Unit = {
      id,
      name,
      kind,
      level,
      parent: parentIndex >= 0 ? all[parentIndex] : null,
      children: [],
      center: lat != null && lng != null ? { lat, lng } : null,
      bbox: west != null ? { west, south: south!, east: east!, north: north! } : null,
      key: nameKey(name),
    };
    all.push(unit);
    byId.set(id, unit);
    counts[level] += 1;
    if (unit.parent) unit.parent.children.push(unit);
    else roots.push(unit);
  }

  // Villages are addressed by their parish's id plus their own name. The same
  // name twice in one parish (32 cases) is numbered in source order, which is
  // stable for a given build of the data.
  const seen = new Map<string, number>();
  for (const [parentIndex, rawName] of raw.villages) {
    const parent = all[parentIndex];
    const name = displayName('Village', rawName);
    let id = `${parent.id.replace(/^parish:/, 'village:')}/${slug(name)}`;
    const n = (seen.get(id) ?? 0) + 1;
    seen.set(id, n);
    if (n > 1) id = `${id}-${n}`;
    const unit: Unit = {
      id,
      name,
      kind: 'Village',
      level: 'village',
      parent,
      children: [],
      center: null,
      bbox: null,
      key: nameKey(name),
    };
    parent.children.push(unit);
    byId.set(id, unit);
    all.push(unit);
    counts.village += 1;
  }

  const byName = (a: Unit, b: Unit) => a.name.localeCompare(b.name);
  for (const unit of all) if (unit.children.length > 1) unit.children.sort(byName);
  roots.sort(byName);

  return { roots, byId, all, source: raw.source, counts };
}

export function gazetteer(): Index {
  if (index) return index;
  const file = path.join(dataDir(), 'gazetteer.json.gz');
  const raw = JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString('utf8')) as RawGazetteer;
  index = build(raw);
  return index;
}

/** For tests: index a synthetic file instead of the real one. */
export function useGazetteer(raw: RawGazetteer | null) {
  index = raw ? build(raw) : null;
}

export function getUnit(id: string | null | undefined): Unit | null {
  if (!id) return null;
  return gazetteer().byId.get(id) ?? null;
}

export function regions(): Unit[] {
  return gazetteer().roots;
}

/** Top-down list, region first, ending at the unit itself. */
export function lineage(unit: Unit): Unit[] {
  const chain: Unit[] = [];
  for (let at: Unit | null = unit; at; at = at.parent) chain.unshift(at);
  return chain;
}

export function chainOf(unit: Unit): Chain {
  const chain = Object.fromEntries(LEVELS.map((l) => [l, null])) as Chain;
  for (const u of lineage(unit)) chain[u.level] = u.name;
  return chain;
}

/** "Katereiga, Buhanika, Hoima": the unit and its ancestors below region. */
export function describe(unit: Unit, depth = 4): string {
  return lineage(unit)
    .filter((u) => u.level !== 'region' && u.level !== 'county')
    .reverse()
    .slice(0, depth)
    .map((u) => u.name)
    .join(', ');
}

/** The nearest unit in the chain, starting at this one, that has a point. */
export function nearestWithCenter(unit: Unit): Unit | null {
  for (let at: Unit | null = unit; at; at = at.parent) if (at.center) return at;
  return null;
}

/** Levels of a unit's children, in order; usually one, mixed only at district. */
export function childLevels(unit: Unit | null): Level[] {
  const list = unit ? unit.children : regions();
  const found = new Set(list.map((u) => u.level));
  return LEVELS.filter((l) => found.has(l));
}

export type SearchHit = { unit: Unit; score: number };

/**
 * Name search across every level, villages included.
 *
 * A prefix match on the whole name outranks a match at a word start, which
 * outranks a match inside a word; ties go to the higher level, because
 * "Mbarara" should find the district before the dozen villages that share it.
 * `within` narrows to one unit's descendants.
 */
export function search(query: string, opts: { within?: Unit | null; levels?: Level[]; limit?: number } = {}): Unit[] {
  const q = nameKey(query);
  if (q.length < 2) return [];
  const limit = Math.min(Math.max(opts.limit ?? 20, 1), 50);
  const levels = opts.levels ? new Set(opts.levels) : null;
  const within = opts.within ?? null;

  const isInside = (u: Unit) => {
    if (!within) return true;
    for (let at = u.parent; at; at = at.parent) if (at === within) return true;
    return false;
  };

  const hits: SearchHit[] = [];
  for (const unit of gazetteer().all) {
    if (levels && !levels.has(unit.level)) continue;
    const at = unit.key.indexOf(q);
    if (at === -1) continue;
    if (!isInside(unit)) continue;
    const base = at === 0 ? (unit.key.length === q.length ? 0 : 1) : unit.key[at - 1] === ' ' ? 2 : 3;
    hits.push({ unit, score: base * 10 + LEVELS.indexOf(unit.level) });
  }
  hits.sort((a, b) => a.score - b.score || a.unit.name.localeCompare(b.unit.name));
  return hits.slice(0, limit).map((h) => h.unit);
}

export type Selection = Partial<Record<Level, string | null>>;

export type Resolved =
  | { ok: true; unit: Unit | null; chain: Chain; placeId: string | null; missing: Level[] }
  | { ok: false; level: Level; message: string };

const human = (level: Level) => LEVEL_LABEL[level].toLowerCase();

/**
 * Walk a selection of names from the region down.
 *
 * Each named level must be a child of the level above it. Picking Central
 * Region and a Northern district is rejected and names the level that
 * conflicts; it is never "corrected", because that is how a basket ends up in
 * the wrong district. A level may be left empty only if every level below it
 * is empty too. A tier the chain does not have (Kampala's county) is skipped.
 */
export function resolveNames(selection: Selection): Resolved {
  const given = (l: Level) => {
    const v = selection[l];
    return typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
  };

  const regionName = given('region');
  if (!regionName) {
    const deeper = LEVELS.slice(1).find((l) => given(l));
    return {
      ok: false,
      level: 'region',
      message: deeper ? `Choose a region before choosing a ${human(deeper)}.` : 'Choose a region.',
    };
  }

  let current: Unit | null = null;
  const missing: Level[] = [];
  let stopped: Level | null = null;

  for (const level of LEVELS) {
    const name = given(level);
    const options: Unit[] = current ? current.children : regions();

    if (stopped) {
      if (name) {
        return {
          ok: false,
          level: stopped,
          message: `Choose a ${human(stopped)} before choosing a ${human(level)}.`,
        };
      }
      missing.push(level);
      continue;
    }

    if (level !== 'region' && current && !current.children.some((c) => c.level === level)) {
      // This chain has no unit at this tier.
      if (!name) continue;
      return {
        ok: false,
        level,
        message: `${current.name} has no ${human(level)}. Choose from its ${human(current.children[0]?.level ?? 'village')} list instead.`,
      };
    }

    if (!name) {
      // A few districts hold sub-counties directly beside their counties. When
      // the next level given is one of those direct children, this tier was
      // never part of the chain.
      const next = LEVELS.slice(LEVELS.indexOf(level) + 1).find((l) => given(l));
      if (current && next && current.children.some((c) => c.level === next)) continue;
      stopped = level;
      missing.push(level);
      continue;
    }

    const key = nameKey(name);
    const match: Unit | undefined = options.find((u) => u.level === level && u.key === key);
    if (!match) {
      const parentName = current ? current.name : 'Uganda';
      const examples = options.filter((u) => u.level === level).slice(0, 8).map((u) => u.name);
      return {
        ok: false,
        level,
        message: `"${name}" is not a ${human(level)} in ${parentName}.${examples.length ? ` For example: ${examples.join(', ')}${options.length > 8 ? ', …' : ''}.` : ''}`,
      };
    }
    current = match;
  }

  return {
    ok: true,
    unit: current,
    chain: current ? chainOf(current) : (Object.fromEntries(LEVELS.map((l) => [l, null])) as Chain),
    placeId: current?.id ?? null,
    missing,
  };
}

/**
 * A place id is authoritative: the chain is read from the data, so a client
 * cannot pair a real village with a region it is not in. Names sent alongside
 * it must agree, which catches a stale form rather than overruling it.
 */
export function resolvePlace(placeId: string, selection: Selection = {}): Resolved {
  const unit = getUnit(placeId);
  if (!unit) {
    return {
      ok: false,
      level: 'village',
      message: 'That location is no longer in the register. Choose it again from the list.',
    };
  }
  const chain = chainOf(unit);
  for (const level of LEVELS) {
    const sent = selection[level];
    if (typeof sent === 'string' && sent.trim() && chain[level] && nameKey(sent) !== nameKey(chain[level]!)) {
      return {
        ok: false,
        level,
        message: `${unit.name} is in ${chain[level]}, not ${sent.trim()}. Choose the location again.`,
      };
    }
  }
  const depth = LEVELS.indexOf(unit.level);
  const missing = LEVELS.slice(depth + 1).filter((l) => l !== 'county' || unit.children.some((c) => c.level === 'county'));
  return { ok: true, unit, chain, placeId: unit.id, missing };
}

export function counts(): Record<Level, number> {
  return gazetteer().counts;
}

export function sourceInfo() {
  return gazetteer().source;
}

/** Public shape of a unit for the API. */
export function toNode(unit: Unit) {
  return {
    id: unit.id,
    name: unit.name,
    kind: unit.kind,
    level: unit.level,
    parentId: unit.parent?.id ?? null,
    childCount: unit.children.length,
    childLevels: childLevels(unit),
    center: unit.center,
    bbox: unit.bbox,
    hasOutline: unit.bbox !== null,
  };
}

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { dataDir, getUnit, type Unit } from '@/lib/gazetteer';
import {
  parseDistrictFeatures,
  pointInPolygon,
  bboxContains,
  withinUganda,
  type DistrictShape,
} from '@/lib/geoReverse';

/**
 * Boundary outlines for the map and for "use my current location".
 *
 * Every feature's `id` is a gazetteer id, so an outline is always tied to a
 * unit in the hierarchy and never matched by name. The files are simplified for
 * the web (see scripts/build-gazetteer.mjs); a pin within a few metres of a
 * border can land on either side, which is why the buyer confirms the result.
 */

export const OUTLINE_LAYERS = {
  regions: 'regions.geojson',
  districts: 'districts.geojson',
  cities: 'cities.geojson',
  counties: 'counties.geojson.gz',
  subcounties: 'subcounties.geojson.gz',
  parishes: 'parishes.geojson.gz',
} as const;

export type OutlineLayer = keyof typeof OUTLINE_LAYERS;

type Feature = { type: 'Feature'; properties: { id: string }; geometry: unknown };
type Collection = { type: 'FeatureCollection'; features: Feature[] };

const layers = new Map<OutlineLayer, Collection>();

export function loadLayer(layer: OutlineLayer): Collection {
  const cached = layers.get(layer);
  if (cached) return cached;
  const file = path.join(dataDir(), 'boundaries', OUTLINE_LAYERS[layer]);
  const bytes = fs.readFileSync(file);
  const text = file.endsWith('.gz') ? zlib.gunzipSync(bytes).toString('utf8') : bytes.toString('utf8');
  const collection = JSON.parse(text) as Collection;
  layers.set(layer, collection);
  return collection;
}

function isDescendant(unit: Unit, ancestor: Unit): boolean {
  for (let at = unit.parent; at; at = at.parent) if (at === ancestor) return true;
  return false;
}

/** The layer's features, narrowed to one unit's descendants when given. */
export function outlinesWithin(layer: OutlineLayer, within: Unit | null): Collection {
  const all = loadLayer(layer);
  if (!within) return all;
  return {
    type: 'FeatureCollection',
    features: all.features.filter((f) => {
      const unit = getUnit(f.properties.id);
      return unit !== null && isDescendant(unit, within);
    }),
  };
}

/** A single unit's outline, or null when the data draws none. */
export function outlineOf(unit: Unit): Feature | null {
  const layer: OutlineLayer | null =
    unit.level === 'region'
      ? 'regions'
      : unit.level === 'district'
        ? 'districts'
        : unit.kind === 'City'
          ? 'cities'
          : unit.level === 'county'
            ? 'counties'
            : unit.level === 'subCounty'
              ? 'subcounties'
              : unit.level === 'parish'
                ? 'parishes'
                : null;
  if (!layer) return null;
  return loadLayer(layer).features.find((f) => f.properties.id === unit.id) ?? null;
}

// ---------------------------------------------------------------------------
// Point lookup
// ---------------------------------------------------------------------------

type ShapeIndex = { districts: DistrictShape[]; byParent: Map<string, DistrictShape[]> };
let shapeIndex: { sub: ShapeIndex; parish: ShapeIndex } | null = null;

/** Group shapes under the ancestor at `level`, so a lookup only tests siblings. */
function grouped(layer: OutlineLayer, level: 'district' | 'subCounty'): Map<string, DistrictShape[]> {
  const map = new Map<string, DistrictShape[]>();
  for (const shape of parseDistrictFeatures(loadLayer(layer))) {
    let owner = getUnit(shape.district)?.parent ?? null;
    while (owner && owner.level !== level) owner = owner.parent;
    if (!owner) continue;
    map.set(owner.id, [...(map.get(owner.id) ?? []), shape]);
  }
  return map;
}

function shapes() {
  if (!shapeIndex) {
    const districts = parseDistrictFeatures(loadLayer('districts'));
    shapeIndex = {
      sub: { districts, byParent: grouped('subcounties', 'district') },
      parish: { districts, byParent: grouped('parishes', 'subCounty') },
    };
  }
  return shapeIndex;
}

function hit(list: DistrictShape[] | undefined, lat: number, lng: number): string | null {
  for (const shape of list ?? []) {
    if (!bboxContains(shape.bbox, lat, lng)) continue;
    if (shape.polygons.some((polygon) => pointInPolygon(lat, lng, polygon))) return shape.district;
  }
  return null;
}

/**
 * The deepest unit whose outline holds the point: parish when the parish
 * layer covers it, otherwise the sub-county or district. Null outside every
 * district, including points in a lake or across a border.
 */
export function unitAtPoint(lat: number, lng: number): Unit | null {
  if (!withinUganda(lat, lng)) return null;
  const index = shapes();

  const districtId = hit(index.sub.districts, lat, lng);
  const district = getUnit(districtId);
  if (!district) return null;

  const subId = hit(index.sub.byParent.get(district.id), lat, lng);
  const sub = getUnit(subId);
  if (!sub) return district;

  const parish = getUnit(hit(index.parish.byParent.get(sub.id), lat, lng));
  return parish ?? sub;
}

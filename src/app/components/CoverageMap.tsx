import { useEffect, useMemo, useRef, useState } from 'react';
import { Circle, CircleMarker, GeoJSON, MapContainer, TileLayer, useMap } from 'react-leaflet';
import type { Layer, LeafletMouseEvent, Path } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  LEVEL_LABEL,
  fetchBoundaries,
  fetchChildren,
  fetchOutline,
  fetchPlace,
  reverseGeocode,
  searchPlaces,
  type BoundaryLayer,
  type GeoPlace,
  type PlaceDetail,
  type SearchHit,
} from '../lib/geoApi';
import { BASEMAPS, BOUNDARY_CREDIT, MAP_BRAND, MAP_GOLD, UGANDA_BOUNDS, type Basemap } from '../lib/mapTiles';
import type { LocationValue } from './LocationPicker';

/**
 * Uganda, from the whole country down to one village, on a real map.
 *
 * Each step draws the outlines of the level below the one in focus: regions,
 * then a region's districts, a district's sub-counties, a sub-county's
 * parishes. A parish has no smaller outlines (villages are not mapped in any
 * published dataset), so at parish level the villages are listed instead and
 * one can be chosen as the delivery place.
 *
 * Counties sit between district and sub-county in the register but are
 * stepped over here: they are a constituency boundary nobody gives as part of
 * a delivery address. They still travel in the chain that is handed back.
 */

/** Which outline layer shows the children of a unit at this level. */
function childLayer(level: GeoPlace['level'] | null): BoundaryLayer | null {
  switch (level) {
    case null:
      return 'regions';
    case 'region':
      return 'districts';
    case 'district':
    case 'county':
      return 'subcounties';
    case 'subCounty':
      return 'parishes';
    default:
      return null;
  }
}

/** The units drawn under a focus: a district's sub-counties skip its counties. */
async function drillChildren(focus: PlaceDetail | null): Promise<GeoPlace[] | null> {
  const direct = await fetchChildren(focus?.id ?? null);
  if (!direct || focus?.level !== 'district') return direct;
  const nested = await Promise.all(
    direct.map((unit) => (unit.level === 'county' ? fetchChildren(unit.id) : Promise.resolve([unit]))),
  );
  if (nested.some((list) => list === null)) return null;
  return (nested as GeoPlace[][]).flat().sort((a, b) => a.name.localeCompare(b.name));
}

const PLURAL: Partial<Record<GeoPlace['level'], string>> = {
  region: 'regions',
  district: 'districts',
  county: 'counties',
  subCounty: 'sub-counties',
  parish: 'parishes',
  village: 'villages',
};

function boundsOf(place: { bbox: GeoPlace['bbox'] } | null): [[number, number], [number, number]] {
  if (!place?.bbox) return UGANDA_BOUNDS;
  const { west, south, east, north } = place.bbox;
  return [
    [south, west],
    [north, east],
  ];
}

function FitTo({ bounds, tick, bottom }: { bounds: [[number, number], [number, number]]; tick: string; bottom: number }) {
  const map = useMap();
  useEffect(() => {
    // Room for the search bar above and the sheet, as tall as it really is, below.
    map.flyToBounds(bounds, { paddingTopLeft: [16, 110], paddingBottomRight: [56, bottom + 16], duration: 0.5, maxZoom: 16 });
    // tick names the focus, so re-focusing the same place still moves the map.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, bottom, map]);
  return null;
}

type Pin = { lat: number; lng: number; accuracyM?: number };

interface CoverageMapProps {
  /** Start focused here, e.g. the place on the buyer's checkout form. */
  initialPlaceId?: string | null;
  /** Offered at village level when the map was opened to choose a place. */
  onDeliverHere?: (value: LocationValue) => void;
}

export default function CoverageMap({ initialPlaceId = null, onDeliverHere }: CoverageMapProps) {
  const [focusId, setFocusId] = useState<string | null>(null);
  const [focus, setFocus] = useState<PlaceDetail | null>(null);
  const [children, setChildren] = useState<GeoPlace[]>([]);
  const [outlines, setOutlines] = useState<GeoJSON.FeatureCollection | null>(null);
  const [focusShape, setFocusShape] = useState<GeoJSON.Feature | null>(null);
  const [village, setVillage] = useState<GeoPlace | null>(null);
  const [basemap, setBasemap] = useState<Basemap>('streets');
  const [pin, setPin] = useState<Pin | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const sheet = useRef<HTMLElement | null>(null);
  const [sheetHeight, setSheetHeight] = useState(200);

  useEffect(() => {
    const node = sheet.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setSheetHeight(node.offsetHeight));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // A village has no outline: open on its parish with the village chosen.
  useEffect(() => {
    if (!initialPlaceId) return;
    let cancelled = false;
    fetchPlace(initialPlaceId).then((place) => {
      if (cancelled || !place) return;
      if (place.level === 'village') {
        setVillage(place);
        setFocusId(place.parentId);
      } else {
        setFocusId(place.id);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [initialPlaceId]);

  useEffect(() => {
    let cancelled = false;
    setBusy(true);
    setFailed(false);

    (async () => {
      const detail = focusId ? await fetchPlace(focusId) : null;
      if (cancelled) return;
      if (focusId && !detail) {
        setFailed(true);
        setBusy(false);
        return;
      }
      const [list, layerShapes, own] = await Promise.all([
        drillChildren(detail),
        childLayer(detail?.level ?? null) ? fetchBoundaries(childLayer(detail?.level ?? null)!, detail?.id) : Promise.resolve(null),
        detail ? fetchOutline(detail.id) : Promise.resolve(null),
      ]);
      if (cancelled) return;
      setFocus(detail);
      setChildren(list ?? []);
      // A new place starts at the top of its list, not where the last one was scrolled to.
      if (sheet.current) sheet.current.scrollTop = 0;
      setOutlines(layerShapes);
      setFocusShape(own?.feature ?? null);
      setFailed(list === null);
      setBusy(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [focusId]);

  const byId = useMemo(() => new Map(children.map((c) => [c.id, c])), [children]);
  const atParish = focus?.level === 'parish';
  // Names stay on the map only while they fit; a district's thirty sub-counties
  // become a pile of overlapping text, so there they show on touch instead.
  const showLabels = children.length > 0 && children.length <= 14;

  const goTo = (id: string | null) => {
    setVillage(null);
    setFocusId(id);
  };

  const pickHit = (hit: SearchHit) => {
    if (hit.level === 'village') {
      setVillage(hit);
      setFocusId(hit.parentId);
    } else {
      goTo(hit.id);
    }
    setNote(null);
  };

  const locateMe = () => {
    if (!('geolocation' in navigator)) {
      setNote('This device will not share its location.');
      return;
    }
    setNote('Finding you…');
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const { latitude: lat, longitude: lng, accuracy } = position.coords;
        setPin({ lat, lng, accuracyM: Number.isFinite(accuracy) ? Math.round(accuracy) : undefined });
        const result = await reverseGeocode(lat, lng);
        if (result.state === 'found') {
          goTo(result.placeId);
          setNote(`You are in ${result.label}.`);
        } else if (result.state === 'rejected') {
          setNote(result.message);
        } else if (result.state === 'outside') {
          setNote('That point is outside every mapped area, perhaps on water or across a border.');
        } else {
          setNote('Could not reach the location service.');
        }
      },
      (err) =>
        setNote(err.code === err.PERMISSION_DENIED ? 'Location permission was declined.' : 'Could not read your location right now.'),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    );
  };

  const deliverHere = async () => {
    if (!village || !onDeliverHere) return;
    const detail = await fetchPlace(village.id);
    if (!detail) {
      setNote('Could not confirm that village. Try again.');
      return;
    }
    const chain = detail.chain;
    onDeliverHere({
      region: chain.region ?? '',
      district: chain.district ?? '',
      county: chain.county ?? '',
      subCounty: chain.subCounty ?? '',
      parish: chain.parish ?? '',
      village: chain.village ?? '',
      placeId: detail.id,
    });
  };

  const crumbs = (focus?.lineage ?? []).filter((u) => u.level !== 'county');
  const tiles = BASEMAPS[basemap];
  const listLevel = children[0]?.level;

  return (
    <div className="relative h-full w-full">
      <MapContainer
        bounds={UGANDA_BOUNDS}
        minZoom={6}
        maxZoom={18}
        maxBounds={[
          [-4, 27],
          [6.5, 37.5],
        ]}
        zoomControl={false}
        style={{ height: '100%', width: '100%' }}
      >
        <TileLayer key={basemap} url={tiles.url} attribution={tiles.attribution} maxZoom={tiles.maxZoom} />

        {focusShape && (
          <GeoJSON
            key={`focus-${focus?.id}`}
            data={focusShape}
            attribution={BOUNDARY_CREDIT}
            interactive={false}
            style={{ color: MAP_BRAND, weight: 2.5, fill: atParish, fillColor: MAP_BRAND, fillOpacity: 0.1 }}
          />
        )}

        {outlines && (
          <GeoJSON
            key={`children-${focus?.id ?? 'uganda'}-${showLabels}-${basemap}`}
            data={outlines}
            attribution={BOUNDARY_CREDIT}
            style={{
              color: basemap === 'satellite' ? '#f4f1e8' : MAP_BRAND,
              weight: 1.1,
              fillColor: MAP_BRAND,
              fillOpacity: basemap === 'satellite' ? 0.04 : 0.08,
            }}
            onEachFeature={(feature, layer: Layer) => {
              const id = (feature.properties as { id?: string } | null)?.id;
              const unit = id ? byId.get(id) : undefined;
              if (!unit) return;
              const path = layer as Path;
              if (showLabels) {
                layer.bindTooltip(unit.name, { permanent: true, direction: 'center', className: 'mk-map-label' });
              } else {
                layer.bindTooltip(unit.name, { sticky: true });
              }
              layer.on({
                click: (event: LeafletMouseEvent) => {
                  event.originalEvent.stopPropagation();
                  goTo(unit.id);
                },
                mouseover: () => path.setStyle({ fillOpacity: 0.24 }),
                mouseout: () => path.setStyle({ fillOpacity: basemap === 'satellite' ? 0.04 : 0.08 }),
              });
            }}
          />
        )}

        {pin && (
          <>
            <Circle
              center={[pin.lat, pin.lng]}
              radius={Math.min(Math.max(pin.accuracyM ?? 40, 15), 3000)}
              pathOptions={{ color: MAP_GOLD, weight: 1, fillColor: MAP_GOLD, fillOpacity: 0.12, dashArray: '4 4' }}
            />
            <CircleMarker
              center={[pin.lat, pin.lng]}
              radius={7}
              pathOptions={{ color: '#fff', weight: 2.5, fillColor: MAP_GOLD, fillOpacity: 1 }}
            />
          </>
        )}

        <FitTo bounds={boundsOf(focus)} tick={`${focus?.id ?? 'uganda'}`} bottom={sheetHeight} />
      </MapContainer>

      {/* Search and where we are */}
      <div className="pointer-events-none absolute inset-x-3 top-3 z-[1050] space-y-2">
        <MapSearch onPick={pickHit} />
        <nav aria-label="Where on the map" className="pointer-events-auto flex w-fit max-w-[calc(100%-3.5rem)] flex-wrap items-center gap-1 rounded-lg bg-white/95 px-2.5 py-1.5 text-[12px] shadow">
          <button className={`hover:underline ${focus ? 'text-brand' : 'font-medium text-black'}`} onClick={() => goTo(null)}>
            Uganda
          </button>
          {crumbs.map((unit, index) => (
            <span key={unit.id} className="flex items-center gap-1">
              <span className="text-caption" aria-hidden="true">›</span>
              {index === crumbs.length - 1 ? (
                <span className="font-medium text-black" aria-current="location">{unit.name}</span>
              ) : (
                <button className="text-brand hover:underline" onClick={() => goTo(unit.id)}>
                  {unit.name}
                </button>
              )}
            </span>
          ))}
          {busy && <span className="ml-1 text-caption">· loading</span>}
        </nav>
      </div>

      {/* Map tools */}
      <div className="absolute right-3 top-[112px] z-[1050] flex flex-col gap-2">
        <button
          onClick={locateMe}
          aria-label="Find my location"
          title="Find my location"
          className="flex size-10 items-center justify-center rounded-lg bg-white text-black shadow hover:text-brand"
        >
          <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <circle cx="12" cy="12" r="3.5" />
            <path d="M12 2v3M12 19v3M2 12h3M19 12h3" strokeLinecap="round" />
            <circle cx="12" cy="12" r="7.5" />
          </svg>
        </button>
        <div role="group" aria-label="Map style" className="overflow-hidden rounded-lg bg-white text-[11px] shadow">
          {(Object.keys(BASEMAPS) as Basemap[]).map((key) => (
            <button
              key={key}
              onClick={() => setBasemap(key)}
              aria-pressed={basemap === key}
              className={`block w-full px-2.5 py-1.5 ${basemap === key ? 'bg-brand text-white' : 'text-black hover:bg-brand/5'}`}
            >
              {BASEMAPS[key].label}
            </button>
          ))}
        </div>
      </div>

      {/* What is in focus, and what lies under it */}
      <section ref={sheet} className="absolute inset-x-0 bottom-0 z-[1050] max-h-[36%] overflow-y-auto rounded-t-2xl bg-white px-5 pb-5 pt-3 shadow-[0_-6px_24px_rgba(0,0,0,0.12)]">
        <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-neutral-200" aria-hidden="true" />
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-serif text-[22px] leading-7 text-black">{focus?.name ?? 'Uganda'}</h2>
          <span className="shrink-0 text-[11px] uppercase tracking-wide text-muted-foreground">{focus?.kind ?? 'Country'}</span>
        </div>
        {focus && (
          <p className="text-[12.5px] text-muted-foreground">
            {[focus.chain.subCounty, focus.chain.district, focus.chain.region]
              .filter((name) => name && name !== focus.name)
              .join(', ')}
          </p>
        )}
        {note && <p className="mt-2 rounded-lg bg-brand-soft px-3 py-2 text-[12.5px] text-brand-deep">{note}</p>}
        {failed && (
          <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-[12.5px] text-red-700">
            Could not load this part of the map. Check your connection and try again.
          </p>
        )}

        {children.length > 0 && (
          <>
            <p className="mt-3 text-[12px] font-medium uppercase tracking-wide text-muted-foreground">
              {atParish
                ? `Choose your village (${children.length})`
                : `${children.length} ${listLevel ? (PLURAL[listLevel] ?? LEVEL_LABEL[listLevel].toLowerCase()) : 'places'}${atParish ? '' : ' · tap one on the map or here'}`}
            </p>
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {children.map((unit) => {
                const chosen = village?.id === unit.id;
                return (
                  <li key={unit.id}>
                    <button
                      onClick={() => (atParish ? setVillage(unit) : goTo(unit.id))}
                      aria-pressed={atParish ? chosen : undefined}
                      className={`rounded-full border px-3 py-1 text-[12.5px] transition-colors ${
                        chosen ? 'border-brand bg-brand text-white' : 'border-neutral-200 bg-white text-black hover:border-brand'
                      }`}
                    >
                      {unit.name}
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}

        {atParish && onDeliverHere && (
          <button
            onClick={deliverHere}
            disabled={!village}
            className="mt-4 w-full rounded-lg bg-brand py-3 text-[15px] font-medium text-white disabled:cursor-not-allowed disabled:bg-neutral-200 disabled:text-neutral-500"
          >
            {village ? `Deliver to ${village.name}, ${focus?.name}` : 'Choose a village to deliver to'}
          </button>
        )}
      </section>
    </div>
  );
}

function MapSearch({ onPick }: { onPick: (hit: SearchHit) => void }) {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setHits([]);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const found = await searchPlaces(q, { limit: 8, signal: controller.signal });
      if (!controller.signal.aborted) setHits(found);
    }, 250);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query]);

  return (
    <div className="pointer-events-auto relative">
      <svg className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-caption" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <circle cx="11" cy="11" r="6.5" />
        <path d="m16 16 4.5 4.5" strokeLinecap="round" />
      </svg>
      <input
        type="search"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        placeholder="Search a district, parish or village"
        aria-label="Search a place"
        className="w-full rounded-lg border-0 bg-white py-2.5 pl-10 pr-4 text-[15px] text-black shadow placeholder:text-caption focus:outline-none focus:ring-2 focus:ring-brand/30"
      />
      {open && hits.length > 0 && (
        <ul className="absolute left-0 right-0 top-full mt-1 max-h-64 overflow-y-auto rounded-lg bg-white py-1 shadow-lg">
          {hits.map((hit) => (
            <li key={hit.id}>
              <button
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onPick(hit);
                  setQuery('');
                  setOpen(false);
                }}
                className="flex w-full items-baseline justify-between gap-3 px-4 py-2 text-left hover:bg-brand/5"
              >
                <span className="min-w-0">
                  <span className="block truncate text-[14px] text-black">{hit.name}</span>
                  <span className="block truncate text-[12px] text-muted-foreground">{hit.label.split(', ').slice(1).join(', ') || hit.chain.region}</span>
                </span>
                <span className="shrink-0 text-[11px] uppercase tracking-wide text-caption">{hit.kind}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

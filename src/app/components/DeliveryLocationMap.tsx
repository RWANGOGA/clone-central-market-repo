import { useEffect, useState } from 'react';
import { Circle, CircleMarker, GeoJSON, MapContainer, TileLayer, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { fetchOutline, resolveNames, type Chain, type Outline } from '../lib/geoApi';
import { BASEMAPS, MAP_BRAND } from '../lib/mapTiles';

/**
 * Where this order is going, on a small static map.
 *
 * The outline is the deepest unit the data draws: the parish for a village
 * (villages have no published outlines), the district for an older order that
 * stopped there. The buyer's own GPS pin, when they shared one, is drawn on
 * top, because it marks where they stood rather than the middle of an area.
 */

interface DeliveryLocationMapProps {
  /** Register id of the delivery village. Older orders have none. */
  placeId?: string | null;
  /** The names on the order, used to find the place when there is no id. */
  chain: Partial<Record<keyof Chain, string | null | undefined>>;
  /** Street address and landmark, shown as the caption. */
  address?: string;
  pin?: { lat: number; lng: number; accuracyM?: number } | null;
  className?: string;
}

function Frame({ outline, pin }: { outline: Outline; pin?: DeliveryLocationMapProps['pin'] }) {
  const map = useMap();
  useEffect(() => {
    if (pin) {
      map.setView([pin.lat, pin.lng], 15);
    } else if (outline.bbox) {
      const { west, south, east, north } = outline.bbox;
      map.fitBounds(
        [
          [south, west],
          [north, east],
        ],
        // Clear of the caption on top and the address strip at the bottom.
        { paddingTopLeft: [20, 64], paddingBottomRight: [20, 52], maxZoom: 15 },
      );
    } else if (outline.center) {
      map.setView([outline.center.lat, outline.center.lng], 13);
    }
  }, [outline, pin, map]);
  return null;
}

export default function DeliveryLocationMap({ placeId, chain, address, pin, className = '' }: DeliveryLocationMapProps) {
  const [outline, setOutline] = useState<Outline | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const key = placeId || [chain.region, chain.district, chain.county, chain.subCounty, chain.parish, chain.village].join('|');

  useEffect(() => {
    let cancelled = false;
    setState('loading');
    (async () => {
      let id = placeId || null;
      if (!id && chain.region) {
        const names = Object.fromEntries(
          Object.entries(chain).map(([level, value]) => [level, value ?? null]),
        ) as Partial<Chain>;
        id = (await resolveNames(names))?.placeId ?? null;
      }
      const found = id ? await fetchOutline(id) : null;
      if (cancelled) return;
      setOutline(found);
      setState(found ? 'ready' : 'failed');
    })();
    return () => {
      cancelled = true;
    };
    // `key` stands for placeId and the chain's names.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const place = outline?.place;
  const drawn = outline?.drawn;
  const caption =
    place && drawn
      ? place.id === drawn.id
        ? `${place.name} ${place.kind.toLowerCase()}`
        : `${place.name}, ${drawn.name} ${drawn.kind.toLowerCase()}`
      : state === 'loading'
        ? 'Locating…'
        : 'Location not on the map';
  const tiles = BASEMAPS.streets;

  return (
    <div className={`relative h-[225px] overflow-hidden rounded-2xl border border-neutral-200 ${className}`}>
      <MapContainer
        center={[1.3, 32.3]}
        zoom={6}
        minZoom={6}
        maxZoom={17}
        style={{ height: '100%', width: '100%' }}
        attributionControl={false}
        // A summary, not a map tool: a stray swipe must not fight page scroll.
        scrollWheelZoom={false}
        dragging={false}
        doubleClickZoom={false}
        zoomControl={false}
        touchZoom={false}
        keyboard={false}
      >
        <TileLayer url={tiles.url} maxZoom={tiles.maxZoom} />
        {outline?.feature && (
          <GeoJSON
            key={drawn?.id}
            data={outline.feature}
            style={{ color: MAP_BRAND, weight: 2, fillColor: MAP_BRAND, fillOpacity: pin ? 0.06 : 0.14 }}
          />
        )}
        {pin && (
          <>
            <Circle
              center={[pin.lat, pin.lng]}
              radius={Math.min(Math.max(pin.accuracyM ?? 50, 20), 5000)}
              pathOptions={{ color: MAP_BRAND, weight: 1, fillColor: MAP_BRAND, fillOpacity: 0.12, dashArray: '4 4' }}
            />
            <CircleMarker center={[pin.lat, pin.lng]} radius={8} pathOptions={{ color: '#fff', weight: 2.5, fillColor: MAP_BRAND, fillOpacity: 1 }} />
          </>
        )}
        {outline && <Frame outline={outline} pin={pin} />}
      </MapContainer>

      <div className="absolute left-2 right-2 top-2 z-[1050]">
        <div className="inline-block max-w-full rounded-lg bg-white/95 px-2 py-1 shadow">
          <p className="truncate text-[11px] font-medium text-black">{caption}</p>
          {state === 'ready' && (
            <p className="text-[10px] leading-[14px] text-muted-foreground">
              {pin
                ? 'Pin marks where you shared your location'
                : place && drawn && place.id !== drawn.id
                  ? `Shaded area is the ${drawn.kind.toLowerCase()}; the rider calls before arriving`
                  : 'Shaded area is the delivery area'}
            </p>
          )}
        </div>
      </div>

      <div className="absolute inset-x-0 bottom-0 z-[1050] bg-gradient-to-t from-black/55 to-transparent px-2.5 pb-1.5 pt-6">
        {address && <p className="text-[10px] leading-[14px] text-white/95">Dispatch to {address}</p>}
        <p className="text-[9px] leading-[12px] text-white/70">
          Map &copy; OpenStreetMap contributors · Boundaries UBOS, Electoral Commission (uganda-locale)
        </p>
      </div>
    </div>
  );
}

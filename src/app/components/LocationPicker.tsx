import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  LEVELS,
  LEVEL_LABEL,
  fetchChildren,
  fetchPlace,
  resolveNames,
  searchPlaces,
  type GeoPlace,
  type Level,
  type SearchHit,
} from '../lib/geoApi';

/**
 * Where in Uganda, from region down to village.
 *
 * Two ways in, one result:
 *
 *  - search: type a village, parish or sub-county and pick it; every level
 *    above fills in from the register
 *  - step by step: each list holds only the children of the level chosen above
 *    it, and changing a level clears everything below
 *
 * The chain has no fixed depth. Kampala goes straight from the city to its
 * divisions; most districts have counties first. So the lists are built from
 * what the register says lies under each choice, not from a fixed set of six
 * boxes, and a level a place does not have is simply never shown.
 *
 * The value carries the deepest unit's register id (`placeId`). The server
 * reads the whole chain from that id and refuses names that disagree, so what
 * is shown here is exactly what gets stored.
 */

export type LocationValue = Record<Level, string> & { placeId: string };

export const EMPTY_LOCATION: LocationValue = {
  region: '',
  district: '',
  county: '',
  subCounty: '',
  parish: '',
  village: '',
  placeId: '',
};

export function isVillageChosen(value: LocationValue): boolean {
  return value.placeId.startsWith('village:') && value.village !== '';
}

function valueFromPath(path: GeoPlace[]): LocationValue {
  const next: LocationValue = { ...EMPTY_LOCATION };
  for (const unit of path) next[unit.level] = unit.name;
  next.placeId = path[path.length - 1]?.id ?? '';
  return next;
}

function labelFor(options: GeoPlace[]): string {
  const levels = LEVELS.filter((l) => options.some((o) => o.level === l));
  if (levels.length === 1) return LEVEL_LABEL[levels[0]];
  // A few districts hold sub-counties directly beside their counties.
  if (levels.includes('county') && levels.includes('subCounty')) return 'County or sub-county';
  return levels.map((l) => LEVEL_LABEL[l]).join(' or ');
}

function optionText(place: GeoPlace): string {
  // "Mbarara City (City)" says the same thing twice; the plain kinds don't need it.
  const plain = ['Region', 'District', 'County', 'Sub-county', 'Parish', 'Village'];
  if (plain.includes(place.kind) || place.name.toLowerCase().includes(place.kind.toLowerCase())) return place.name;
  return `${place.name} (${place.kind.toLowerCase()})`;
}

interface LocationPickerProps {
  value: LocationValue;
  onChange: (next: LocationValue) => void;
  /** Orders and delivery addresses must reach the village. */
  requireVillage?: boolean;
  /** Shown above the lists, e.g. a reason the server refused the last save. */
  error?: string | null;
}

export default function LocationPicker({ value, onChange, requireVillage = false, error }: LocationPickerProps) {
  const uid = useId();
  const [path, setPath] = useState<GeoPlace[]>([]);
  const [lists, setLists] = useState<GeoPlace[][]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const emitted = useRef<string>('');

  /** Load the option list for every depth of a path: regions, then each child list. */
  const loadLists = async (units: GeoPlace[]) => {
    const parents: (string | null)[] = [null, ...units.filter((u) => u.childCount > 0).map((u) => u.id)];
    const loaded = await Promise.all(parents.map((id) => fetchChildren(id)));
    if (loaded.some((list) => list === null)) {
      setLoadError('Could not load the list of places. Check your connection and try again.');
      return null;
    }
    setLoadError(null);
    return loaded as GeoPlace[][];
  };

  // Follow the value when it changes from outside: a saved address, a GPS
  // match, a search pick. Values this component emitted are skipped.
  useEffect(() => {
    let cancelled = false;
    const key = value.placeId || LEVELS.map((l) => value[l]).join('|');
    if (key === emitted.current) return;

    (async () => {
      let lineage: GeoPlace[] = [];
      if (value.placeId) {
        setRestoring(true);
        lineage = (await fetchPlace(value.placeId))?.lineage ?? [];
      } else if (value.region) {
        // An address saved before place ids existed: names only.
        setRestoring(true);
        const resolved = await resolveNames(value);
        if (resolved?.placeId) lineage = (await fetchPlace(resolved.placeId))?.lineage ?? [];
      }
      const loaded = await loadLists(lineage);
      if (cancelled) return;
      setRestoring(false);
      if (!loaded) return;
      setPath(lineage);
      setLists(loaded);
      emitted.current = key;
      // A names-only value now has an id (or stops where the names stopped
      // matching), so hand that back rather than keep unverifiable names.
      if (!value.placeId && value.region) emit(lineage);
    })();

    return () => {
      cancelled = true;
    };
    // value is compared by its key above; listing every field would refire on
    // each render that rebuilt an equal object.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value.placeId, value.region, value.district, value.county, value.subCounty, value.parish, value.village]);

  const emit = (nextPath: GeoPlace[]) => {
    const next = valueFromPath(nextPath);
    emitted.current = next.placeId || LEVELS.map((l) => next[l]).join('|');
    onChange(next);
  };

  const choose = async (depth: number, id: string) => {
    const unit = lists[depth]?.find((u) => u.id === id);
    const nextPath = unit ? [...path.slice(0, depth), unit] : path.slice(0, depth);
    setPath(nextPath);
    // Everything below the changed level goes; that is the integrity rule.
    setLists((current) => current.slice(0, depth + 1));
    emit(nextPath);
    if (unit && unit.childCount > 0) {
      const children = await fetchChildren(unit.id);
      if (children) setLists((current) => [...current.slice(0, depth + 1), children]);
      else setLoadError('Could not load the next list. Check your connection and try again.');
    }
  };

  const pickHit = async (hit: SearchHit) => {
    setRestoring(true);
    const detail = await fetchPlace(hit.id);
    const lineage = detail?.lineage ?? [];
    const loaded = await loadLists(lineage);
    setRestoring(false);
    if (!loaded) return;
    setPath(lineage);
    setLists(loaded);
    emit(lineage);
  };

  const deepest = path[path.length - 1] ?? null;
  const done = deepest?.level === 'village';
  const nextLabel = lists[path.length] && lists[path.length].length > 0 ? labelFor(lists[path.length]).toLowerCase() : null;

  return (
    <div className="w-full space-y-3">
      <PlaceSearch onPick={pickHit} />

      {(error || loadError) && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] leading-[19px] text-red-700">
          {error || loadError}
        </p>
      )}

      <div className="space-y-2.5" aria-busy={restoring}>
        {lists.map((options, depth) => {
          if (options.length === 0) return null;
          const selectId = `${uid}-level-${depth}`;
          const chosen = path[depth]?.id ?? '';
          return (
            <div key={`${depth}-${path[depth - 1]?.id ?? 'root'}`} className="space-y-1">
              <label htmlFor={selectId} className="block text-[14px] text-muted-foreground">
                {labelFor(options)}
              </label>
              <div className="relative">
                <select
                  id={selectId}
                  value={chosen}
                  onChange={(e) => choose(depth, e.target.value)}
                  className={`w-full appearance-none rounded-lg border border-neutral-200 bg-white py-2.5 pl-4 pr-10 text-[15px] ${
                    chosen ? 'text-black' : 'text-caption'
                  } focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20`}
                >
                  <option value="">
                    Choose {labelFor(options).toLowerCase()} ({options.length})
                  </option>
                  {options.map((option) => (
                    <option key={option.id} value={option.id}>
                      {optionText(option)}
                    </option>
                  ))}
                </select>
                <svg className="pointer-events-none absolute right-4 top-1/2 size-3 -translate-y-1/2" viewBox="0 0 12 8" fill="none" aria-hidden="true">
                  <path d="M1 1.5L6 6.5L11 1.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </div>
            </div>
          );
        })}
        {lists.length === 0 && !loadError && <p className="text-[13px] text-muted-foreground">Loading places…</p>}
      </div>

      {deepest && (
        <p
          role="status"
          className={`rounded-lg px-3 py-2 text-[12.5px] leading-[18px] ${
            done ? 'bg-brand-soft text-brand-deep' : requireVillage ? 'bg-amber-50 text-amber-800' : 'bg-neutral-50 text-muted-foreground'
          }`}
        >
          {done
            ? `Delivering to ${[...path].reverse().filter((u) => u.level !== 'county' && u.level !== 'region').map((u) => u.name).join(', ')}`
            : nextLabel
              ? `${requireVillage ? 'Keep going: choose' : 'You can also choose'} your ${nextLabel}${requireVillage ? ', down to the village, so the rider finds you.' : '.'}`
              : null}
        </p>
      )}
    </div>
  );
}

/** Find a place by name at any level; results show where each one is. */
function PlaceSearch({ onPick }: { onPick: (hit: SearchHit) => void }) {
  const id = useId();
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setHits([]);
      return;
    }
    const controller = new AbortController();
    setSearching(true);
    const timer = window.setTimeout(async () => {
      const found = await searchPlaces(q, { limit: 12, signal: controller.signal });
      if (!controller.signal.aborted) {
        setHits(found);
        setSearching(false);
      }
    }, 250);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query]);

  const kindNote = useMemo(
    () => (hit: SearchHit) => (hit.level === 'village' ? 'Village' : hit.kind),
    [],
  );

  return (
    <div className="relative">
      <label htmlFor={id} className="block pb-1 text-[14px] text-muted-foreground">
        Search your village, parish or sub-county
      </label>
      <div className="relative">
        <svg className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-caption" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <circle cx="11" cy="11" r="6.5" />
          <path d="m16 16 4.5 4.5" strokeLinecap="round" />
        </svg>
        <input
          id={id}
          type="search"
          value={query}
          autoComplete="off"
          placeholder="e.g. Bukesa, Kisasi, Lwampanga"
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 150)}
          role="combobox"
          aria-expanded={open && hits.length > 0}
          aria-controls={`${id}-results`}
          className="w-full rounded-lg border border-neutral-200 bg-white py-2.5 pl-10 pr-4 text-[15px] text-black placeholder:text-caption focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
        />
      </div>

      {open && query.trim().length >= 2 && (
        <ul
          id={`${id}-results`}
          role="listbox"
          className="absolute left-0 right-0 top-full z-50 mt-1 max-h-72 overflow-y-auto rounded-lg border border-neutral-200 bg-white py-1 shadow-lg"
        >
          {hits.map((hit) => (
            <li key={hit.id} role="option" aria-selected={false}>
              <button
                type="button"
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
                  <span className="block truncate text-[12px] text-muted-foreground">
                    {hit.label.split(', ').slice(1).join(', ') || hit.chain.region}
                  </span>
                </span>
                <span className="shrink-0 text-[11px] uppercase tracking-wide text-caption">{kindNote(hit)}</span>
              </button>
            </li>
          ))}
          {!searching && hits.length === 0 && (
            <li className="px-4 py-3 text-[13px] text-muted-foreground">No place by that name. Try the lists below.</li>
          )}
          {searching && hits.length === 0 && <li className="px-4 py-3 text-[13px] text-muted-foreground">Searching…</li>}
        </ul>
      )}
    </div>
  );
}

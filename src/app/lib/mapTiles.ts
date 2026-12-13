/**
 * Background tiles for every map in the shop, in one place.
 *
 * "Map" is OpenStreetMap unless the build names another provider. "Satellite"
 * is Esri World Imagery, which riders use to spot a compound by its roof when
 * the street has no name. Both carry their own attribution, which Leaflet
 * shows in the corner; neither may be hidden.
 */

export type Basemap = 'streets' | 'satellite';

export type TileSource = { label: string; url: string; attribution: string; maxZoom: number };

export const BASEMAPS: Record<Basemap, TileSource> = {
  streets: {
    label: 'Map',
    url: import.meta.env.VITE_MAP_TILES_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution:
      import.meta.env.VITE_MAP_TILES_ATTRIBUTION ||
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 19,
  },
  satellite: {
    label: 'Satellite',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics',
    maxZoom: 19,
  },
};

/** Credit for the boundaries and place names drawn over the tiles. */
export const BOUNDARY_CREDIT =
  'Boundaries: <a href="https://github.com/kakandemanwell/uganda">uganda-locale</a> (CC BY 4.0), UBOS, Electoral Commission';

/** Market green, as Leaflet needs a literal colour rather than a CSS variable. */
export const MAP_BRAND = '#426b1f';
export const MAP_GOLD = '#b07d2b';

/** Uganda's extent, for the first view and "show all". */
export const UGANDA_BOUNDS: [[number, number], [number, number]] = [
  [-1.6, 29.4],
  [4.3, 35.1],
];

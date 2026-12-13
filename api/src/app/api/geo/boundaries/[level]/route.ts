import { getUnit } from '@/lib/gazetteer';
import { OUTLINE_LAYERS, outlinesWithin, type OutlineLayer } from '@/lib/geoOutlines';

/**
 * Boundary outlines as GeoJSON, one layer at a time.
 *
 *   /api/geo/boundaries/regions
 *   /api/geo/boundaries/districts?within=region:central
 *   /api/geo/boundaries/subcounties?within=district:wakiso
 *   /api/geo/boundaries/parishes?within=subcounty:wakiso-kira-town-council
 *
 * Counties, sub-counties and parishes require `within`, so the map never pulls
 * all 10,000 parish outlines to show one district. Villages have no outlines
 * in any published dataset; they are named places and are listed, not drawn.
 */

type Ctx = { params: Promise<{ level: string }> };

const NEEDS_PARENT = new Set<OutlineLayer>(['counties', 'subcounties', 'parishes']);

function fail(message: string, status: number, extra: Record<string, unknown> = {}) {
  return new Response(JSON.stringify({ error: message, ...extra }), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

export async function GET(request: Request, { params }: Ctx) {
  const level = String((await params).level).toLowerCase();

  if (level === 'villages') {
    return fail('Villages have no published outlines. They are listed under their parish instead.', 404, {
      geometryAvailable: false,
    });
  }
  if (!(level in OUTLINE_LAYERS)) {
    return fail(`Unknown level "${level}".`, 400, { available: Object.keys(OUTLINE_LAYERS) });
  }

  const layer = level as OutlineLayer;
  const withinId = new URL(request.url).searchParams.get('within');
  const within = withinId ? getUnit(withinId) : null;
  if (withinId && !within) return fail('No such place.', 404);
  if (!within && NEEDS_PARENT.has(layer)) {
    return fail(`Ask for ${layer} within a district or region, e.g. ?within=district:wakiso.`, 400);
  }

  const body = JSON.stringify(outlinesWithin(layer, within));
  return new Response(body, {
    headers: {
      'content-type': 'application/geo+json',
      // Outlines change only when the data is rebuilt, which is a deploy.
      'cache-control': 'public, max-age=86400',
      'x-geo-source': 'uganda-locale (CC BY 4.0); processed UBOS boundaries',
    },
  });
}

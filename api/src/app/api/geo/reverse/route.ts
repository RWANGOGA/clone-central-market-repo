import { chainOf, describe, lineage, toNode } from '@/lib/gazetteer';
import { unitAtPoint } from '@/lib/geoOutlines';
import { withinUganda } from '@/lib/geoReverse';
import { error, json } from '@/lib/http';
import { allow } from '@/lib/rateLimit';
import { getClientIp } from '@/lib/clientIp';

/**
 * "Use my current location": turn a pin into an administrative chain.
 *
 * The pin is tested against district, then sub-county, then parish outlines,
 * so the answer usually reaches the parish. Villages have no outlines, so the
 * response lists the parish's villages for the buyer to pick from; the code
 * never chooses one for them.
 *
 * A pin outside every outline (a lake, a border) is a 404 with
 * `fallback: 'manual'`, and the form keeps the cascade.
 */

function num(value: string | null): number | null {
  if (value === null || value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const lat = num(url.searchParams.get('lat'));
  const lng = num(url.searchParams.get('lng'));

  if (lat === null || lng === null) {
    return error('A reverse lookup needs a numeric lat and lng.', 422);
  }
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return error('That coordinate is not on the map.', 422);
  }
  if (!withinUganda(lat, lng)) {
    return error('This service only locates delivery points inside Uganda.', 422);
  }

  // Cheap per call but enumerable, so throttle by connection.
  const ip = getClientIp(request);
  if (ip && !(await allow(`geo-reverse:${ip}`, 60, 60 * 60))) {
    return error('Too many location lookups from this connection. Please wait a moment.', 429);
  }

  const unit = unitAtPoint(lat, lng);
  if (!unit) {
    return new Response(
      JSON.stringify({ error: 'No district outline covers that point.', fallback: 'manual' }),
      { status: 404, headers: { 'content-type': 'application/json' } },
    );
  }

  const chain = chainOf(unit);
  return json({
    data: {
      ...chain,
      placeId: unit.id,
      label: describe(unit),
      precision: unit.level,
      lat,
      lng,
      place: toNode(unit),
      lineage: lineage(unit).map(toNode),
      // The next choice is the buyer's: the units directly below the match.
      next: unit.children.map(toNode),
    },
  });
}

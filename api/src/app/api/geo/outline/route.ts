import { getUnit, nearestWithCenter, toNode } from '@/lib/gazetteer';
import { outlineOf } from '@/lib/geoOutlines';
import { error, json } from '@/lib/http';

/**
 * Where to draw one place: its own outline when the data has one, otherwise
 * the nearest ancestor's. A village has no outline, so it is shown as its
 * parish, and the response says so with `drawn`.
 */
export async function GET(request: Request) {
  const unit = getUnit(new URL(request.url).searchParams.get('id'));
  if (!unit) return error('No such place.', 404);

  let drawn = unit;
  let feature = outlineOf(unit);
  while (!feature && drawn.parent) {
    drawn = drawn.parent;
    feature = outlineOf(drawn);
  }
  const anchor = nearestWithCenter(unit);

  return json(
    {
      data: {
        place: toNode(unit),
        drawn: toNode(drawn),
        center: anchor?.center ?? null,
        bbox: drawn.bbox,
        feature,
      },
    },
    { headers: { 'cache-control': 'public, max-age=3600' } },
  );
}

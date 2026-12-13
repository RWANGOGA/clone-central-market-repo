import { chainOf, describe, getUnit, lineage, toNode } from '@/lib/gazetteer';
import { error, json } from '@/lib/http';

/** One unit with its full chain, for prefilling a form from a saved place id. */
export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get('id');
  const unit = getUnit(id);
  if (!unit) return error('No such place.', 404);
  return json(
    {
      data: {
        ...toNode(unit),
        label: describe(unit),
        chain: chainOf(unit),
        lineage: lineage(unit).map(toNode),
      },
    },
    { headers: { 'cache-control': 'public, max-age=3600' } },
  );
}

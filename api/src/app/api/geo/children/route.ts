import { childLevels, getUnit, lineage, regions, toNode } from '@/lib/gazetteer';
import { error, json } from '@/lib/http';

/**
 * The units directly under one parent, for a cascading select or a map
 * drill-down. No parent means the regions.
 *
 *   /api/geo/children?parent=district:wakiso
 *
 * Only ids are accepted. A name could match two units in different districts;
 * an id cannot.
 */
export async function GET(request: Request) {
  const parentId = new URL(request.url).searchParams.get('parent');
  const parent = parentId ? getUnit(parentId) : null;
  if (parentId && !parent) return error('No such place.', 404);

  const list = parent ? parent.children : regions();
  return json(
    {
      data: list.map(toNode),
      meta: {
        parent: parent ? toNode(parent) : null,
        lineage: parent ? lineage(parent).map(toNode) : [],
        levels: childLevels(parent),
      },
    },
    { headers: { 'cache-control': 'public, max-age=3600' } },
  );
}

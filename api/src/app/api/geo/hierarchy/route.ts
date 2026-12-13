import { counts, LEVEL_LABEL, LEVELS, regions, sourceInfo, toNode } from '@/lib/gazetteer';
import { json } from '@/lib/http';

/**
 * The top of the tree: regions with their districts, and the size of every
 * level below. Deeper levels are fetched a parent at a time from
 * /api/geo/children, since the full tree to village is 84,000 units.
 */
export async function GET() {
  const tally = counts();
  const data = regions().map((region) => ({
    ...toNode(region),
    children: region.children.map(toNode),
  }));

  return json(
    {
      data,
      meta: {
        levels: LEVELS.map((level) => ({
          level,
          label: LEVEL_LABEL[level],
          count: tally[level],
          // Every level above village has outlines; villages are named places.
          geometryAvailable: level !== 'village',
        })),
        source: sourceInfo(),
        attribution:
          'Administrative units: uganda-locale (CC BY 4.0), from the Electoral Commission of Uganda 2022 gazetteer and processed UBOS boundaries.',
      },
    },
    { headers: { 'cache-control': 'public, max-age=3600' } },
  );
}

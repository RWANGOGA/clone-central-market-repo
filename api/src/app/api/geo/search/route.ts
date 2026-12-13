import { chainOf, describe, getUnit, LEVELS, search, toNode, type Level } from '@/lib/gazetteer';
import { error, json } from '@/lib/http';
import { allow } from '@/lib/rateLimit';
import { getClientIp } from '@/lib/clientIp';

/**
 * Find a place by name at any level, villages included.
 *
 *   /api/geo/search?q=kisasi
 *   /api/geo/search?q=church&within=district:kampala&level=village
 *
 * Each hit carries its chain, so picking one fills every level of the form in
 * one go. Searching is a scan of 84,000 names, so it is throttled per
 * connection like the other lookups.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const q = (url.searchParams.get('q') ?? '').slice(0, 60);
  if (q.trim().length < 2) return json({ data: [] });

  const withinId = url.searchParams.get('within');
  const within = withinId ? getUnit(withinId) : null;
  if (withinId && !within) return error('No such place.', 404);

  const levels = url.searchParams
    .getAll('level')
    .filter((l): l is Level => (LEVELS as readonly string[]).includes(l));

  const ip = getClientIp(request);
  if (ip && !(await allow(`geo-search:${ip}`, 240, 60 * 60))) {
    return error('Too many searches from this connection. Please wait a moment.', 429);
  }

  const hits = search(q, { within, levels: levels.length ? levels : undefined, limit: Number(url.searchParams.get('limit')) || 20 });
  return json({
    data: hits.map((unit) => ({ ...toNode(unit), label: describe(unit), chain: chainOf(unit) })),
  });
}

import { LEVELS, resolveNames, resolvePlace, toNode, type Selection } from '@/lib/gazetteer';
import { error, json } from '@/lib/http';

/**
 * Is this selection a real place, each level inside the one above?
 *
 *   GET  /api/geo/validate?region=Central Region&district=Wakiso&...
 *   POST /api/geo/validate { placeId?, region?, district?, county?, subCounty?, parish?, village? }
 *
 * The same rule runs inside every write that stores an address
 * (lib/locationGuard.ts), so this route is a convenience for forms, not the
 * boundary.
 */
function check(input: Selection & { placeId?: string | null }) {
  const result = input.placeId ? resolvePlace(input.placeId, input) : resolveNames(input);
  if (!result.ok) return json({ error: result.message, conflict: result }, { status: 422 });
  return json({
    data: {
      placeId: result.placeId,
      chain: result.chain,
      missing: result.missing,
      place: result.unit ? toNode(result.unit) : null,
    },
  });
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const input: Selection & { placeId?: string } = {};
  for (const level of LEVELS) {
    const v = params.get(level);
    if (v !== null) input[level] = v;
  }
  const placeId = params.get('placeId');
  if (placeId) input.placeId = placeId;
  return check(input);
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as (Selection & { placeId?: string }) | null;
  if (!body || typeof body !== 'object') return error('Send a selection object.', 400);
  return check(body);
}

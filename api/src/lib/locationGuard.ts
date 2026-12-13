import { resolveNames, resolvePlace, LEVEL_LABEL, type Level } from '@/lib/gazetteer';

/**
 * Server-side guard for any payload that carries an administrative location.
 *
 * The client cascade stops a shopper picking Central Region with a Northern
 * district, but a client is not a security boundary. Anything persisted or used
 * to route a delivery goes through here first, so an inconsistent chain is
 * rejected at the edge rather than silently corrected.
 *
 * When a `placeId` is sent it wins: the whole chain is read from the register,
 * and the names sent beside it only have to agree. Without one, the names are
 * walked from the region down.
 */

export type LocationInput = {
  region?: string | null;
  district?: string | null;
  county?: string | null;
  subCounty?: string | null;
  parish?: string | null;
  village?: string | null;
  placeId?: string | null;
};

export type CheckedLocation = {
  region: string;
  district: string | null;
  county: string | null;
  subCounty: string | null;
  parish: string | null;
  village: string | null;
  placeId: string | null;
};

export type LocationCheck = ({ ok: true } & CheckedLocation) | { ok: false; message: string; level: string };

export type LocationRule = {
  /**
   * Orders and saved delivery addresses must name the village, so every basket
   * can be traced to its LC1. A profile may stop higher up.
   */
  requireVillage?: boolean;
};

export async function checkLocation(input: LocationInput, rule: LocationRule = {}): Promise<LocationCheck> {
  const placeId = typeof input.placeId === 'string' && input.placeId.trim() ? input.placeId.trim() : null;

  if (!placeId && (!input.region || !input.region.trim())) {
    return { ok: false, level: 'region', message: 'A region is required.' };
  }

  const selection = {
    region: input.region,
    district: input.district,
    county: input.county,
    subCounty: input.subCounty,
    parish: input.parish,
    village: input.village,
  };
  const result = placeId ? resolvePlace(placeId, selection) : resolveNames(selection);

  if (!result.ok) return { ok: false, level: result.level, message: result.message };

  if (rule.requireVillage && result.unit?.level !== 'village') {
    const level: Level = result.missing[0] ?? 'village';
    return {
      ok: false,
      level,
      message: `Choose the ${LEVEL_LABEL[level].toLowerCase()}, down to the village, so the rider can find you.`,
    };
  }

  return {
    ok: true,
    region: result.chain.region!,
    district: result.chain.district,
    county: result.chain.county,
    subCounty: result.chain.subCounty,
    parish: result.chain.parish,
    village: result.chain.village,
    placeId: result.placeId,
  };
}

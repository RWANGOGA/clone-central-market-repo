/**
 * Ugandan phone numbers.
 *
 * Places used to be listed here too, as a hand-picked subset of districts.
 * They now come from the full register the API serves (lib/geoApi.ts), so the
 * shop never offers a place the server would refuse.
 */

/**
 * Ugandan mobile numbers are 10 digits starting 07, written internationally as
 * +2567XXXXXXXX. Accepts the local form, the +256 form, and tolerates spaces.
 */
export function normalizeUgandanPhone(raw: string): string | null {
  const digits = raw.replace(/[\s()-]/g, '').replace(/^\+?256/, '0');

  if (!/^07\d{8}$/.test(digits)) return null;
  return digits;
}

export function isValidUgandanPhone(raw: string): boolean {
  return normalizeUgandanPhone(raw) !== null;
}

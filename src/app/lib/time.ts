/**
 * The API stamps everything as "YYYY-MM-DD HH:MM:SS" in UTC, with no zone.
 * `new Date("2026-12-12 20:52:04")` reads that as the *browser's* local time,
 * which showed Kampala shoppers every time three hours early. Read it as UTC.
 */
export function parseStamp(value: string | null | undefined): Date | null {
  if (!value) return null;
  const iso = /[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value.replace(' ', 'T') : `${value.replace(' ', 'T')}Z`;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatStamp(value: string | null | undefined, options: Intl.DateTimeFormatOptions): string {
  const date = parseStamp(value);
  return date ? date.toLocaleString('en-GB', options) : '';
}

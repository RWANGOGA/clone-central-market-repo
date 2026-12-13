import { describe, expect, it } from 'vitest';
import { checkLocation } from '@/lib/locationGuard';

describe('checkLocation', () => {
  it('requires the village when the rule says so', async () => {
    const result = await checkLocation(
      { region: 'Central Region', district: 'Kampala', subCounty: 'Kampala Central' },
      { requireVillage: true },
    );
    expect(result).toMatchObject({ ok: false, level: 'parish' });
  });

  it('accepts a profile that stops at the district', async () => {
    const result = await checkLocation({ region: 'Central Region', district: 'Wakiso' });
    expect(result).toMatchObject({ ok: true, district: 'Wakiso', placeId: 'district:wakiso' });
  });

  it('fills the chain from a place id alone', async () => {
    const result = await checkLocation(
      { placeId: 'village:kampala-kampala-central-bukesa/church-zone' },
      { requireVillage: true },
    );
    expect(result).toMatchObject({
      ok: true,
      region: 'Central Region',
      district: 'Kampala',
      subCounty: 'Kampala Central',
      parish: 'Bukesa',
      village: 'Church Zone',
    });
  });

  it('never returns a flag the database would store', async () => {
    const result = await checkLocation({ placeId: 'district:wakiso' });
    expect(Object.keys(result).sort()).toEqual(
      ['county', 'district', 'ok', 'parish', 'placeId', 'region', 'subCounty', 'village'].sort(),
    );
  });
});

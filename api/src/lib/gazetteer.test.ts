import { describe, expect, it } from 'vitest';
import {
  chainOf,
  childLevels,
  counts,
  getUnit,
  nameKey,
  regions,
  resolveNames,
  resolvePlace,
  search,
} from '@/lib/gazetteer';
import { unitAtPoint } from '@/lib/geoOutlines';

/**
 * These run against the real data file, because the thing that must not
 * silently break is "every village resolves to the right chain", and a
 * synthetic tree would only prove the walker works on the tree it was given.
 */

describe('the register', () => {
  it('holds every level down to village', () => {
    const tally = counts();
    expect(tally.region).toBe(4);
    expect(tally.district).toBe(136);
    expect(tally.subCounty).toBeGreaterThan(2000);
    expect(tally.parish).toBeGreaterThan(10000);
    expect(tally.village).toBeGreaterThan(70000);
  });

  it('names regions the way existing rows already do', () => {
    expect(regions().map((r) => r.name)).toEqual([
      'Central Region',
      'Eastern Region',
      'Northern Region',
      'Western Region',
    ]);
  });

  it('gives Kampala no county tier, and other districts one', () => {
    expect(childLevels(getUnit('district:kampala'))).toEqual(['subCounty']);
    expect(childLevels(getUnit('district:mbarara'))).toEqual(['county']);
  });

  it('compares names without case, accents or a Region suffix', () => {
    expect(nameKey('Central Region')).toBe('central');
    expect(nameKey('  Kampala   Central ')).toBe('kampala central');
  });
});

describe('resolveNames', () => {
  it('accepts a full Kampala chain with no county', () => {
    const result = resolveNames({
      region: 'Central Region',
      district: 'Kampala',
      subCounty: 'Kampala Central',
      parish: 'Bukesa',
      village: 'Church Zone',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.unit?.level).toBe('village');
    expect(result.placeId).toBe('village:kampala-kampala-central-bukesa/church-zone');
    expect(result.chain.county).toBeNull();
  });

  it('refuses a district from another region and says which level', () => {
    const result = resolveNames({ region: 'Central Region', district: 'Gulu' });
    expect(result).toMatchObject({ ok: false, level: 'district' });
  });

  it('refuses a deeper level when one above it was skipped', () => {
    const result = resolveNames({ region: 'Central Region', district: 'Wakiso', parish: 'Anything' });
    expect(result).toMatchObject({ ok: false, level: 'county' });
  });

  it('lets a profile stop at the district, and reports what is missing', () => {
    const result = resolveNames({ region: 'Central', district: 'Wakiso' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.missing).toEqual(['county', 'subCounty', 'parish', 'village']);
  });

  it('needs a region before anything else', () => {
    expect(resolveNames({ district: 'Wakiso' })).toMatchObject({ ok: false, level: 'region' });
  });
});

describe('resolvePlace', () => {
  it('reads the whole chain from the id', () => {
    const result = resolvePlace('village:kampala-kampala-central-bukesa/church-zone');
    expect(result.ok && result.chain).toEqual({
      region: 'Central Region',
      district: 'Kampala',
      county: null,
      subCounty: 'Kampala Central',
      parish: 'Bukesa',
      village: 'Church Zone',
    });
  });

  it('refuses names that disagree with the id', () => {
    const result = resolvePlace('village:kampala-kampala-central-bukesa/church-zone', { region: 'Northern Region' });
    expect(result).toMatchObject({ ok: false, level: 'region' });
  });

  it('refuses an id that is not in the register', () => {
    expect(resolvePlace('village:nowhere/at-all').ok).toBe(false);
  });

  it('gives every village a unique id', () => {
    const ids = new Set<string>();
    let villages = 0;
    for (const region of regions()) {
      const stack = [region];
      while (stack.length) {
        const unit = stack.pop()!;
        if (unit.level === 'village') {
          villages += 1;
          ids.add(unit.id);
        }
        stack.push(...unit.children);
      }
    }
    expect(ids.size).toBe(villages);
  });
});

describe('search', () => {
  it('ranks the district above villages of the same name', () => {
    expect(search('Mbarara', { limit: 3 })[0]?.id).toBe('district:mbarara');
  });

  it('narrows to one unit', () => {
    const hits = search('zone', { within: getUnit('district:kampala'), levels: ['village'], limit: 50 });
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((u) => chainOf(u).district === 'Kampala')).toBe(true);
  });

  it('ignores one-letter queries', () => {
    expect(search('a')).toEqual([]);
  });
});

describe('unitAtPoint', () => {
  it('finds the parish under a pin in Mbarara city', () => {
    const unit = unitAtPoint(-0.6072, 30.6545);
    expect(unit?.level).toBe('parish');
    expect(chainOf(unit!)).toMatchObject({ district: 'Mbarara', county: 'Mbarara City' });
  });

  it('answers nothing for a pin in Lake Victoria', () => {
    expect(unitAtPoint(0, 33)).toBeNull();
  });
});

import { describe, expect, test } from 'vitest';
import type { Factory } from '@/factories/Factory';
import {
  groupFactoriesByLocation,
  listLocations,
  locationFromName,
  NO_LOCATION,
  normalizeLocation,
} from './factoryLocations';
import { type FactoryFilters, isFactoryVisible } from './isFactoryVisible';

function factory(id: string, extra: Partial<Factory> = {}): Factory {
  return { id, name: id, inputs: [], outputs: [], ...extra };
}

const noFilters: FactoryFilters = {
  filterName: null,
  filterResource: null,
  filterLocation: null,
};

describe('locationFromName', () => {
  test.each([
    ['Northwest; Computers', 'Northwest'],
    ['  Inner West ;Steel Pipes', 'Inner West'],
    ['Oil Module 1', null],
    ['; Computers', null],
    ['Northwest;', null],
    [null, null],
  ])('reads %j as %j', (name, expected) => {
    expect(locationFromName(name)).toBe(expected);
  });
});

describe('normalizeLocation', () => {
  test('reuses the spelling of an existing location', () => {
    expect(normalizeLocation(' northwest ', ['Northwest'])).toBe('Northwest');
  });

  test('keeps a new location as typed, without outer spaces', () => {
    expect(normalizeLocation(' Dune Desert ', ['Northwest'])).toBe(
      'Dune Desert',
    );
  });

  test('clears the location when the text is empty', () => {
    expect(normalizeLocation('  ', ['Northwest'])).toBeNull();
  });
});

describe('grouping', () => {
  const factories = [
    factory('a'),
    factory('b', { location: 'West' }),
    factory('c', { location: 'North' }),
    factory('d', { location: 'West' }),
  ];

  test('lists each location once in alphabetical order', () => {
    expect(listLocations(factories)).toEqual(['North', 'West']);
  });

  test('puts factories without a location last and keeps their order', () => {
    const groups = groupFactoriesByLocation(factories);

    expect(groups.map(g => [g.location, g.factories.map(f => f.id)])).toEqual([
      ['North', ['c']],
      ['West', ['b', 'd']],
      [null, ['a']],
    ]);
  });
});

describe('isFactoryVisible', () => {
  const west = factory('b', { location: 'West' });

  test('shows only factories at the chosen location', () => {
    const filters = { ...noFilters, filterLocation: 'West' };

    expect(isFactoryVisible(west, filters)).toBe(true);
    expect(isFactoryVisible(factory('a'), filters)).toBe(false);
  });

  test('can show only factories without a location', () => {
    const filters = { ...noFilters, filterLocation: NO_LOCATION };

    expect(isFactoryVisible(west, filters)).toBe(false);
    expect(isFactoryVisible(factory('a'), filters)).toBe(true);
  });

  test('combines the location with the name and resource filters', () => {
    const plates = factory('Plates', {
      location: 'West',
      outputs: [{ resource: 'Desc_IronPlate_C', amount: 1 }],
    });
    const filters = {
      filterName: 'plat',
      filterResource: 'Desc_IronPlate_C',
      filterLocation: 'West',
    };

    expect(isFactoryVisible(plates, filters)).toBe(true);
    expect(
      isFactoryVisible(plates, { ...filters, filterResource: 'Desc_Wire_C' }),
    ).toBe(false);
    expect(isFactoryVisible(plates, { ...filters, filterName: 'wire' })).toBe(
      false,
    );
  });
});

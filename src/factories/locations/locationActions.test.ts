import { expect, test } from 'vitest';
import type { RootState } from '@/core/zustand';
import { renameLocationInState } from './locationActions';

function makeState(filterLocation: string | null = null): RootState {
  return {
    games: {
      selected: 'mine',
      games: {
        mine: { factoriesIds: ['a', 'b', 'c', 'missing'] },
        other: { factoriesIds: ['d'] },
      },
    },
    factories: {
      factories: {
        a: { id: 'a', name: 'West; Cable', location: 'West' },
        b: { id: 'b', name: 'Wire', location: 'North' },
        c: { id: 'c', name: 'Screws' },
        d: { id: 'd', name: 'Plates', location: 'West' },
      },
    },
    factoryView: { filterLocation },
  } as unknown as RootState;
}

function locations(state: RootState) {
  return Object.values(state.factories.factories).map(f => f.location);
}

test('renames the location and matching name prefixes in the selected game', () => {
  const state = makeState();

  renameLocationInState(state, 'West', ' Coast ');

  expect(locations(state)).toEqual(['Coast', 'North', undefined, 'West']);
  expect(Object.values(state.factories.factories).map(f => f.name)).toEqual([
    'Coast; Cable',
    'Wire',
    'Screws',
    'Plates',
  ]);
});

test('merges into a location that already exists, whatever the casing', () => {
  const state = makeState();

  renameLocationInState(state, 'West', 'north');

  expect(locations(state)).toEqual(['North', 'North', undefined, 'West']);
});

test('can change only the casing of a location', () => {
  const state = makeState();

  renameLocationInState(state, 'West', 'WEST');

  expect(state.factories.factories.a.location).toBe('WEST');
});

test('ignores an empty name', () => {
  const state = makeState();

  renameLocationInState(state, 'West', '  ');

  expect(state.factories.factories.a.location).toBe('West');
});

test('keeps the filter on the renamed location', () => {
  const state = makeState('West');

  renameLocationInState(state, 'West', 'Coast');

  expect(state.factoryView.filterLocation).toBe('Coast');
});

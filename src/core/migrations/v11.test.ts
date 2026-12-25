import { expect, test } from 'vitest';
import { storeMigrationV11 } from './v11';

test('fills in locations from name prefixes and leaves names alone', () => {
  const state = {
    factories: {
      factories: {
        a: { id: 'a', name: 'Northwest; Cable' },
        b: { id: 'b', name: 'Oil Module 1' },
        c: { id: 'c', name: 'West; Alclad Sheet', location: 'Coast' },
      },
    },
    games: { selected: 'g' },
  };

  const migrated = storeMigrationV11(state);

  expect(migrated).toEqual({
    factories: {
      factories: {
        a: { id: 'a', name: 'Northwest; Cable', location: 'Northwest' },
        b: { id: 'b', name: 'Oil Module 1' },
        c: { id: 'c', name: 'West; Alclad Sheet', location: 'Coast' },
      },
    },
    games: { selected: 'g' },
  });
});

test('leaves a store without factories unchanged', () => {
  expect(storeMigrationV11({})).toEqual({});
});

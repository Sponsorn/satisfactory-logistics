import { describe, expect, it } from 'vitest';
import type {
  ParsedInfrastructure,
  ParsedPlayerPosition,
} from '@/recipes/savegame/ParseSavegameMessages';
import {
  initialMapInfrastructureState,
  mapInfrastructureSlice,
} from './mapInfrastructureSlice';

const { refreshInfrastructure } = mapInfrastructureSlice.actions;

const infrastructure = {
  buildings: { count: 2 },
  splines: [],
} as unknown as ParsedInfrastructure;
const players = [{ x: 1, y: 2, z: 3 }] as unknown as ParsedPlayerPosition[];

describe('refreshInfrastructure', () => {
  it('replaces the buildings and players for the game', () => {
    const state = initialMapInfrastructureState();

    refreshInfrastructure('game', infrastructure, players)(state);

    expect(state.infrastructure).toBe(infrastructure);
    expect(state.players).toBe(players);
    expect(state.gameId).toBe('game');
    expect(state.loadedAt).not.toBeNull();
  });

  it('leaves the camera alone even after an earlier import framed it', () => {
    const state = { ...initialMapInfrastructureState(), requestedFitAt: 123 };

    refreshInfrastructure('game', infrastructure, players)(state);

    expect(state.requestedFitAt).toBeNull();
  });
});

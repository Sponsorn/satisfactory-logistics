import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  createBlueprint,
  exportBlueprint,
  listBlueprints,
  readBlueprint,
} from './blueprintFiles';
import { writeBlueprint } from '../../../src/blueprints/generator/files';

const FIXTURES = path.resolve(
  import.meta.dirname,
  '../../../src/blueprints/generator/fixtures',
);
const curve = { segments: [{ angle: 90, radius: 28 }] };
let root: string;
let gameDir: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'sl-blueprints-'));
  gameDir = path.join(root, 'saves', 'blueprints', 'my world');
  fs.mkdirSync(gameDir, { recursive: true });
  for (const ext of ['sbp', 'sbpcfg']) {
    fs.copyFileSync(
      path.join(FIXTURES, `double-track.${ext}`),
      path.join(gameDir, `Track.${ext}`),
    );
  }
  vi.stubEnv('SL_SAVE_DIR', path.join(root, 'saves'));
  vi.stubEnv('SL_BLUEPRINT_DIR', path.join(root, 'library'));
});

afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(root, { recursive: true, force: true });
});

const create = (name: string, save = true) =>
  createBlueprint({ source: 'Track', name, spec: curve, save });

describe('blueprint files', () => {
  test('previews without writing any file', () => {
    const { preview } = create('Curve', false);

    expect(preview.tracks.length).toBeGreaterThan(0);
    expect(listBlueprints().library).toEqual([]);
  });

  test('exports a new blueprint and then reports it as exported', () => {
    create('Curve');
    expect(listBlueprints().library[0].status).toBe('new');

    exportBlueprint('Curve');

    expect(listBlueprints().library[0].status).toBe('exported');
    expect(fs.readdirSync(gameDir)).toEqual(
      expect.arrayContaining(['Curve.sbp', 'Curve.sbpcfg']),
    );
  });

  test('refuses to replace a different blueprint in the game', () => {
    create('Track');
    const before = fs.readFileSync(path.join(gameDir, 'Track.sbp'));

    expect(() => exportBlueprint('Track')).toThrow(/already has a different/);

    expect(fs.readFileSync(path.join(gameDir, 'Track.sbp'))).toEqual(before);
    expect(listBlueprints().library[0].status).toBe('changed');
  });

  test('replaces it when overwrite is set', () => {
    create('Track');

    exportBlueprint('Track', undefined, true);

    expect(listBlueprints().library[0].status).toBe('exported');
  });

  test('keeps the color and icon picked in the game when generating again', () => {
    create('Curve');
    exportBlueprint('Curve');
    const inGame = readBlueprint('Curve', 'game');
    const color = { r: 1, g: 0.25, b: 0, a: 1 };
    Object.assign(inGame.config, { color, iconID: 12 });
    const { sbpcfg } = writeBlueprint(inGame);
    fs.writeFileSync(path.join(gameDir, 'Curve.sbpcfg'), sbpcfg);

    createBlueprint({
      source: 'Track',
      name: 'Curve',
      spec: curve,
      save: true,
      overwrite: true,
    });

    const { config } = readBlueprint('Curve', 'library');
    expect(config).toMatchObject({ color, iconID: 12 });
    expect(config.description).toMatch(/90 deg/);
  });

  test('refuses to reuse a name in the library', () => {
    create('Curve');

    expect(() => create('Curve')).toThrow(/already exists/);
  });

  test.each(['../evil', 'a/b', 'a\\b', 'C:x', '', '..'])(
    'rejects the name "%s"',
    name => {
      expect(() => create(name)).toThrow(/not a valid/);
      expect(() => exportBlueprint(name)).toThrow(/not a valid/);
    },
  );

  test('rejects a session that has no folder', () => {
    create('Curve');

    expect(() => exportBlueprint('Curve', '../..')).toThrow(
      /No blueprint folder/,
    );
  });

  test('lists other blueprints when one file is broken', () => {
    fs.writeFileSync(path.join(gameDir, 'Broken.sbp'), 'nope');
    fs.writeFileSync(path.join(gameDir, 'Broken.sbpcfg'), 'nope');

    const { game } = listBlueprints();

    expect(game.map(b => b.name).sort()).toEqual(['Broken', 'Track']);
    expect(game.find(b => b.name === 'Broken')?.sourceProblem).toBeTruthy();
  });
});

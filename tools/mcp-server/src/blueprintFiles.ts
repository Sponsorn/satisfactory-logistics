import fs from 'node:fs';
import path from 'node:path';
import { analyzeSource } from '../../../src/blueprints/generator/analyzeSource';
import {
  type BlueprintBytes,
  parseBlueprint,
  writeBlueprint,
} from '../../../src/blueprints/generator/files';
import { generateBlueprint } from '../../../src/blueprints/generator/generateBlueprint';
import {
  generateSpiral,
  type SpiralSection,
} from '../../../src/blueprints/generator/generateSpiral';
import {
  previewBlueprint,
  summarizeBlueprint,
} from '../../../src/blueprints/generator/preview';
import type {
  BlueprintData,
  BlueprintList,
  BlueprintListItem,
  BlueprintPlace,
  BlueprintPreview,
  BlueprintSpec,
  GeneratedBlueprint,
} from '../../../src/blueprints/generator/types';
import { saveRoot } from './saveFiles';

// Shared by the MCP server and scripts/vite-blueprints.ts. The Vite config
// can't resolve `@/`, so imports here stay relative.

/** Generated blueprints wait here until they are exported to the game. */
export function libraryDir(): string {
  return (
    process.env.SL_BLUEPRINT_DIR ??
    path.resolve(import.meta.dirname, '..', '..', '..', 'blueprints')
  );
}

export const gameBlueprintRoot = (): string =>
  path.join(saveRoot(), 'blueprints');

// biome-ignore lint/suspicious/noControlCharactersInRegex: not allowed in file names
const BAD_NAME = /[<>:"/\\|?*\x00-\x1f]|^[. ]|[. ]$|^$/;

function checkName(name: string, what = 'blueprint name'): string {
  if (BAD_NAME.test(name) || name.length > 100) {
    throw new Error(`"${name}" is not a valid ${what}`);
  }
  return name;
}

const filePaths = (dir: string, name: string) => ({
  sbp: path.join(dir, `${name}.sbp`),
  sbpcfg: path.join(dir, `${name}.sbpcfg`),
});

function namesIn(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter(f => /\.sbp$/i.test(f))
    .map(f => f.slice(0, -4))
    .filter(name => fs.existsSync(filePaths(dir, name).sbpcfg));
}

const modifiedMs = (dir: string, name: string): number =>
  fs.statSync(filePaths(dir, name).sbp).mtimeMs;

/** Session folders, the most recently used first. */
export function listSessions(): string[] {
  const root = gameBlueprintRoot();
  if (!fs.existsSync(root)) return [];
  const newest = (session: string) => {
    const dir = path.join(root, session);
    return Math.max(0, ...namesIn(dir).map(name => modifiedMs(dir, name)));
  };
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => ({ name: entry.name, newest: newest(entry.name) }))
    .sort((a, b) => b.newest - a.newest)
    .map(entry => entry.name);
}

function resolveSession(session?: string): string {
  const sessions = listSessions();
  if (session === undefined) {
    if (sessions.length === 0) {
      throw new Error(
        `No blueprint folder found in ${gameBlueprintRoot()}. Save one blueprint in the game first.`,
      );
    }
    return sessions[0];
  }
  if (!sessions.includes(session)) {
    throw new Error(
      `No blueprint folder for "${session}". Found: ${sessions.join(', ') || 'none'}`,
    );
  }
  return session;
}

const sessionDir = (session?: string): string =>
  path.join(gameBlueprintRoot(), resolveSession(session));

function readBytes(dir: string, name: string): BlueprintBytes {
  const files = filePaths(dir, checkName(name));
  if (!fs.existsSync(files.sbp) || !fs.existsSync(files.sbpcfg)) {
    throw new Error(`Blueprint "${name}" was not found in ${dir}`);
  }
  return {
    sbp: fs.readFileSync(files.sbp),
    sbpcfg: fs.readFileSync(files.sbpcfg),
  };
}

function writeBytes(
  dir: string,
  name: string,
  bytes: BlueprintBytes,
  overwrite: boolean,
): void {
  const files = filePaths(dir, checkName(name));
  if (!overwrite && (fs.existsSync(files.sbp) || fs.existsSync(files.sbpcfg))) {
    throw new Error(`"${name}" already exists in ${dir}`);
  }
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(files.sbpcfg, bytes.sbpcfg);
  fs.writeFileSync(files.sbp, bytes.sbp);
}

const sameBytes = (a: BlueprintBytes, b: BlueprintBytes): boolean =>
  Buffer.compare(a.sbp, b.sbp) === 0 && Buffer.compare(a.sbpcfg, b.sbpcfg) === 0;

const placeDir = (from: BlueprintPlace, session?: string): string =>
  from === 'game' ? sessionDir(session) : libraryDir();

export function readBlueprint(
  name: string,
  from: BlueprintPlace,
  session?: string,
): BlueprintData {
  return parseBlueprint(name, readBytes(placeDir(from, session), name));
}

function describeItem(dir: string, name: string): BlueprintListItem {
  const modified = modifiedMs(dir, name);
  try {
    const blueprint = parseBlueprint(name, readBytes(dir, name));
    let sourceProblem: string | undefined;
    try {
      analyzeSource(blueprint);
    } catch (error) {
      sourceProblem = error instanceof Error ? error.message : String(error);
    }
    return {
      ...summarizeBlueprint(blueprint),
      modifiedMs: modified,
      sourceProblem,
    };
  } catch {
    // One unreadable file must not hide the rest of the folder.
    return {
      name,
      description: '',
      pieces: [],
      cost: [],
      modifiedMs: modified,
      sourceProblem: 'This file could not be read',
    };
  }
}

export function listBlueprints(session?: string): BlueprintList {
  const sessions = listSessions();
  const chosen =
    session !== undefined || sessions.length > 0
      ? resolveSession(session)
      : null;
  const gameDir = chosen ? path.join(gameBlueprintRoot(), chosen) : null;
  const inGame = new Set(gameDir ? namesIn(gameDir) : []);
  const byDate = (a: BlueprintListItem, b: BlueprintListItem) =>
    b.modifiedMs - a.modifiedMs;
  const library = libraryDir();
  return {
    sessions,
    session: chosen,
    gameFolder: gameDir ?? gameBlueprintRoot(),
    game: gameDir
      ? [...inGame].map(name => describeItem(gameDir, name)).sort(byDate)
      : [],
    library: namesIn(library)
      .map((name): BlueprintListItem => {
        const same =
          gameDir !== null &&
          inGame.has(name) &&
          sameBytes(readBytes(library, name), readBytes(gameDir, name));
        return {
          ...describeItem(library, name),
          status: same ? 'exported' : inGame.has(name) ? 'changed' : 'new',
        };
      })
      .sort(byDate),
  };
}

export function previewByName(
  name: string,
  from: BlueprintPlace,
  session?: string,
): BlueprintPreview {
  return previewBlueprint(readBlueprint(name, from, session));
}

export interface CreateOptions {
  source: string;
  session?: string;
  name: string;
  spec: BlueprintSpec;
  /** False only returns the preview. */
  save: boolean;
  overwrite?: boolean;
}

export function createBlueprint(options: CreateOptions): GeneratedBlueprint {
  const { source, session, spec, save, overwrite } = options;
  const name = checkName(options.name);
  const original = readBlueprint(source, 'game', session);
  const generated = generateBlueprint(original, name, spec);
  return finish(name, generated, save, overwrite === true, session);
}

export interface SpiralOptions {
  source: string;
  session?: string;
  /** Section names are added to this. */
  name: string;
  turn: 'left' | 'right';
  overwrite?: boolean;
}

/** Saves the bottom, middle and top of a stackable spiral to the library. */
export function createSpiral(options: SpiralOptions): GeneratedBlueprint[] {
  const original = readBlueprint(options.source, 'game', options.session);
  const sections: SpiralSection[] = ['bottom', 'middle', 'top'];
  const all = sections.map(section => {
    const name = checkName(`${options.name} - ${section}`);
    return {
      name,
      generated: generateSpiral(original, name, section, options.turn),
    };
  });
  const taken = all.find(({ name }) => namesIn(libraryDir()).includes(name));
  if (taken && !options.overwrite) {
    throw new Error(`"${taken.name}" already exists in ${libraryDir()}`);
  }
  return all.map(({ name, generated }) =>
    finish(
      name,
      generated,
      true,
      options.overwrite === true,
      options.session,
    ),
  );
}

/** Keeps the color and icon the player gave this blueprint in the game. */
function keepLook(blueprint: BlueprintData, session?: string): void {
  const dir = sessionDir(session);
  if (!namesIn(dir).includes(blueprint.name)) return;
  try {
    const { config } = parseBlueprint(
      blueprint.name,
      readBytes(dir, blueprint.name),
    );
    for (const key of [
      'color',
      'iconID',
      'referencedIconLibrary',
      'iconLibraryType',
    ]) {
      if (config[key] !== undefined) blueprint.config[key] = config[key];
    }
  } catch {
    // An unreadable copy in the game has no look to keep.
  }
}

function finish(
  name: string,
  generated: { blueprint: BlueprintData; warnings: string[] },
  save: boolean,
  overwrite: boolean,
  session?: string,
): GeneratedBlueprint {
  const { blueprint, warnings } = generated;
  keepLook(blueprint, session);
  const bytes = writeBlueprint(blueprint);
  // Reading the bytes back catches a broken file before the game sees it.
  const written = parseBlueprint(name, bytes);
  if (written.objects.length !== blueprint.objects.length) {
    throw new Error('The generated file did not read back correctly');
  }
  if (save) writeBytes(libraryDir(), name, bytes, overwrite);
  return {
    saved: save,
    warnings,
    summary: summarizeBlueprint(written),
    preview: previewBlueprint(written),
  };
}

/** Copies a generated blueprint into the game's folder for a session. */
export function exportBlueprint(
  name: string,
  session?: string,
  overwrite = false,
): { file: string } {
  const bytes = readBytes(libraryDir(), name);
  const dir = sessionDir(session);
  const files = filePaths(dir, name);
  if (!(fs.existsSync(files.sbp) && fs.existsSync(files.sbpcfg)) || overwrite) {
    writeBytes(dir, name, bytes, overwrite);
  } else if (!sameBytes(bytes, readBytes(dir, name))) {
    throw new Error(
      `The game already has a different "${name}". Overwrite it or use another name.`,
    );
  }
  return { file: files.sbp };
}

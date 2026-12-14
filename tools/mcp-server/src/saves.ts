import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Parser, type SatisfactorySave } from '@etothepii/satisfactory-file-parser';
import { AllFactoryBuildingsMap } from '@/recipes/FactoryBuilding';
import {
  AllFactoryRecipesMap,
  getRecipeProductPerBuilding,
} from '@/recipes/FactoryRecipe';
import {
  type InspectSummary,
  inspectSavegame,
} from '@/recipes/savegame/inspectSavegame';
import { buildingName, itemName } from './gameData';
import {
  type MachineLocation,
  readLightweightLocations,
  readMachineLocation,
} from './locations';

/** Default Windows location; override with SL_SAVE_DIR. */
export function saveRoot(): string {
  if (process.env.SL_SAVE_DIR) return process.env.SL_SAVE_DIR;
  const localAppData =
    process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local');
  return path.join(localAppData, 'FactoryGame', 'Saved', 'SaveGames');
}

export interface SaveFileInfo {
  name: string;
  path: string;
  modified: string;
  modifiedMs: number;
  sizeBytes: number;
  autosave: boolean;
}

/**
 * Lists *.sav files in the save root and its per-account folders (Steam
 * and Epic each use one subfolder per account), newest first.
 */
export function listSaves(filter?: string): SaveFileInfo[] {
  const root = saveRoot();
  if (!fs.existsSync(root)) return [];
  const dirs = [root];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (entry.isDirectory()) dirs.push(path.join(root, entry.name));
  }
  const needle = filter?.toLowerCase();
  const files: SaveFileInfo[] = [];
  for (const dir of dirs) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.sav')) continue;
      if (entry.name.startsWith('ServerManager')) continue;
      if (needle && !entry.name.toLowerCase().includes(needle)) continue;
      const full = path.join(dir, entry.name);
      const stat = fs.statSync(full);
      files.push({
        name: entry.name.replace(/\.sav$/i, ''),
        path: full,
        modified: stat.mtime.toISOString(),
        modifiedMs: stat.mtimeMs,
        sizeBytes: stat.size,
        autosave: /_autosave_\d+$/i.test(entry.name.replace(/\.sav$/i, '')),
      });
    }
  }
  return files.sort((a, b) => b.modifiedMs - a.modifiedMs);
}

/** Finds a save by exact path, exact name, or name substring (newest wins). */
export function findSave(nameOrPath?: string): SaveFileInfo | undefined {
  if (nameOrPath && fs.existsSync(nameOrPath)) {
    const stat = fs.statSync(nameOrPath);
    const base = path.basename(nameOrPath).replace(/\.sav$/i, '');
    return {
      name: base,
      path: nameOrPath,
      modified: stat.mtime.toISOString(),
      modifiedMs: stat.mtimeMs,
      sizeBytes: stat.size,
      autosave: /_autosave_\d+$/i.test(base),
    };
  }
  const all = listSaves();
  if (!nameOrPath) return all[0];
  const exact = all.find(s => s.name.toLowerCase() === nameOrPath.toLowerCase());
  return exact ?? listSaves(nameOrPath)[0];
}

export interface ProductionLine {
  recipe: string;
  recipeId: string;
  building: string;
  machines: number;
  averageClockPercent: number;
  /** Main product per minute if every machine ran nonstop at its clock. */
  nominalOutputPerMin: number;
  product: string;
}

export interface ParsedSave {
  file: SaveFileInfo;
  sessionName: string;
  saveDateTime: string;
  playHours: number;
  parsedAt: string;
  parseMs: number;
  inspect: InspectSummary;
  buildingCounts: Record<string, number>;
  production: ProductionLine[];
  machines: MachineLocation[];
}

interface PropertyLike {
  value?: unknown;
}

function objectRefTail(prop: PropertyLike | undefined): string | undefined {
  const value = prop?.value as { pathName?: unknown } | undefined;
  if (typeof value?.pathName !== 'string') return undefined;
  return value.pathName.split('.').pop();
}

function numberValue(prop: PropertyLike | undefined): number | undefined {
  return typeof prop?.value === 'number' ? prop.value : undefined;
}

// Clock speed comes from mCurrentPotential (absent means 100%). Somersloops and
// real uptime are ignored, so rates are an upper bound, not measured production.
function summarizeBuildings(save: SatisfactorySave) {
  const buildingCounts: Record<string, number> = {};
  const lines = new Map<string, { machines: number; clockSum: number }>();
  const machines: MachineLocation[] = [];
  for (const level of Object.values(save.levels)) {
    for (const raw of level.objects) {
      const obj = raw as {
        typePath?: unknown;
        properties?: Record<string, PropertyLike>;
      };
      if (typeof obj.typePath !== 'string') continue;
      const location = readMachineLocation(raw);
      if (location) machines.push(location);
      else machines.push(...readLightweightLocations(raw));
      const classId = obj.typePath.split('.').pop() ?? '';
      if (!AllFactoryBuildingsMap[classId]) continue;
      const label = buildingName(classId);
      buildingCounts[label] = (buildingCounts[label] ?? 0) + 1;

      const recipeId = objectRefTail(obj.properties?.mCurrentRecipe);
      if (!recipeId || !AllFactoryRecipesMap[recipeId]) continue;
      const clock = numberValue(obj.properties?.mCurrentPotential) ?? 1;
      const line = lines.get(recipeId) ?? { machines: 0, clockSum: 0 };
      line.machines += 1;
      line.clockSum += clock;
      lines.set(recipeId, line);
    }
  }

  const production: ProductionLine[] = [...lines.entries()].map(
    ([recipeId, line]) => {
      const recipe = AllFactoryRecipesMap[recipeId];
      const product = recipe.products[0]?.resource ?? '';
      const perBuilding = product
        ? getRecipeProductPerBuilding(recipe, product)
        : 0;
      return {
        recipe: recipe.name,
        recipeId,
        building: buildingName(recipe.producedIn),
        machines: line.machines,
        averageClockPercent: Math.round((line.clockSum / line.machines) * 100),
        nominalOutputPerMin:
          Math.round(perBuilding * line.clockSum * 100) / 100,
        product: itemName(product),
      };
    },
  );
  production.sort((a, b) => a.product.localeCompare(b.product));
  return { buildingCounts, production, machines };
}

const cache = new Map<string, ParsedSave>();
const inFlight = new Map<string, Promise<ParsedSave>>();

function parseFile(file: SaveFileInfo): ParsedSave {
  const started = Date.now();
  const buf = fs.readFileSync(file.path);
  const bytes = buf.buffer.slice(
    buf.byteOffset,
    buf.byteOffset + buf.byteLength,
  ) as ArrayBuffer;
  const save = Parser.ParseSave(file.name, bytes);
  const { buildingCounts, production, machines } = summarizeBuildings(save);
  return {
    file,
    sessionName: save.header.sessionName,
    saveDateTime: String(save.header.saveDateTime),
    playHours: Math.round((save.header.playDurationSeconds / 3600) * 10) / 10,
    parsedAt: new Date().toISOString(),
    parseMs: Date.now() - started,
    inspect: inspectSavegame(save),
    buildingCounts,
    production,
    machines,
  };
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

// Cached per file until mtime or size changes. A failed parse of a freshly
// written file is retried once, since the game may still be writing it.
export async function loadSave(nameOrPath?: string): Promise<ParsedSave> {
  const file = findSave(nameOrPath);
  if (!file) {
    throw new Error(
      nameOrPath
        ? `No save matching "${nameOrPath}" in ${saveRoot()}`
        : `No save files found in ${saveRoot()}. Set SL_SAVE_DIR if your saves live elsewhere.`,
    );
  }
  const cached = cache.get(file.path);
  if (
    cached &&
    cached.file.modifiedMs === file.modifiedMs &&
    cached.file.sizeBytes === file.sizeBytes
  ) {
    return cached;
  }
  const key = `${file.path}:${file.modifiedMs}`;
  const running = inFlight.get(key);
  if (running) return running;

  const task = (async () => {
    try {
      return parseFile(file);
    } catch (error) {
      if (Date.now() - file.modifiedMs > 10_000) throw error;
      await sleep(3000);
      const fresh = findSave(file.path) ?? file;
      return parseFile(fresh);
    }
  })();
  inFlight.set(key, task);
  try {
    const parsed = await task;
    cache.set(file.path, parsed);
    return parsed;
  } finally {
    inFlight.delete(key);
  }
}

// Pre-parses the newest save shortly after the game writes one, so tool calls
// usually hit the cache.
export function watchSaves(onParsed: (save: ParsedSave) => void): () => void {
  const root = saveRoot();
  if (!fs.existsSync(root)) return () => {};
  let timer: NodeJS.Timeout | undefined;
  const refresh = () => {
    loadSave()
      .then(onParsed)
      .catch(error => console.error('[saves] background parse failed:', error));
  };
  const watcher = fs.watch(root, { recursive: true }, (_event, filename) => {
    if (!filename?.toString().toLowerCase().endsWith('.sav')) return;
    clearTimeout(timer);
    // Saves are written in one go but give the game a moment to finish.
    timer = setTimeout(refresh, 4000);
  });
  refresh();
  return () => {
    clearTimeout(timer);
    watcher.close();
  };
}

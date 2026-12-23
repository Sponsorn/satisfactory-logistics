import fs from 'node:fs';
import path from 'node:path';
import { Parser, type SatisfactorySave } from '@etothepii/satisfactory-file-parser';
import { AllFactoryBuildingsMap } from '@/recipes/FactoryBuilding';
import {
  type InspectSummary,
  inspectSavegame,
} from '@/recipes/savegame/inspectSavegame';
import { buildingName } from './gameData';
import {
  type MachineLocation,
  readLightweightLocations,
  readMachineLocation,
} from './locations';
import {
  createSaveContext,
  type ExtractionLine,
  type ProductionLine,
  readMachine,
  type SaveContext,
  summarizeProduction,
} from './machineStats';
import { type PowerSummary, summarizePower } from './power';
import { type NodeOccupant, readNodeOccupants } from './resourceNodes';
import { type SaveObjectLike, tail } from './saveObjects';
import { listSaves, type SaveFileInfo, saveRoot } from './saveFiles';

export { listSaves, type SaveFileInfo, saveRoot };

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
  extraction: ExtractionLine[];
  machines: MachineLocation[];
  power: PowerSummary;
  context: SaveContext;
  nodeOccupants: Map<string, NodeOccupant>;
}

function summarizeBuildings(save: SatisfactorySave) {
  const objects = Object.values(save.levels).flatMap(level => level.objects) as SaveObjectLike[];
  const context = createSaveContext(objects);
  const buildingCounts: Record<string, number> = {};
  const machines: MachineLocation[] = [];
  for (const obj of objects) {
    if (typeof obj.typePath !== 'string') continue;
    const location = readMachineLocation(obj, context);
    if (location) machines.push(location);
    else machines.push(...readLightweightLocations(obj));
    const classId = tail(obj.typePath);
    if (!AllFactoryBuildingsMap[classId]) continue;
    const label = buildingName(classId);
    buildingCounts[label] = (buildingCounts[label] ?? 0) + 1;
  }
  const readings = objects.map(obj => readMachine(obj, context)).filter(m => m !== null);
  return {
    buildingCounts,
    machines,
    ...summarizeProduction(readings),
    power: summarizePower(objects, context),
    context,
    nodeOccupants: readNodeOccupants(objects, context),
  };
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
  return {
    file,
    sessionName: save.header.sessionName,
    saveDateTime: String(save.header.saveDateTime),
    playHours: Math.round((save.header.playDurationSeconds / 3600) * 10) / 10,
    parsedAt: new Date().toISOString(),
    parseMs: Date.now() - started,
    inspect: inspectSavegame(save),
    ...summarizeBuildings(save),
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

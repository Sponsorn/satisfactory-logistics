import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Also loaded by scripts/vite-save-watcher.ts from the Vite config, where the
// `@/` alias doesn't resolve. Keep this file free of app imports.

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

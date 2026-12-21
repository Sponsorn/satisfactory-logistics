import fs from 'node:fs';
import type { Plugin, ViteDevServer } from 'vite';
import {
  listSaves,
  type SaveFileInfo,
  saveRoot,
} from '../tools/mcp-server/src/saveFiles';

// Dev-only: tells open tabs when the game writes a save, autosaves included.
// Tabs then download it and parse it themselves (src/dev/saveWatcher.ts).

const LATEST_PATH = '/__saves/latest';
const STATUS_PATH = '/__saves/status';
const SAVE_EVENT = 'sl-save:new';
const SETTLE_MS = 4000;

function isLoopback(address: string | undefined): boolean {
  return (
    address === '127.0.0.1' ||
    address === '::1' ||
    address === '::ffff:127.0.0.1'
  );
}

export function saveWatcherPlugin(): Plugin {
  return {
    name: 'sl-save-watcher',
    apply: 'serve',
    configureServer(server: ViteDevServer) {
      // Vitest also runs this hook, without an HTTP server.
      if (!server.httpServer) return;
      const root = saveRoot();

      server.middlewares.use(STATUS_PATH, (req, res) => {
        if (!isLoopback(req.socket.remoteAddress)) {
          res.statusCode = 403;
          res.end();
          return;
        }
        try {
          const newest = listSaves()[0];
          const body = {
            folder: root,
            found: fs.existsSync(root),
            latest: newest
              ? { name: newest.name, modified: newest.modified }
              : null,
          };
          res.setHeader('content-type', 'application/json');
          res.setHeader('cache-control', 'no-store');
          res.end(JSON.stringify(body));
        } catch (error) {
          server.config.logger.warn(`[saves] ${String(error)}`);
          res.statusCode = 500;
          res.end();
        }
      });

      if (!fs.existsSync(root)) return;

      let latest: SaveFileInfo | undefined = listSaves()[0];
      let timer: NodeJS.Timeout | undefined;

      const announce = () => {
        try {
          const newest = listSaves()[0];
          // Steam Cloud can touch old files; only a newer save counts.
          if (!newest || newest.modifiedMs <= (latest?.modifiedMs ?? 0)) return;
          latest = newest;
          server.ws.send(SAVE_EVENT, { name: newest.name });
        } catch (error) {
          server.config.logger.warn(`[saves] ${String(error)}`);
        }
      };

      const watcher = fs.watch(root, { recursive: true }, (_event, file) => {
        if (!file?.toString().toLowerCase().endsWith('.sav')) return;
        clearTimeout(timer);
        timer = setTimeout(announce, SETTLE_MS);
      });
      watcher.on('error', error =>
        server.config.logger.warn(`[saves] watcher stopped: ${String(error)}`),
      );
      server.httpServer.on('close', () => {
        clearTimeout(timer);
        watcher.close();
      });

      server.middlewares.use(LATEST_PATH, async (req, res) => {
        if (!isLoopback(req.socket.remoteAddress)) {
          res.statusCode = 403;
          res.end();
          return;
        }
        try {
          if (!latest) throw new Error('No save found');
          const bytes = await fs.promises.readFile(latest.path);
          res.setHeader('content-type', 'application/octet-stream');
          res.setHeader('cache-control', 'no-store');
          res.end(bytes);
        } catch {
          res.statusCode = 404;
          res.end();
        }
      });
    },
  };
}

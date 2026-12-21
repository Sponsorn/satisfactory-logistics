import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin, ViteDevServer } from 'vite';
import type { BlueprintSpec } from '../src/blueprints/generator/types';
import {
  createBlueprint,
  exportBlueprint,
  gameBlueprintRoot,
  libraryDir,
  listBlueprints,
  previewByName,
} from '../tools/mcp-server/src/blueprintFiles';

// Dev-only: lets the Blueprints page read, generate and export blueprint files.

const BASE_PATH = '/__blueprints';
const CHANGED_EVENT = 'sl-blueprints:changed';
const PAGE_HEADER = 'x-sl-blueprints';
const MAX_BODY_BYTES = 64 * 1024;
const SETTLE_MS = 300;

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new Error('Request body too large');
    chunks.push(chunk);
  }
  const body: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (typeof body !== 'object' || body === null) {
    throw new Error('Expected a JSON object');
  }
  return body as Record<string, unknown>;
}

// Other websites can't add the custom header without a CORS preflight, and
// their Origin never matches this server.
function isTrusted(req: IncomingMessage): boolean {
  const remote = req.socket.remoteAddress ?? '';
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote)) return false;
  if (req.headers[PAGE_HEADER] !== '1') return false;
  const { origin, host } = req.headers;
  return !origin || origin === `http://${host}` || origin === `https://${host}`;
}

function text(value: unknown, field: string): string {
  if (typeof value !== 'string') throw new Error(`Missing ${field}`);
  return value;
}

const optionalText = (value: unknown): string | undefined =>
  typeof value === 'string' && value ? value : undefined;

function parseSpec(value: unknown): BlueprintSpec {
  const spec = value as { segments?: unknown; rise?: unknown } | null;
  if (!Array.isArray(spec?.segments) || spec.segments.length > 50) {
    throw new Error('Expected 1 to 50 segments');
  }
  return {
    segments: spec.segments.map(s =>
      s && typeof s === 'object' && 'angle' in s
        ? { angle: s.angle, radius: s.radius }
        : { length: s?.length },
    ),
    rise: spec.rise === undefined ? undefined : (spec.rise as number),
  };
}

async function handle(req: IncomingMessage): Promise<unknown> {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const session = optionalText(url.searchParams.get('session'));
  switch (`${req.method} ${url.pathname}`) {
    case 'GET /list':
      return listBlueprints(session);
    case 'GET /preview':
      return previewByName(
        text(url.searchParams.get('name'), 'name'),
        url.searchParams.get('from') === 'game' ? 'game' : 'library',
        session,
      );
    case 'POST /generate': {
      const body = await readJson(req);
      return createBlueprint({
        source: text(body.source, 'source'),
        session: optionalText(body.session),
        name: text(body.name, 'name'),
        spec: parseSpec(body.spec),
        save: body.save === true,
      });
    }
    case 'POST /export': {
      const body = await readJson(req);
      return exportBlueprint(
        text(body.name, 'name'),
        optionalText(body.session),
        body.overwrite === true,
      );
    }
    default:
      throw new Error('Unknown blueprint request');
  }
}

export function blueprintsPlugin(): Plugin {
  return {
    name: 'sl-blueprints',
    apply: 'serve',
    configureServer(server: ViteDevServer) {
      server.middlewares.use(BASE_PATH, async (req, res) => {
        if (!isTrusted(req)) {
          sendJson(res, 403, { error: 'Forbidden' });
          return;
        }
        try {
          sendJson(res, 200, await handle(req));
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          sendJson(res, 400, { error: message });
        }
      });

      // Vitest also runs this hook, without an HTTP server.
      if (!server.httpServer) return;
      let timer: NodeJS.Timeout | undefined;
      const announce = () => {
        clearTimeout(timer);
        timer = setTimeout(() => server.ws.send(CHANGED_EVENT, {}), SETTLE_MS);
      };
      fs.mkdirSync(libraryDir(), { recursive: true });
      const watchers = [libraryDir(), gameBlueprintRoot()]
        .filter(dir => fs.existsSync(dir))
        .map(dir => {
          const watcher = fs.watch(dir, { recursive: true }, announce);
          watcher.on('error', error =>
            server.config.logger.warn(`[blueprints] ${String(error)}`),
          );
          return watcher;
        });
      server.httpServer.on('close', () => {
        clearTimeout(timer);
        for (const watcher of watchers) watcher.close();
      });
    },
  };
}

import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin, ViteDevServer } from 'vite';

// Dev-only bridge: the MCP server POSTs { method, params } to /__mcp/rpc and the
// first open tab to answer over the HMR websocket (src/dev/mcpBridge.ts) wins.

const RPC_PATH = '/__mcp/rpc';
const REQUEST_EVENT = 'sl-mcp:request';
const RESPONSE_EVENT = 'sl-mcp:response';
const BRIDGE_HEADER = 'x-sl-mcp';
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const TAB_TIMEOUT_MS = 15_000;

interface BridgeResponse {
  id: string;
  ok: boolean;
  result?: unknown;
  error?: string;
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(body));
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// Browsers always send Origin on cross-site POSTs and can't add custom headers
// without a preflight this endpoint never approves, so web pages can't call it.
function isTrustedCaller(req: IncomingMessage): boolean {
  if (req.headers.origin) return false;
  if (req.headers[BRIDGE_HEADER] !== '1') return false;
  const remote = req.socket.remoteAddress ?? '';
  return (
    remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1'
  );
}

export function mcpBridgePlugin(): Plugin {
  return {
    name: 'sl-mcp-bridge',
    apply: 'serve',
    configureServer(server: ViteDevServer) {
      const pending = new Map<string, (response: BridgeResponse) => void>();

      server.ws.on(RESPONSE_EVENT, (data: BridgeResponse) => {
        const resolve = data?.id ? pending.get(data.id) : undefined;
        if (!resolve) return; // Late answer from a second tab, or a timeout.
        pending.delete(data.id);
        resolve(data);
      });

      server.middlewares.use(RPC_PATH, async (req, res) => {
        if (req.method !== 'POST') {
          sendJson(res, 405, { ok: false, error: 'Use POST' });
          return;
        }
        if (!isTrustedCaller(req)) {
          sendJson(res, 403, { ok: false, error: 'Forbidden' });
          return;
        }

        let message: { method?: unknown; params?: unknown };
        try {
          message = JSON.parse(await readBody(req));
        } catch (error) {
          sendJson(res, 400, { ok: false, error: String(error) });
          return;
        }
        if (typeof message.method !== 'string') {
          sendJson(res, 400, { ok: false, error: 'Missing method' });
          return;
        }

        if (server.ws.clients.size === 0) {
          sendJson(res, 503, {
            ok: false,
            error: 'The planner is not open in a browser tab',
          });
          return;
        }

        const id = randomUUID();
        const response = await new Promise<BridgeResponse | null>(resolve => {
          const timer = setTimeout(() => {
            pending.delete(id);
            resolve(null);
          }, TAB_TIMEOUT_MS);
          pending.set(id, answer => {
            clearTimeout(timer);
            resolve(answer);
          });
          server.ws.send(REQUEST_EVENT, {
            id,
            method: message.method,
            params: message.params ?? {},
          });
        });

        if (!response) {
          sendJson(res, 504, {
            ok: false,
            error: 'No open planner tab answered in time',
          });
          return;
        }
        sendJson(res, response.ok ? 200 : 500, response);
      });
    },
  };
}

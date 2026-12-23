import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin, ViteDevServer, WebSocketClient } from 'vite';

// Dev-only bridge from the MCP server to src/dev/mcpBridge.ts in one open tab.
// Never broadcast a request: every tab runs it, so an import adds a copy per tab.

const RPC_PATH = '/__mcp/rpc';
const REQUEST_EVENT = 'sl-mcp:request';
const RESPONSE_EVENT = 'sl-mcp:response';
const BRIDGE_HEADER = 'x-sl-mcp';
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const TAB_TIMEOUT_MS = 15_000;
// Together with TAB_TIMEOUT_MS this must stay under the MCP client's 20 s limit.
const PROBE_TIMEOUT_MS = 3_000;
const PROBE_GRACE_MS = 500;

interface BridgeResponse {
  id: string;
  ok: boolean;
  result?: unknown;
  error?: string;
}

interface TabAnswer {
  client: WebSocketClient;
  response: BridgeResponse;
}

function lastActiveAt({ response }: TabAnswer): number {
  const result = response.result as { lastActiveAt?: unknown } | undefined;
  return typeof result?.lastActiveAt === 'number' ? result.lastActiveAt : 0;
}

function pickTab(answers: TabAnswer[]): WebSocketClient | undefined {
  const ready = answers.filter(answer => answer.response.ok);
  const candidates = ready.length > 0 ? ready : answers;
  return [...candidates].sort((a, b) => lastActiveAt(b) - lastActiveAt(a))[0]
    ?.client;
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
      const pending = new Map<string, (answer: TabAnswer) => void>();

      server.ws.on(RESPONSE_EVENT, (response: BridgeResponse, client) => {
        // Nothing is pending for an answer that arrives after its timeout.
        if (response?.id) pending.get(response.id)?.({ client, response });
      });

      // Asks every tab for its status, which changes nothing. Frozen tabs never
      // answer, so it stops waiting shortly after the first one does.
      function findTab(): Promise<WebSocketClient | undefined> {
        const id = randomUUID();
        const clients = [...server.ws.clients];
        const answers: TabAnswer[] = [];
        return new Promise(resolve => {
          const finish = () => {
            clearTimeout(timer);
            pending.delete(id);
            resolve(pickTab(answers));
          };
          let timer = setTimeout(finish, PROBE_TIMEOUT_MS);
          pending.set(id, answer => {
            answers.push(answer);
            if (answers.length === clients.length) {
              finish();
            } else if (answers.length === 1) {
              clearTimeout(timer);
              timer = setTimeout(finish, PROBE_GRACE_MS);
            }
          });
          for (const client of clients)
            client.send(REQUEST_EVENT, { id, method: 'status', params: {} });
        });
      }

      function askTab(
        client: WebSocketClient,
        method: string,
        params: unknown,
      ): Promise<BridgeResponse | null> {
        const id = randomUUID();
        return new Promise(resolve => {
          const timer = setTimeout(() => {
            pending.delete(id);
            resolve(null);
          }, TAB_TIMEOUT_MS);
          pending.set(id, answer => {
            clearTimeout(timer);
            pending.delete(id);
            resolve(answer.response);
          });
          client.send(REQUEST_EVENT, { id, method, params });
        });
      }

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

        const tab = await findTab();
        const response =
          tab && (await askTab(tab, message.method, message.params ?? {}));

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

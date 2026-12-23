// @vitest-environment node
import { Readable } from 'node:stream';
import { describe, expect, test } from 'vitest';
import { mcpBridgePlugin } from './vite-mcp-bridge';

interface TabOptions {
  lastActiveAt?: number;
  silent?: boolean;
}

interface BridgeRequest {
  id: string;
  method: string;
}

function startBridge(tabs: Record<string, TabOptions>) {
  let onResponse: (data: unknown, client: unknown) => void = () => {};
  let handle: (req: unknown, res: unknown) => Promise<void> = async () => {};
  const executed: string[] = [];

  const clients = new Set(
    Object.entries(tabs).map(([name, options]) => {
      const client = {
        send(_event: string, request: BridgeRequest) {
          if (options.silent) return;
          if (request.method !== 'status') executed.push(name);
          const result =
            request.method === 'status'
              ? { url: name, lastActiveAt: options.lastActiveAt ?? 0 }
              : { answeredBy: name };
          queueMicrotask(() =>
            onResponse({ id: request.id, ok: true, result }, client),
          );
        },
      };
      return client;
    }),
  );

  const server = {
    ws: {
      clients,
      on: (_event: string, listener: typeof onResponse) => {
        onResponse = listener;
      },
      send: (event: string, request: BridgeRequest) => {
        for (const client of clients) client.send(event, request);
      },
    },
    middlewares: {
      use: (_path: string, handler: typeof handle) => {
        handle = handler;
      },
    },
  };
  const plugin = mcpBridgePlugin();
  (plugin.configureServer as (s: unknown) => void)(server);

  async function call(method: string) {
    const req = Object.assign(
      Readable.from([Buffer.from(JSON.stringify({ method }))]),
      {
        method: 'POST',
        headers: { 'x-sl-mcp': '1' },
        socket: { remoteAddress: '127.0.0.1' },
      },
    );
    let body = '';
    const res = {
      statusCode: 0,
      setHeader: () => {},
      end: (text: string) => {
        body = text;
      },
    };
    await handle(req, res);
    return { status: res.statusCode, body: JSON.parse(body) };
  }

  return { call, executed };
}

describe('MCP bridge with several planner tabs open', () => {
  test('runs a request in one tab only', async () => {
    // Arrange
    const bridge = startBridge({ a: {}, b: {}, c: {}, d: {} });

    // Act
    const reply = await bridge.call('importFactory');

    // Assert
    expect(reply.status).toBe(200);
    expect(bridge.executed).toHaveLength(1);
  });

  test('picks the tab the player used last', async () => {
    // Arrange
    const bridge = startBridge({
      unused: {},
      older: { lastActiveAt: 100 },
      latest: { lastActiveAt: 200 },
    });

    // Act
    const reply = await bridge.call('importFactory');

    // Assert
    expect(reply.body.result.answeredBy).toBe('latest');
    expect(bridge.executed).toEqual(['latest']);
  });

  test('ignores a tab that does not answer', async () => {
    // Arrange
    const bridge = startBridge({ frozen: { silent: true }, working: {} });

    // Act
    const reply = await bridge.call('importFactory');

    // Assert
    expect(reply.body.result.answeredBy).toBe('working');
  });

  test('says the planner is not open when no tab is connected', async () => {
    // Arrange
    const bridge = startBridge({});

    // Act
    const reply = await bridge.call('status');

    // Assert
    expect(reply.status).toBe(503);
  });
});

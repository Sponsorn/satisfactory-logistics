/**
 * Client for the dev-only bridge in scripts/vite-mcp-bridge.ts. Requests
 * reach the open planner tab through the Vite dev server.
 */

export function appUrl(): string {
  return (process.env.SL_APP_URL ?? 'http://localhost:5173').replace(/\/+$/, '');
}

export class BridgeUnavailableError extends Error {}

interface BridgeReply {
  ok: boolean;
  result?: unknown;
  error?: string;
}

export async function callApp<T>(
  method: string,
  params: Record<string, unknown> = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${appUrl()}/__mcp/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-sl-mcp': '1' },
      body: JSON.stringify({ method, params }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new BridgeUnavailableError(
      `Cannot reach the planner dev server at ${appUrl()}. Start it with "npm run dev" in the repo.`,
    );
  }
  let reply: BridgeReply;
  try {
    reply = (await response.json()) as BridgeReply;
  } catch {
    throw new BridgeUnavailableError(
      `${appUrl()} answered with HTTP ${response.status} but not as the planner bridge. Is something else running on that port?`,
    );
  }
  if (response.status === 503 || response.status === 504) {
    throw new BridgeUnavailableError(
      reply.error ?? `Planner bridge returned HTTP ${response.status}`,
    );
  }
  if (!reply.ok) throw new Error(reply.error ?? `HTTP ${response.status}`);
  return reply.result as T;
}

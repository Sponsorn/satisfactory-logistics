import type {
  BlueprintList,
  BlueprintPlace,
  BlueprintPreview,
  BlueprintSpec,
  GeneratedBlueprint,
} from '../generator/types';

// Page side of scripts/vite-blueprints.ts.

interface RequestOptions {
  body?: unknown;
  signal?: AbortSignal;
}

async function request<T>(
  path: string,
  { body, signal }: RequestOptions = {},
): Promise<T> {
  const response = await fetch(`/__blueprints/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'x-sl-blueprints': '1', 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
  const text = await response.text();
  let result: unknown;
  try {
    result = JSON.parse(text);
  } catch {
    throw new Error('Blueprints need the local dev server (npm run dev)');
  }
  if (!response.ok) {
    const { error } = result as { error?: string };
    throw new Error(error ?? `HTTP ${response.status}`);
  }
  return result as T;
}

const query = (params: Record<string, string | null>): string =>
  new URLSearchParams(
    Object.entries(params).filter((e): e is [string, string] => !!e[1]),
  ).toString();

export const fetchBlueprints = (
  session: string | null,
  signal?: AbortSignal,
): Promise<BlueprintList> => request(`list?${query({ session })}`, { signal });

export const fetchPreview = (
  name: string,
  from: BlueprintPlace,
  session: string | null,
  signal?: AbortSignal,
): Promise<BlueprintPreview> =>
  request(`preview?${query({ name, from, session })}`, { signal });

export interface GenerateRequest {
  source: string;
  session: string | null;
  name: string;
  spec: BlueprintSpec;
  save: boolean;
}

export const generate = (
  body: GenerateRequest,
  signal?: AbortSignal,
): Promise<GeneratedBlueprint> => request('generate', { body, signal });

export const exportToGame = (
  name: string,
  session: string | null,
  overwrite: boolean,
): Promise<{ file: string }> =>
  request('export', { body: { name, session, overwrite } });

export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

import { Parser } from '@etothepii/satisfactory-file-parser';
import type { BlueprintData } from './types';

/** A blueprint is stored as two files that share a name. */
export interface BlueprintBytes {
  sbp: Uint8Array;
  sbpcfg: Uint8Array;
}

const toBuffer = (bytes: Uint8Array) => new Uint8Array(bytes).buffer;

export function parseBlueprint(
  name: string,
  { sbp, sbpcfg }: BlueprintBytes,
): BlueprintData {
  return Parser.ParseBlueprintFiles(
    name,
    toBuffer(sbp),
    toBuffer(sbpcfg),
  ) as unknown as BlueprintData;
}

export function writeBlueprint(blueprint: BlueprintData): BlueprintBytes {
  const chunks: Uint8Array[] = [];
  const summary = Parser.WriteBlueprintFiles(
    blueprint as any,
    header => chunks.push(header),
    chunk => chunks.push(chunk),
  );
  const sbp = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    sbp.set(chunk, at);
    at += chunk.length;
  }
  return { sbp, sbpcfg: new Uint8Array(summary.configFileBinary) };
}

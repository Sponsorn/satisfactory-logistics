export interface PropertyLike {
  value?: unknown;
  values?: unknown;
  flags?: number;
}

export type Properties = Record<string, PropertyLike | undefined>;

export interface SaveObjectLike {
  typePath?: unknown;
  instanceName?: unknown;
  transform?: { translation?: { x?: unknown; y?: unknown; z?: unknown } };
  properties?: Properties;
  components?: { pathName?: unknown }[];
}

const BOOL_TRUE_FLAG = 0x10;

export function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function readNumber(prop: PropertyLike | undefined): number | undefined {
  return finiteNumber(prop?.value);
}

// satisfactory-file-parser 4.0.1 compares `(flags & 0x10) === 1`, so `value` is
// false for every boolean in current saves. The tag flags hold the real value.
export function readBool(prop: PropertyLike | undefined): boolean {
  return prop?.value === true || ((prop?.flags ?? 0) & BOOL_TRUE_FLAG) !== 0;
}

export function readRef(prop: PropertyLike | undefined): string | undefined {
  const pathName = (prop?.value as { pathName?: unknown } | undefined)?.pathName;
  return typeof pathName === 'string' && pathName ? pathName : undefined;
}

export function tail(path: string): string {
  return path.split('.').pop() ?? '';
}

export function readRefTail(prop: PropertyLike | undefined): string | undefined {
  const pathName = readRef(prop);
  return pathName && tail(pathName);
}

export function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

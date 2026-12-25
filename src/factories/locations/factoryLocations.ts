import type { Factory } from '@/factories/Factory';

/** Filter value for factories that have no location. */
export const NO_LOCATION = '__no_location__';
export const NO_LOCATION_LABEL = 'No location';

type Located = Pick<Factory, 'location'>;

export interface LocationGroup<T extends Located> {
  location: string | null;
  factories: T[];
}

/** Reads "Northwest" from a name like "Northwest; Computers". */
export function locationFromName(
  name: string | null | undefined,
): string | null {
  return name?.match(/^\s*([^;]*[^;\s])\s*;\s*\S/)?.[1] ?? null;
}

/**
 * Moves a factory (an Immer draft). If its name starts with the old location,
 * as in "Northwest; Computers", that part follows.
 */
export function setFactoryLocation(
  factory: Pick<Factory, 'location' | 'name'>,
  location: string | null,
): void {
  const prefix = locationFromName(factory.name);
  if (
    factory.name &&
    prefix &&
    prefix.toLowerCase() === factory.location?.toLowerCase()
  ) {
    const rest = factory.name.slice(factory.name.indexOf(';') + 1).trim();
    factory.name = location ? `${location}; ${rest}` : rest;
  }
  factory.location = location;
}

/** Trims typed text and reuses the spelling of a matching location. */
export function normalizeLocation(
  text: string,
  existing: readonly string[],
): string | null {
  const location = text.trim();
  if (!location) return null;
  return (
    existing.find(it => it.toLowerCase() === location.toLowerCase()) ?? location
  );
}

export function listLocations(factories: readonly Located[]): string[] {
  const locations = new Set<string>();
  for (const { location } of factories) if (location) locations.add(location);
  return [...locations].sort((a, b) => a.localeCompare(b));
}

/** Groups by location in alphabetical order, with unplaced factories last. */
export function groupFactoriesByLocation<T extends Located>(
  factories: readonly T[],
): LocationGroup<T>[] {
  const groups: LocationGroup<T>[] = listLocations(factories).map(location => ({
    location,
    factories: factories.filter(it => it.location === location),
  }));
  const unplaced = factories.filter(it => !it.location);
  if (unplaced.length > 0) groups.push({ location: null, factories: unplaced });
  return groups;
}

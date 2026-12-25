import type { Factory } from '@/factories/Factory';
import { locationFromName } from '@/factories/locations/factoryLocations';

/**
 * v11 adds a location to each factory. Fills it in for names that already
 * start with one, such as "Northwest; Computers". Names stay as they are.
 */
export function storeMigrationV11(state: unknown): unknown {
  const root = state as {
    factories?: { factories?: Record<string, Factory> };
  };
  const factories = root.factories?.factories;
  if (!factories) return state;
  return {
    ...root,
    factories: {
      ...root.factories,
      factories: Object.fromEntries(
        Object.entries(factories).map(([id, factory]) => {
          const location = factory.location ?? locationFromName(factory.name);
          return [id, location ? { ...factory, location } : factory];
        }),
      ),
    },
  };
}

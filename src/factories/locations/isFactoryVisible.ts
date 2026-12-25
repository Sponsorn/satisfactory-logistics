import type { Factory } from '@/factories/Factory';
import type { FactoryViewSlice } from '@/factories/store/factoryViewSlice';
import { NO_LOCATION } from './factoryLocations';

export type FactoryFilters = Pick<
  FactoryViewSlice,
  'filterName' | 'filterResource' | 'filterLocation'
>;

export function isFactoryVisible(
  factory: Readonly<Factory>,
  { filterName, filterResource, filterLocation }: FactoryFilters,
): boolean {
  if (
    filterName &&
    !factory.name?.toLowerCase().includes(filterName.toLowerCase())
  )
    return false;
  if (filterLocation && (factory.location || NO_LOCATION) !== filterLocation)
    return false;
  if (!filterResource) return true;
  return [...(factory.outputs ?? []), ...(factory.inputs ?? [])].some(
    it => it.resource === filterResource,
  );
}

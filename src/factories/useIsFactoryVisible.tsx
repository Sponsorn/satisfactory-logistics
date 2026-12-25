import { useStore } from '@/core/zustand';
import { isFactoryVisible } from '@/factories/locations/isFactoryVisible';

export function useIsFactoryVisible(
  factoryId: string,
  isRoot: boolean,
  resource?: string | null | undefined,
): boolean {
  return useStore(({ factoryView, factories }) => {
    const factory = factories.factories[factoryId];
    if (!factory) return true;
    if (isRoot) return isFactoryVisible(factory, factoryView);
    // Rows also show on the factory's own page, where its location is no
    // reason to hide them.
    const { filterName, filterResource } = factoryView;
    if (filterResource && resource !== filterResource) return false;
    return isFactoryVisible(factory, { filterName, filterResource: null });
  });
}

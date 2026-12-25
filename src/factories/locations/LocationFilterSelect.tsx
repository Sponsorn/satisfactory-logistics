import { Select } from '@mantine/core';
import { IconMapPin } from '@tabler/icons-react';
import { useStore } from '@/core/zustand';
import { NO_LOCATION, NO_LOCATION_LABEL } from './factoryLocations';
import { useGameLocations } from './useGameLocations';

export function LocationFilterSelect() {
  const locations = useGameLocations();
  const value = useStore(state => state.factoryView.filterLocation ?? null);
  const updateFactoryView = useStore(state => state.updateFactoryView);

  // Another game may not have the chosen location. Keep it listed so the
  // filter stays visible and can be cleared.
  const options =
    value && value !== NO_LOCATION && !locations.includes(value)
      ? [...locations, value]
      : locations;

  return (
    <Select
      data-tutorial-id="location-filter"
      aria-label="Filter by location"
      placeholder="All locations"
      leftSection={<IconMapPin size={16} />}
      w={155}
      clearable
      searchable
      data={[...options, { value: NO_LOCATION, label: NO_LOCATION_LABEL }]}
      value={value}
      onChange={location =>
        updateFactoryView(state => {
          state.filterLocation = location;
        })
      }
    />
  );
}

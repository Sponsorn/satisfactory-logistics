import { Button, Group, Text, TextInput } from '@mantine/core';
import { type Ref, useState } from 'react';
import { useStore } from '@/core/zustand';
import {
  groupFactoriesByLocation,
  normalizeLocation,
} from '@/factories/locations/factoryLocations';
import { useGameFactories } from '@/games/store/gameFactoriesSelectors';
import { SettingSectionCard } from '../SettingSectionCard';
import { LOCATIONS_SECTION } from '../settingsSections';

interface LocationRowProps {
  location: string;
  factoryCount: number;
  otherLocations: string[];
}

function LocationRow({
  location,
  factoryCount,
  otherLocations,
}: LocationRowProps) {
  const [draft, setDraft] = useState(location);
  const next = normalizeLocation(draft, otherLocations);
  const isChanged = next !== null && next !== location;
  const isMerge = next !== null && otherLocations.includes(next);

  const save = () => {
    if (isChanged) useStore.getState().renameLocation(location, next);
  };

  return (
    <Group gap="sm" align="flex-start" wrap="nowrap">
      <TextInput
        size="xs"
        flex={1}
        aria-label={`Name of ${location}`}
        value={draft}
        error={next === null && 'Enter a name'}
        description={
          isMerge &&
          `${next} already exists. Merging moves these factories there and can't be undone.`
        }
        inputWrapperOrder={['label', 'input', 'description', 'error']}
        onChange={event => setDraft(event.currentTarget.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && !isMerge) save();
        }}
      />
      <Text size="xs" c="dimmed" w={75} lh="30px">
        {factoryCount} {factoryCount === 1 ? 'factory' : 'factories'}
      </Text>
      <Button
        size="xs"
        w={80}
        variant="light"
        disabled={!isChanged}
        onClick={save}
      >
        {isMerge ? 'Merge' : 'Rename'}
      </Button>
    </Group>
  );
}

export function LocationsSection({ ref }: { ref?: Ref<HTMLDivElement> }) {
  const groups = groupFactoriesByLocation(useGameFactories());
  const locations = groups.flatMap(it => it.location ?? []);

  return (
    <SettingSectionCard section={LOCATIONS_SECTION} ref={ref}>
      {locations.length === 0 && (
        <Text size="sm" c="dimmed">
          No locations yet. Add one from a factory in the Factories tab.
        </Text>
      )}
      {groups.map(
        ({ location, factories }) =>
          location && (
            <LocationRow
              key={location}
              location={location}
              factoryCount={factories.length}
              otherLocations={locations.filter(it => it !== location)}
            />
          ),
      )}
      {locations.length > 0 && (
        <Text size="xs" c="dimmed">
          Factory names that start with the location, such as &quot;Northwest;
          Computers&quot;, change with it.
        </Text>
      )}
    </SettingSectionCard>
  );
}

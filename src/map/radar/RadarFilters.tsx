import { Group, NumberInput, Stack, Switch, Text } from '@mantine/core';
import { useShallowStore, useStore } from '@/core/zustand';
import classes from '../MapFiltersPanel.module.css';
import {
  DEFAULT_RADAR_SUGGESTION_COUNT,
  MAX_RADAR_SUGGESTION_COUNT,
} from '../store/mapSlice';

export function RadarFilters() {
  const { rangesVisible, suggestionsVisible, suggestionCount } =
    useShallowStore(state => ({
      rangesVisible: state.map?.radarRangesVisible ?? true,
      suggestionsVisible: state.map?.radarSuggestionsVisible ?? true,
      suggestionCount:
        state.map?.radarSuggestionCount ?? DEFAULT_RADAR_SUGGESTION_COUNT,
    }));
  const setRangesVisible = useStore(state => state.setRadarRangesVisible);
  const setSuggestionsVisible = useStore(
    state => state.setRadarSuggestionsVisible,
  );
  const setSuggestionCount = useStore(state => state.setRadarSuggestionCount);

  return (
    <Stack gap="xs" data-tutorial-id="map-radar-filter">
      <Text
        size="xs"
        fw={600}
        c="dimmed"
        tt="uppercase"
        className={classes.sectionTitle}
      >
        Radar towers
      </Text>
      <Switch
        size="xs"
        checked={rangesVisible}
        onChange={event => setRangesVisible(event.currentTarget.checked)}
        label="Range of built towers"
      />
      <Group justify="space-between" wrap="nowrap" gap="xs">
        <Switch
          size="xs"
          checked={suggestionsVisible}
          onChange={event => setSuggestionsVisible(event.currentTarget.checked)}
          label="Suggested towers"
        />
        <NumberInput
          size="xs"
          w={64}
          min={1}
          max={MAX_RADAR_SUGGESTION_COUNT}
          allowDecimal={false}
          disabled={!suggestionsVisible}
          value={suggestionCount}
          onChange={value => {
            if (typeof value === 'number') setSuggestionCount(value);
          }}
          aria-label="Number of suggested towers"
        />
      </Group>
      {suggestionsVisible ? (
        <Text size="xs" c="dimmed">
          Numbered by how much new land each one covers. Towers in the loaded
          save are taken into account. Terrain height isn't, so check the ground
          before you build.
        </Text>
      ) : null}
    </Stack>
  );
}

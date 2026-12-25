import { Stack, Switch, Text } from '@mantine/core';
import { useStore } from '@/core/zustand';
import classes from '../MapFiltersPanel.module.css';

export function AreaNamesFilter() {
  const isVisible = useStore(state => state.map?.areaNamesVisible ?? true);
  const setVisible = useStore(state => state.setAreaNamesVisible);

  return (
    <Stack gap="xs" data-tutorial-id="map-area-names">
      <Text
        size="xs"
        fw={600}
        c="dimmed"
        tt="uppercase"
        className={classes.sectionTitle}
      >
        Areas
      </Text>
      <Switch
        size="xs"
        checked={isVisible}
        onChange={event => setVisible(event.currentTarget.checked)}
        label="Area names"
        description="Zoom in to see smaller places."
      />
    </Stack>
  );
}

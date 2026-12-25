import {
  Button,
  type ButtonProps,
  Group,
  Menu,
  ScrollArea,
  TextInput,
} from '@mantine/core';
import { IconCheck, IconMapPin, IconPlus } from '@tabler/icons-react';
import { useState } from 'react';
import { useStore } from '@/core/zustand';
import {
  NO_LOCATION_LABEL,
  normalizeLocation,
  setFactoryLocation,
} from './factoryLocations';
import { useGameLocations } from './useGameLocations';

export interface LocationPickerProps {
  factoryId: string;
  buttonProps?: ButtonProps;
}

export function LocationPicker({
  factoryId,
  buttonProps,
}: LocationPickerProps) {
  const location = useStore(
    state => state.factories.factories[factoryId]?.location ?? null,
  );
  const locations = useGameLocations();
  const [opened, setOpened] = useState(false);
  /** Text of the new location, or null while the list is showing. */
  const [draft, setDraft] = useState<string | null>(null);

  const changeOpened = (next: boolean) => {
    setOpened(next);
    if (next) setDraft(null);
  };

  const choose = (next: string | null) => {
    changeOpened(false);
    useStore.getState().updateFactory(factoryId, factory => {
      setFactoryLocation(factory, next);
    });
  };

  const addDraft = () => {
    const next = normalizeLocation(draft ?? '', locations);
    if (next) choose(next);
  };

  return (
    // Grid cards are links, and events from the menu bubble up to them.
    // biome-ignore lint/a11y/useKeyWithClickEvents: only stops events
    // biome-ignore lint/a11y/noStaticElementInteractions: only stops events
    <span
      onClick={event => {
        event.stopPropagation();
        event.preventDefault();
      }}
      onMouseDown={event => event.stopPropagation()}
    >
      <Menu
        opened={opened}
        onChange={changeOpened}
        position="bottom-start"
        width={230}
        shadow="md"
        withinPortal
      >
        <Menu.Target>
          <Button
            size="compact-xs"
            variant="subtle"
            color="gray"
            leftSection={<IconMapPin size={14} />}
            aria-label={`Location: ${location ?? NO_LOCATION_LABEL}`}
            {...buttonProps}
          >
            {location ?? 'Set location'}
          </Button>
        </Menu.Target>
        <Menu.Dropdown>
          {draft === null ? (
            <>
              <ScrollArea.Autosize mah={260}>
                {locations.map(it => (
                  <Menu.Item
                    key={it}
                    onClick={() => choose(it)}
                    rightSection={it === location && <IconCheck size={14} />}
                  >
                    {it}
                  </Menu.Item>
                ))}
              </ScrollArea.Autosize>
              {location && (
                <Menu.Item c="dimmed" onClick={() => choose(null)}>
                  {NO_LOCATION_LABEL}
                </Menu.Item>
              )}
              {locations.length > 0 && <Menu.Divider />}
              <Menu.Item
                closeMenuOnClick={false}
                leftSection={<IconPlus size={14} />}
                onClick={() => setDraft('')}
              >
                Add new location
              </Menu.Item>
            </>
          ) : (
            <Group gap="xs" p={4} wrap="nowrap">
              <TextInput
                autoFocus
                size="xs"
                flex={1}
                aria-label="New location"
                placeholder="Location name"
                value={draft}
                onChange={event => setDraft(event.currentTarget.value)}
                onKeyDown={event => {
                  if (event.key === 'Enter') addDraft();
                }}
              />
              <Button size="xs" onClick={addDraft} disabled={!draft.trim()}>
                Add
              </Button>
            </Group>
          )}
        </Menu.Dropdown>
      </Menu>
    </span>
  );
}

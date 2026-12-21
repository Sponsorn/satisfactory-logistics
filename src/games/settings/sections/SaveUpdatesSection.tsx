import { Checkbox, Code, Stack, Text } from '@mantine/core';
import dayjs from 'dayjs';
import { useEffect, useState } from 'react';
import { SettingSectionCard } from '../SettingSectionCard';
import { saveUpdateOptions } from '../saveUpdateOptions';
import {
  SAVE_UPDATES_SECTION,
  type SectionComponentProps,
} from '../settingsSections';

interface SaveFolderStatus {
  folder: string;
  found: boolean;
  latest: { name: string; modified: string } | null;
}

export function SaveUpdatesSection({
  ref,
  settings,
  onChange,
}: SectionComponentProps) {
  const options = saveUpdateOptions(settings);
  const [status, setStatus] = useState<SaveFolderStatus | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/__saves/status', { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then(setStatus)
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, []);

  return (
    <SettingSectionCard section={SAVE_UPDATES_SECTION} ref={ref}>
      <Stack gap="sm">
        <Checkbox
          label="Update the map from new saves"
          description="When Satisfactory saves or autosaves, refresh this game's buildings, player position, used nodes and collected items. Replaces marks you set by hand."
          checked={options.map}
          onChange={onChange('updateMapFromSaves')}
        />
        <Checkbox
          label="Update unlocked recipes from new saves"
          description="Also replace this game's default recipes with the ones unlocked in the save. Existing factories keep their own recipes."
          checked={options.recipes}
          onChange={onChange('updateRecipesFromSaves')}
        />
        {failed && (
          <Text size="xs" c="red">
            Could not read the save folder from the dev server.
          </Text>
        )}
        {status && (
          <Stack gap={4}>
            <Text size="xs" c="dimmed">
              Save folder: <Code>{status.folder}</Code>
            </Text>
            <Text size="xs" c={status.found ? 'dimmed' : 'red'}>
              {!status.found
                ? 'This folder does not exist.'
                : status.latest
                  ? `Newest save: ${status.latest.name}, ${dayjs(status.latest.modified).format('YYYY-MM-DD HH:mm')}`
                  : 'No saves in this folder yet.'}
            </Text>
            <Text size="xs" c="dimmed">
              To use another folder, set <Code>SL_SAVE_DIR</Code> and restart
              the dev server. Change how often the game autosaves in the game's
              own options.
            </Text>
          </Stack>
        )}
      </Stack>
    </SettingSectionCard>
  );
}

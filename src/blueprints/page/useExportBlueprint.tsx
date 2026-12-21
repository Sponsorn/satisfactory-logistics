import { Text } from '@mantine/core';
import { modals } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import { useState } from 'react';
import type { BlueprintListItem } from '../generator/types';
import { errorMessage, exportToGame } from './blueprintApi';

interface UseExportBlueprint {
  exporting: boolean;
  exportItems: (items: BlueprintListItem[]) => void;
}

/** Exports to the game, asking first when that replaces a different file. */
export function useExportBlueprint(
  session: string | null,
  onDone: () => void,
): UseExportBlueprint {
  const [exporting, setExporting] = useState(false);

  const run = async (items: BlueprintListItem[]) => {
    setExporting(true);
    let exported = 0;
    try {
      for (const item of items) {
        await exportToGame(item.name, session, item.status === 'changed');
        exported++;
      }
      notifications.show({
        title: exported === 1 ? 'Blueprint exported' : 'Blueprints exported',
        message: 'Reload your save in the game to see it in the build menu.',
        color: 'green',
      });
    } catch (error: unknown) {
      notifications.show({
        title: `Exported ${exported} of ${items.length}`,
        message: errorMessage(error),
        color: 'red',
      });
    } finally {
      setExporting(false);
      onDone();
    }
  };

  const exportItems = (items: BlueprintListItem[]) => {
    const replaced = items.filter(item => item.status === 'changed');
    if (replaced.length === 0) {
      void run(items);
      return;
    }
    modals.openConfirmModal({
      title: 'Replace the blueprint in the game?',
      children: (
        <Text size="sm">
          The game has a different version of{' '}
          {replaced.map(item => item.name).join(', ')}. Exporting overwrites it.
        </Text>
      ),
      labels: { confirm: 'Replace', cancel: 'Cancel' },
      confirmProps: { color: 'red' },
      onConfirm: () => void run(items),
    });
  };

  return { exporting, exportItems };
}

import { Badge, Button, Modal, Stack, Table, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconRestore } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useEffect, useState } from 'react';
import type { StorageValue } from 'zustand/middleware';
import { loglev } from '@/core/logger/log';
import {
  type BackupReason,
  type LocalBackup,
  listBackups,
  saveBackup,
} from '@/core/persistence/localBackups';
import {
  persistDatabase,
  STORE_KEY,
  STORE_VERSION,
} from '@/core/persistence/persistDatabase';
import type { SharedState } from '@/core/persistence/sharedState';
import { useStore } from '@/core/zustand';

const logger = loglev.getLogger('games:local-backups');

const REASON_LABELS: Record<BackupReason, string> = {
  scheduled: 'Automatic',
  'factory-removed': 'Before a factory was removed',
  'before-restore': 'Before a restore',
};

async function restoreBackup(backup: LocalBackup): Promise<void> {
  const current = await persistDatabase.read(STORE_KEY);
  if (current) await saveBackup(current, 'before-restore');

  const { state } = JSON.parse(backup.data) as StorageValue<SharedState>;
  useStore.setState(live => ({
    factories: { ...live.factories, factories: state.factories.factories },
    games: {
      ...live.games,
      games: state.games.games,
      selected: state.games.selected,
    },
    solvers: { ...live.solvers, instances: state.solvers.instances },
  }));
}

export interface ILocalBackupsModalProps {
  opened: boolean;
  onClose: () => void;
}

export function LocalBackupsModal({
  opened,
  onClose,
}: ILocalBackupsModalProps) {
  const [backups, setBackups] = useState<LocalBackup[]>([]);
  const [confirming, setConfirming] = useState<number | null>(null);

  useEffect(() => {
    if (!opened) return;
    setConfirming(null);
    listBackups()
      .then(setBackups)
      .catch(error => {
        logger.error('Could not read the local backups', error);
        notifications.show({
          color: 'red',
          title: 'Could not read the local backups',
          message: 'Reload the page and try again.',
        });
      });
  }, [opened]);

  const handleRestore = async (backup: LocalBackup) => {
    try {
      await restoreBackup(backup);
      notifications.show({
        color: 'green',
        title: 'Backup restored',
        message: `Your games and factories are back to ${dayjs(backup.savedAt).format('YYYY-MM-DD HH:mm')}.`,
      });
      onClose();
    } catch (error) {
      logger.error('Could not restore the backup', error);
      notifications.show({
        color: 'red',
        title: 'Could not restore the backup',
        message: 'Nothing was changed.',
      });
    }
  };

  return (
    <Modal opened={opened} onClose={onClose} size="lg" title="Local backups">
      <Stack gap="md">
        <Text size="sm" c="dimmed">
          Saved in this browser while you edit, at most every 10 minutes, and
          whenever a factory is removed. Restoring replaces all games and
          factories. The current ones are backed up first.
        </Text>
        {backups.length === 0 ? (
          <Text size="sm">No backups yet.</Text>
        ) : (
          <Table verticalSpacing="xs">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Saved</Table.Th>
                <Table.Th>Factories</Table.Th>
                <Table.Th>Type</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {backups.map(backup => {
                const isCompatible =
                  JSON.parse(backup.data).version === STORE_VERSION;
                const isConfirming = confirming === backup.savedAt;
                return (
                  <Table.Tr key={backup.savedAt}>
                    <Table.Td>
                      {dayjs(backup.savedAt).format('YYYY-MM-DD HH:mm')}
                    </Table.Td>
                    <Table.Td>{backup.factoryCount}</Table.Td>
                    <Table.Td>
                      <Badge size="xs" variant="light" color="gray">
                        {REASON_LABELS[backup.reason]}
                      </Badge>
                    </Table.Td>
                    <Table.Td ta="right">
                      <Button
                        size="compact-xs"
                        color="orange"
                        variant={isConfirming ? 'filled' : 'light'}
                        leftSection={<IconRestore size={12} />}
                        disabled={!isCompatible}
                        onClick={() => {
                          if (isConfirming) void handleRestore(backup);
                          else setConfirming(backup.savedAt);
                        }}
                      >
                        {isConfirming ? 'Replace everything?' : 'Restore'}
                      </Button>
                    </Table.Td>
                  </Table.Tr>
                );
              })}
            </Table.Tbody>
          </Table>
        )}
      </Stack>
    </Modal>
  );
}

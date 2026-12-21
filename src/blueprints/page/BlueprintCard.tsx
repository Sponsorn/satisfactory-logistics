import { Badge, Button, Card, Group, Stack, Text } from '@mantine/core';
import { IconDeviceGamepad2 } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { AllFactoryItemsMap } from '@/recipes/FactoryItem';
import type { BlueprintListItem, BlueprintPreview } from '../generator/types';
import { BlueprintPreviewSvg } from './BlueprintPreviewSvg';
import { errorMessage, fetchPreview } from './blueprintApi';

const STATUS = {
  new: { label: 'Not in game', color: 'orange' },
  changed: { label: 'Differs in game', color: 'yellow' },
  exported: { label: 'In game', color: 'green' },
} as const;

export interface BlueprintCardProps {
  item: BlueprintListItem;
  canExport: boolean;
  exporting: boolean;
  onExport: () => void;
}

export function BlueprintCard({
  item,
  canExport,
  exporting,
  onExport,
}: BlueprintCardProps) {
  const [preview, setPreview] = useState<BlueprintPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const status = item.status ?? 'new';

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new file time means new content
  useEffect(() => {
    const controller = new AbortController();
    fetchPreview(item.name, 'library', null, controller.signal)
      .then(result => {
        setPreview(result);
        setError(null);
      })
      .catch((e: unknown) => {
        if (!controller.signal.aborted) setError(errorMessage(e));
      });
    return () => controller.abort();
  }, [item.name, item.modifiedMs]);

  return (
    <Card withBorder padding="md">
      <Stack gap="sm" h="100%">
        {preview && <BlueprintPreviewSvg preview={preview} title={item.name} />}
        {error && (
          <Text size="sm" c="red">
            {error}
          </Text>
        )}
        <Group justify="space-between" align="flex-start" wrap="nowrap">
          <Text fw={600}>{item.name}</Text>
          <Badge
            color={STATUS[status].color}
            variant="light"
            style={{ flexShrink: 0 }}
          >
            {STATUS[status].label}
          </Badge>
        </Group>
        {item.description && (
          <Text size="sm" c="gray.5">
            {item.description}
          </Text>
        )}
        <Text size="xs" c="gray.5">
          {item.cost
            .map(c => `${c.amount} ${AllFactoryItemsMap[c.id]?.name ?? c.id}`)
            .join(', ')}
        </Text>
        <Button
          mt="auto"
          leftSection={<IconDeviceGamepad2 size={16} />}
          disabled={!canExport || status === 'exported'}
          loading={exporting}
          onClick={onExport}
        >
          {status === 'exported' ? 'Exported' : 'Export to game'}
        </Button>
      </Stack>
    </Card>
  );
}

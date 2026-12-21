import {
  Alert,
  Button,
  Code,
  Container,
  Group,
  Loader,
  Select,
  SimpleGrid,
  Stack,
  Text,
  Title,
} from '@mantine/core';
import { useState } from 'react';
import { BlueprintCard } from './BlueprintCard';
import { BlueprintForm } from './BlueprintForm';
import classes from './Blueprints.module.css';
import { useBlueprints } from './useBlueprints';
import { useExportBlueprint } from './useExportBlueprint';

export function BlueprintsPage() {
  const [picked, setPicked] = useState<string | null>(null);
  const { list, error, refresh } = useBlueprints(picked);
  const session = list?.session ?? null;
  const { exporting, exportItems } = useExportBlueprint(session, refresh);
  const fresh = list?.library.filter(item => item.status === 'new') ?? [];

  return (
    <Container size="lg" py="xl">
      <Stack gap="lg">
        <Group justify="space-between" align="flex-end">
          <Title order={2}>Blueprints</Title>
          <Group align="flex-end">
            {list && list.sessions.length > 1 && (
              <Select
                label="Game session"
                data={list.sessions}
                value={session}
                onChange={setPicked}
                allowDeselect={false}
              />
            )}
            {fresh.length > 1 && (
              <Button
                loading={exporting}
                disabled={!session}
                onClick={() => exportItems(fresh)}
              >
                Export {fresh.length} new to game
              </Button>
            )}
          </Group>
        </Group>

        {error && (
          <Alert color="red" title="Could not read your blueprints">
            {error}
          </Alert>
        )}
        {!list && !error && <Loader />}

        {list && (
          <>
            {!session && (
              <Alert color="yellow" title="No blueprint folder found">
                Save one blueprint in the game to create the folder. Looked in{' '}
                <Code className={classes.path}>{list.gameFolder}</Code>.
              </Alert>
            )}
            <Stack gap="sm">
              <Title order={4}>Generated</Title>
              {list.library.length === 0 ? (
                <Text size="sm" c="gray.5">
                  Nothing here yet. Create one below, or ask Claude to build one
                  from your design.
                </Text>
              ) : (
                <SimpleGrid cols={{ base: 1, sm: 2, md: 3 }}>
                  {list.library.map(item => (
                    <BlueprintCard
                      key={item.name}
                      item={item}
                      canExport={session !== null}
                      exporting={exporting}
                      onExport={() => exportItems([item])}
                    />
                  ))}
                </SimpleGrid>
              )}
              <Text size="xs" c="gray.5">
                Exports go to{' '}
                <Code className={classes.path}>{list.gameFolder}</Code>. Reload
                your save afterwards to see them in the game.
              </Text>
            </Stack>
            {session && (
              <Stack gap="sm">
                <Title order={4}>Create from your design</Title>
                <BlueprintForm
                  key={session}
                  session={session}
                  sources={list.game}
                  onCreated={refresh}
                />
              </Stack>
            )}
          </>
        )}
      </Stack>
    </Container>
  );
}

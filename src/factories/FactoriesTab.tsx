import {
  Container,
  Divider,
  Group,
  SimpleGrid,
  Space,
  Stack,
  Text,
  Title,
} from '@mantine/core';
import { type ReactNode, useState } from 'react';
// import { loadFromRemote } from '../auth/sync/loadFromRemote';
import { useNavigate } from 'react-router-dom';
import { useSession } from '@/auth/authSelectors';
import { useStore } from '@/core/zustand';
import type { Factory } from '@/factories/Factory';
import { FactoriesEmptyState } from '@/factories/list/FactoriesEmptyState';
import { FactoriesKanban } from '@/factories/list/FactoriesKanban';
import { FactoryRow } from '@/factories/list/FactoryRow';
import {
  groupFactoriesByLocation,
  NO_LOCATION_LABEL,
} from '@/factories/locations/factoryLocations';
import { isFactoryVisible } from '@/factories/locations/isFactoryVisible';
import { useGameFactories } from '@/games/store/gameFactoriesSelectors';
import { FactoriesFiltersMenu } from './filters/FactoriesFiltersMenu';
import { FactoryGridCard } from './list/FactoryGridCard';

export interface IFactoriesTabProps {}

export function FactoriesTab(_props: IFactoriesTabProps) {
  const session = useSession();
  const navigate = useNavigate();

  const gameId = useStore(state => state.games.selected);
  const viewMode = useStore(state => state.factoryView.viewMode ?? 'grid');
  // Bumped only when a remote pull replaces existing local data. Used as
  // part of the spreadsheet row key so uncontrolled inputs (TextInput
  // defaultValue) remount and re-read the new value. Grid and kanban
  // re-render naturally, no remount needed there.
  const remoteSyncEpoch = useStore(
    state => state.factoryView.remoteSyncEpoch ?? 0,
  );

  const [loadingFactories, setLoadingFactories] = useState(false);

  const hasFactories = useStore(
    state =>
      Object.keys(state.games.games).length > 0 &&
      state.games.selected &&
      state.games.games[state.games.selected]?.factoriesIds.length > 0,
  );
  const factories = useGameFactories(gameId);
  const factoryView = useStore(state => state.factoryView);
  const visibleFactories = factories.filter(factory =>
    isFactoryVisible(factory, factoryView),
  );

  const renderGroups = (renderFactories: (items: Factory[]) => ReactNode) => {
    // Headings only help once locations are in use.
    if (!factories.some(factory => factory.location))
      return renderFactories(visibleFactories);
    return (
      <Stack gap="xl">
        {groupFactoriesByLocation(visibleFactories).map(group => (
          <section key={group.location ?? ''}>
            <Group gap="xs" mb="sm" align="baseline">
              <Title order={4}>{group.location ?? NO_LOCATION_LABEL}</Title>
              <Text size="sm" c="dimmed">
                {group.factories.length}
              </Text>
            </Group>
            {renderFactories(group.factories)}
          </section>
        ))}
      </Stack>
    );
  };

  return (
    <div>
      <FactoriesFiltersMenu />

      <Container size="lg" mt="lg">
        {!hasFactories && <FactoriesEmptyState />}
        {viewMode === 'spreadsheet' &&
          renderGroups(items => (
            <Stack gap="md">
              {items.map(({ id }, index) => (
                <FactoryRow
                  key={`${id}:${remoteSyncEpoch}`}
                  id={id}
                  index={index}
                />
              ))}
            </Stack>
          ))}
        {viewMode === 'grid' &&
          renderGroups(items => (
            <SimpleGrid spacing="lg" cols={3}>
              {items.map(({ id }) => (
                <FactoryGridCard key={id} id={id} />
              ))}
            </SimpleGrid>
          ))}
        {!hasFactories && <Divider mb="lg" />}
      </Container>

      {viewMode === 'kanban' && <FactoriesKanban />}
      <Space h={100} />
    </div>
  );
}

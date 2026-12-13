import {
  ActionIcon,
  Anchor,
  Badge,
  Checkbox,
  Container,
  Group,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import {
  IconChevronDown,
  IconChevronRight,
  IconSearch,
} from '@tabler/icons-react';
import { Fragment, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import RawMetrics from '@/recipes/AlternateRecipeMetrics.json';
import type {
  AlternateMetricsEntry,
  AlternateMetricsFile,
  PlanMetrics,
} from '@/recipes/alternates/AlternateMetrics';
import { AllFactoryItemsMap } from '@/recipes/FactoryItem';
import { AllFactoryRecipesMap } from '@/recipes/FactoryRecipe';
import { filterRanked } from './ownedAlternates';
import { rankAlternates } from './scoreAlternates';
import { useOwnedAlternates } from './useOwnedAlternates';

const metrics = RawMetrics as AlternateMetricsFile;
const { ranked, noBaseline, unplanned } = rankAlternates(metrics);

const itemName = (id: string) => AllFactoryItemsMap[id]?.name ?? id;
const recipeName = (id: string) => AllFactoryRecipesMap[id]?.name ?? id;

function scoreColor(score: number): string {
  if (score >= 60) return 'teal';
  if (score >= 45) return 'gray';
  return 'orange';
}

function RecipeLink({ id }: { id: string }) {
  return (
    <Anchor component={Link} to={`/codex/recipes/${id}`} size="sm">
      {recipeName(id)}
    </Anchor>
  );
}

const fmt = (n: number) =>
  n.toLocaleString(undefined, { maximumFractionDigits: 2 });

function listAmounts(amounts: Record<string, number>): string {
  const entries = Object.entries(amounts);
  if (entries.length === 0) return 'none';
  return entries.map(([id, v]) => `${itemName(id)} ${fmt(v)}`).join(', ');
}

interface ComparisonRowsProps {
  baseline: PlanMetrics;
  alternate: PlanMetrics;
}

function ComparisonTable({ baseline, alternate }: ComparisonRowsProps) {
  const rows: Array<[string, (p: PlanMetrics) => string]> = [
    ['Raw resources / min', p => listAmounts(p.resources)],
    ['Belt items / min', p => fmt(p.beltItemsPerMin)],
    ['Fluids m³ / min', p => fmt(p.pipeFluidPerMin)],
    ['Power MW', p => fmt(p.powerMW)],
    ['Machines', p => fmt(p.machines)],
    ['Recipes', p => String(p.recipeIds.length)],
    ['Byproducts / min', p => listAmounts(p.byproducts)],
  ];
  return (
    <Table withTableBorder fz="xs">
      <Table.Thead>
        <Table.Tr>
          <Table.Th />
          <Table.Th>Default chain</Table.Th>
          <Table.Th>With this alternate</Table.Th>
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {rows.map(([label, value]) => (
          <Table.Tr key={label}>
            <Table.Td>{label}</Table.Td>
            <Table.Td>{value(baseline)}</Table.Td>
            <Table.Td>{value(alternate)}</Table.Td>
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  );
}

function EntryList({
  title,
  entries,
  detail,
}: {
  title: string;
  entries: AlternateMetricsEntry[];
  detail: (e: AlternateMetricsEntry) => string;
}) {
  if (entries.length === 0) return null;
  return (
    <Stack gap="xs">
      <Title order={4}>{title}</Title>
      {entries.map(e => (
        <Group key={e.recipeId} gap="xs">
          <RecipeLink id={e.recipeId} />
          <Text size="sm" c="gray.5">
            {detail(e)}
          </Text>
        </Group>
      ))}
    </Stack>
  );
}

export function CodexAlternatesPage() {
  const [search, setSearch] = useState('');
  const [ownedOnly, setOwnedOnly] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const owned = useOwnedAlternates();

  const rows = useMemo(
    () => filterRanked(ranked, search, owned, ownedOnly),
    [search, owned, ownedOnly],
  );

  return (
    <Container size="lg" py="xl">
      <Stack gap="lg">
        <Title order={2}>Alternate recipes, ranked</Title>
        <Text size="sm" c="gray.5">
          Each alternate is compared with the default chain for the same
          product: raw resources (scarce ones count more), belt load, power and
          complexity. 50 means no better or worse than the default.
        </Text>

        <Group gap="md">
          <TextInput
            placeholder="Search recipe or product..."
            leftSection={<IconSearch size={16} />}
            value={search}
            onChange={e => setSearch(e.currentTarget.value)}
            style={{ flex: 1 }}
          />
          {owned && (
            <Checkbox
              label="Show only owned"
              checked={ownedOnly}
              onChange={e => setOwnedOnly(e.currentTarget.checked)}
              data-tutorial-id="codex-alternates-owned-filter"
            />
          )}
        </Group>

        <Table.ScrollContainer minWidth={640}>
          <Table
            striped
            highlightOnHover
            withTableBorder
            data-tutorial-id="codex-alternates-table"
          >
            <Table.Thead>
              <Table.Tr>
                <Table.Th>#</Table.Th>
                <Table.Th>Recipe</Table.Th>
                <Table.Th>Makes</Table.Th>
                <Table.Th ta="right">Score</Table.Th>
                <Table.Th>Why</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {rows.length === 0 && (
                <Table.Tr>
                  <Table.Td colSpan={5}>
                    <Text size="sm" c="gray.5">
                      {ranked.length === 0
                        ? 'No ranking data yet. Run npm run rank-alternates to generate it.'
                        : 'No alternates match.'}
                    </Text>
                  </Table.Td>
                </Table.Tr>
              )}
              {rows.map(row => {
                const { entry } = row;
                const isOpen = expanded === entry.recipeId;
                return (
                  <Fragment key={entry.recipeId}>
                    <Table.Tr
                      onClick={() =>
                        setExpanded(isOpen ? null : entry.recipeId)
                      }
                      style={{ cursor: 'pointer' }}
                    >
                      <Table.Td>
                        <Group gap={4} wrap="nowrap">
                          <ActionIcon
                            variant="subtle"
                            size="sm"
                            aria-label={`Compare ${recipeName(entry.recipeId)} with the default chain`}
                            aria-expanded={isOpen}
                            onClick={event => {
                              event.stopPropagation();
                              setExpanded(isOpen ? null : entry.recipeId);
                            }}
                          >
                            {isOpen ? (
                              <IconChevronDown size={14} />
                            ) : (
                              <IconChevronRight size={14} />
                            )}
                          </ActionIcon>
                          {ranked.indexOf(row) + 1}
                        </Group>
                      </Table.Td>
                      <Table.Td>
                        <Group gap={6} wrap="nowrap">
                          <RecipeLink id={entry.recipeId} />
                          {owned?.has(entry.recipeId) && (
                            <Badge size="xs" variant="light" color="teal">
                              owned
                            </Badge>
                          )}
                          {entry.mam && (
                            <Badge size="xs" variant="light" color="violet">
                              MAM research
                            </Badge>
                          )}
                        </Group>
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm">{itemName(entry.productId)}</Text>
                      </Table.Td>
                      <Table.Td ta="right">
                        <Badge color={scoreColor(row.score)} variant="light">
                          {row.score}
                        </Badge>
                      </Table.Td>
                      <Table.Td>
                        <Text size="xs">{row.why}</Text>
                      </Table.Td>
                    </Table.Tr>
                    {isOpen && entry.baseline && entry.alternate && (
                      <Table.Tr>
                        <Table.Td colSpan={5}>
                          <ComparisonTable
                            baseline={entry.baseline}
                            alternate={entry.alternate}
                          />
                        </Table.Td>
                      </Table.Tr>
                    )}
                  </Fragment>
                );
              })}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>

        <EntryList
          title="No other way to make this"
          entries={noBaseline}
          detail={e =>
            `Default recipes cannot make ${itemName(e.productId)}, so there is nothing to compare against.`
          }
        />
        <EntryList
          title="Could not be planned"
          entries={unplanned}
          detail={e => e.reason ?? ''}
        />

        <Text size="xs" c="gray.5">
          Ranking assumes default game settings. Generated{' '}
          {new Date(metrics.generatedAt).toLocaleDateString()}.
        </Text>
      </Stack>
    </Container>
  );
}

import {
  Alert,
  Button,
  Card,
  Group,
  NumberInput,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import { useEffect, useMemo, useState } from 'react';
import type { BlueprintListItem, GeneratedBlueprint } from '../generator/types';
import { BlueprintPreviewSvg } from './BlueprintPreviewSvg';
import classes from './Blueprints.module.css';
import { errorMessage, generate } from './blueprintApi';
import {
  DEFAULT_SHAPE,
  type ShapeForm,
  type ShapeKind,
  suggestName,
  type TurnDirection,
  toSpec,
} from './shapes';

export interface BlueprintFormProps {
  session: string;
  sources: BlueprintListItem[];
  onCreated: () => void;
}

interface FieldConfig {
  field: 'angle' | 'radius' | 'length' | 'shift' | 'rise';
  label: string;
  suffix: string;
  min?: number;
  max?: number;
  description?: string;
}

const RADIUS: FieldConfig = {
  field: 'radius',
  label: 'Radius',
  suffix: ' m',
  min: 1,
  description: 'To the middle of the design',
};

const FIELDS: Record<ShapeKind, FieldConfig[]> = {
  straight: [{ field: 'length', label: 'Length', suffix: ' m', min: 1 }],
  curve: [
    { field: 'angle', label: 'Angle', suffix: '°', min: 1, max: 360 },
    RADIUS,
  ],
  's-bend': [
    { field: 'shift', label: 'Sideways shift', suffix: ' m', min: 1 },
    RADIUS,
  ],
};

const RISE: FieldConfig = {
  field: 'rise',
  label: 'Rise',
  suffix: ' m',
  description: 'Negative goes down. Both ends stay level.',
};

export function BlueprintForm({
  session,
  sources,
  onCreated,
}: BlueprintFormProps) {
  const usable = sources.filter(s => !s.sourceProblem);
  const [picked, setPicked] = useState<string | null>(null);
  const [shape, setShape] = useState<ShapeForm>(DEFAULT_SHAPE);
  const [customName, setCustomName] = useState<string | null>(null);
  const [result, setResult] = useState<GeneratedBlueprint | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const source = (usable.find(s => s.name === picked) ?? usable[0])?.name ?? '';
  const name = customName ?? suggestName(source, shape);
  const draft = useMemo(
    () => ({ source, shape, session }),
    [source, shape, session],
  );
  const [settled] = useDebouncedValue(draft, 250);

  useEffect(() => {
    if (!settled.source) return;
    const controller = new AbortController();
    const load = async () => {
      try {
        const next = await generate(
          {
            source: settled.source,
            session: settled.session,
            name: 'Preview',
            spec: toSpec(settled.shape),
            save: false,
          },
          controller.signal,
        );
        setResult(next);
        setError(null);
      } catch (e: unknown) {
        if (controller.signal.aborted) return;
        setResult(null);
        setError(errorMessage(e));
      }
    };
    void load();
    return () => controller.abort();
  }, [settled]);

  if (!source) {
    return (
      <Text c="gray.5" size="sm">
        Save a straight, level blueprint in the game first. New ones are built
        from it.
      </Text>
    );
  }

  const create = async () => {
    setSaving(true);
    try {
      await generate({
        source,
        session,
        name,
        spec: toSpec(shape),
        save: true,
      });
      notifications.show({
        title: 'Blueprint created',
        message: `${name} is ready to export.`,
        color: 'green',
      });
      setCustomName(null);
      onCreated();
    } catch (e: unknown) {
      notifications.show({
        title: 'Could not create the blueprint',
        message: errorMessage(e),
        color: 'red',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card withBorder padding="md">
      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="lg">
        <Stack gap="sm">
          <Select
            label="Design"
            description="A straight, level blueprint you saved in the game"
            data={usable.map(s => s.name)}
            value={source}
            onChange={setPicked}
            allowDeselect={false}
            data-tutorial-id="blueprints-source"
          />
          <SegmentedControl
            aria-label="Shape"
            data={[
              { value: 'curve', label: 'Curve' },
              { value: 'straight', label: 'Straight' },
              { value: 's-bend', label: 'S-bend' },
            ]}
            value={shape.kind}
            onChange={kind => setShape({ ...shape, kind: kind as ShapeKind })}
          />
          {shape.kind !== 'straight' && (
            <SegmentedControl
              aria-label="Direction"
              data={[
                { value: 'left', label: 'Left' },
                { value: 'right', label: 'Right' },
              ]}
              value={shape.direction}
              onChange={direction =>
                setShape({ ...shape, direction: direction as TurnDirection })
              }
            />
          )}
          <Group grow align="flex-start">
            {[...FIELDS[shape.kind], RISE].map(({ field, ...input }) => (
              <NumberInput
                key={field}
                {...input}
                inputWrapperOrder={['label', 'input', 'description']}
                value={shape[field]}
                onChange={value => {
                  if (typeof value === 'number') {
                    setShape({ ...shape, [field]: value });
                  }
                }}
              />
            ))}
          </Group>
          <TextInput
            label="Name"
            value={name}
            onChange={e => setCustomName(e.currentTarget.value)}
          />
          <Button
            onClick={create}
            loading={saving}
            disabled={error !== null || !name.trim()}
            data-tutorial-id="blueprints-create"
          >
            Create blueprint
          </Button>
        </Stack>
        <Stack gap="sm" className={classes.formPreview}>
          {result && (
            <BlueprintPreviewSvg preview={result.preview} title="Preview" />
          )}
          {error && (
            <Alert color="red" title="This shape does not work">
              {error}
            </Alert>
          )}
          {result?.warnings.map(warning => (
            <Alert key={warning} color="yellow">
              {warning}
            </Alert>
          ))}
          <Text size="xs" c="gray.5">
            Seen from above. The dashed square is the designer area.
          </Text>
        </Stack>
      </SimpleGrid>
    </Card>
  );
}

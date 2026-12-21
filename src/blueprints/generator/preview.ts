import { boundsOf, trackLine } from './geometry';
import { classOf, footprintCorners, isTrack, pieceInfo } from './pieces';
import type {
  BlueprintData,
  BlueprintPreview,
  BlueprintSummary,
} from './types';

const meters = (cm: number) => Math.round(cm) / 100;

export function previewBlueprint(blueprint: BlueprintData): BlueprintPreview {
  const entities = blueprint.objects.filter(o => o.transform);
  const b = boundsOf(entities);
  const { x, y } = blueprint.header.designerDimension;
  return {
    pieces: entities
      .filter(o => !isTrack(o))
      .sort((p, q) => p.transform!.translation.z - q.transform!.translation.z)
      .map(o => {
        const { translation: t, rotation } = o.transform!;
        const size = pieceInfo(classOf(o)).size ?? [100, 100];
        return {
          points: footprintCorners(classOf(o), rotation).map(
            ([px, py]): [number, number] => [
              meters(t.x + px),
              meters(t.y + py),
            ],
          ),
          kind: Math.min(...size) > 100 ? 'wide' : 'thin',
        };
      }),
    tracks: entities
      .filter(isTrack)
      .map(o =>
        trackLine(o).map(([px, py]): [number, number] => [
          meters(px),
          meters(py),
        ]),
      ),
    bounds: {
      minX: meters(b.minX),
      minY: meters(b.minY),
      maxX: meters(b.maxX),
      maxY: meters(b.maxY),
    },
    designer: { x: x * 8, y: y * 8 },
  };
}

export function summarizeBlueprint(blueprint: BlueprintData): BlueprintSummary {
  const counts = new Map<string, number>();
  for (const o of blueprint.objects) {
    if (!o.transform) continue;
    const { name } = pieceInfo(classOf(o));
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return {
    name: blueprint.name,
    description: blueprint.config.description,
    pieces: [...counts].map(([name, count]) => ({ name, count })),
    cost: blueprint.header.itemCosts.map(([ref, amount]) => ({
      id: ref.pathName.split('.').pop() ?? '',
      amount,
    })),
  };
}

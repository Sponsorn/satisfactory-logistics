import type { Properties, SaveObjectLike } from './saveObjects';

export const num = (value: number) => ({ value });
/** Matches the parser: `value` is always false and the real value sits in the tag flags. */
export const boolTag = (actual: boolean) => ({ value: false, flags: actual ? 0x10 : 0 });
export const ref = (tail: string) => ({ value: { pathName: `/Game/X/${tail}.${tail}` } });

export function saveObject(
  classId: string,
  properties: Properties = {},
  overrides: Partial<SaveObjectLike> = {},
): SaveObjectLike {
  const name = classId.replace(/_C$/, '');
  return {
    typePath: `/Game/FactoryGame/Buildable/Factory/${name}/${name}.${classId}`,
    instanceName: `Persistent_Level:PersistentLevel.${classId}_1`,
    transform: { translation: { x: 0, y: 0, z: 0 } },
    properties,
    ...overrides,
  };
}

/** Productivity fields for a full 300 s window. */
export const uptime = (fraction: number): Properties => ({
  mLastProductivityMeasurementProduceDuration: num(300 * fraction),
  mLastProductivityMeasurementDuration: num(300),
});

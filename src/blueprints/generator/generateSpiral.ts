import { analyzeSource } from './analyzeSource';
import { scaleCosts } from './costs';
import { multiply, pitchQuat, rad, rotate, yawQuat } from './math';
import { BlueprintPath } from './path';
import { classOf, pieceInfo } from './pieces';
import { LEVEL, layTrack } from './tracks';
import type {
  BlueprintData,
  BlueprintObject,
  BlueprintSpec,
  Quat,
  Vec3,
} from './types';

export type SpiralSection = 'bottom' | 'middle' | 'top';

const INNER_RADIUS_M = 24;
/** Climb of a full turn. 12 m was too low for a locomotive's pantograph. */
const TURN_RISE_M = 20;
/**
 * Rail height above the pillar where sections meet. With the 1 m clearance the
 * game adds, a section placed under another is off by whole 1 m nudges.
 */
const JOINT_RAIL_M = 2;
/** Rail height at the outer ends, 1 m above a straight's to match its grid. */
const BOTTOM_START_M = 1.4;
const TOP_END_M = 17.4;
const BOTTOM_PILLAR_M = 16;
/** Climb of each section. Bottom and top level out, so they climb less. */
const RISE_M: Record<SpiralSection, number> = {
  bottom: BOTTOM_PILLAR_M + JOINT_RAIL_M - BOTTOM_START_M,
  middle: TURN_RISE_M,
  top: TOP_END_M - JOINT_RAIL_M,
};
const BEAM_COUNT = 8;
/** From the rail to the middle of a beam. Ends inside the support. */
const BEAM_DROP_CM = 60;
const BEAM_OVERLAP_CM = 50;
const BEAM_PIECE_CM = 400;
/** Supports are two 8 m wide pieces side by side, 1 m thick. */
const SUPPORT_HALF_CM = 800;
const TRACK_HALF_CM = 300;

const CONCRETE = '/Game/FactoryGame/Buildable/Building/Foundation/ConcreteSet/';
const ASPHALT = '/Game/FactoryGame/Buildable/Building/Foundation/AsphaltSet/';
const BEAMS = '/Game/FactoryGame/Prototype/Buildable/Beams/';
const CONCRETE_SWATCH =
  '/Game/FactoryGame/Buildable/-Shared/Customization/Swatches/SwatchDesc_Concrete.SwatchDesc_Concrete_C';
const ITEM_PATHS: Record<string, string> = {
  Desc_Cement_C:
    '/Game/FactoryGame/Resource/Parts/Cement/Desc_Cement.Desc_Cement_C',
  Desc_SteelPlate_C:
    '/Game/FactoryGame/Resource/Parts/SteelPlate/Desc_SteelPlate.Desc_SteelPlate_C',
};

const PILLAR_LAYER_CM = 400;
/** The top's pillar is taller than its climb, to hold the last beams. */
const PILLAR_LAYERS: Record<SpiralSection, number> = {
  bottom: BOTTOM_PILLAR_M / 4,
  middle: TURN_RISE_M / 4,
  top: TURN_RISE_M / 4,
};

const assetPath = (folder: string, name: string) =>
  `${folder}${name}.${name}_C`;

/**
 * Builds one full turn of a spiral around a pillar. Sections stack: each one
 * stands on the pillar below and continues its track.
 */
export function generateSpiral(
  source: BlueprintData,
  name: string,
  section: SpiralSection,
  turn: 'left' | 'right',
): { blueprint: BlueprintData; warnings: string[] } {
  const design = analyzeSource(source);
  if (design.tracks.length === 0) throw new Error('A spiral needs track');
  const widest = Math.max(...design.tracks.map(t => Math.abs(t.offset)));
  if (widest + TRACK_HALF_CM > SUPPORT_HALF_CM) {
    throw new Error('Spirals need tracks at most 10 m apart');
  }
  const template = design.rows[0]?.template;
  if (!template) throw new Error('A spiral needs a design with a floor');
  const radius = INNER_RADIUS_M + widest / 100;
  const path = new BlueprintPath(spiralSpec(section, turn, radius));
  const [part] = path.parts;
  const startZ = (section === 'bottom' ? BOTTOM_START_M : JOINT_RAIL_M) * 100;
  // The path starts at the origin; this puts the pillar there instead.
  const shiftY = (turn === 'left' ? 1 : -1) * radius * 100;

  let nextId = 2147000000;
  const instanceName = (o: BlueprintObject) =>
    `${LEVEL}:PersistentLevel.${classOf(o)}_${nextId--}`;

  const added: BlueprintObject[] = [];
  const add = (
    folder: string,
    piece: string,
    translation: Vec3,
    rotation: Quat,
    concrete: boolean,
  ) => {
    const o = structuredClone(template);
    o.typePath = assetPath(folder, `Build_${piece}`);
    o.instanceName = instanceName(o);
    o.properties.mBuiltWithRecipe.value.pathName = assetPath(
      folder,
      `Recipe_${piece}`,
    );
    const swatch =
      o.properties.mCustomizationData?.value.properties.SwatchDesc?.value;
    if (concrete && swatch) swatch.pathName = CONCRETE_SWATCH;
    o.transform = { rotation, translation, scale3d: { x: 1, y: 1, z: 1 } };
    added.push(o);
    return o;
  };

  for (let layer = 0; layer < PILLAR_LAYERS[section]; layer++) {
    const middle = (layer + 0.5) * PILLAR_LAYER_CM;
    for (const quarter of [0, 1, 2, 3]) {
      const facing = yawQuat(rad(90 * quarter));
      const corner = rotate(facing, { x: 200, y: 200, z: middle });
      add(
        ASPHALT,
        'QuarterPipeMiddleOutCorner_Asphalt_4x4',
        corner,
        facing,
        true,
      );
    }
  }

  const reach = radius * 100 - SUPPORT_HALF_CM + BEAM_OVERLAP_CM;
  for (let i = 0; i <= BEAM_COUNT; i++) {
    // The next section brings its own support for the joint.
    if (i === BEAM_COUNT && section !== 'top') break;
    const p = path.at(part, i / BEAM_COUNT, 0);
    const railZ = startZ + p.z;
    const outward = Math.atan2(p.y + shiftY, p.x);
    const beam = add(
      BEAMS,
      'Beam_Painted',
      { x: 0, y: 0, z: railZ - BEAM_DROP_CM },
      yawQuat(outward),
      false,
    );
    beam.properties.mLength = {
      type: 'FloatProperty',
      name: 'mLength',
      propertyTagType: { name: 'FloatProperty', children: [] },
      value: reach,
    };
    const tilt = multiply(yawQuat(p.heading), pitchQuat(p.pitch));
    for (const side of [-1, 1]) {
      const below = rotate(tilt, {
        x: 0,
        y: (side * SUPPORT_HALF_CM) / 2,
        z: -51,
      });
      add(
        CONCRETE,
        'QuarterPipeMiddle_Concrete_8x1',
        { x: p.x + below.x, y: p.y + shiftY + below.y, z: railZ + below.z },
        tilt,
        true,
      );
    }
  }

  const pieces: BlueprintObject[] = [];
  const connections: BlueprintObject[] = [];
  for (const track of design.tracks) {
    const lifted = { ...track, z: track.z - design.tracks[0].z + startZ };
    const laid = layTrack(lifted, path, instanceName);
    for (const o of laid.pieces) o.transform!.translation.y += shiftY;
    pieces.push(...laid.pieces);
    connections.push(...laid.connections);
  }

  const blueprint: BlueprintData = {
    ...structuredClone({ ...source, objects: [] }),
    name,
    objects: [...added, ...pieces, ...connections],
  };
  blueprint.config.description =
    `Spiral ${section}, ${turn} turn going up, climbs ${Math.round(path.rise) / 100} m. Made from ${source.name}`.replace(
      /[^\x20-\x7e]/g,
      '',
    );
  blueprint.header.designerDimension = { x: 6, y: 6, z: 6 };
  blueprint.header.itemCosts = totalCosts(source, pieces, added);
  const recipes = blueprint.header.recipeReferences as { pathName: string }[];
  for (const o of added) {
    const recipe = o.properties.mBuiltWithRecipe.value;
    if (!recipes.some(r => r.pathName === recipe.pathName)) {
      recipes.push({ ...recipe });
    }
  }

  return {
    blueprint,
    warnings: [
      ...design.warnings,
      'Larger than the 48 m designer. Place it from the build menu, because the Blueprint Designer may not open it.',
    ],
  };
}

function spiralSpec(
  section: SpiralSection,
  turn: 'left' | 'right',
  radius: number,
): BlueprintSpec {
  // An eased stretch climbs half as much as an even one.
  const easedShare = (2 * (TURN_RISE_M - RISE_M[section])) / TURN_RISE_M;
  return {
    segments: [{ angle: turn === 'left' ? -360 : 360, radius }],
    rise: RISE_M[section],
    ease: 2 * Math.PI * radius * easedShare,
    level: ({ bottom: 'start', middle: 'none', top: 'end' } as const)[section],
  };
}

function totalCosts(
  source: BlueprintData,
  repeated: BlueprintObject[],
  added: BlueprintObject[],
): BlueprintData['header']['itemCosts'] {
  const costs = scaleCosts(source, repeated);
  for (const o of added) {
    const length = o.properties.mLength?.value ?? BEAM_PIECE_CM;
    const times = Math.ceil(length / BEAM_PIECE_CM);
    for (const [id, n] of Object.entries(pieceInfo(classOf(o)).cost ?? {})) {
      const known = costs.find(([ref]) => ref.pathName.endsWith(`.${id}`));
      if (known) known[1] += n * times;
      else costs.push([{ levelName: '', pathName: ITEM_PATHS[id] }, n * times]);
    }
  }
  return costs;
}

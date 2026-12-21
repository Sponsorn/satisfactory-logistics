/** Lengths are meters unless a name says otherwise. Game files use centimeters. */
export type PathSegment =
  | { length: number }
  /** Positive angles turn right, negative turn left. */
  | { angle: number; radius: number };

export interface BlueprintSpec {
  segments: PathSegment[];
  /** Height gained over the whole path. Negative goes down. */
  rise?: number;
  /** Length at each end where the slope builds up, even in between. Defaults to the whole path. */
  ease?: number;
  /** Which ends are level when `ease` is set. The others keep the full slope. */
  level?: 'both' | 'start' | 'end' | 'none';
  /** Side of the Blueprint Designer to fit. Defaults to the source's. */
  designer?: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat extends Vec3 {
  w: number;
}

export interface BlueprintRef {
  levelName: string;
  pathName: string;
}

/** The parts of the save parser's objects this module reads or writes. */
export interface BlueprintObject {
  typePath: string;
  instanceName: string;
  parentEntityName: string;
  properties: Record<string, any>;
  components?: BlueprintRef[];
  transform?: { rotation: Quat; translation: Vec3; scale3d: Vec3 };
  [key: string]: unknown;
}

export interface BlueprintData {
  name: string;
  header: {
    designerDimension: Vec3;
    itemCosts: [BlueprintRef, number][];
    [key: string]: unknown;
  };
  config: { description: string; [key: string]: unknown };
  objects: BlueprintObject[];
  [key: string]: unknown;
}

export interface BlueprintPreview {
  /** Top-down outlines in meters, lowest first. */
  pieces: { points: [number, number][]; kind: 'wide' | 'thin' }[];
  tracks: [number, number][][];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  /** Size of the Blueprint Designer the source was made in. */
  designer: { x: number; y: number };
}

export interface BlueprintSummary {
  name: string;
  description: string;
  pieces: { name: string; count: number }[];
  cost: { id: string; amount: number }[];
}

/** `game` is the save folder, `library` holds generated blueprints. */
export type BlueprintPlace = 'game' | 'library';

export interface BlueprintListItem extends BlueprintSummary {
  modifiedMs: number;
  /** Why it can't be used as a source, if it can't. */
  sourceProblem?: string;
  /** Library only: how it compares with the game folder. */
  status?: 'new' | 'exported' | 'changed';
}

export interface BlueprintList {
  sessions: string[];
  session: string | null;
  gameFolder: string;
  game: BlueprintListItem[];
  library: BlueprintListItem[];
}

export interface GeneratedBlueprint {
  saved: boolean;
  warnings: string[];
  summary: BlueprintSummary;
  preview: BlueprintPreview;
}

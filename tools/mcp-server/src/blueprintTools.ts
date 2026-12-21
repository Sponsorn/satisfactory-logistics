import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  createBlueprint,
  createSpiral,
  exportBlueprint,
  listBlueprints,
} from './blueprintFiles';
import { appUrl } from './bridge';

interface ToolResult {
  [key: string]: unknown;
  content: { type: 'text'; text: string }[];
  isError?: boolean;
}

function respond(run: () => unknown): ToolResult {
  try {
    const text = JSON.stringify(run(), null, 2);
    return { content: [{ type: 'text', text }] };
  } catch (error: unknown) {
    const text = error instanceof Error ? error.message : String(error);
    return { content: [{ type: 'text', text }], isError: true };
  }
}

const session = z
  .string()
  .optional()
  .describe('Game session folder. Defaults to the most recently used one.');

const straight = z.strictObject({
  length: z.number().positive().describe('Straight, meters'),
});

const arc = z.strictObject({
  angle: z
    .number()
    .min(-360)
    .max(360)
    .describe('Degrees. Positive turns right, negative turns left'),
  radius: z
    .number()
    .positive()
    .describe(
      'Meters to the middle of the design. Keep the innermost track at 16 or more. Multiples of 4 stay on the foundation grid after 90 degree turns.',
    ),
});

export function registerBlueprintTools(server: McpServer): void {
  server.registerTool(
    'list_blueprints',
    {
      title: 'List blueprints',
      description:
        "Lists the player's in-game blueprints and the generated ones in the planner's library, with piece counts and costs. An in-game blueprint without sourceProblem can be the source for generate_blueprint.",
      inputSchema: { session },
    },
    async args => respond(() => listBlueprints(args.session)),
  );

  server.registerTool(
    'generate_blueprint',
    {
      title: 'Generate a blueprint from a design',
      description:
        "Runs one of the player's straight, level blueprints (track, road, walkway, wall) along a new path: longer straights, curves, S-bends, slopes, spirals or any chain of them. Track stays connected. Saves the result to the planner's Blueprints page, not to the game: the player exports it there, or use export_blueprint when they ask. Belts, pipes, wires and machines are left out. Junctions are not supported. Relay every warning to the player.",
      inputSchema: {
        source: z.string().describe('Name of the in-game blueprint to build from'),
        name: z.string().describe('Name for the new blueprint'),
        segments: z
          .array(z.union([straight, arc]))
          .min(1)
          .max(50)
          .describe('The path in travel order'),
        rise: z
          .number()
          .optional()
          .describe(
            'Meters gained over the whole path, negative for down. Eases in and out so both ends are level.',
          ),
        ease: z
          .number()
          .positive()
          .optional()
          .describe(
            'Meters at each end where the slope builds up, with an even climb in between. At most half the path. Use it for spirals, so every turn gets the same headroom. Without it the middle is steepest.',
          ),
        designer: z
          .union([z.literal(32), z.literal(40), z.literal(48)])
          .optional()
          .describe(
            'Blueprint Designer side in meters: 32 for Mk.1, 40 for Mk.2, 48 for Mk.3. Defaults to the one the source was made in.',
          ),
        session,
        overwrite: z
          .boolean()
          .optional()
          .describe('Replace a generated blueprint with the same name'),
      },
    },
    async ({ segments, rise, ease, designer, ...options }) =>
      respond(() => {
        const { warnings, summary, preview } = createBlueprint({
          ...options,
          spec: { segments, rise, ease, designer },
          save: true,
        });
        return {
          ...summary,
          warnings,
          boundsMeters: preview.bounds,
          page: new URL('/blueprints', appUrl()).href,
        };
      }),
  );

  server.registerTool(
    'generate_spiral',
    {
      title: 'Generate a stackable track spiral',
      description:
        "Makes three blueprints from a straight track design: the bottom, middle and top of a spiral around a concrete pillar. Each is a full turn and stands on the pillar of the one below, turned the same way. The track rides on beam-end supports, not on the source's floor. Bottom and top climb 32 m together, every middle adds 20 m. Stacked upwards they fit as placed; a section added under another needs 3 nudges up. Saves them to the planner's Blueprints page, not to the game. Relay every warning to the player.",
      inputSchema: {
        source: z.string().describe('Name of the in-game blueprint to build from'),
        name: z
          .string()
          .describe('Name for the set. The section is added to each name.'),
        turn: z.enum(['left', 'right']).describe('Which way it turns going up'),
        session,
        overwrite: z
          .boolean()
          .optional()
          .describe('Replace generated blueprints with the same names'),
      },
    },
    async args =>
      respond(() => ({
        sections: createSpiral(args).map(({ summary, warnings, preview }) => ({
          ...summary,
          warnings,
          boundsMeters: preview.bounds,
        })),
        page: new URL('/blueprints', appUrl()).href,
      })),
  );

  server.registerTool(
    'export_blueprint',
    {
      title: 'Export a blueprint to the game',
      description:
        "Copies a generated blueprint into the game's blueprint folder. Only use it when the player asks for that. They must reload their save to see it.",
      inputSchema: {
        name: z.string().describe('Name of the generated blueprint'),
        session,
        overwrite: z
          .boolean()
          .optional()
          .describe(
            'Replace a different in-game blueprint with the same name. Ask the player first.',
          ),
      },
    },
    async args =>
      respond(() => exportBlueprint(args.name, args.session, args.overwrite)),
  );
}

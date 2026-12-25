import './stdioGuard';

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { registerBlueprintTools } from './blueprintTools';
import { appUrl, BridgeUnavailableError, callApp } from './bridge';
import { describeRecipe, resolveRecipe, searchGameData } from './gameData';
import { clusterMachines } from './locations';
import { findResourceNodes } from './resourceNodes';
import {
  listSaves,
  loadSave,
  type ParsedSave,
  saveRoot,
  watchSaves,
} from './saves';
import {
  type PlanSpec,
  recipesFor,
  recipesFromSave,
  solvePlan,
  toSerializedFactory,
} from './solve';
import { AllFactoryRecipesMap } from '@/recipes/FactoryRecipe';

const EXPORT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'exports',
);

function text(value: unknown) {
  return {
    content: [
      {
        type: 'text' as const,
        text: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
      },
    ],
  };
}

function errorText(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return { ...text(message), isError: true };
}

const outputSchema = z.object({
  item: z
    .string()
    .describe('Item name ("Iron Plate") or id ("Desc_IronPlate_C")'),
  amount: z.number().positive().describe('Items per minute (m³/min for fluids)'),
  maximize: z
    .boolean()
    .optional()
    .describe('Produce as much as possible instead of a fixed amount'),
});

const inputSchema = z.object({
  item: z.string().describe('Item name or id fed into the factory'),
  amount: z.number().positive().describe('Per minute'),
  constraint: z
    .enum(['input', 'exact', 'max'])
    .optional()
    .describe(
      'input (default): use at least this, world resources may top up. exact: use exactly this. max: use at most this.',
    ),
});

const planShape = {
  outputs: z.array(outputSchema).min(1).describe('What the factory must produce'),
  inputs: z
    .array(inputSchema)
    .optional()
    .describe('Items delivered from elsewhere (other factories, trains)'),
  recipe_source: z
    .enum(['auto', 'save', 'default', 'all'])
    .optional()
    .describe(
      'Which recipes the solver may use. auto (default): unlocked recipes from the newest save if one exists, else the base recipe set. save: the save named by `save`. default: base recipes, no alternates. all: every recipe including all alternates.',
    ),
  save: z
    .string()
    .optional()
    .describe('Save name, part of a name, or path. Defaults to the newest save.'),
  include_recipes: z
    .array(z.string())
    .optional()
    .describe('Extra recipes to allow, by name or id'),
  exclude_recipes: z
    .array(z.string())
    .optional()
    .describe('Recipes to forbid, by name or id'),
  objective: z
    .enum(['minimize_resources', 'minimize_power', 'minimize_area'])
    .optional(),
  resource_limits: z
    .array(z.object({ item: z.string(), max: z.number().nonnegative() }))
    .optional()
    .describe('Caps on raw resources per minute, e.g. Iron Ore max 240'),
  blocked_resources: z
    .array(z.string())
    .optional()
    .describe('Raw resources the plan must not use'),
};

type PlanArgs = z.infer<z.ZodObject<typeof planShape>>;

async function buildSpec(
  args: PlanArgs,
): Promise<{ spec: PlanSpec; recipeSourceUsed: string }> {
  const source = args.recipe_source ?? 'auto';
  let allowedRecipes: string[];
  let recipeSourceUsed: string;
  if (source === 'default' || source === 'all') {
    allowedRecipes = recipesFor(source);
    recipeSourceUsed = source;
  } else {
    try {
      const save = await loadSave(args.save);
      allowedRecipes = recipesFromSave(save.inspect.availableRecipes);
      recipeSourceUsed = `save "${save.file.name}" (session ${save.sessionName}, saved ${save.file.modified})`;
    } catch (error) {
      if (source === 'save') throw error;
      allowedRecipes = recipesFor('default');
      recipeSourceUsed = 'default (no save found)';
    }
  }
  return {
    spec: {
      outputs: args.outputs,
      inputs: args.inputs,
      allowedRecipes,
      includeRecipes: args.include_recipes,
      excludeRecipes: args.exclude_recipes,
      objective: args.objective,
      resourceLimits: args.resource_limits,
      blockedResources: args.blocked_resources,
    },
    recipeSourceUsed,
  };
}

function describeSave(save: ParsedSave, detail: boolean) {
  const alternates = save.inspect.availableRecipes
    .map(id => AllFactoryRecipesMap[id])
    .filter(r => r?.name.startsWith('Alternate'))
    .map(r => r.name.replace(/^Alternate:\s*/, ''))
    .sort();
  return {
    file: save.file.name,
    path: save.file.path,
    modified: save.file.modified,
    sessionName: save.sessionName,
    playHours: save.playHours,
    unlockedRecipeCount: save.inspect.availableRecipes.length,
    unlockedAlternates: alternates,
    usedResourceNodes: save.inspect.usedNodeIds.length,
    buildingCounts: detail ? save.buildingCounts : undefined,
    production: detail ? save.production : undefined,
    extraction: detail ? save.extraction : undefined,
    productionNote: detail
      ? 'nominalOutputPerMin is every machine running nonstop at its clock speed and somersloop boost. estimatedOutputPerMin multiplies that by the uptime the game measured over its last window (about 5 minutes) before the save. uptimePercent covers only measured, unpaused machines. Paused machines and machines with no history count as zero output. noHistory means nothing was measured, not that the machine was switched off; notOnPowerGrid counts machines with no power connection.'
      : undefined,
    parsedAt: save.parsedAt,
  };
}

const server = new McpServer({
  name: 'satisfactory-logistics',
  version: '0.1.0',
});

server.registerTool(
  'get_status',
  {
    title: 'Planner and save status',
    description:
      'Shows whether the planner app is open, which game is selected, and the newest save file. Call this first when unsure what is available.',
    inputSchema: {},
  },
  async () => {
    const status: Record<string, unknown> = { appUrl: appUrl(), saveFolder: saveRoot() };
    try {
      status.app = await callApp('status');
    } catch (error) {
      status.app = { connected: false, reason: (error as Error).message };
    }
    const newest = listSaves()[0];
    status.newestSave = newest ?? null;
    return text(status);
  },
);

server.registerTool(
  'list_saves',
  {
    title: 'List save files',
    description:
      'Lists Satisfactory save files, newest first. Autosaves rotate through <session>_autosave_0..2.',
    inputSchema: {
      filter: z.string().optional().describe('Only names containing this text'),
      limit: z.number().int().positive().optional(),
    },
  },
  async ({ filter, limit }) => text(listSaves(filter).slice(0, limit ?? 20)),
);

server.registerTool(
  'read_save',
  {
    title: 'Read a save file',
    description:
      'Parses a save (the newest by default) and returns the session, unlocked alternate recipes, building counts, and production and extraction lines with nominal output, measured uptime, estimated actual output and machine states (running, idle, paused, noHistory). Results are cached until the file changes.',
    inputSchema: {
      save: z.string().optional().describe('Save name, part of a name, or path'),
      detail: z
        .boolean()
        .optional()
        .describe('Include building counts and production lines (default true)'),
    },
  },
  async ({ save, detail }) => {
    try {
      return text(describeSave(await loadSave(save), detail !== false));
    } catch (error) {
      return errorText(error);
    }
  },
);

server.registerTool(
  'locate_buildings',
  {
    title: 'Locate buildings in a save',
    description:
      'Returns where buildings stand in the world, from a save (the newest by default). By default groups nearby buildings into areas with their center, bounds and recipes; set list_machines for one entry per building, with state, uptime and estimated output for production machines. Coordinates are game world meters, z is height. Belts, pipes and railways are placed at their start point.',
    inputSchema: {
      save: z.string().optional().describe('Save name, part of a name, or path'),
      category: z
        .enum([
          'production',
          'power',
          'power_network',
          'storage',
          'logistics',
          'transport',
          'foundation',
          'decor',
          'other',
          'all',
        ])
        .optional()
        .describe(
          'Which buildings to include. production (default): manufacturers and extractors. power: generators and batteries. power_network: poles, wall outlets, towers. storage: containers. logistics: belts, lifts, splitters, mergers, pipes, pumps. transport: train stations, freight platforms, railways, truck stations, drone ports, vehicles. foundation: foundations, walls, ramps, roofs. decor: signs, lights. all: everything.',
        ),
      building: z
        .string()
        .optional()
        .describe('Only buildings whose name contains this text, e.g. "Smelter"'),
      recipe: z
        .string()
        .optional()
        .describe('Only machines whose recipe, product or extracted resource contains this text'),
      area_radius_m: z
        .number()
        .positive()
        .optional()
        .describe('Machines closer than this (meters, horizontally) share an area. Default 100'),
      list_machines: z
        .boolean()
        .optional()
        .describe('Return each machine instead of grouped areas (default false)'),
      limit: z.number().int().positive().optional().describe('Most entries to return (default 100)'),
    },
  },
  async ({ save, category, building, recipe, area_radius_m, list_machines, limit }) => {
    try {
      const parsed = await loadSave(save);
      const wantCategory = category ?? 'production';
      const buildingNeedle = building?.toLowerCase();
      const recipeNeedle = recipe?.toLowerCase();
      const machines = parsed.machines.filter(
        m =>
          (wantCategory === 'all' || m.category === wantCategory) &&
          (!buildingNeedle || m.building.toLowerCase().includes(buildingNeedle)) &&
          (!recipeNeedle ||
            m.recipe?.toLowerCase().includes(recipeNeedle) ||
            m.product?.toLowerCase().includes(recipeNeedle)),
      );
      const max = limit ?? 100;
      const header = {
        file: parsed.file.name,
        modified: parsed.file.modified,
        units: 'meters',
        matchingMachines: machines.length,
      };
      if (list_machines) {
        return text({ ...header, truncated: machines.length > max, machines: machines.slice(0, max) });
      }
      const radius = area_radius_m ?? 100;
      const areas = clusterMachines(machines, radius);
      return text({
        ...header,
        areaRadiusM: radius,
        areaCount: areas.length,
        truncated: areas.length > max,
        areas: areas.slice(0, max),
      });
    } catch (error) {
      return errorText(error);
    }
  },
);

server.registerTool(
  'read_power',
  {
    title: 'Power capacity and load in a save',
    description:
      'Summarizes power from a save (the newest by default): generator capacity by type including modded generators and the Alien Power Augmenter, load if every machine ran, and average load weighted by measured uptime. Lists generators whose output is unknown, and the assumptions behind the numbers. All values are MW.',
    inputSchema: {
      save: z.string().optional().describe('Save name, part of a name, or path'),
    },
  },
  async ({ save }) => {
    try {
      const parsed = await loadSave(save);
      return text({
        file: parsed.file.name,
        modified: parsed.file.modified,
        units: 'MW',
        ...parsed.power,
      });
    } catch (error) {
      return errorText(error);
    }
  },
);

server.registerTool(
  'find_resource_nodes',
  {
    title: 'Find free resource nodes',
    description:
      'Finds resource nodes near a point, nearest first, and marks each as free or in use according to a save (the newest by default). Used nodes name the building on them with its clock and state. Coordinates and distances are game world meters, z is height, and distance is horizontal.',
    inputSchema: {
      resource: z
        .string()
        .min(1)
        .describe('Resource name or id, e.g. "Sulfur", "Crude Oil", "Geyser"'),
      x: z.number().describe('Search point, world meters (as returned by locate_buildings)'),
      y: z.number().describe('Search point, world meters'),
      purity: z
        .array(z.enum(['impure', 'normal', 'pure']))
        .min(1)
        .optional()
        .describe('Only these purities (default all)'),
      max_distance_m: z.number().positive().optional().describe('Default: no limit'),
      status: z.enum(['free', 'used', 'any']).optional().describe('Default any'),
      node_types: z
        .array(z.enum(['node', 'deposit', 'frackingCore', 'frackingSatellite', 'geyser']))
        .min(1)
        .optional()
        .describe(
          'Default: node, frackingSatellite (needs a resource well pressurizer) and geyser. deposit is a small rock for the portable miner; frackingCore is where the pressurizer goes.',
        ),
      save: z.string().optional().describe('Save name, part of a name, or path'),
      limit: z.number().int().positive().optional().describe('Most nodes to return (default 20)'),
    },
  },
  async ({ resource, x, y, purity, max_distance_m, status, node_types, save, limit }) => {
    try {
      const parsed = await loadSave(save);
      const { matching, nodes } = findResourceNodes(
        {
          resource,
          near: { x, y },
          purities: purity,
          maxDistanceM: max_distance_m,
          status,
          nodeTypes: node_types,
          limit,
        },
        parsed.context,
        parsed.nodeOccupants,
      );
      return text({
        file: parsed.file.name,
        modified: parsed.file.modified,
        units: 'meters',
        matchingNodes: matching,
        truncated: matching > nodes.length,
        nodes,
      });
    } catch (error) {
      return errorText(error);
    }
  },
);

server.registerTool(
  'search_game_data',
  {
    title: 'Search items and recipes',
    description:
      'Finds items and recipes by name, with per-minute rates and the building each recipe uses. Use it to check names before solving.',
    inputSchema: {
      query: z.string().min(1),
      kind: z.enum(['item', 'recipe', 'both']).optional(),
    },
  },
  async ({ query, kind }) => text(searchGameData(query, kind ?? 'both')),
);

server.registerTool(
  'get_recipe',
  {
    title: 'Recipe details',
    description: 'Returns one recipe by name or id.',
    inputSchema: { recipe: z.string() },
  },
  async ({ recipe }) => {
    try {
      return text(describeRecipe(resolveRecipe(recipe)));
    } catch (error) {
      return errorText(error);
    }
  },
);

server.registerTool(
  'solve_production',
  {
    title: 'Solve a production chain',
    description:
      "Runs the planner's own LP solver and returns machines, building counts, raw resources and power. Does not change the app. By default it only uses recipes unlocked in the newest save.",
    inputSchema: planShape,
  },
  async args => {
    try {
      const { spec, recipeSourceUsed } = await buildSpec(args);
      const { summary } = await solvePlan(spec);
      return text({ recipeSource: recipeSourceUsed, ...summary });
    } catch (error) {
      return errorText(error);
    }
  },
);

server.registerTool(
  'create_factory',
  {
    title: 'Create a factory in the planner',
    description:
      'Solves the plan and, if feasible, adds it as a factory to the selected game in the open planner tab, which then shows its flow chart. If the app is not reachable, writes a factory JSON file to import by hand.',
    inputSchema: {
      name: z.string().min(1).describe('Factory name shown in the planner'),
      description: z.string().optional(),
      location: z
        .string()
        .optional()
        .describe('Where the factory stands, e.g. "Northwest". The planner filters and groups by it.'),
      open_in_app: z
        .boolean()
        .optional()
        .describe('Navigate the tab to the new factory (default true)'),
      ...planShape,
    },
  },
  async ({ name, description, location, open_in_app, ...plan }) => {
    try {
      const { spec, recipeSourceUsed } = await buildSpec(plan);
      const { summary, resolved } = await solvePlan(spec);
      if (!summary.feasible) {
        return {
          ...text({ created: false, recipeSource: recipeSourceUsed, ...summary }),
          isError: true,
        };
      }
      const payload = toSerializedFactory(resolved, name, description, location);
      try {
        const created = await callApp('importFactory', {
          payload,
          navigate: open_in_app !== false,
        });
        return text({ created: true, app: created, recipeSource: recipeSourceUsed, ...summary });
      } catch (error) {
        if (!(error instanceof BridgeUnavailableError)) throw error;
        fs.mkdirSync(EXPORT_DIR, { recursive: true });
        const safeName = name.replace(/[^\w.-]+/g, '_').slice(0, 80);
        const file = path.join(EXPORT_DIR, `${safeName}.factory.json`);
        fs.writeFileSync(file, JSON.stringify(payload, null, 2));
        return text({
          created: false,
          reason: error.message,
          exportedFile: file,
          howToImport:
            'In the planner: Factories, then the import button next to "Add Factory", then choose this file.',
          recipeSource: recipeSourceUsed,
          ...summary,
        });
      }
    } catch (error) {
      return errorText(error);
    }
  },
);

server.registerTool(
  'list_factories',
  {
    title: 'List factories in the planner',
    description: 'Lists factories in the selected game of the open planner tab.',
    inputSchema: {},
  },
  async () => {
    try {
      return text(await callApp('listFactories'));
    } catch (error) {
      return errorText(error);
    }
  },
);

server.registerTool(
  'sync_save_to_app',
  {
    title: 'Apply a save to the planner game',
    description:
      "Sets the selected game's default allowed recipes from a save's unlocks (same as importing the save in the app). Optionally marks resource nodes in use on the map. Existing factories keep their own recipe lists.",
    inputSchema: {
      save: z.string().optional(),
      used_nodes: z
        .boolean()
        .optional()
        .describe('Also replace the used resource nodes and collected items (default false)'),
    },
  },
  async ({ save, used_nodes }) => {
    try {
      const parsed = await loadSave(save);
      const result = await callApp('applySave', {
        save: parsed.inspect,
        recipes: true,
        usedNodes: used_nodes === true,
      });
      return text({ save: parsed.file.name, ...(result as object) });
    } catch (error) {
      return errorText(error);
    }
  },
);

registerBlueprintTools(server);

// Pre-parse new saves; with SL_AUTO_SYNC_SAVE=1 also push their unlocks to the app.
const autoSync = process.env.SL_AUTO_SYNC_SAVE === '1';
let lastSynced = '';
watchSaves(save => {
  console.error(
    `[saves] parsed ${save.file.name} (${save.parseMs} ms, ${save.inspect.availableRecipes.length} recipes)`,
  );
  if (!autoSync) return;
  const key = `${save.file.path}:${save.file.modifiedMs}`;
  if (key === lastSynced) return;
  callApp('applySave', { save: save.inspect, recipes: true, usedNodes: false })
    .then(() => {
      lastSynced = key;
      console.error(`[saves] synced recipes from ${save.file.name} to the app`);
    })
    .catch(error => console.error('[saves] auto sync skipped:', (error as Error).message));
});

await server.connect(new StdioServerTransport());
console.error('satisfactory-logistics MCP server ready');

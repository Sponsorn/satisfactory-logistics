# Satisfactory Logistics MCP server

A local MCP server for this fork. It lets Claude:

- plan production chains with the planner's own solver
- read your Satisfactory saves
- add the result to the running planner as a normal factory with its flow chart

It runs on your machine only. There are no accounts and no network calls beyond `localhost`.

## How it fits together

```
Claude ──stdio──> MCP server ──HTTP──> Vite dev server ──HMR websocket──> planner tab
                    │                  (scripts/vite-mcp-bridge.ts)       (src/dev/mcpBridge.ts)
                    └── reads %LOCALAPPDATA%\FactoryGame\Saved\SaveGames\*\*.sav
```

- **Solving** happens inside the server. It bundles `src/solver/algorithm/solveProduction.tsx` and the recipe data, so the server works even when the app is closed.
- **Creating a factory** sends the app's own factory backup format (`SerializedFactory`) to the open tab. The tab imports it with the same action as Factories → Import, then switches to the new factory. The app doesn't store solve results, so it re-solves and draws the chart itself.
- **Saves** are found automatically, newest first. The server watches the save folder, so a new autosave is parsed a few seconds after the game writes it, and later calls use the cached result. Parsing a 1 MB save takes about half a second.

The bridge exists only under `npm run dev`. Production builds don't include it. It only accepts requests from local processes that have no browser `Origin` header and send an `x-sl-mcp: 1` header, so web pages can't call it.

## Setup

From the repo root, with Node 22 or newer:

```powershell
npm install
npm --prefix tools/mcp-server install
npm --prefix tools/mcp-server run build
```

Start the planner and keep a tab open at http://localhost:5173:

```powershell
npm run dev
```

### Register with Claude Code

```powershell
claude mcp add satisfactory-logistics --scope user -- node "<repo>\tools\mcp-server\dist\server.mjs"
```

### Register with Claude Desktop

Add this to `%APPDATA%\Claude\claude_desktop_config.json`, then restart Claude Desktop:

```json
{
  "mcpServers": {
    "satisfactory-logistics": {
      "command": "node",
      "args": ["<repo>\\tools\\mcp-server\\dist\\server.mjs"],
      "env": { "SL_AUTO_SYNC_SAVE": "1" }
    }
  }
}
```

Rebuild with `npm --prefix tools/mcp-server run build` after pulling changes to the solver or game data.

## Settings (environment variables)

| Variable | Default | Effect |
|---|---|---|
| `SL_SAVE_DIR` | `%LOCALAPPDATA%\FactoryGame\Saved\SaveGames` | Where to look for `.sav` files. Account subfolders are searched too. |
| `SL_BLUEPRINT_DIR` | `blueprints/` in the repo | Where generated blueprints wait before export |
| `SL_APP_URL` | `http://localhost:5173` | Dev server address |
| `SL_AUTO_SYNC_SAVE` | off | Set to `1` to copy each new save's unlocked recipes into the selected game in the app (the same as importing the save in the Recipes drawer). Existing factories keep their own recipe lists. |

## Live map

While `npm run dev` is running, the dev server watches the save folder itself, so this works without Claude. A few seconds after the game writes a save, including an autosave, every open planner tab re-reads it and updates the selected game's map: buildings, belts, player position, used resource nodes and collected items. The camera stays where you left it.

- The newest save always goes to the selected game. Select the right game before you load a different world.
- Used-node and collected marks you set by hand are replaced by what the save says.
- Unlocked recipes are left alone unless you turn them on in the settings.
- Reloading the page clears the buildings until the next save, or until you drop a save on the map.

The planner's **Settings → Game Saves** has a switch for the map and one for recipes, stored per game. It also shows the save folder and the newest save in it.

If your saves live elsewhere, set `SL_SAVE_DIR` for the dev server too.

## Blueprints

Save a straight, level piece of track, road or wall as a blueprint in the game. Claude or the planner's **Blueprints** page can then bend, slope or lengthen it. Generated blueprints wait on the page until you press **Export to game**. Reload your save in the game to see them.

- Foundations, frames, ramps, barriers and railway are supported. Belts, pipes, wires and machines are left out, with a warning.
- Junctions and branches are not supported.
- Piece sizes and costs come from `data/docs-en.json`. After a game update, run `npm run parse-blueprint-pieces`.

### Placing them in the game

The game positions a blueprint by the box around its contents: centered sideways, with the bottom of the box on whatever you aim at. The first piece doesn't matter. Press **H** to lock the hologram, then nudge it in 1 m steps with the arrow keys, or up and down with **Page Up** and **Page Down**.

Straight pieces snap in line. A curve swings out to one side, so its start lands off center and needs a sideways nudge towards the inside of the bend:

| Curve from an 8 m wide double track | Nudge |
|---|---|
| 30 degrees, 72 m radius | 4 to 5 m |
| 30 degrees, 92 m radius | 6 m |

Spirals come as a bottom, a middle and a top, and you can repeat the middle. All sections must come from the same export, because the joint height has changed between versions.

- **From the top down:** aim at the underside of the pillar above, press **H**, then **Page Up** three times. Don't aim at the ground, since its height is uneven.
- **From the bottom up:** aim at the top of the pillar below. The height should need no nudge, though nobody has tried this in the game yet.
- The exit rail of the top is 17 m higher above the pillar's foot than a straight's rail is above its own underside. For the entry rail of the bottom it is 1 m.

A locomotive's pantograph hit the track above with 12 m of climb per turn. The spiral now climbs 20 m per turn, which leaves 13.8 m above the rails at the tightest spot.

## Tools

| Tool | What it does |
|---|---|
| `get_status` | Whether the app tab is reachable, the selected game, and the newest save |
| `list_saves` | Save files, newest first |
| `read_save` | Session, play time, unlocked alternates, building counts, and production and extraction lines with nominal output, measured uptime, estimated output and machine states |
| `read_power` | Generator capacity by type (modded generators and the Alien Power Augmenter included), load if everything ran, and average load weighted by uptime, in MW |
| `find_resource_nodes` | Resource nodes near a point, nearest first, each marked free or in use. Filter by purity, distance, status and node type |
| `locate_buildings` | Where buildings stand, in world meters: grouped into areas with their recipes, or one entry per building with its state and uptime. Filter by category: production, power, power network, storage, logistics, transport (trains, trucks, drones), foundations or decor |
| `list_blueprints` | Your in-game blueprints, and the generated ones with whether they are in the game yet |
| `generate_blueprint` | Build a curve, slope, S-bend or longer piece from one of your straight blueprints. It appears on the Blueprints page. |
| `generate_spiral` | Build the bottom, middle and top of a stackable track spiral from a straight track. They appear on the Blueprints page. |
| `export_blueprint` | Copy a generated blueprint into the game folder |
| `search_game_data` / `get_recipe` | Look up items and recipes with per-minute rates |
| `solve_production` | Solve without touching the app |
| `create_factory` | Solve, then add the factory to the open app. If the app can't be reached, it writes `tools/mcp-server/exports/<name>.factory.json` for Factories → Import. |
| `list_factories` | Factories in the selected game |
| `sync_save_to_app` | Apply a save's unlocked recipes (and optionally used resource nodes) to the selected game |

Items and recipes can be given by in-game name ("Reinforced Iron Plate", "Stitched Iron Plate") or by id. Unknown names come back with suggestions.

`recipe_source` decides which recipes the solver may use:

- `auto` (default): the newest save's unlocks, or the base set if no save is found
- `save`
- `default`: base recipes, no alternates
- `all`: every recipe, including alternates you haven't unlocked

## Reading real production from a save

The game measures how much of the time each machine produces, in windows of about five minutes, and stores the result in the save. `read_save` and `locate_buildings` use the last full window, or the current one if none has finished.

- **Nominal output** is every machine running nonstop at its clock speed and somersloop boost.
- **Estimated output** is nominal output times uptime. Paused machines and machines without history count as zero.
- **Line uptime** covers only machines that have history and aren't paused. Faster machines weigh more.

| State | Meaning |
|---|---|
| `running` | Produced for at least 1% of the window |
| `idle` | Has history, but produced for less than 1% of the window |
| `paused` | Switched off with the machine's own standby button |
| `noHistory` | Nothing measured yet, usually because the machine was never connected |

`notOnPowerGrid` counts machines with no power connection. It often explains `noHistory`.

`read_power` returns its assumptions with the numbers. Modded generators count at the output stored in the save. A generator with no known output is listed under `undetermined` and left out of the totals, which currently includes the HUB's two built-in biomass burners. Locomotives, vehicles, lights and batteries are not counted.

`find_resource_nodes` takes the same world meters that `locate_buildings` returns. Distance is horizontal. Nodes from mods are not in the map data, so they don't show up.

## Limits

- Building counts and power assume default game settings and 100% clock speed. If you changed recipe or power multipliers in the planner's game settings, the app's numbers will differ from the server's.
- Uptime is an average over about five minutes before the save. A machine that starts and stops on a longer cycle can look busier or idler than it is.
- Machines on recipes from mods are not counted in the production lines.
- Only one planner tab needs to be open. If several are open, the one you used last handles the request.

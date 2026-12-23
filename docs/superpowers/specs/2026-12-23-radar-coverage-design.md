# Radar tower coverage: design

## Intent

Show how far each radar tower reaches on the map, and suggest where to build more so they cover as much land as possible.

## Decisions

- **Range:** a fixed 1 km, from `mRevealRadius` in the game docs. The wiki says elevation has had no effect since Update 6. The area is treated as a flat circle.
- **Ranking:** by dry land covered (Anton's choice over resource nodes).
- **Existing towers:** suggestions build on the towers in the loaded save.

## Approaches considered

- **A. Place all suggested towers together, then number them by the new land each adds (chosen).** Start greedy, then keep moving each tower to its best spot given the others. With the current tower plus 14 new ones this covers 99.1% of land.
- **B. Greedy only.** The first few towers are as good, but 14 new ones reach only 96.5%.
- **C. A fixed hand-made layout.** Rejected: it ignores towers already built.

## Parts

- `scripts/generateLandMask.ts` sorts the map artwork into land, water and void, and writes a 50 m grid to `src/map/radar/landMask.json`.
- `src/map/radar/radarCoverage.ts` holds the pure logic: find towers, measure coverage, suggest towers.
- `src/map/radar/RadarCoverageLayer.tsx` draws solid rings for built towers, and dashed rings with numbered markers for suggestions.
- The map filters get two switches and a tower count.

## Limits

- The project has no terrain heights, so a suggested spot can be on a slope or cliff.
- The result is a local optimum, not a proven best layout.
- Changing the count or building a tower can move the remaining suggestions.

## Stored data

Three new fields on the `map` slice, with defaults for stores that lack them. No store version change and no migration, so factories and games are not rewritten.
